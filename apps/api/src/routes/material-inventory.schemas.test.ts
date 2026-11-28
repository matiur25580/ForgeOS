import test from "node:test";
import assert from "node:assert/strict";
import {
  createMaterialSchema,
  inventoryLotListSchema,
  inventoryMovementListSchema,
  inventoryLotStatusSchema,
  inventoryLotParamsSchema,
  inventoryTransactionSchema,
  receiveInventorySchema,
  updateMaterialSchema
} from "./material-inventory.schemas.js";

const validMaterial = {
  materialCode: "resin-001",
  name: "Industrial resin",
  category: "raw_material",
  unitOfMeasure: "kg",
  reorderPoint: 25
};

test("material schema normalizes codes and validates measurable stock units", () => {
  const result = createMaterialSchema.parse(validMaterial);
  assert.equal(result.materialCode, "RESIN-001");
  assert.equal(result.unitOfMeasure, "kg");
  assert.equal(createMaterialSchema.parse({ ...validMaterial, reorderPoint: 1.001 }).reorderPoint, 1.001);
});

test("material writes reject client-controlled tenant and lifecycle fields", () => {
  assert.throws(() => createMaterialSchema.parse({ ...validMaterial, organizationId: "507f1f77bcf86cd799439011" }));
  assert.throws(() => createMaterialSchema.parse({ ...validMaterial, status: "inactive" }));
  assert.throws(() => updateMaterialSchema.parse({ materialCode: "OTHER" }));
});

test("material update requires at least one allowed field", () => {
  assert.throws(() => updateMaterialSchema.parse({}));
  assert.equal(updateMaterialSchema.parse({ reorderPoint: 0 }).reorderPoint, 0);
});

test("inventory receipt requires a positive quantity and valid references", () => {
  const receipt = { plantId: "507f1f77bcf86cd799439011", materialId: "507f1f77bcf86cd799439012", lotCode: "lot-001", quantity: 120.5 };
  assert.equal(receiveInventorySchema.parse(receipt).lotCode, "LOT-001");
  assert.equal(receiveInventorySchema.parse({ ...receipt, quantity: 1.001 }).quantity, 1.001);
  assert.throws(() => receiveInventorySchema.parse({ ...receipt, quantity: 0 }));
  assert.throws(() => receiveInventorySchema.parse({ ...receipt, organizationId: "507f1f77bcf86cd799439011" }));
  assert.throws(() => receiveInventorySchema.parse({ ...receipt, quantity: 1.0001 }));
});

test("inventory issue and adjustment require explicit reason and bounded positive quantity", () => {
  assert.equal(inventoryTransactionSchema.parse({ type: "issue", quantity: 5, reason: "Production consumption" }).type, "issue");
  assert.equal(inventoryTransactionSchema.parse({ type: "adjustment", direction: "decrease", quantity: 2, reason: "Cycle count variance" }).type, "adjustment");
  assert.throws(() => inventoryTransactionSchema.parse({ type: "issue", quantity: 5 }));
  assert.throws(() => inventoryTransactionSchema.parse({ type: "adjustment", direction: "decrease", quantity: 2 }));
  assert.throws(() => inventoryTransactionSchema.parse({ type: "adjustment", direction: "increase", quantity: -1, reason: "Correction" }));
});

test("inventory list queries bound pagination and validate tenant-owned filters", () => {
  assert.equal(inventoryLotListSchema.parse({ page: "2", limit: "30" }).page, 2);
  assert.throws(() => inventoryLotListSchema.parse({ limit: "500" }));
  assert.equal(inventoryMovementListSchema.parse({ type: "issue" }).type, "issue");
  assert.equal(inventoryLotStatusSchema.parse({ status: "blocked" }).status, "blocked");
  assert.throws(() => inventoryLotStatusSchema.parse({ status: "depleted" }));
  assert.equal(inventoryLotParamsSchema.parse({ lotId: "507f1f77bcf86cd799439011" }).lotId, "507f1f77bcf86cd799439011");
  assert.throws(() => inventoryLotParamsSchema.parse({ lotId: "not-an-object-id" }));
});
