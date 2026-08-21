# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run local          # start with NODE_ENV=local, --watch
npm run dev             # start with NODE_ENV=dev, --watch
npm run start:debug     # start with --inspect --watch
npm run build            # nest build -> dist/
npm run lint              # eslint --fix over src,apps,libs,test
npm run format            # prettier --write over src/**/*.ts test/**/*.ts

npm test                        # unit tests (jest, rootDir=src, matches *.spec.ts)
npm test -- search.repository   # run a single unit test file by name pattern
npm run test:e2e                 # integration test: test/search.integration.spec.ts (matches *.integration.spec.ts)
npm run test:cov                 # unit tests with coverage

npm run typeorm -- migration:generate ./src/migrations/<Name> -- -d ./src/config/typeorm.config.ts
npm run migration:generate --name=<Name>   # wraps the line above
npm run migration:run
npm run migration:revert
```

`test:e2e` runs the real ranking query against a real Postgres (needs `POSTGRES_DB_*` env vars from `.env` pointing at a reachable instance with an `items` table). If no DB is reachable it logs a warning and no-ops rather than failing the suite — there's no CI-managed test database today.

## What this service is

A single-search-endpoint microservice (`GET /search`, plus `GET /health` and `GET /health/ready`) built on plain PostgreSQL — no Elasticsearch/Meilisearch/Algolia. It's one service in a larger microservices system (see the many `*_API_URL`/`GRPC_*`/other-service env vars in `.env` and the `kulud.auth-api` name left over in `package.json` — both are inherited from whatever template this was cloned from and are not meaningful for this service; the real identity is `SERVICE_NAME: 'search'` in `src/config/configuration.ts`). `package.json` no longer carries the template's unused dependencies (mongoose, passport-jwt, apollo/graphql, grpc, sequelize, bcrypt, nodemailer, socket.io, i18n, uuid, the unused `@nestjs/platform-fastify` adapter...) — those were pruned; this codebase only touches `@nestjs/{common,core,config,swagger,typeorm}` (NestJS 11.x), `pg`, `redis`, `compression`, `class-validator`/`class-transformer`.

The full design rationale for the ranking engine lives in **`docs/SEARCH_ENGINE.md`** — read it before changing anything in `search.repository.ts`. What follows here is the map of how the pieces wire together.

## Request path (top to bottom)

```
GET /{SERVICE_NAME}/api/v1/search?query=...&page=...&limit=...
  -> global prefix set in main.ts from configService SERVICE_NAME 
  -> effectively GET /search/api/v1/search
SearchController.search()          src/modules/search/search.controller.ts
  @Get('search'), validates query params via SearchItemDto (class-validator, whitelist via global ValidationPipe)
SearchService.search()             src/modules/search/search.service.ts
  1. trims query; empty query short-circuits to { hits: [], total: 0 }
  2. Redis cache-aside: key `search:v1:<query lowercased>:<page>:<limit>`, 300s TTL
     (SEARCH_CACHE_TTL_SECONDS / SEARCH_CACHE_KEY_PREFIX in search.constants.ts)
     - cache read/write failures are caught and logged, never thrown - Redis is an
       accelerator here, not a dependency the request can fail on
  3. SearchRepository.search() - the actual ranking query 
  4. if zero results: SearchRepository.didYouMean() -> re-run search() with the
     top spelling suggestion; on success this sets `didYouMean` in the response and
     ALSO caches the result under the corrected query's cache key
  5. per row: getMatchMetadata() (highlight.util.ts) builds `formatted`/`matchesPosition`,
     computeRankingScore() (ranking-score.util.ts) builds the numeric `rankingScore`
  6. hits are returned in the DB's own ORDER BY sequence, NOT re-sorted by the blended
     `rankingScore` (search.service.ts deliberately leaves an in-memory sort commented
     out) - display order always matches SQL's lexicographic tie-break, which can diverge
     from `rankingScore`'s priority order (see the note on the two scoring models below)
ResponseInterceptor (global, src/middlewares/interceptors/response.interceptor.ts)
  wraps whatever the controller returns as { statusCode, message, data }
  `message` comes from the @ResponseMessage(MESSAGES.SUCCESS.ITEMS_RETRIEVED) decorator
  on the route (src/common/decorators/response-message.decorator.ts +
  src/common/constants/message.constants.ts) - falls back to MESSAGES.SUCCESS.DEFAULT
  if a route has no decorator
```

`SearchItemDto` (`dtos/search.dto.ts`): `query?: string`, `page: number = 1`, `limit: number = 20` (`DEFAULT_LIMIT`, capped at `MAX_LIMIT = 100` via `@Max`). No `sort`/`filter` params exist - ranking order is entirely server-controlled.

## SearchRepository — the ranking query

`src/database/repositories/search.repository.ts` is where all the actual logic lives; the service above is thin orchestration. Two query paths, tried in order:

1. **`searchByFts()` (fast path, `FTS_SQL`)** - matches against `items.search_vector`, a generated `tsvector` column (weighted A/B/C/D per field, see `TSVECTOR_FIELD_WEIGHTS`), backed by a GIN index. Query words become a prefix-matched OR'd `tsquery` (`word1:* | word2:*`). This is an index lookup - no per-row tokenization, no `levenshtein`.
2. **`searchByFuzzy()` (fallback, `FUZZY_SQL`)** - only runs when `ftsRows.length < limit` (`search.repository.ts:288`). Prefilters candidates by trigram similarity (`pg_trgm`, `%` operator) against the precomputed `item_search_tokens` table, then scores every query word against every candidate word with `similarity()`/`levenshtein()` for real typo tolerance. `search.service.ts` concatenates `[...ftsRows, ...fuzzyRows]`.

Both paths compute the **same five scoring signals** per row before their own `ORDER BY`/`LIMIT` (this symmetry matters - see the ranking-descending fix history below if either query is touched again):

| column | meaning |
|---|---|
| `typo_score` | best edit-similarity between a query word and any word on the item |
| `matched_words` | distinct query words with at least one acceptable match |
| `phrase_proximity` | whole query phrase found as one substring in some field |
| `attribute_score` | Σ `WEIGHTED_FIELDS` weight × best per-field match (name=50, brand=40, keywords=30, tags=20, category=10) |
| `is_exact_match` | whole query equals some array element exactly |

Both `ORDER BY` clauses use these five as a **lexicographic tie-break sequence** (typo > words > proximity > attribute > exact, then `display_order ASC` as a manual/merchandising override, then `id DESC` as the final deterministic tiebreak) - this is Algolia's own ranking model, not a single blended score computed in SQL. `getTypoBudget(word)` scales allowed edit distance with word length (0/1/2 for <=4/<=8/>8 chars) and feeds both paths as `$2`.

`computeRankingScore()` (`utils/ranking-score.util.ts`) is a **separate, second scoring model** - it turns those same five raw signals into one weighted 0-1 float (typo 0.4, words 0.25, proximity 0.15, attribute 0.15, exactness 0.05) purely for the API's `rankingScore` field and the app-level sort in step 6 above. SQL ranking (lexicographic) and the client-facing `rankingScore` (blended) are intentionally different math over the same inputs - keep both in mind if "ranking looks wrong" gets reported: check whether the SQL `ORDER BY` and the blended score actually agree in *priority order*, not that their formulas match exactly.

`normalizeWords()` lowercases, strips punctuation, dedupes, and caps at `MAX_QUERY_WORDS = 8`.

### `item_search_tokens` satellite table

One row per `(item, field, word)`, GIN trgm index on `word`, btree on `item_id`. Kept in sync by an `AFTER INSERT OR UPDATE` trigger on `items` (`refresh_item_search_tokens()`, from migration `AddItemSearchTokens`). Feeds `searchByFuzzy()`'s candidate prefilter/scoring and `didYouMean()`. Carries an unused `position` column reserved for a future real proximity pass (currently `phrase_proximity` is just a boolean substring `LIKE` check, not distance-based).

### Pagination

`page`/`limit` map straight to `OFFSET`/`LIMIT`, capped at `MAX_OFFSET = 10_000`. `total_count` comes back in the same query (`COUNT(*)` in a CTE). No separate count query.

## Data model

`src/database/models/items.model.ts` - single `items` table (TypeORM entity `Item`, `synchronize: false` on both the entity decorator and the runtime connection in `PostgresConfigService` - schema changes go through migrations, not entity sync). Text-array columns: `name_en`, `name_ar`, `category_name_en`, `brand_name`, `keywords_en`, `keywords_ar`, `tags`, plus `display_order: int` (merchandising tiebreak, ascending = higher priority), `created_at`/`updated_at`.

`src/migrations/` - three migrations build the search infrastructure on top of `items`: `AddItemsSearchTrgmIndex`, `AddItemsSearchVector` (the generated `search_vector` column + GIN index), `AddItemSearchTokens` (the satellite table + trigger + backfill). Run via `npm run typeorm` (see Commands) - not on every boot; `RUN_MIGRATIONS_ON_BOOT` env var gates whether `PostgresConfigService` runs them automatically.

**Two TypeORM connection entry points share one config builder**: `src/config/typeorm.config.ts` (standalone `DataSource`, used only by the TypeORM CLI for migrations) and `src/database/postgresql/postgresql-config.service.ts` (`PostgresConfigService`, used by the running app via `TypeOrmModule.forRootAsync`) both call `buildDatabaseOptions()` (`src/config/database.config.ts`) for the connection shape (entities/migrations globs, `migrationsTransactionMode`, connect/statement timeouts) - only how each sources the raw connection params (`process.env` directly vs. `ConfigService`) still differs, so the two can no longer drift apart on everything else.

## Module wiring

- `DataBaseModule` (`src/database/database.module.ts`) imports `PostgreSQLServiceModule` (global, owns the TypeORM connection + enables `pg_trgm`/`fuzzystrmatch` extensions on bootstrap) and provides `SearchRepository`.
- `SearchModule` imports `DataBaseModule`, wires `SearchController`/`SearchService`.
- `RedisModule` (`src/providers/redis/`) is `@Global()`, connects on `onApplicationBootstrap` / disconnects on `onApplicationShutdown`. `RedisService` wraps a plain `redis` client, exposing only what's actually used: `get`/`set`/`incr`/`setNX` (caching + rate limiting) and `isHealthy()` (readiness check).
- `ResponseInterceptor` is registered globally via `APP_INTERCEPTOR` in `app.module.ts` - every controller response gets wrapped, so don't hand-roll `{ statusCode, message, data }` in a controller.

## Out of scope by design

Per `docs/SEARCH_ENGINE.md` §7-8: no synonyms, no stop-word stripping, no popularity signal (no click/sales data reaches `items`), no trending/popular/recent-searches endpoint (would be a Redis-backed analytics layer on top of this, not part of the ranking engine). Don't add these without checking that doc's reasoning first.
