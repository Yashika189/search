import { getMatchMetadata, Highlightable } from './highlight.util';

function item(overrides: Partial<Highlightable> = {}): Highlightable {
  return {
    nameEn: [],
    nameAr: [],
    keywordsEn: [],
    keywordsAr: [],
    tags: [],
    categoryNameEn: [],
    brandName: [],
    ...overrides,
  };
}

describe('getMatchMetadata', () => {
  it('wraps a single-term match in <em> tags', () => {
    const { formatted, matchesPosition, matchedFields } = getMatchMetadata(
      item({ nameEn: ['iPhone 15'] }),
      'iphone',
    );

    expect(formatted.nameEn).toEqual(['<em>iPhone</em> 15']);
    expect(matchesPosition.nameEn).toEqual([[{ start: 0, length: 6 }]]);
    expect(matchedFields).toEqual(['nameEn']);
  });

  it('matches both the whole phrase and each individual word', () => {
    const { formatted } = getMatchMetadata(
      item({ nameEn: ['Orange Vitamin Tablets'] }),
      'orange vitamin',
    );

    // "orange vitamin" (phrase) + "orange" + "vitamin" all overlap and merge into one range
    expect(formatted.nameEn).toEqual(['<em>Orange Vitamin</em> Tablets']);
  });

  it('leaves fields with no match out of the result entirely', () => {
    const { formatted, matchesPosition, matchedFields } = getMatchMetadata(
      item({ nameEn: ['Samsung Galaxy'] }),
      'iphone',
    );

    expect(formatted).toEqual({});
    expect(matchesPosition).toEqual({});
    expect(matchedFields).toEqual([]);
  });

  it('HTML-escapes catalog text so stored markup cannot break out as live HTML', () => {
    const { formatted } = getMatchMetadata(
      item({ nameEn: ['<script>alert(1)</script> iPhone'] }),
      'iphone',
    );

    expect(formatted.nameEn[0]).not.toContain('<script>');
    expect(formatted.nameEn[0]).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt; <em>iPhone</em>',
    );
  });

  it('merges overlapping ranges instead of double-wrapping them', () => {
    const { formatted } = getMatchMetadata(
      item({ nameEn: ['iPhone iPhone Case'] }),
      'iphone iphone',
    );

    expect(formatted.nameEn[0]).not.toContain('<em><em>');
  });
});
