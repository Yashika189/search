import { SearchService } from './search.service';
import { SearchRepository } from '../../database/repositories/search.repository';
import { RedisService } from '../../providers/redis/redis.service';

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '1',
    name_en: ['iPhone 15'],
    name_ar: [],
    category_name_en: [],
    brand_name: ['Apple'],
    keywords_en: [],
    keywords_ar: [],
    tags: [],
    display_order: 0,
    typo_score: 1,
    matched_words: 1,
    phrase_proximity: true,
    attribute_score: 50,
    is_exact_match: true,
    total_count: 1,
    ...overrides,
  };
}

describe('SearchService', () => {
  let searchRepository: jest.Mocked<
    Pick<SearchRepository, 'search' | 'didYouMean'>
  >;
  let redisService: jest.Mocked<Pick<RedisService, 'get' | 'set'>>;
  let service: SearchService;

  beforeEach(() => {
    searchRepository = { search: jest.fn(), didYouMean: jest.fn() };
    redisService = { get: jest.fn(), set: jest.fn().mockResolvedValue('OK') };
    service = new SearchService(
      searchRepository as unknown as SearchRepository,
      redisService as unknown as RedisService,
    );
  });

  it('short-circuits to an empty response without touching cache or the repository for a blank query', async () => {
    const result = await service.search({ query: '  ', page: 1, limit: 20 });

    expect(result).toEqual({ hits: [], total: 0, page: 1, limit: 20 });
    expect(redisService.get).not.toHaveBeenCalled();
    expect(searchRepository.search).not.toHaveBeenCalled();
  });

  it('returns the cached response verbatim on a cache hit, without querying the repository', async () => {
    const cached = { hits: [], total: 0, page: 1, limit: 20 };
    redisService.get.mockResolvedValue(JSON.stringify(cached));

    const result = await service.search({
      query: 'iphone',
      page: 1,
      limit: 20,
    });

    expect(result).toEqual(cached);
    expect(searchRepository.search).not.toHaveBeenCalled();
  });

  it('falls through to the database when Redis GET fails, instead of throwing', async () => {
    redisService.get.mockRejectedValue(new Error('ECONNREFUSED'));
    searchRepository.search.mockResolvedValue({ rows: [makeRow()], total: 1 });

    const result = await service.search({
      query: 'iphone',
      page: 1,
      limit: 20,
    });

    expect(result.total).toBe(1);
    expect(result.hits).toHaveLength(1);
  });

  it('does not let a Redis SET failure reject the request', async () => {
    redisService.get.mockResolvedValue(null);
    redisService.set.mockRejectedValue(new Error('ECONNREFUSED'));
    searchRepository.search.mockResolvedValue({ rows: [makeRow()], total: 1 });

    await expect(
      service.search({ query: 'iphone', page: 1, limit: 20 }),
    ).resolves.toBeDefined();
  });

  it('falls back to the top spelling suggestion when the raw query has zero results', async () => {
    redisService.get.mockResolvedValue(null);
    searchRepository.search
      .mockResolvedValueOnce({ rows: [], total: 0 }) // original query
      .mockResolvedValueOnce({ rows: [makeRow()], total: 1 }); // corrected query
    searchRepository.didYouMean.mockResolvedValue([
      { term: 'iphone', distance: 1 },
    ]);

    const result = await service.search({ query: 'iphon', page: 1, limit: 20 });

    expect(result.didYouMean).toBe('iphone');
    expect(result.total).toBe(1);
    expect(searchRepository.search).toHaveBeenNthCalledWith(2, {
      query: 'iphone',
      limit: 20,
      offset: 0,
    });
  });

  it('leaves didYouMean unset when the suggestion itself also has zero results', async () => {
    redisService.get.mockResolvedValue(null);
    searchRepository.search
      .mockResolvedValueOnce({ rows: [], total: 0 })
      .mockResolvedValueOnce({ rows: [], total: 0 });
    searchRepository.didYouMean.mockResolvedValue([
      { term: 'nonsense', distance: 2 },
    ]);

    const result = await service.search({
      query: 'nonsens',
      page: 1,
      limit: 20,
    });

    expect(result.didYouMean).toBeUndefined();
    expect(result.hits).toEqual([]);
  });

  it('caps offset at MAX_OFFSET regardless of how large page is', async () => {
    redisService.get.mockResolvedValue(null);
    searchRepository.search.mockResolvedValue({ rows: [makeRow()], total: 1 });

    await service.search({ query: 'iphone', page: 999_999, limit: 20 });

    expect(searchRepository.search).toHaveBeenCalledWith({
      query: 'iphone',
      limit: 20,
      offset: 10_000,
    });
  });
});
