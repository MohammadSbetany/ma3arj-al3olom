/** Half-open integer ranges [from, to), always sorted and merged. Same meaning as Postgres int4multirange. */
export type Range = [number, number];

export function normalise(ranges: Range[]): Range[] {
  const sorted = ranges
    .map(([a, b]) => [Math.max(0, Math.floor(a)), Math.floor(b)] as Range)
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: Range[] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export const union = (a: Range[], b: Range[]) => normalise([...a, ...b]);
export const total = (r: Range[]) => normalise(r).reduce((s, [a, b]) => s + b - a, 0);

export function within(r: Range[], from: number, to: number): number {
  return normalise(r).reduce((s, [a, b]) => s + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);
}

export function parse(text: string | null | undefined): Range[] {
  return [...(text ?? "").matchAll(/\[(\d+),(\d+)\)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

export const format = (r: Range[]) => `{${normalise(r).map(([a, b]) => `[${a},${b})`).join(",")}}`;
