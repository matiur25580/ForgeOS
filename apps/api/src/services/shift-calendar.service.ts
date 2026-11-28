export type ShiftWindow = { weekday: number; startMinute: number; endMinute: number };
export type ShiftCalendarWindowSet = { timezone: string; windows: ShiftWindow[] };

export function fitsShiftWindow(start: Date, end: Date, calendar: ShiftCalendarWindowSet): boolean {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) return false;
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone: calendar.timezone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const localParts = (value: Date) => {
    const parts = Object.fromEntries(formatter.formatToParts(value).map(part => [part.type, part.value]));
    const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return { weekday: weekdays[parts.weekday ?? ""], date: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) };
  };
  const first = localParts(start);
  const last = localParts(new Date(end.getTime() - 1));
  if (first.weekday === undefined || first.weekday !== last.weekday || first.date !== last.date) return false;
  return calendar.windows.some(window =>
    window.weekday === first.weekday && first.minute >= window.startMinute && last.minute < window.endMinute
  );
}
