import { MatchPosition } from '../utils/highlight.util';

export interface ProductFields {
  id: string;
  nameEn: string[];
  nameAr: string[];
  categoryNameEn: string[];
  brandName: string[];
  keywordsEn: string[];
  keywordsAr: string[];
  tags: string[];
  displayOrder: number;
}

export interface SearchHit extends ProductFields {
  formatted: Record<string, string[]>;
  matchesPosition: Record<string, MatchPosition[][]>;
  rankingScore: number;
}

export interface SearchResponse {
  hits: SearchHit[];
  total: number;
  page: number;
  limit: number;
  didYouMean?: string;
}
