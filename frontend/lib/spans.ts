/**
 * Backend spans are UTF-16 code-unit offsets, which is exactly how JavaScript
 * strings are indexed, so `text.slice(start, end)` is correct even with emoji.
 */

export interface Mark {
  key: string;
  start: number;
  end: number;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
  keys: string[];
}

/**
 * Split `text` into non-overlapping segments. Each segment lists every mark
 * key covering it, so overlapping spans become multiple adjacent segments.
 */
export function buildSegments(text: string, marks: Mark[]): Segment[] {
  const valid = marks
    .map((m) => ({
      key: m.key,
      start: Math.max(0, Math.min(text.length, m.start)),
      end: Math.max(0, Math.min(text.length, m.end)),
    }))
    .filter((m) => m.end > m.start);

  const boundaries = new Set<number>([0, text.length]);
  for (const m of valid) {
    boundaries.add(m.start);
    boundaries.add(m.end);
  }
  const points = [...boundaries].sort((a, b) => a - b);

  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const start = points[i];
    const end = points[i + 1];
    if (end <= start) continue;
    const keys = valid.filter((m) => m.start <= start && m.end >= end).map((m) => m.key);
    const prev = segments[segments.length - 1];
    if (prev && prev.end === start && sameKeys(prev.keys, keys)) {
      prev.end = end;
      prev.text = text.slice(prev.start, end);
    } else {
      segments.push({ start, end, text: text.slice(start, end), keys });
    }
  }
  return segments;
}

function sameKeys(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((k) => set.has(k));
}
