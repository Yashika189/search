import 'dotenv/config';
import { DataSource } from 'typeorm';
import * as path from 'path';

// Standalone DataSource used only by the TypeORM CLI (migration:generate /
// migration:run). The running application gets its connection through
// PostgresConfigService instead — this file must stay in sync with it.
export default new DataSource({
  type: 'postgres',
  host: process.env['POSTGRES_DB_HOST'],
  port: Number(process.env['POSTGRES_DB_PORT']),
  username: process.env['POSTGRES_DB_USER'],
  password: process.env['POSTGRES_DB_PASSWORD'],
  database: process.env['POSTGRES_DB_NAME'],
  entities: [path.join(__dirname, '..', 'database', 'models', '*.model.{ts,js}')],
  migrations: [path.join(__dirname, '..', 'migrations', '*.{ts,js}')],
  // Required for migrations (like EnterpriseSearchEngine) that set `transaction = false`
  // on themselves (needed for CREATE INDEX CONCURRENTLY) — the default "all" mode wraps
  // every migration in one shared transaction and rejects any per-migration override.
  migrationsTransactionMode: 'each',
});
