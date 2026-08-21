import { Injectable, Logger } from '@nestjs/common';
import { SearchItemDto } from './dtos/search.dto';
import {
  DEFAULT_LIMIT,
  MAX_OFFSET,
  SEARCH_CACHE_TTL_SECONDS,
  SEARCH_CACHE_KEY_PREFIX,
} from './constants/search.constants';
import {
  ProductFields,
  SearchHit,
  SearchResponse,
} from './interfaces/search.interface';
import {
  ATTRIBUTE_SCORE_MAX,
  normalizeWords,
  SearchRankedRow,
  SearchRepository,
} from '../../database/repositories/search.repository';
import { RedisService } from '../../providers/redis/redis.service';
import { getMatchMetadata } from './utils/highlight.util';
import { computeRankingScore } from './utils/ranking-score.util';

function toProductFields(row: SearchRankedRow): ProductFields {
  return {
    id: row.id,
    nameEn: row.name_en ?? [],
    nameAr: row.name_ar ?? [],
    categoryNameEn: row.category_name_en ?? [],
    brandName: row.brand_name ?? [],
    keywordsEn: row.keywords_en ?? [],
    keywordsAr: row.keywords_ar ?? [],
    tags: row.tags ?? [],
    displayOrder: row.display_order,
  };
}

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    private readonly searchRepository: SearchRepository,
    private readonly redisService: RedisService,
  ) {}

  async search(dto: SearchItemDto): Promise<SearchResponse> {
    const query = (dto.query ?? '').trim();
    const page = dto.page ?? 1;
    const limit = dto.limit ?? DEFAULT_LIMIT;
    const offset = Math.min((page - 1) * limit, MAX_OFFSET);

    if (!query) {
      return { hits: [], total: 0, page, limit };
    }

    const cacheKey = `${SEARCH_CACHE_KEY_PREFIX}:${query.toLowerCase()}:${page}:${limit}`;

    try {
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return JSON.parse(cached) as SearchResponse;
      }
    } catch (error) {
      this.logger.warn(
        `Redis GET failed for key "${cacheKey}", falling through to database`,
        error,
      );
    }

    let { rows, total } = await this.searchRepository.search({
      query,
      limit,
      offset,
    });

    let didYouMean: string | undefined;
    if (total === 0) {
      const suggestions = await this.searchRepository.didYouMean(query);
      const correctedTerm = suggestions[0]?.term;
      if (correctedTerm) {
        const corrected = await this.searchRepository.search({
          query: correctedTerm,
          limit,
          offset,
        });
        if (corrected.total > 0) {
          didYouMean = correctedTerm;
          rows = corrected.rows;
          total = corrected.total;
        }
      }
    }

    const effectiveQuery = didYouMean ?? query;
    const totalQueryWords = normalizeWords(effectiveQuery).length;

    const fullHits: SearchHit[] = rows.map((row) => {
      const product = toProductFields(row);
      const { formatted, matchesPosition } = getMatchMetadata(
        product,
        effectiveQuery,
      );
      const { score } = computeRankingScore(
        row,
        totalQueryWords,
        ATTRIBUTE_SCORE_MAX,
      );
      return {
        ...product,
        formatted,
        matchesPosition,
        rankingScore: score,
      };
    });
    // We remove the in-memory sort to respect the database's exact ORDER BY clause,
    // which already correctly prioritizes display_order over exact match scores.
    // fullHits.sort((a, b) => b.rankingScore - a.rankingScore);
    const fullResult: SearchResponse = {
      hits: fullHits,
      total,
      page,
      limit,
      ...(didYouMean ? { didYouMean } : {}),
    };

    void this.redisService
      .set(cacheKey, JSON.stringify(fullResult), SEARCH_CACHE_TTL_SECONDS)
      .catch((error) =>
        this.logger.warn(
          `Redis SET failed for key "${cacheKey}", result will not be cached`,
          error,
        ),
      );

    if (didYouMean) {
      const correctedCacheKey = `${SEARCH_CACHE_KEY_PREFIX}:${didYouMean.toLowerCase()}:${page}:${limit}`;
      void this.redisService
        .set(
          correctedCacheKey,
          JSON.stringify(fullResult),
          SEARCH_CACHE_TTL_SECONDS,
        )
        .catch((error) =>
          this.logger.warn(
            `Redis SET failed for key "${correctedCacheKey}", result will not be cached`,
            error,
          ),
        );
    }

    return fullResult;
  }
}
