import 'dotenv/config';
import { DataSource } from 'typeorm';
import { SearchRepository } from '../src/database/repositories/search.repository';

// Runs the real ranking query against a real Postgres instance and checks it against
// the concrete examples from the search spec. Requires POSTGRES_DB_* env vars pointing
// at a reachable Postgres with an `items` table (no other setup needed — this search
// implementation runs entirely against `items`, no auxiliary tables/columns/migrations).
// If no DB is reachable, tests log a warning and no-op rather than failing the whole
// suite, since this repo has no CI-managed test database today.
const TEST_MARKER = 'zz-search-integration-test';

let dataSource: DataSource;
let repository: SearchRepository;
let dbAvailable = false;
const seededIds: string[] = [];

async function seed(ds: DataSource) {
  const insert = async (row: {
    nameEn?: string[];
    brandName?: string[];
    keywordsEn?: string[];
    tags?: string[];
    displayOrder?: number;
  }) => {
    const result = await ds.query(
      `
      INSERT INTO items (name_en, brand_name, keywords_en, tags, display_order)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id
      `,
      [
        row.nameEn ?? [],
        row.brandName ?? [],
        row.keywordsEn ?? [],
        [...(row.tags ?? []), TEST_MARKER],
        row.displayOrder ?? 0,
      ],
    );
    seededIds.push(result[0].id);
    return result[0].id as string;
  };

  return {
    // displayOrder matters here: for a single-word query like "iph", "iPhone 15" and "My
    // iPhone Cover" tie on every textual-relevance criterion (typo/words/proximity/
    // attribute/exact all match identically on the word "iphone") — per the ranking
    // spec, that's exactly the case displayOrder (custom) is meant to break.
    iphone15: await insert({
      nameEn: ['iPhone 15'],
      brandName: ['Apple'],
      displayOrder: 1,
    }),
    iphoneCover: await insert({
      nameEn: ['My iPhone Cover'],
      brandName: ['Generic'],
      displayOrder: 10,
    }),
    vitaminOrange: await insert({
      nameEn: ['Vitamin Orange Tablets'],
      keywordsEn: ['orange', 'vitamin', 'tablets'],
    }),
    samsung: await insert({
      nameEn: ['Samsung Galaxy'],
      brandName: ['Samsung'],
    }),
  };
}

let seeded: Awaited<ReturnType<typeof seed>>;

beforeAll(async () => {
  dataSource = new DataSource({
    type: 'postgres',
    host: process.env['POSTGRES_DB_HOST'],
    port: Number(process.env['POSTGRES_DB_PORT']),
    username: process.env['POSTGRES_DB_USER'],
    password: process.env['POSTGRES_DB_PASSWORD'],
    database: process.env['POSTGRES_DB_NAME'],
  });

  try {
    await dataSource.initialize();
  } catch (error) {
    // Only a failure to *connect* is treated as "no DB available" and skips the suite.
    // Everything past this point (seeding) is a real bug if it throws, and must fail
    // the suite loudly rather than being swallowed as "unavailable".

    console.warn(
      `[search.integration.spec] Skipping: no reachable Postgres (${(error as Error).message}). ` +
        'Set POSTGRES_DB_* env vars to a scratch database to run these tests.',
    );
    return;
  }

  await dataSource.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');
  await dataSource.query('CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;');
  repository = new SearchRepository(dataSource);
  seeded = await seed(dataSource);
  dbAvailable = true;
}, 60_000);

afterAll(async () => {
  if (dbAvailable && seededIds.length) {
    await dataSource.query(`DELETE FROM items WHERE id = ANY($1::bigint[])`, [
      seededIds,
    ]);
  }
  if (dataSource?.isInitialized) {
    await dataSource.destroy();
  }
});

describe('SearchRepository (integration)', () => {
  it('ranks an exact match first', async () => {
    if (!dbAvailable) return;
    const { rows } = await repository.search({
      query: 'iphone 15',
      limit: 10,
      offset: 0,
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].id).toBe(seeded.iphone15);
    expect(rows[0].is_exact_match).toBe(true);
  });

  it('finds a prefix match in both a short and a longer multi-word value, breaking the tie on displayOrder', async () => {
    if (!dbAvailable) return;
    const { rows } = await repository.search({
      query: 'iph',
      limit: 10,
      offset: 0,
    });
    const ids = rows.map((r) => r.id);
    expect(ids).toContain(seeded.iphone15);
    expect(ids).toContain(seeded.iphoneCover);
    // Both tie on textual relevance (both contain the word "iphone" prefix-matching
    // "iph") — displayOrder (custom ranking) is what's supposed to break the tie here.
    expect(ids.indexOf(seeded.iphone15)).toBeLessThan(
      ids.indexOf(seeded.iphoneCover),
    );
  });

  it('finds a match regardless of query word order', async () => {
    if (!dbAvailable) return;
    const { rows } = await repository.search({
      query: 'orange vitamin',
      limit: 10,
      offset: 0,
    });
    const ids = rows.map((r) => r.id);
    expect(ids).toContain(seeded.vitaminOrange);
  });

  it('tolerates a typo via pg_trgm similarity', async () => {
    if (!dbAvailable) return;
    const { rows } = await repository.search({
      query: 'iphne',
      limit: 10,
      offset: 0,
    });
    const ids = rows.map((r) => r.id);
    expect(ids).toContain(seeded.iphone15);
  });

  it('does not return unrelated items', async () => {
    if (!dbAvailable) return;
    const { rows } = await repository.search({
      query: 'iphone 15',
      limit: 10,
      offset: 0,
    });
    const ids = rows.map((r) => r.id);
    expect(ids).not.toContain(seeded.samsung);
  });

  it('reports the real total even when the requested page is past the last result', async () => {
    if (!dbAvailable) return;
    const { rows: firstPageRows, total } = await repository.search({
      query: 'iphone',
      limit: 10,
      offset: 0,
    });
    expect(total).toBeGreaterThan(0);
    expect(firstPageRows.length).toBe(total);

    const { rows: overflowRows, total: overflowTotal } =
      await repository.search({
        query: 'iphone',
        limit: 10,
        offset: total + 100,
      });
    expect(overflowRows.length).toBe(0);
    expect(overflowTotal).toBe(total);
  });

  it('didYouMean suggests the closest known term for a misspelled query with no direct hits', async () => {
    if (!dbAvailable) return;
    const suggestions = await repository.didYouMean('iphnee');
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0].term).toContain('iphone');
  });
});
