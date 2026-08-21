import 'dotenv/config';
import { DataSource } from 'typeorm';
import { buildDatabaseOptions } from './database.config';

// Standalone DataSource used only by the TypeORM CLI (migration:generate /
// migration:run). The running application gets its connection through
// PostgresConfigService instead — both build on buildDatabaseOptions() so
// entity/migration globs and migration behavior can't drift apart.
export default new DataSource(
  buildDatabaseOptions({
    host: process.env['POSTGRES_DB_HOST'] as string,
    port: Number(process.env['POSTGRES_DB_PORT']),
    username: process.env['POSTGRES_DB_USER'] as string,
    password: process.env['POSTGRES_DB_PASSWORD'] as string,
    database: process.env['POSTGRES_DB_NAME'] as string,
  }),
);
