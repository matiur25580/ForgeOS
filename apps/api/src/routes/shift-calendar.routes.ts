import { Router } from "express";
import { Types } from "mongoose";
import { authenticate, requireRoles } from "../middleware/auth.middleware.js";
import { Plant } from "../models/plant.model.js";
import { ShiftCalendar } from "../models/shift-calendar.model.js";
import { appendAuditEntry, withMongoTransaction } from "../services/audit-ledger.service.js";
import { replaceShiftCalendarSchema } from "./shift-calendar.schemas.js";

export const shiftCalendarRouter = Router();
shiftCalendarRouter.use(authenticate);
const writers = ["owner", "admin", "plant_manager", "production_supervisor"];

function validTimezone(timezone: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date()); return true; }
  catch { return false; }
}

shiftCalendarRouter.get("/", async (req, res, next) => {
  try {
    const rawPlantId = typeof req.query.plantId === "string" ? req.query.plantId : "";
    if (!Types.ObjectId.isValid(rawPlantId)) {
      res.status(400).json({ success: false, error: { code: "INVALID_PLANT_ID", message: "A valid plantId query parameter is required." } });
      return;
    }
    const calendar = await ShiftCalendar.findOne({ organizationId: req.auth!.organizationId, plantId: new Types.ObjectId(rawPlantId) }).lean();
    res.json({ success: true, data: { calendar } });
  } catch (error) { next(error); }
});

shiftCalendarRouter.put("/", requireRoles(...writers), async (req, res, next) => {
  try {
    const input = replaceShiftCalendarSchema.parse(req.body);
    if (!validTimezone(input.timezone)) {
      res.status(400).json({ success: false, error: { code: "INVALID_TIMEZONE", message: "The timezone must be a supported IANA timezone." } });
      return;
    }
    const organizationId = new Types.ObjectId(req.auth!.organizationId);
    const plantId = new Types.ObjectId(input.plantId);
    const plant = await Plant.findOne({ _id: plantId, organizationId, status: "active" }).select("_id").lean();
    if (!plant) {
      res.status(404).json({ success: false, error: { code: "PLANT_NOT_FOUND", message: "An active plant in this organization is required." } });
      return;
    }
    const calendar = await withMongoTransaction(async session => {
      const current = await ShiftCalendar.findOne({ organizationId, plantId }).session(session);
      if (current) {
        current.timezone = input.timezone;
        current.set("windows", input.windows);
        current.revision += 1;
        current.updatedBy = new Types.ObjectId(req.auth!.userId);
        await current.save({ session });
      } else {
        const [created] = await ShiftCalendar.create([{
          organizationId, plantId, timezone: input.timezone, windows: input.windows,
          revision: 1, updatedBy: new Types.ObjectId(req.auth!.userId)
        }], { session });
        if (!created) throw new Error("Shift calendar creation returned no document.");
        await appendAuditEntry({
          organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
          action: "shift_calendar.created", resourceType: "shift_calendar", resourceId: String(created._id),
          requestId: req.requestId, metadata: { plantId: String(plantId), timezone: input.timezone, windowCount: input.windows.length, revision: 1 }
        }, session);
        return created;
      }
      await appendAuditEntry({
        organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
        action: "shift_calendar.updated", resourceType: "shift_calendar", resourceId: String(current._id),
        requestId: req.requestId, metadata: { plantId: String(plantId), timezone: input.timezone, windowCount: input.windows.length, revision: current.revision }
      }, session);
      return current;
    });
    res.json({ success: true, data: { calendar } });
  } catch (error) { next(error); }
});
