import { DataSource } from 'typeorm';
import {
  ATTRIBUTE_SCORE_MAX,
  getTypoBudget,
  normalizeWords,
  SearchRepository,
} from './search.repository';

describe('getTypoBudget', () => {
  it('allows 0 typos for words of 4 chars or fewer', () => {
    expect(getTypoBudget('cat')).toBe(0);
    expect(getTypoBudget('face')).toBe(0);
  });

  it('allows 1 typo for words of 5-8 chars', () => {
    expect(getTypoBudget('phone')).toBe(1);
    expect(getTypoBudget('vitamin')).toBe(1);
  });

  it('allows 2 typos for words over 8 chars', () => {
    expect(getTypoBudget('smartphone')).toBe(2);
  });

  it('budgets by trimmed length, ignoring surrounding whitespace', () => {
    expect(getTypoBudget('  cat  ')).toBe(0);
  });
});

describe('normalizeWords', () => {
  it('lowercases and splits on non-letter/non-number characters', () => {
    expect(normalizeWords('iPhone 15, Pro-Max!')).toEqual([
      'iphone',
      '15',
      'pro',
      'max',
    ]);
  });

  it('dedupes repeated words while preserving first-seen order', () => {
    expect(normalizeWords('apple apple orange apple')).toEqual([
      'apple',
      'orange',
    ]);
  });

  it('returns an empty array for a blank or punctuation-only query', () => {
    expect(normalizeWords('   ')).toEqual([]);
    expect(normalizeWords('!!!')).toEqual([]);
  });

  it('keeps unicode letters (e.g. Arabic) intact', () => {
    expect(normalizeWords('هاتف ذكي')).toEqual(['هاتف', 'ذكي']);
  });
});

describe('ATTRIBUTE_SCORE_MAX', () => {
  it('is a positive finite constant derived from WEIGHTED_FIELDS', () => {
    expect(ATTRIBUTE_SCORE_MAX).toBeGreaterThan(0);
    expect(Number.isFinite(ATTRIBUTE_SCORE_MAX)).toBe(true);
  });
});

describe('SearchRepository.search', () => {
  function makeRepository(responses: unknown[]) {
    let next = 0;
    const query = jest.fn(async (sql: string) => {
      if (sql.trim().startsWith('SET LOCAL')) {
        return undefined;
      }
      return responses[next++];
    });
    const transaction = jest.fn(
      async (fn: (manager: { query: typeof query }) => unknown) =>
        fn({ query }),
    );
    const dataSource = { query, transaction } as unknown as DataSource;
    return { repository: new SearchRepository(dataSource), query, transaction };
  }

  it('returns empty results without querying the database for a blank query', async () => {
    const { repository, query } = makeRepository([]);

    const result = await repository.search({
      query: '   ',
      limit: 20,
      offset: 0,
    });

    expect(result).toEqual({ rows: [], total: 0 });
    expect(query).not.toHaveBeenCalled();
  });

  it('skips the fuzzy fallback when FTS alone fills the page', async () => {
    const ftsRows = [
      { id: '1', total_count: 5 },
      { id: '2', total_count: 5 },
    ];
    const { repository, transaction } = makeRepository([ftsRows]);

    const result = await repository.search({
      query: 'iphone',
      limit: 2,
      offset: 0,
    });

    expect(result).toEqual({ rows: ftsRows, total: 5 });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('tops up with fuzzy results when FTS returns fewer rows than the page size', async () => {
    const ftsRows = [{ id: '1', total_count: 1 }];
    const fuzzyRows = [{ id: '2', total_count: 3 }];
    const { repository, transaction } = makeRepository([ftsRows, fuzzyRows]);

    const result = await repository.search({
      query: 'iphon',
      limit: 5,
      offset: 0,
    });

    expect(result.rows).toEqual([...ftsRows, ...fuzzyRows]);
    expect(result.total).toBe(4);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('filters out the placeholder row a LEFT JOIN produces when there are zero matches', async () => {
    const emptyFts = [{ id: null, total_count: 0 }];
    const emptyFuzzy = [{ id: null, total_count: 0 }];
    const { repository } = makeRepository([emptyFts, emptyFuzzy]);

    const result = await repository.search({
      query: 'zzzznotfound',
      limit: 20,
      offset: 0,
    });

    expect(result).toEqual({ rows: [], total: 0 });
  });
});
