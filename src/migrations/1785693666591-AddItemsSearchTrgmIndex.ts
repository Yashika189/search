import { MigrationInterface, QueryRunner } from 'typeorm';
import { searchTextIndexExpr } from '../database/repositories/search.repository';

const INDEX_NAME = 'idx_items_search_trgm';

export class AddItemsSearchTrgmIndex1785693666591 implements MigrationInterface {
  name = 'AddItemsSearchTrgmIndex1785693666591';

  transaction = false;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION immutable_array_to_string(arr text[], sep text) 
      RETURNS text IMMUTABLE AS $$
        SELECT array_to_string(arr, sep);
      $$ LANGUAGE sql;
    `);

    await queryRunner.query(
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS ${INDEX_NAME} ON items USING GIN ((${searchTextIndexExpr('')}) gin_trgm_ops)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS ${INDEX_NAME}`);
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS immutable_array_to_string(text[], text)`,
    );
  }
}
