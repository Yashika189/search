import { SearchRankedRow } from '../../../database/repositories/search.repository';

const SCORE_WEIGHTS = {
  typo: 0.4,
  words: 0.25,
  proximity: 0.15,
  attribute: 0.15,
  exactness: 0.05,
} as const;

export interface RankingScoreDetails {
  typo: number;
  words: number;
  proximity: number;
  attribute: number;
  exactness: number;
}

export interface RankingScoreResult {
  score: number;
  details: RankingScoreDetails;
}

type RankableRow = Pick<
  SearchRankedRow,
  | 'typo_score'
  | 'matched_words'
  | 'phrase_proximity'
  | 'attribute_score'
  | 'is_exact_match'
>;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

export function computeRankingScore(
  row: RankableRow,
  totalQueryWords: number,
  attributeScoreMax: number,
): RankingScoreResult {
  const details: RankingScoreDetails = {
    typo: round4(clamp01(Number(row.typo_score))),

    words: round4(clamp01(row.matched_words / Math.max(totalQueryWords, 1))),
    proximity: row.phrase_proximity ? 1 : 0,
    attribute: round4(clamp01(Number(row.attribute_score) / attributeScoreMax)),
    exactness: row.is_exact_match ? 1 : 0,
  };

  const score =
    details.typo * SCORE_WEIGHTS.typo +
    details.words * SCORE_WEIGHTS.words +
    details.proximity * SCORE_WEIGHTS.proximity +
    details.attribute * SCORE_WEIGHTS.attribute +
    details.exactness * SCORE_WEIGHTS.exactness;

  return { score: round4(score), details };
}
