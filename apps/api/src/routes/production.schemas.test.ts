import test from "node:test";
import assert from "node:assert/strict";
import { createProductionOrderSchema, operationOutputSchema, productionOrderListSchema } from "./production.schemas.js";

const valid = {
  plantId: "507f1f77bcf86cd799439011",
  orderNumber: "mo-2026-001",
  skuCode: "sku-press-01",
  skuName: "Precision housing",
  plannedQuantity: 250,
  routing: [
    { sequence: 1, code: "cut", name: "Cut material", productionLineCode: "line-a", workCellCode: "cell-1", shiftCode: "day" },
    { sequence: 2, code: "finish", name: "Finish and inspect" }
  ]
};

test("production order schema normalizes codes and validates ordered routing", () => {
  const result = createProductionOrderSchema.parse(valid);
  assert.equal(result.orderNumber, "MO-2026-001");
  assert.equal(result.routing[0]?.workCellCode, "CELL-1");
  assert.equal(result.plannedQuantity, 250);
});

test("production order schema rejects duplicate or unordered operation sequences", () => {
  assert.throws(() => createProductionOrderSchema.parse({ ...valid, routing: [valid.routing[1], valid.routing[0]] }));
  assert.throws(() => createProductionOrderSchema.parse({ ...valid, routing: [valid.routing[0], { ...valid.routing[1], sequence: 1 }] }));
});

test("client cannot inject tenant or lifecycle fields", () => {
  assert.throws(() => createProductionOrderSchema.parse({ ...valid, organizationId: "507f1f77bcf86cd799439011" }));
  assert.throws(() => createProductionOrderSchema.parse({ ...valid, status: "completed" }));
});

test("output schema requires positive total output", () => {
  assert.throws(() => operationOutputSchema.parse({ goodQuantity: 0, scrapQuantity: 0 }));
  assert.equal(operationOutputSchema.parse({ goodQuantity: 8, scrapQuantity: 2 }).goodQuantity, 8);
});

test("list query bounds pagination and validates filters", () => {
  assert.equal(productionOrderListSchema.parse({ page: "2", limit: "25" }).page, 2);
  assert.throws(() => productionOrderListSchema.parse({ limit: "1000" }));
});
