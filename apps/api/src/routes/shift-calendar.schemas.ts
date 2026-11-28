import { z } from "zod";

const objectId = z.string().regex(/^[a-f\\d]{24}$/i);
const windowSchema = z.object({
  code: z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/).transform(value => value.toUpperCase()),
  name: z.string().trim().min(2).max(100),
  weekday: z.number().int().min(0).max(6),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440)
}).strict().refine(value => value.startMinute < value.endMinute, { message: "Shift end must be later than shift start.", path: ["endMinute"] });

export const replaceShiftCalendarSchema = z.object({
  plantId: objectId,
  timezone: z.string().trim().min(1).max(80),
  windows: z.array(windowSchema).max(84)
}).strict().superRefine((value, context) => {
  const codes = new Set<string>();
  for (const window of value.windows) {
    const key = `${window.weekday}:${window.code}`;
    if (codes.has(key)) context.addIssue({ code: "custom", path: ["windows"], message: "Shift codes must be unique within each weekday." });
    codes.add(key);
  }
  for (let weekday = 0; weekday <= 6; weekday += 1) {
    const day = value.windows.filter(window => window.weekday === weekday).sort((a, b) => a.startMinute - b.startMinute);
    for (let index = 1; index < day.length; index += 1) {
      if (day[index]!.startMinute < day[index - 1]!.endMinute) {
        context.addIssue({ code: "custom", path: ["windows"], message: "Shift windows on the same weekday cannot overlap." });
        break;
      }
    }
  }
});
