import * as path from 'path';
import { DataSourceOptions } from 'typeorm';

export interface DatabaseConnectionParams {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
}

// Single source of truth for the connection shape shared by the TypeORM CLI's
// standalone DataSource (config/typeorm.config.ts) and the running app's
// TypeOrmModuleOptions (database/postgresql/postgresql-config.service.ts) -
// entity/migration globs and migration behavior used to be defined twice and
// could silently drift; now both build on this.
export function buildDatabaseOptions(
  connection: DatabaseConnectionParams,
): DataSourceOptions {
  return {
    type: 'postgres',
    host: connection.host,
    port: connection.port,
    username: connection.username,
    password: connection.password,
    database: connection.database,
    entities: [
      path.join(__dirname, '..', 'database', 'models', '*.model.{ts,js}'),
    ],
    migrations: [path.join(__dirname, '..', 'migrations', '*.{ts,js}')],
    // Required for migrations (like AddItemsSearchVector) that set `transaction = false`
    // on themselves (needed for CREATE INDEX CONCURRENTLY) — the default "all" mode wraps
    // every migration in one shared transaction and rejects any per-migration override.
    migrationsTransactionMode: 'each',
    extra: {
      // Fails fast (instead of hanging the request that triggered the first
      // connection attempt) if Postgres is unreachable at startup.
      connectionTimeoutMillis: 10_000,
      // Safety net for SearchRepository's ranking queries: both FTS_SQL and
      // FUZZY_SQL score every matching candidate before LIMIT/OFFSET, so cost
      // scales with match count, not page size (see docs/SEARCH_ENGINE.md §6 -
      // benchmark before touching the query shape). This bounds the blast
      // radius of one pathological query without changing ranking behavior
      // for the queries that stay under it.
      statement_timeout: 5_000,
    },
  };
}
