import { z } from "zod";

const objectId = z.string().regex(/^[a-f\\d]{24}$/i);
const skill = z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9_ -]*$/).transform(value => value.toLowerCase().replaceAll(" ", "_"));

export const workforceListSchema = z.object({
  plantId: objectId.optional(),
  status: z.enum(["active", "inactive"]).optional(),
  skill: skill.optional(),
  q: z.string().trim().max(120).optional()
}).strict();

export const replaceWorkforceProfileSchema = z.object({
  plantIds: z.array(objectId).min(1).max(50),
  skills: z.array(skill).max(40),
  weeklyCapacityMinutes: z.number().int().min(60).max(10080),
  status: z.enum(["active", "inactive"])
}).strict().superRefine((value, context) => {
  if (new Set(value.plantIds).size !== value.plantIds.length) context.addIssue({ code: "custom", path: ["plantIds"], message: "Plant assignments must be unique." });
  if (new Set(value.skills).size !== value.skills.length) context.addIssue({ code: "custom", path: ["skills"], message: "Skills must be unique." });
});

export const technicianCapacityQuerySchema = z.object({
  from: z.coerce.date(),
  to: z.coerce.date()
}).strict().refine(value => value.from < value.to && value.to.getTime() - value.from.getTime() <= 31 * 24 * 60 * 60 * 1000, {
  message: "Provide a valid window no longer than 31 days."
});
