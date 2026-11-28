import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { Asset } from "../models/asset.model.js";
import { MaintenanceWorkOrder } from "../models/maintenance-work-order.model.js";
import { NonConformance } from "../models/non-conformance.model.js";
import { Plant } from "../models/plant.model.js";
import { ProductionEvent } from "../models/production-event.model.js";
import { ProductionOrder } from "../models/production-order.model.js";
import { QualityInspection } from "../models/quality-inspection.model.js";
import { buildDailyOutput, overlapMinutes, percent } from "./operations-intelligence.metrics.js";
import { intelligenceQuerySchema } from "./operations-intelligence.schemas.js";

export const operationsIntelligenceRouter = Router();
operationsIntelligenceRouter.use(authenticate);

operationsIntelligenceRouter.get("/dashboard", async (req, res, next) => {
  try {
    const query = intelligenceQuerySchema.parse(req.query);
    const end = query.endDate ?? new Date();
    const start = query.startDate ?? new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
    if (end <= start || end.getTime() - start.getTime() > 93 * 24 * 60 * 60 * 1000) {
      res.status(400).json({ success: false, error: { code: "INVALID_REPORTING_WINDOW", message: "Choose a reporting window between 1 minute and 93 days." } }); return;
    }
    const organizationId = req.auth!.organizationId;
    const scope = { organizationId, ...(query.plantId ? { plantId: query.plantId } : {}) };
    if (query.plantId && !await Plant.exists({ _id: query.plantId, organizationId })) {
      res.status(404).json({ success: false, error: { code: "PLANT_NOT_FOUND", message: "The selected plant does not exist in this organization." } }); return;
    }
    const eventScope = { organizationId, type: "output.reported", createdAt: { $gte: start, $lte: end } };
    const productionMatch: Record<string, unknown> = { ...eventScope };
    const [dailyRows, orderCounts, downtimeOrders, inspections, ncCounts, assetCount, plantCount] = await Promise.all([
      ProductionEvent.aggregate([
        { $match: eventScope },
        { $lookup: { from: "productionorders", let: { orderId: "$productionOrderId" }, pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$orderId"] }, organizationId, ...(query.plantId ? { plantId: query.plantId } : {}) } }, { $project: { _id: 1 } }], as: "order" } },
        { $match: { "order.0": { $exists: true } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "UTC" } }, good: { $sum: { $ifNull: ["$quantity.good", 0] } }, scrap: { $sum: { $ifNull: ["$quantity.scrap", 0] } } } },
        { $sort: { _id: 1 } }
      ]),
      Promise.all(["draft", "released", "in_progress", "completed", "cancelled"].map(async status => ({ status, count: await ProductionOrder.countDocuments({ ...scope, status }) }))),
      MaintenanceWorkOrder.find({ ...scope, "downtimeIntervals.startedAt": { $lt: end }, $or: [{ "downtimeIntervals.endedAt": null }, { "downtimeIntervals.endedAt": { $gte: start } }] }).select("downtimeIntervals").lean(),
      QualityInspection.find({ ...scope, status: "completed", completedAt: { $gte: start, $lte: end } }).select("overallOutcome").lean(),
      Promise.all(["open", "under_review", "dispositioned", "closed"].map(async status => ({ status, count: await NonConformance.countDocuments({ ...scope, status, createdAt: { $gte: start, $lte: end } }) }))),
      Asset.countDocuments({ ...scope, status: { $in: ["operational", "standby", "maintenance"] } }),
      Plant.countDocuments({ organizationId })
    ]);
    const dailyOutput = buildDailyOutput(start, end, dailyRows);
    const goodUnits = dailyOutput.reduce((sum, row) => sum + row.good, 0);
    const scrapUnits = dailyOutput.reduce((sum, row) => sum + row.scrap, 0);
    const downtimeMinutes = downtimeOrders.reduce((sum, workOrder) => sum + workOrder.downtimeIntervals.reduce((inner, interval) => {
      const from = new Date(interval.startedAt);
      const to = interval.endedAt ? new Date(interval.endedAt) : new Date();
      return inner + overlapMinutes(from, to, start, end);
    }, 0), 0);
    const completedInspections = inspections.length;
    const passedInspections = inspections.filter(item => item.overallOutcome === "pass").length;
    const failedInspections = inspections.filter(item => item.overallOutcome === "fail").length;
    const totalOutput = goodUnits + scrapUnits;
    const statuses = Object.fromEntries(orderCounts.map(item => [item.status, item.count]));
    const nonConformance = Object.fromEntries(ncCounts.map(item => [item.status, item.count]));
    res.json({ success: true, data: {
      reportingWindow: { start: start.toISOString(), end: end.toISOString(), timezone: "UTC", days: Math.ceil((end.getTime() - start.getTime()) / 86400000) },
      scope: { plantId: query.plantId ?? null, activeAssetCount: assetCount, organizationPlantCount: plantCount },
      production: { goodUnits, scrapUnits, totalUnits: totalOutput, goodYieldPercent: percent(goodUnits, totalOutput), dailyOutput, orderCounts: statuses },
      maintenance: { downtimeMinutes, downtimeHours: Math.round(downtimeMinutes / 60 * 100) / 100, workOrdersWithDowntime: downtimeOrders.length },
      quality: { completedInspections, passedInspections, failedInspections, inspectionPassPercent: percent(passedInspections, completedInspections), nonConformanceCounts: nonConformance },
      oee: { availabilityPercent: null, performancePercent: null, qualityPercent: percent(goodUnits, totalOutput), overallPercent: null, unavailableInputs: ["planned production minutes or shift calendars", "ideal cycle time by SKU and operation"], explanation: "A defensible OEE score cannot be calculated until planned production time and ideal cycle-time standards are configured. Good-unit yield is shown as the quality component proxy; it is not represented as full OEE." },
      methodology: { productionOutput: "Sum of output.reported production events recorded inside the selected UTC window; each event is attributed to its tenant-scoped production order.", downtime: "Sum of recorded maintenance downtime intervals clipped to the selected UTC window. Overlapping intervals are not deduplicated and the metric is recorded downtime, not inferred machine state.", quality: "Good units divided by good plus scrap units from production output events. Inspection pass rate is reported separately from unit yield." }
    } });
  } catch (error) { next(error); }
});
