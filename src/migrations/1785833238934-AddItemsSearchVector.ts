import { MigrationInterface, QueryRunner } from 'typeorm';
import { buildSearchVectorExpr } from '../database/repositories/search.repository';

const COLUMN_NAME = 'search_vector';
const INDEX_NAME = 'idx_items_search_vector_gin';

export class AddItemsSearchVector1785833238934 implements MigrationInterface {
  name = 'AddItemsSearchVector1785833238934';

  // Unlike the other migrations in this set, this one is NOT lock-free: Postgres has
  // no online path for adding a STORED generated column (ADD COLUMN ... GENERATED
  // ALWAYS AS (...) STORED always rewrites the whole table under an ACCESS EXCLUSIVE
  // lock - there is no CONCURRENTLY equivalent for this operation). On a large `items`
  // table this will block reads/writes for the duration of the rewrite. Run this one
  // during a maintenance window, not as a routine deploy-time migration.
  transaction = false;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE items ADD COLUMN IF NOT EXISTS ${COLUMN_NAME} tsvector
      GENERATED ALWAYS AS (${buildSearchVectorExpr('')}) STORED
    `);

    await queryRunner.query(
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS ${INDEX_NAME} ON items USING GIN (${COLUMN_NAME})`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS ${INDEX_NAME}`);
    await queryRunner.query(
      `ALTER TABLE items DROP COLUMN IF EXISTS ${COLUMN_NAME}`,
    );
  }
}
