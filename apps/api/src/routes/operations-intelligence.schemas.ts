import { z } from "zod";

const objectId = z.string().regex(/^[a-f\\d]{24}$/i);
export const intelligenceQuerySchema = z.object({
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  plantId: objectId.optional()
}).strict().superRefine((value, context) => {
  if (value.startDate && value.endDate && value.startDate >= value.endDate) context.addIssue({ code: "custom", path: ["startDate"], message: "Start date must be earlier than end date." });
  if (value.startDate && value.endDate && value.endDate.getTime() - value.startDate.getTime() > 93 * 24 * 60 * 60 * 1000) context.addIssue({ code: "custom", path: ["endDate"], message: "Date range cannot exceed 93 days." });
});
