import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Server } from "node:http";

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/forgeos-tenant-isolation-test";
process.env.JWT_ACCESS_SECRET = "forgeos-test-only-secret-with-more-than-32-characters";
process.env.WEB_ORIGIN = "http://localhost:5173";
process.env.API_PREFIX = "/api/v1";

const integrationUri = process.env.FORGEOS_MONGODB_INTEGRATION_URI;
const mongoose = (await import("mongoose")).default;
const { app } = await import("../app.js");
const { register } = await import("./auth.service.js");
const { Membership } = await import("../models/membership.model.js");
const { Organization } = await import("../models/organization.model.js");
const { Session } = await import("../models/session.model.js");
const { User } = await import("../models/user.model.js");
const { Plant } = await import("../models/plant.model.js");
const { Asset } = await import("../models/asset.model.js");
const { ProductionOrder } = await import("../models/production-order.model.js");
const { Material } = await import("../models/material.model.js");
const { InventoryLot } = await import("../models/inventory-lot.model.js");
const { QualityPlan } = await import("../models/quality-plan.model.js");

let server: Server | undefined;
let baseUrl = "";

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    server = undefined;
  }
  if (mongoose.connection.readyState === 1) await mongoose.disconnect();
});

test("tenant-scoped API reads and writes cannot cross organization boundaries", {
  skip: !integrationUri
}, async () => {
  await mongoose.connect(integrationUri!);
  const activeServer = app.listen(0, "127.0.0.1");
  server = activeServer;
  await new Promise<void>((resolve, reject) => {
    activeServer.once("listening", resolve);
    activeServer.once("error", reject);
  });
  const address = activeServer.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
  baseUrl = `http://127.0.0.1:${address.port}`;

  const unique = randomUUID();
  const tenantA = await register({
    email: `tenant-a-${unique}@example.test`, password: "Test-only-password-42!",
    firstName: "Tenant", lastName: "Alpha", organizationName: `Tenant Alpha ${unique}`,
    organizationSlug: `tenant-alpha-${unique.slice(0, 8)}`
  }, { ipAddress: "127.0.0.1", userAgent: "tenant-isolation integration test" });
  const tenantB = await register({
    email: `tenant-b-${unique}@example.test`, password: "Test-only-password-42!",
    firstName: "Tenant", lastName: "Beta", organizationName: `Tenant Beta ${unique}`,
    organizationSlug: `tenant-beta-${unique.slice(0, 8)}`
  }, { ipAddress: "127.0.0.1", userAgent: "tenant-isolation integration test" });

  const orgA = tenantA.organization.id;
  const orgB = tenantB.organization.id;
  let foreignAssetId = "";
  let foreignPlantId = "";
  let foreignOrderId = "";
  let foreignMaterialId = "";
  let foreignLotId = "";
  let foreignQualityPlanId = "";

  try {
    const [plantA] = await Plant.create([{
      organizationId: orgA, code: `A-${unique.slice(0, 8)}`, name: "Alpha Plant", createdBy: tenantA.user.id
    }]);
    const [plantB] = await Plant.create([{
      organizationId: orgB, code: `B-${unique.slice(0, 8)}`, name: "Beta Confidential Plant", createdBy: tenantB.user.id
    }]);
    if (!plantA || !plantB) throw new Error("Plant fixture creation failed.");
    foreignPlantId = String(plantB._id);

    const [assetA] = await Asset.create([{
      organizationId: orgA, plantId: plantA._id, assetCode: `AA-${unique.slice(0, 8)}`,
      name: "Alpha Asset", category: "production_machine", createdBy: tenantA.user.id, updatedBy: tenantA.user.id
    }]);
    const [assetB] = await Asset.create([{
      organizationId: orgB, plantId: plantB._id, assetCode: `BB-${unique.slice(0, 8)}`,
      name: "Beta Confidential Asset", category: "production_machine", createdBy: tenantB.user.id, updatedBy: tenantB.user.id
    }]);
    if (!assetA || !assetB) throw new Error("Asset fixture creation failed.");
    foreignAssetId = String(assetB._id);

    const [orderB] = await ProductionOrder.create([{
      organizationId: orgB, plantId: plantB._id, orderNumber: `PO-${unique.slice(0, 8)}`,
      skuCode: "SECRET-SKU", skuName: "Confidential Product", plannedQuantity: 10,
      routing: [{ sequence: 1, code: "ASSEMBLE", name: "Assembly" }],
      createdBy: tenantB.user.id, updatedBy: tenantB.user.id
    }]);
    if (!orderB) throw new Error("Production order fixture creation failed.");
    foreignOrderId = String(orderB._id);

    const [materialB] = await Material.create([{
      organizationId: orgB, materialCode: `MAT-${unique.slice(0, 8)}`, name: "Beta Confidential Material",
      category: "raw_material", unitOfMeasure: "kg", createdBy: tenantB.user.id, updatedBy: tenantB.user.id
    }]);
    if (!materialB) throw new Error("Material fixture creation failed.");
    foreignMaterialId = String(materialB._id);

    const [lotB] = await InventoryLot.create([{
      organizationId: orgB, plantId: plantB._id, materialId: materialB._id,
      lotCode: `LOT-${unique.slice(0, 8)}`, receivedQuantity: 20, onHandQuantity: 20, createdBy: tenantB.user.id
    }]);
    if (!lotB) throw new Error("Inventory lot fixture creation failed.");
    foreignLotId = String(lotB._id);

    const [planB] = await QualityPlan.create([{
      organizationId: orgB, plantId: plantB._id, planCode: `QP-${unique.slice(0, 8)}`,
      name: "Beta Confidential Quality Plan", appliesTo: "asset",
      checks: [{ code: "DIMENSION", name: "Dimension", method: "Caliper check" }],
      createdBy: tenantB.user.id, updatedBy: tenantB.user.id
    }]);
    if (!planB) throw new Error("Quality plan fixture creation failed.");
    foreignQualityPlanId = String(planB._id);

    const request = (path: string, token: string, init: RequestInit = {}) => fetch(baseUrl + path, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers
      }
    });
    type ApiBody = { data: {
      plants?: Array<{ _id: string }>;
      assets?: Array<{ _id: string; name: string }>;
      asset?: { name: string };
      lots?: Array<{ _id: string }>;
      plans?: Array<{ _id: string }>;
    } };
    const readBody = async (response: Response) => response.json() as Promise<ApiBody>;

    const plantsResponse = await request("/api/v1/plants", tenantA.accessToken);
    const plantsBody = await readBody(plantsResponse);
    assert.equal(plantsResponse.status, 200);
    assert.ok(plantsBody.data.plants!.some((plant: { _id: string }) => plant._id === String(plantA._id)));
    assert.ok(!plantsBody.data.plants!.some((plant: { _id: string }) => plant._id === foreignPlantId));
    assert.ok(!JSON.stringify(plantsBody).includes("Beta Confidential Plant"));

    const assetsResponse = await request("/api/v1/assets", tenantA.accessToken);
    const assetsBody = await readBody(assetsResponse);
    assert.equal(assetsResponse.status, 200);
    assert.ok(assetsBody.data.assets!.some((asset: { _id: string }) => asset._id === String(assetA._id)));
    assert.ok(!assetsBody.data.assets!.some((asset: { _id: string }) => asset._id === foreignAssetId));

    const foreignAssetRead = await request(`/api/v1/assets/${foreignAssetId}`, tenantA.accessToken);
    assert.equal(foreignAssetRead.status, 404);
    const foreignAssetUpdate = await request(`/api/v1/assets/${foreignAssetId}`, tenantA.accessToken, {
      method: "PATCH", body: JSON.stringify({ name: "Cross-tenant overwrite" })
    });
    assert.equal(foreignAssetUpdate.status, 404);

    const foreignPlantAssetCreate = await request("/api/v1/assets", tenantA.accessToken, {
      method: "POST",
      body: JSON.stringify({
        plantId: foreignPlantId, assetCode: `X-${unique.slice(0, 8)}`,
        name: "Unauthorized Asset", category: "production_machine"
      })
    });
    assert.equal(foreignPlantAssetCreate.status, 404);

    const orderRead = await request(`/api/v1/production-orders/${foreignOrderId}`, tenantA.accessToken);
    assert.equal(orderRead.status, 404);

    const materialRead = await request(`/api/v1/materials/${foreignMaterialId}`, tenantA.accessToken);
    assert.equal(materialRead.status, 404);

    const lotsRead = await request(`/api/v1/inventory/lots?plantId=${foreignPlantId}`, tenantA.accessToken);
    const lotsBody = await readBody(lotsRead);
    assert.equal(lotsRead.status, 200);
    assert.equal(lotsBody.data.lots!.length, 0);
    assert.ok(!JSON.stringify(lotsBody).includes(foreignLotId));

    const receiptWithForeignReferences = await request("/api/v1/inventory/receipts", tenantA.accessToken, {
      method: "POST",
      body: JSON.stringify({
        plantId: foreignPlantId, materialId: foreignMaterialId,
        lotCode: `XLOT-${unique.slice(0, 8)}`, quantity: 5
      })
    });
    assert.equal(receiptWithForeignReferences.status, 404);

    const qualityPlansRead = await request("/api/v1/quality/plans", tenantA.accessToken);
    const qualityPlansBody = await readBody(qualityPlansRead);
    assert.equal(qualityPlansRead.status, 200);
    assert.ok(!qualityPlansBody.data.plans!.some((plan: { _id: string }) => plan._id === foreignQualityPlanId));
    assert.ok(!JSON.stringify(qualityPlansBody).includes("Beta Confidential Quality Plan"));

    const crossTenantMemberAdd = await request(`/api/v1/organizations/${orgB}/members`, tenantA.accessToken, {
      method: "POST",
      body: JSON.stringify({ email: tenantB.user.email, role: "viewer" })
    });
    assert.equal(crossTenantMemberAdd.status, 404);

    const tenantBAssetAfter = await request(`/api/v1/assets/${foreignAssetId}`, tenantB.accessToken);
    const tenantBAssetBody = await readBody(tenantBAssetAfter);
    assert.equal(tenantBAssetAfter.status, 200);
    assert.equal(tenantBAssetBody.data.asset!.name, "Beta Confidential Asset");
    assert.equal(await Membership.countDocuments({ userId: tenantB.user.id, organizationId: orgB, status: "active" }), 1);
  } finally {
    await Promise.all([
      Asset.deleteMany({ organizationId: { $in: [orgA, orgB] } }),
      Plant.deleteMany({ organizationId: { $in: [orgA, orgB] } }),
      ProductionOrder.deleteMany({ organizationId: { $in: [orgA, orgB] } }),
      Material.deleteMany({ organizationId: { $in: [orgA, orgB] } }),
      InventoryLot.deleteMany({ organizationId: { $in: [orgA, orgB] } }),
      QualityPlan.deleteMany({ organizationId: { $in: [orgA, orgB] } }),
      Session.deleteMany({ organizationId: { $in: [orgA, orgB] } }),
      Membership.deleteMany({ organizationId: { $in: [orgA, orgB] } }),
      Organization.deleteMany({ _id: { $in: [orgA, orgB] } }),
      User.deleteMany({ _id: { $in: [tenantA.user.id, tenantB.user.id] } })
    ]);
  }
});
