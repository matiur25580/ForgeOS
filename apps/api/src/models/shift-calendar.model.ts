import { Schema, model } from "mongoose";

const shiftWindowSchema = new Schema({
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 32 },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  weekday: { type: Number, required: true, min: 0, max: 6 },
  startMinute: { type: Number, required: true, min: 0, max: 1439 },
  endMinute: { type: Number, required: true, min: 1, max: 1440 }
}, { _id: false });

const shiftCalendarSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true },
  timezone: { type: String, required: true, trim: true, maxlength: 80 },
  windows: { type: [shiftWindowSchema], default: [] },
  revision: { type: Number, required: true, default: 1, min: 1 },
  updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true, optimisticConcurrency: true });

shiftCalendarSchema.index({ organizationId: 1, plantId: 1 }, { unique: true });
export const ShiftCalendar = model("ShiftCalendar", shiftCalendarSchema);
