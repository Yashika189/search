import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';


export function getTypoBudget(word: string): number {
  const length = word.trim().length;
  if (length <= 4) return 0;
  if (length <= 8) return 1;
  return 2;
}


const MAX_QUERY_WORDS = 8;

const DID_YOU_MEAN_MAX_DISTANCE = 2;

export interface SearchRankedRow {
  id: string;
  name_en: string[];
  name_ar: string[];
  category_name_en: string[];
  brand_name: string[];
  keywords_en: string[];
  keywords_ar: string[];
  tags: string[];
  display_order: number;
  typo_score: number;
  matched_words: number;
  phrase_proximity: boolean;
  attribute_score: number;
  is_exact_match: boolean;
  total_count: number;
}

export interface SearchQueryOptions {
  query: string;
  limit: number;
  offset: number;
}

export interface SearchQueryResult {
  rows: SearchRankedRow[];
  total: number;
}
export function normalizeWords(query: string): string[] {
  const words = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  return Array.from(new Set(words));
}


const WEIGHTED_FIELDS: { field: string; weight: number }[] = [
  { field: 'name_en', weight: 50 },
  { field: 'name_ar', weight: 50 },
  { field: 'brand_name', weight: 40 },
  { field: 'keywords_en', weight: 30 },
  { field: 'keywords_ar', weight: 30 },
  { field: 'tags', weight: 20 },
  { field: 'category_name_en', weight: 10 },
];

const ALL_FIELDS_CONCAT = (source: string) =>
  WEIGHTED_FIELDS.map(({ field }) => `${source}.${field}`).join(' || ');


const NAME_FIELDS_CONCAT = (source: string) => `${source}.name_en || ${source}.name_ar`;


export function searchTextIndexExpr(source: string): string {
  const prefix = source ? `${source}.` : '';
  return WEIGHTED_FIELDS.map(({ field }) => `immutable_array_to_string(${prefix}${field}, ' ')`).join(` || ' ' || `);
}



const TSVECTOR_FIELD_WEIGHTS: { field: string; weight: 'A' | 'B' | 'C' | 'D' }[] = [
  { field: 'name_en', weight: 'A' },
  { field: 'name_ar', weight: 'A' },
  { field: 'brand_name', weight: 'B' },
  { field: 'keywords_en', weight: 'C' },
  { field: 'keywords_ar', weight: 'C' },
  { field: 'tags', weight: 'D' },
  { field: 'category_name_en', weight: 'D' },
];


export function buildSearchVectorExpr(source: string): string {
  const prefix = source ? `${source}.` : '';
  return TSVECTOR_FIELD_WEIGHTS.map(
    ({ field, weight }) =>
      `setweight(to_tsvector('simple', immutable_array_to_string(${prefix}${field}, ' ')), '${weight}')`,
  ).join(' || ');
}


export function buildTokenExtractionSql(rowAlias: string, idExpr: string): string {
  return WEIGHTED_FIELDS.map(
    ({ field, weight }) => `
      SELECT ${idExpr} AS item_id, '${field}' AS field, ${weight}::smallint AS weight, w AS word, ord::int AS position
      FROM regexp_split_to_table(
        regexp_replace(lower(immutable_array_to_string(${rowAlias}.${field}, ' ')), '[[:punct:]]', ' ', 'g'),
        '\\s+'
      ) WITH ORDINALITY AS t(w, ord)
      WHERE w <> ''
    `,
  ).join(' UNION ALL ');
}



const DEDUP_KEY_COLUMNS = [
  'name_en', 'name_ar', 'category_name_en', 'brand_name',
  'keywords_en', 'keywords_ar', 'tags', 'display_order',
];


// const DEDUP_CTE = `
//   deduped AS (
//     SELECT DISTINCT ON (${DEDUP_KEY_COLUMNS.join(', ')}) *
//     FROM matched
//     ORDER BY ${DEDUP_KEY_COLUMNS.join(', ')}, id ASC
//   ),
// `;

const ATTRIBUTE_SCORE_BEST_CASE_MULTIPLIER = 2.5;
export const ATTRIBUTE_SCORE_MAX =
  WEIGHTED_FIELDS.reduce((sum, { weight }) => sum + weight, 0) * ATTRIBUTE_SCORE_BEST_CASE_MULTIPLIER;


function buildTokenScoringSql(itemIdExpr: string): string {
  return `(
    WITH m_raw AS (
      SELECT t.field, t.weight, q.word, q.typo_budget,
             levenshtein(LEFT(t.word, 255), LEFT(q.word, 255)) AS edit_distance,
             (t.word = q.word) AS is_exact,
             (t.word LIKE q.word || '%') AS is_prefix
      FROM item_search_tokens t
      CROSS JOIN LATERAL unnest($1::text[], $2::int[]) AS q(word, typo_budget)
      WHERE t.item_id = ${itemIdExpr}
        -- levenshtein() is the expensive part of this query - skip it for pairs that
        -- are neither an exact/prefix match nor even trigram-similar (same 0.3
        -- similarity_threshold already used to decide item-level candidacy elsewhere in
        -- this file). Such pairs would fail the matched_words distance check anyway,
        -- so this only prunes work, not results.
        AND (t.word % q.word OR t.word = q.word OR t.word LIKE q.word || '%')
    ),
    m AS (
      SELECT *,
             GREATEST(0, 1 - edit_distance::numeric / GREATEST(length(word), 1)) AS edit_sim
      FROM m_raw
    ),
    -- Best single field per query word, not summed across fields: a word that happens
    -- to appear in name AND brand AND category (e.g. "skin" in both a product's brand
    -- "ZO SKIN" and its category "Skin Care") should count once, for its best-matching
    -- field, not stack credit from every field it coincidentally appears in.
    per_word AS (
      SELECT word,
             MAX(
               (edit_sim + CASE WHEN is_exact THEN 1 ELSE 0 END + CASE WHEN is_prefix THEN 0.5 ELSE 0 END) * weight
             ) AS best_field_score
      FROM m
      GROUP BY word
    )
    SELECT
      COALESCE((SELECT MAX(edit_sim) FROM m), 0)::float8 AS typo_score,
      (SELECT COUNT(DISTINCT word) FROM m WHERE edit_distance <= typo_budget OR is_prefix OR is_exact)::int AS matched_words,
      COALESCE((SELECT SUM(best_field_score) FROM per_word), 0)::float8 AS attribute_score
  )`;
}


const FTS_SQL = `
  WITH matched AS (
    SELECT
      item.id, item.name_en, item.name_ar, item.category_name_en, item.brand_name,
      item.keywords_en, item.keywords_ar, item.tags, item.display_order,
      scored.typo_score, scored.matched_words,
      EXISTS (SELECT 1 FROM unnest(${ALL_FIELDS_CONCAT('item')}) v WHERE LOWER(v) LIKE '%' || $3 || '%') AS phrase_proximity,
      scored.attribute_score,
      EXISTS (SELECT 1 FROM unnest(${NAME_FIELDS_CONCAT('item')}) v WHERE LOWER(v) = $3) AS is_exact_match
    FROM items item, to_tsquery('simple', $4) AS tsq
    CROSS JOIN LATERAL ${buildTokenScoringSql('item.id')} scored
    WHERE item.search_vector @@ tsq
  ),
  /*
  -- dedup disabled - see commented-out DEDUP_CTE const above
  total AS (
    SELECT COUNT(*)::int AS total_count FROM deduped
  )
  */
  total AS (
    SELECT COUNT(*)::int AS total_count FROM matched
  )
  SELECT
    paged.id, paged.name_en, paged.name_ar, paged.category_name_en, paged.brand_name,
    paged.keywords_en, paged.keywords_ar, paged.tags, paged.display_order,
    paged.typo_score, paged.matched_words, paged.phrase_proximity,
    paged.attribute_score, paged.is_exact_match,
    total.total_count
  FROM total
  LEFT JOIN (
    -- SELECT * FROM deduped
    SELECT * FROM matched
    ORDER BY
      matched_words DESC,
      typo_score DESC,
      attribute_score DESC,
      phrase_proximity DESC,
      display_order ASC,
      is_exact_match DESC,
      id DESC
    LIMIT $5 OFFSET $6
  ) paged ON true
`;

const FUZZY_SQL = `
  WITH matched AS (
    SELECT
      item.id, item.name_en, item.name_ar, item.category_name_en, item.brand_name,
      item.keywords_en, item.keywords_ar, item.tags, item.display_order,
      scored.typo_score, scored.matched_words,
      EXISTS (SELECT 1 FROM unnest(${ALL_FIELDS_CONCAT('item')}) v WHERE LOWER(v) LIKE '%' || $3 || '%') AS phrase_proximity,
      scored.attribute_score,
      EXISTS (SELECT 1 FROM unnest(${NAME_FIELDS_CONCAT('item')}) v WHERE LOWER(v) = $3) AS is_exact_match
    FROM items item
    CROSS JOIN LATERAL ${buildTokenScoringSql('item.id')} scored
    WHERE item.id IN (
      SELECT t.item_id FROM item_search_tokens t
      CROSS JOIN LATERAL unnest($1::text[]) AS q(word)
      WHERE t.word % q.word
    )
    AND scored.matched_words > 0
    -- Excludes anything the FTS path already matches, so the two paths' results are
    -- disjoint and can be concatenated by SearchRepository.search() without duplicates,
    -- and so this path never re-scores (and re-runs levenshtein() over) candidates the
    -- fast path already covered.
    AND NOT (item.search_vector @@ to_tsquery('simple', $6))
  ),
  /*
  -- dedup disabled - see commented-out DEDUP_CTE const above
  total AS (
    SELECT COUNT(*)::int AS total_count FROM deduped
  )
  */
  total AS (
    SELECT COUNT(*)::int AS total_count FROM matched
  )
  SELECT
    paged.id, paged.name_en, paged.name_ar, paged.category_name_en, paged.brand_name,
    paged.keywords_en, paged.keywords_ar, paged.tags, paged.display_order,
    paged.typo_score, paged.matched_words, paged.phrase_proximity,
    paged.attribute_score, paged.is_exact_match,
    total.total_count
  FROM total
  LEFT JOIN (
    -- SELECT * FROM deduped
    SELECT * FROM matched
    ORDER BY
      matched_words DESC,
      typo_score DESC,
      attribute_score DESC,
      phrase_proximity DESC,
       display_order ASC,
      is_exact_match DESC,
      id DESC
    LIMIT $4 OFFSET $5
  ) paged ON true
`;

@Injectable()
export class SearchRepository {
  private readonly logger = new Logger(SearchRepository.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}


  private async searchByFts(
    words: string[],
    typoBudgets: number[],
    queryNorm: string,
    tsQuery: string,
    limit: number,
    offset: number,
  ): Promise<(SearchRankedRow & { total_count: number })[]> {
    return this.dataSource.query(FTS_SQL, [words, typoBudgets, queryNorm, tsQuery, limit, offset]);
  }


  private async searchByFuzzy(
    words: string[],
    typoBudgets: number[],
    queryNorm: string,
    tsQuery: string,
    limit: number,
    offset: number,
  ): Promise<(SearchRankedRow & { total_count: number })[]> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SET LOCAL pg_trgm.similarity_threshold = 0.3');

      await manager.query('SET LOCAL jit = off');
      return manager.query(FUZZY_SQL, [words, typoBudgets, queryNorm, limit, offset, tsQuery]);
    });
  }

  async search(options: SearchQueryOptions): Promise<SearchQueryResult> {
    const exactQuery = options.query.trim();
    const queryNorm = exactQuery.toLowerCase();

    const limit = Math.max(1, Math.floor(options.limit) || 1);
    const offset = Math.max(0, Math.floor(options.offset) || 0);

    let words = normalizeWords(exactQuery);
    if (!words.length) {
      return { rows: [], total: 0 };
    }
    if (words.length > MAX_QUERY_WORDS) {
      words = words.slice(0, MAX_QUERY_WORDS);
    }
    const typoBudgets = words.map(getTypoBudget);
    const tsQuery = words.map((w) => `${w}:*`).join(' | ');

    const ftsRawRows = await this.searchByFts(words, typoBudgets, queryNorm, tsQuery, limit, offset);
    const ftsTotal = ftsRawRows[0]?.total_count ?? 0;
    const ftsRows = ftsRawRows.filter((row) => row.id != null);

    if (ftsRows.length >= limit) {
      return { rows: ftsRows, total: ftsTotal };
    }

   
    const fuzzyLimit = limit - ftsRows.length;
    const fuzzyOffset = Math.max(0, offset - ftsTotal);
    this.logger.debug(
      `FTS returned ${ftsRows.length}/${limit} for "${exactQuery}" - topping up with fuzzy search`,
    );
    const fuzzyRawRows = await this.searchByFuzzy(words, typoBudgets, queryNorm, tsQuery, fuzzyLimit, fuzzyOffset);
    const fuzzyTotal = fuzzyRawRows[0]?.total_count ?? 0;
    const fuzzyRows = fuzzyRawRows.filter((row) => row.id != null);

    return { rows: [...ftsRows, ...fuzzyRows], total: ftsTotal + fuzzyTotal };
  }


  async didYouMean(query: string, limit = 5): Promise<{ term: string; distance: number }[]> {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return [];
    }

   
    const sql = `
      SELECT word AS term, MIN(levenshtein(LEFT(word, 255), LEFT($1, 255))) AS distance
      FROM item_search_tokens
      WHERE word % $1
      GROUP BY word
      HAVING MIN(levenshtein(LEFT(word, 255), LEFT($1, 255))) <= $2
      ORDER BY distance ASC, COUNT(*) DESC
      LIMIT $3
    `;

    const rows = await this.dataSource.transaction(async (manager) => {
      await manager.query('SET LOCAL pg_trgm.similarity_threshold = 0.3');
      return manager.query(sql, [normalized, DID_YOU_MEAN_MAX_DISTANCE, limit]);
    });
    return rows.map((r: { term: string; distance: string }) => ({ term: r.term, distance: Number(r.distance) }));
  }
}
