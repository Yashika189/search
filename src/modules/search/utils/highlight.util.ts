const HIGHLIGHT_PRE_TAG = '<em>';
const HIGHLIGHT_POST_TAG = '</em>';

export interface Highlightable {
  nameEn: string[];
  nameAr: string[];
  keywordsEn: string[];
  keywordsAr: string[];
  tags: string[];
  categoryNameEn: string[];
  brandName: string[];
}

const SEARCHABLE_FIELDS: (keyof Highlightable)[] = [
  'nameEn',
  'nameAr',
  'keywordsEn',
  'keywordsAr',
  'tags',
  'categoryNameEn',
  'brandName',
];

export interface MatchPosition {
  start: number;
  length: number;
}

function findMatchRanges(value: string, terms: string[]): [number, number][] {
  const lower = value.toLowerCase();
  const ranges: [number, number][] = [];

  for (const term of terms) {
    if (!term) continue;
    const needle = term.toLowerCase();
    let index = lower.indexOf(needle);
    while (index !== -1) {
      ranges.push([index, index + needle.length]);
      index = lower.indexOf(needle, index + 1);
    }
  }

  if (!ranges.length) {
    return [];
  }

  ranges.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }

  return merged;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function highlightFromRanges(
  value: string,
  ranges: [number, number][],
): string {
  let text = '';
  let cursor = 0;
  for (const [start, end] of ranges) {
    text += escapeHtml(value.slice(cursor, start));
    text += `${HIGHLIGHT_PRE_TAG}${escapeHtml(value.slice(start, end))}${HIGHLIGHT_POST_TAG}`;
    cursor = end;
  }
  text += escapeHtml(value.slice(cursor));
  return text;
}

export function getMatchMetadata<T extends Highlightable>(
  item: T,
  search: string,
) {
  const terms = [search.trim(), ...search.trim().split(/\s+/)];
  const formatted: Record<string, string[]> = {};
  const matchesPosition: Record<string, MatchPosition[][]> = {};
  const matchedFields: string[] = [];

  for (const field of SEARCHABLE_FIELDS) {
    const values = (item[field] as unknown as string[]) ?? [];

    const highlightedValues: string[] = [];
    const positions: MatchPosition[][] = [];

    for (const value of values) {
      const ranges = findMatchRanges(value, terms);
      if (ranges.length) {
        highlightedValues.push(highlightFromRanges(value, ranges));
        positions.push(
          ranges.map(([start, end]) => ({ start, length: end - start })),
        );
      }
    }

    if (highlightedValues.length) {
      formatted[field] = highlightedValues;
      matchesPosition[field] = positions;
      matchedFields.push(field);
    }
  }

  return {
    ...item,
    formatted,
    matchesPosition,
    matchedFields,
  };
}
