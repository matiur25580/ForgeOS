import { useEffect, useState, type FormEvent } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Boxes, RefreshCw } from "lucide-react";

type InventoryProps = { token: string; profile: { role: string } };
type Material = { _id: string; materialCode: string; name: string; category: string; unitOfMeasure: string; reorderPoint: number; status: string };
type Plant = { _id: string; code: string; name: string };
type Lot = { _id: string; lotCode: string; onHandQuantity: number; receivedQuantity: number; status: string; expiryDate?: string; materialId: Material; plantId: Plant };
type Movement = { _id: string; type: string; quantityDelta: number; quantityAfter: number; reason?: string; createdAt: string; materialId: { materialCode: string; name: string; unitOfMeasure: string }; lotId: { lotCode: string } };
type ApiResponse<T> = { success: boolean; data?: T; error?: { message?: string } };
const API = (import.meta.env.VITE_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(API + path, { ...options, credentials: "include", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...options.headers } });
  const body = await response.json().catch(() => ({})) as ApiResponse<T>;
  if (!response.ok || body.data === undefined) throw new Error(body.error?.message ?? "The request could not be completed.");
  return body.data;
}
const managers = ["owner", "admin", "plant_manager"];
const operators = [...managers, "production_supervisor"];
const label = (value: string) => value.replaceAll("_", " ");
export function Inventory({ token, profile }: InventoryProps) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [lots, setLots] = useState<Lot[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [stockTotals, setStockTotals] = useState<{ materialId: string; onHand: number }[]>([]);
  const [plants, setPlants] = useState<Plant[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [materialForm, setMaterialForm] = useState({ materialCode: "", name: "", category: "raw_material", unitOfMeasure: "kg", reorderPoint: "0" });
  const [receiptForm, setReceiptForm] = useState({ plantId: "", materialId: "", lotCode: "", quantity: "", supplierName: "", expiryDate: "" });
  const [transactions, setTransactions] = useState<Record<string, { type: string; direction: string; quantity: string; reason: string; productionOrderId: string }>>({});
  const canManage = managers.includes(profile.role), canOperate = operators.includes(profile.role);
  async function load() {
    try {
      const [m, l, p, v, summary] = await Promise.all([
        request<{ materials: Material[] }>("/materials?limit=100&status=active", token),
        request<{ lots: Lot[] }>("/inventory/lots?limit=100&sort=receivedAt&order=desc", token),
        request<{ plants: Plant[] }>("/plants?limit=100", token),
        request<{ movements: Movement[] }>("/inventory/movements?limit=12", token),
        request<{ inventory: { materialId: string; onHand: number }[] }>("/inventory/summary", token)
      ]);
      setMaterials(m.materials); setLots(l.lots); setPlants(p.plants); setMovements(v.movements); setStockTotals(summary.inventory);
      setReceiptForm(value => ({ ...value, plantId: value.plantId || p.plants[0]?._id || "", materialId: value.materialId || m.materials[0]?._id || "" }));
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load inventory."); }
  }
  useEffect(() => { void load(); }, [token]);
  async function createMaterial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await request("/materials", token, { method: "POST", body: JSON.stringify({ ...materialForm, reorderPoint: Number(materialForm.reorderPoint) }) });
      setMaterialForm({ materialCode: "", name: "", category: "raw_material", unitOfMeasure: "kg", reorderPoint: "0" });
      setNotice("Material master created and audit event recorded."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create material."); } finally { setBusy(false); }
  }
  async function receive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await request("/inventory/receipts", token, { method: "POST", body: JSON.stringify({ ...receiptForm, quantity: Number(receiptForm.quantity), supplierName: receiptForm.supplierName || undefined, expiryDate: receiptForm.expiryDate || undefined }) });
      setReceiptForm(v => ({ ...v, lotCode: "", quantity: "", supplierName: "", expiryDate: "" }));
      setNotice("Stock receipt posted to the immutable movement ledger."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to receive stock."); } finally { setBusy(false); }
  }
  async function transact(lot: Lot) {
    const value = transactions[lot._id] ?? { type: "issue", direction: "decrease", quantity: "", reason: "", productionOrderId: "" };
    setBusy(true); setError(""); setNotice("");
    try {
      const body = value.type === "issue"
        ? { type: "issue", quantity: Number(value.quantity), reason: value.reason, ...(value.productionOrderId ? { productionOrderId: value.productionOrderId } : {}) }
        : { type: "adjustment", direction: value.direction, quantity: Number(value.quantity), reason: value.reason };
      await request("/inventory/lots/" + lot._id + "/transactions", token, { method: "POST", body: JSON.stringify(body) });
      setTransactions(v => ({ ...v, [lot._id]: { ...value, quantity: "", reason: "", productionOrderId: "" } }));
      setNotice("Inventory movement recorded."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to record movement."); } finally { setBusy(false); }
  }
  const lowStock = materials.filter(m => (stockTotals.find(row => row.materialId === m._id)?.onHand ?? 0) <= m.reorderPoint).length;
  return <section className="registry-wrap">
    <div className="registry-heading"><div><span className="eyebrow">SUPPLY / MATERIAL CONTROL</span><h2>Materials & inventory</h2><p>Track plant-level lots, receipts, production issues and auditable stock adjustments.</p></div><button className="registry-refresh" onClick={() => void load()} disabled={busy}><RefreshCw size={14}/> Refresh</button></div>
    <div className="registry-stats"><article><Boxes size={17}/><strong>{materials.length}</strong><span>Materials</span></article><article><ArrowDownToLine size={17}/><strong>{lots.length}</strong><span>Inventory lots</span></article><article><span className="registry-dot"/><strong>{lowStock}</strong><span>At / below reorder point</span></article></div>
    {canManage && <div className="registry-forms">
      <form className="panel registry-form" onSubmit={createMaterial}>
        <div className="panel-heading"><div><span className="eyebrow">MATERIAL MASTER</span><h3>Create material</h3></div><Boxes size={17}/></div>
        <label>Material code<input required minLength={2} maxLength={48} value={materialForm.materialCode} onChange={e => setMaterialForm(v => ({ ...v, materialCode: e.target.value }))} placeholder="RESIN-001"/></label>
        <label>Material name<input required minLength={2} maxLength={140} value={materialForm.name} onChange={e => setMaterialForm(v => ({ ...v, name: e.target.value }))} placeholder="Industrial resin"/></label>
        <div className="registry-pair"><label>Category<select value={materialForm.category} onChange={e => setMaterialForm(v => ({ ...v, category: e.target.value }))}><option value="raw_material">Raw material</option><option value="component">Component</option><option value="consumable">Consumable</option><option value="packaging">Packaging</option><option value="finished_good">Finished good</option><option value="other">Other</option></select></label><label>Unit<select value={materialForm.unitOfMeasure} onChange={e => setMaterialForm(v => ({ ...v, unitOfMeasure: e.target.value }))}>{["each","kg","g","tonne","l","ml","m","cm","box","pack","set"].map(u => <option key={u} value={u}>{u}</option>)}</select></label></div>
        <label>Reorder point<input type="number" min="0" step="0.001" value={materialForm.reorderPoint} onChange={e => setMaterialForm(v => ({ ...v, reorderPoint: e.target.value }))}/></label>
        <button className="primary" disabled={busy}>Create material</button>
      </form>
      <form className="panel registry-form" onSubmit={receive}>
        <div className="panel-heading"><div><span className="eyebrow">GOODS RECEIPT</span><h3>Receive inventory lot</h3></div><ArrowDownToLine size={17}/></div>
        <label>Plant<select required value={receiptForm.plantId} onChange={e => setReceiptForm(v => ({ ...v, plantId: e.target.value }))}><option value="">Select plant</option>{plants.map(p => <option key={p._id} value={p._id}>{p.code} · {p.name}</option>)}</select></label>
        <label>Material<select required value={receiptForm.materialId} onChange={e => setReceiptForm(v => ({ ...v, materialId: e.target.value }))}><option value="">Select material</option>{materials.map(m => <option key={m._id} value={m._id}>{m.materialCode} · {m.name}</option>)}</select></label>
        <div className="registry-pair"><label>Lot code<input required minLength={2} value={receiptForm.lotCode} onChange={e => setReceiptForm(v => ({ ...v, lotCode: e.target.value }))} placeholder="LOT-2026-001"/></label><label>Quantity<input type="number" min="0.001" step="0.001" required value={receiptForm.quantity} onChange={e => setReceiptForm(v => ({ ...v, quantity: e.target.value }))}/></label></div>
        <label>Supplier <span className="muted">(optional)</span><input maxLength={140} value={receiptForm.supplierName} onChange={e => setReceiptForm(v => ({ ...v, supplierName: e.target.value }))}/></label>
        <label>Expiry date <span className="muted">(optional)</span><input type="date" value={receiptForm.expiryDate} onChange={e => setReceiptForm(v => ({ ...v, expiryDate: e.target.value }))}/></label>
        <button className="primary" disabled={busy || !receiptForm.plantId || !receiptForm.materialId}>Post receipt</button>
      </form>
    </div>}
    <section className="panel registry-table-panel">
      <div className="panel-heading"><div><span className="eyebrow">LOT-LEVEL STOCK</span><h3>Inventory by lot</h3></div></div>
      <div className="production-orders">{lots.map(lot => {
        const value = transactions[lot._id] ?? { type: "issue", direction: "decrease", quantity: "", reason: "", productionOrderId: "" };
        const expired = Boolean(lot.expiryDate && new Date(lot.expiryDate).getTime() < Date.now());
        return <article className="production-order" key={lot._id}>
          <div className="production-order-head"><div><strong>{lot.lotCode}</strong><small>{lot.materialId?.materialCode} · {lot.materialId?.name} · {lot.plantId?.code}</small></div><span className={"production-status " + (expired && lot.status === "active" ? "expired" : lot.status)}>{expired && lot.status === "active" ? "Expired" : label(lot.status)}</span></div>
          <div className="production-progress"><span>On hand <b>{lot.onHandQuantity} {lot.materialId?.unitOfMeasure}</b></span><span>Received <b>{lot.receivedQuantity}</b></span><span>Expiry <b>{lot.expiryDate ? new Date(lot.expiryDate).toLocaleDateString() : "—"}</b></span></div>
          {canManage && !expired && lot.status !== "depleted" && <button className="registry-refresh" disabled={busy} onClick={() => void request("/inventory/lots/" + lot._id + "/status", token, { method: "PATCH", body: JSON.stringify({ status: lot.status === "blocked" ? "active" : "blocked" }) }).then(() => load()).catch(e => setError(e instanceof Error ? e.message : "Unable to change lot status."))}>{lot.status === "blocked" ? "Unblock lot" : "Block lot"}</button>}
          {canOperate && !expired && lot.status !== "blocked" && <div className="operation-output">
            <label>Movement<select value={value.type} onChange={e => setTransactions(v => ({ ...v, [lot._id]: { ...value, type: e.target.value } }))}><option value="issue">Issue to production</option>{canManage && <option value="adjustment">Stock adjustment</option>}</select></label>
            {value.type === "adjustment" && <label>Direction<select value={value.direction} onChange={e => setTransactions(v => ({ ...v, [lot._id]: { ...value, direction: e.target.value } }))}><option value="decrease">Decrease</option><option value="increase">Increase</option></select></label>}
            <label>Quantity<input type="number" min="0.001" step="0.001" value={value.quantity} onChange={e => setTransactions(v => ({ ...v, [lot._id]: { ...value, quantity: e.target.value } }))}/></label>
            <label>Reason<input maxLength={500} value={value.reason} onChange={e => setTransactions(v => ({ ...v, [lot._id]: { ...value, reason: e.target.value } }))} placeholder="Required reason"/></label>
            {value.type === "issue" && <label>Production order ID <span className="muted">(optional)</span><input value={value.productionOrderId} onChange={e => setTransactions(v => ({ ...v, [lot._id]: { ...value, productionOrderId: e.target.value } }))}/></label>}
            <button className="primary" disabled={busy || !value.quantity || Number(value.quantity) <= 0 || value.reason.trim().length < 3} onClick={() => void transact(lot)}>{value.type === "issue" ? <ArrowUpFromLine size={14}/> : <ArrowDownToLine size={14}/>} Record movement</button>
          </div>}
        </article>;
      })}{lots.length === 0 && <p className="registry-empty">No inventory lots have been received yet.</p>}</div>
    </section>
    <section className="panel registry-table-panel"><div className="panel-heading"><div><span className="eyebrow">APPEND-ONLY STOCK HISTORY</span><h3>Recent movements</h3></div></div>
      <div className="production-orders">{movements.map(m => <article className="production-order" key={m._id}><div className="production-order-head"><div><strong>{label(m.type)} · {m.materialId?.materialCode}</strong><small>{m.lotId?.lotCode} · {m.materialId?.name}</small></div><span className="production-status">{m.quantityDelta > 0 ? "+" : ""}{m.quantityDelta} {m.materialId?.unitOfMeasure}</span></div><div className="production-progress"><span>Balance after movement <b>{m.quantityAfter}</b></span><span>When <b>{new Date(m.createdAt).toLocaleString()}</b></span></div>{m.reason && <small>{m.reason}</small>}</article>)}{movements.length === 0 && <p className="registry-empty">No stock movements recorded yet.</p>}</div>
    </section>
    {error && <div className="form-error" role="alert">{error}</div>}{notice && <div className="form-success" role="status">{notice}</div>}
    <p className="registry-footnote">Stock is recorded per plant and lot. Issues are explicit operator actions; automatic BOM allocation, reservations and supplier/ERP integrations are not represented as implemented.</p>
  </section>;
}
