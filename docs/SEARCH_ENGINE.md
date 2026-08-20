# Search Engine Design

An Algolia/Meilisearch-style search engine built entirely on PostgreSQL.

Originally this ran only against the existing `items` table — no auxiliary
tables, generated columns, or triggers — on the theory that it's the
simplest thing that could work and nothing needs to be kept in sync. That
held up to a point (see the old trade-off discussion this section used to
have, now superseded by §3 below): every search did a full scan of
`items`, tokenizing each row's array columns live and running
`levenshtein`/`similarity()` against every extracted word, even for
queries that need no typo tolerance at all. Two additions now exist
specifically to remove that cost from the common case — a generated
`items.search_vector` column and a precomputed `item_search_tokens`
table — described in §3.

## 1. Ranking pipeline

Ranking is a **lexicographic sequence of tie-breaking criteria** — Algolia's
own model, not one blended score. Each criterion only matters when
everything before it is tied. This matches the default order shown in
Algolia's dashboard (`typo, geo, words, filters, proximity, attribute,
exact, custom`), minus `geo`/`filters` — this dataset has no geolocation or
filterable-attribute fields, so those two don't apply:

| # | Criterion | How it's computed |
|---|---|---|
| 1 | **typo** | best `similarity()` (pg_trgm) between a query word and any word extracted from the item |
| 2 | **words** | distinct query words with at least one acceptable match |
| 3 | **proximity** | the full query phrase found together, as one substring, in some field |
| 4 | **attribute** | Σ field weight × best per-field match (name > brand > keywords > category > tags) |
| 5 | **exact** | whole query equals some array element exactly |
| 6 | **custom** | `item.display_order`, ascending |
| — | `item.id` | deterministic final tiebreak (not a ranking criterion — just makes pagination stable) |

Retuning priority order later is reordering the `ORDER BY` lines in
`SearchRepository.search()`. Retuning attribute weights (name > brand >
keywords > ...) is editing the `WEIGHTED_FIELDS` constant at the top of
that file — no schema, no deploy beyond the code change itself.

## 2. Two query paths

`SearchRepository.search()` tries a fast path first and only falls back to
a slower, typo-tolerant path when the fast path doesn't return enough
results:

1. **Fast path — `searchByFts()`.** Every `WEIGHTED_FIELDS` array is folded
   at write time into a weighted `items.search_vector tsvector` (generated
   column, migration `AddItemsSearchVector`), backed by a GIN index. The
   query is normalized into words and turned into a prefix-matched,
   OR'd `tsquery` (`word1:* | word2:* | ...`), matched via
   `search_vector @@ to_tsquery(...)`. No `levenshtein`, no per-row
   tokenization — this is an index lookup. Covers the common case:
   correctly-spelled queries.
2. **Fallback path — `searchByFuzzy()`.** Only runs when the fast path's
   `total < limit` (see `SearchRepository.search()`) — e.g. a misspelled
   word, or a genuinely sparse match. This is the typo-tolerant algorithm:
   prefilter candidates by trigram similarity, then score every query word
   against every candidate's words with `similarity()`/`levenshtein`
   (typo tolerance) plus exact/prefix bonuses.

Both paths compute the same six ranking signals from §1, so the response
shape and ranking-score calculation are identical regardless of which path
found a given row.

## 3. `item_search_tokens` — a precomputed satellite table

Both paths need "every word extracted from every array field, per item."
That used to happen live, per request, via a `LATERAL` join:

```sql
FROM unnest(item.name_en) v, unnest(regexp_split_to_array(trim(v), '\s+')) w
```

— which gives word-order independence and mid-string matching (`"iph"`
matching "iPhone" inside "My iPhone Cover") for free, but meant every
search re-tokenized every candidate row from scratch, and `pg_trgm` had
nothing to index (it can't index a `text[]` column or a correlated
`unnest()` expression).

`item_search_tokens` (migration `AddItemSearchTokens`) precomputes this
instead: one row per `(item, field, word)`, with a GIN trgm index on
`word` and a btree on `item_id`. It's kept in sync by an `AFTER INSERT OR
UPDATE` trigger on `items` (`refresh_item_search_tokens()`) — populated
once via a backfill in the same migration, then incrementally on every
write. `searchByFuzzy()`'s candidate prefilter and per-candidate scoring,
and `didYouMean()`, all read from this table now instead of live-tokenizing
`items`.

It also carries a `position` column (the word's ordinal position within
its field's token stream) that nothing reads yet — added now so a future
position-based proximity pass doesn't need a second backfill. See §7.

This is exactly the "satellite table" evolution earlier revisions of this
doc predicted would eventually be needed if `items` grew and DB privileges
allowed the migration — both preconditions are now true.

## 4. Deduplication & pagination

- **Dedup**: not applicable — this query is one `SELECT` per item, never a
  union of multiple recall sources, so there's nothing to deduplicate.
- **Pagination**: `page`/`limit` (`SearchItemDto`) map to `LIMIT`/`OFFSET`,
  capped at `MAX_OFFSET = 10_000` (mirroring Algolia's own bounded
  pagination — it caps at 1000 hits by default). `COUNT(*) OVER()` supplies
  the total in the same query.

## 5. Caching (Redis)

- **Search results**: `search:v1:<query>:<page>:<limit>`, TTL 300s.
- **Invalidation**: TTL-based, not write-triggered — this service has no
  write endpoint of its own (items are populated out-of-band directly in
  Postgres), so there's no app-level hook to invalidate on.

## 6. Benchmarking, if/when it matters

1. Seed representative data volume for your actual catalog size.
2. Use `autocannon` or `k6` against `GET /search/search?query=...` with a
   realistic query mix (short queries, multi-word queries, misspelled
   queries).
3. Track p50/p95/p99 latency, not just average.
4. `EXPLAIN (ANALYZE, BUFFERS)` both branches: the fast path should show an
   `Index Scan`/`Bitmap Heap Scan` via `idx_items_search_vector_gin`, and
   the fallback path via `idx_item_search_tokens_word_trgm` — neither
   should fall back to a `Seq Scan` on `items` at catalog sizes where that
   would matter. If one does, that's the signal something regressed (a
   missing index, a query shape Postgres can't use the index for, etc.),
   not an accepted trade-off the way it was pre-tokens-table.

## 7. Not yet implemented

Deferred, in the order they'd likely matter next:

- **Position-based proximity.** `phrase_proximity` today is still a
  boolean full-substring `LIKE` check, not derived from
  `item_search_tokens.position`. The column exists and is populated: a
  future pass can compute real distance-between-matched-words proximity
  from it without another backfill.
- **Synonyms.** No query expansion — `"tv"` won't match `"television"`
  unless both literally appear.
- **Stop-words.** The `'simple'` tsvector config and the fuzzy path's
  tokenization don't strip stop-words; a very common word in the query
  contributes to `words`/`attribute` scoring same as any other.
- **Popularity.** No signal exists in `items` for it yet (no
  sales/click/view data reaches this table today) — deferred until one
  does.

## 8. Search suggestions (trending / popular / recent) — not implemented

Out of scope by design: this API exposes exactly one endpoint, `search`.
Trending/popular/recent searches are a separate analytics concern layered
*on top of* search, not part of the ranking engine itself.

If needed later, the natural fit is Redis (not Postgres) for all three,
kept off the `items`/search hot path entirely:
- **Trending/popular**: `ZINCRBY` a sorted set per search, `ZRANGE ... REV`
  to read.
- **Recent** (per user): needs a session/user identity, which this API
  doesn't have today (no auth/session layer) — a Redis list per identity
  (`LPUSH` + `LTRIM`) once one exists.
