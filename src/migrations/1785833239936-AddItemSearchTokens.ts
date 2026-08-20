import { MigrationInterface, QueryRunner } from 'typeorm';
import { buildTokenExtractionSql, searchTextIndexExpr } from '../database/repositories/search.repository';

const TABLE_NAME = 'item_search_tokens';
const WORD_TRGM_INDEX = 'idx_item_search_tokens_word_trgm';
const ITEM_ID_INDEX = 'idx_item_search_tokens_item_id';
const TRIGGER_FN = 'refresh_item_search_tokens';
const TRIGGER_NAME = 'items_refresh_search_tokens';
const OLD_TRGM_INDEX = 'idx_items_search_trgm';


export class AddItemSearchTokens1785833239936 implements MigrationInterface {
  name = 'AddItemSearchTokens1785833239936';

 
  transaction = false;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
        item_id bigint NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        field text NOT NULL,
        weight smallint NOT NULL,
        word text NOT NULL,
        position int NOT NULL
      )
    `);
    await queryRunner.query(`
      INSERT INTO ${TABLE_NAME} (item_id, field, weight, word, position)
      SELECT tok.item_id, tok.field, tok.weight, tok.word, tok.position
      FROM items item,
      LATERAL (${buildTokenExtractionSql('item', 'item.id')}) AS tok(item_id, field, weight, word, position)
    `);

    await queryRunner.query(
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS ${WORD_TRGM_INDEX} ON ${TABLE_NAME} USING GIN (word gin_trgm_ops)`,
    );
    await queryRunner.query(
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS ${ITEM_ID_INDEX} ON ${TABLE_NAME} (item_id)`,
    );

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION ${TRIGGER_FN}() RETURNS trigger AS $$
      BEGIN
        DELETE FROM ${TABLE_NAME} WHERE item_id = NEW.id;
        INSERT INTO ${TABLE_NAME} (item_id, field, weight, word, position)
        ${buildTokenExtractionSql('NEW', 'NEW.id')};
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await queryRunner.query(`
      CREATE TRIGGER ${TRIGGER_NAME}
      AFTER INSERT OR UPDATE OF name_en, name_ar, category_name_en, brand_name, keywords_en, keywords_ar, tags
      ON items
      FOR EACH ROW EXECUTE FUNCTION ${TRIGGER_FN}()
    `);


    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS ${OLD_TRGM_INDEX}`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
 
    await queryRunner.query(
      `CREATE INDEX CONCURRENTLY IF NOT EXISTS ${OLD_TRGM_INDEX} ON items USING GIN ((${searchTextIndexExpr('')}) gin_trgm_ops)`,
    );

    await queryRunner.query(`DROP TRIGGER IF EXISTS ${TRIGGER_NAME} ON items`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS ${TRIGGER_FN}()`);
    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS ${ITEM_ID_INDEX}`);
    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS ${WORD_TRGM_INDEX}`);
    await queryRunner.query(`DROP TABLE IF EXISTS ${TABLE_NAME}`);
  }
}
