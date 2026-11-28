export type DailyOutput = { date: string; good: number; scrap: number; total: number };
export function buildDailyOutput(start: Date, end: Date, rows: Array<{ _id: string; good: number; scrap: number }>): DailyOutput[] {
  const byDate = new Map(rows.map(row => [row._id, row]));
  const result: DailyOutput[] = [];
  const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  while (cursor <= last) {
    const date = cursor.toISOString().slice(0, 10);
    const row = byDate.get(date);
    const good = row?.good ?? 0;
    const scrap = row?.scrap ?? 0;
    result.push({ date, good, scrap, total: good + scrap });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}
export function overlapMinutes(start: Date, end: Date, rangeStart: Date, rangeEnd: Date): number {
  const from = Math.max(start.getTime(), rangeStart.getTime());
  const to = Math.min(end.getTime(), rangeEnd.getTime());
  return Math.max(0, Math.floor((to - from) / 60000));
}
export function percent(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Math.round((numerator / denominator) * 10000) / 100 : null;
}
