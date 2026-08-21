import { computeRankingScore } from './ranking-score.util';

const baseRow = {
  typo_score: 0,
  matched_words: 0,
  phrase_proximity: false,
  attribute_score: 0,
  is_exact_match: false,
};

describe('computeRankingScore', () => {
  it('scores a perfect match at 1', () => {
    const { score, details } = computeRankingScore(
      {
        ...baseRow,
        typo_score: 1,
        matched_words: 2,
        phrase_proximity: true,
        attribute_score: 100,
        is_exact_match: true,
      },
      2,
      100,
    );

    expect(details).toEqual({
      typo: 1,
      words: 1,
      proximity: 1,
      attribute: 1,
      exactness: 1,
    });
    expect(score).toBe(1);
  });

  it('scores a total non-match at 0', () => {
    const { score } = computeRankingScore(baseRow, 3, 100);
    expect(score).toBe(0);
  });

  it('weights each signal per SCORE_WEIGHTS (typo .4, words .25, proximity .15, attribute .15, exactness .05)', () => {
    const { score } = computeRankingScore(
      {
        ...baseRow,
        typo_score: 1,
        matched_words: 0,
        phrase_proximity: false,
        attribute_score: 0,
        is_exact_match: false,
      },
      3,
      100,
    );
    expect(score).toBeCloseTo(0.4, 4);
  });

  it('clamps typo_score and attribute_score into [0, 1] even if the raw value is out of range', () => {
    const { details } = computeRankingScore(
      { ...baseRow, typo_score: 1.5, attribute_score: 250 },
      1,
      100,
    );
    expect(details.typo).toBe(1);
    expect(details.attribute).toBe(1);
  });

  it('never divides by zero when totalQueryWords is 0', () => {
    const { details } = computeRankingScore(
      { ...baseRow, matched_words: 0 },
      0,
      100,
    );
    expect(details.words).toBe(0);
    expect(Number.isFinite(details.words)).toBe(true);
  });

  it('rounds the result to 4 decimal places', () => {
    const { score } = computeRankingScore(
      { ...baseRow, typo_score: 1 / 3 },
      1,
      100,
    );
    expect(score.toString().split('.')[1]?.length ?? 0).toBeLessThanOrEqual(4);
  });
});
