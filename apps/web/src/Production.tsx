import { useEffect, useState, type FormEvent } from "react";
import { Activity, ArrowRight, ClipboardList, Play, RefreshCw } from "lucide-react";

type Plant = { _id: string; code: string; name: string };
type Operation = { _id: string; sequence: number; code: string; name: string; status: string; workCellCode?: string; shiftCode?: string; actualGoodQuantity: number; scrapQuantity: number };
type Order = { _id: string; orderNumber: string; skuCode: string; skuName: string; plannedQuantity: number; actualGoodQuantity: number; scrapQuantity: number; status: string; priority: string; dueDate?: string; plantId: Plant | string; routing: Operation[] };
type ApiBody<T> = { success: boolean; data?: T; error?: { message?: string } };
const API = (import.meta.env.VITE_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
 const response = await fetch(API + path, { ...options, credentials: "include", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...options.headers } });
 const body = await response.json().catch(() => ({})) as ApiBody<T>;
 if (!response.ok || body.data === undefined) throw new Error(body.error?.message ?? "The request could not be completed.");
 return body.data;
}
const writers = ["owner", "admin", "plant_manager", "production_supervisor"];
const label = (value: string) => value.replaceAll("_", " ");
export function Production({ token, profile }: { token: string; profile: { role: string } }) {
 const [plants, setPlants] = useState<Plant[]>([]), [orders, setOrders] = useState<Order[]>([]);
 const [search, setSearch] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
 const [form, setForm] = useState({ plantId: "", orderNumber: "", skuCode: "", skuName: "", plannedQuantity: "100", priority: "normal", operationCode: "ASSEMBLY", operationName: "Assembly", productionLineCode: "", workCellCode: "", shiftCode: "DAY" });
 const [outputs, setOutputs] = useState<Record<string, { good: string; scrap: string }>>({});
 const canWrite = writers.includes(profile.role);
 async function load() {
  try {
   const [p, o] = await Promise.all([request<{ plants: Plant[] }>("/plants", token), request<{ orders: Order[] }>("/production-orders?limit=50&sort=createdAt&order=desc", token)]);
   setPlants(p.plants); setOrders(o.orders); setForm(v => ({ ...v, plantId: v.plantId || p.plants[0]?._id || "" }));
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to load production orders."); }
 }
 useEffect(() => { void load(); }, [token]);
 async function createOrder(event: FormEvent<HTMLFormElement>) {
  event.preventDefault(); setBusy(true); setError(""); setNotice("");
  try {
   await request("/production-orders", token, { method: "POST", body: JSON.stringify({ plantId: form.plantId, orderNumber: form.orderNumber, skuCode: form.skuCode, skuName: form.skuName, plannedQuantity: Number(form.plannedQuantity), priority: form.priority, routing: [{ sequence: 1, code: form.operationCode, name: form.operationName, ...(form.productionLineCode ? { productionLineCode: form.productionLineCode } : {}), ...(form.workCellCode ? { workCellCode: form.workCellCode } : {}), ...(form.shiftCode ? { shiftCode: form.shiftCode } : {}) }] }) });
   setForm(v => ({ ...v, orderNumber: "", skuCode: "", skuName: "" })); setNotice("Production order created as draft."); await load();
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to create order."); } finally { setBusy(false); }
 }
 async function changeStatus(order: Order, status: string) {
  setBusy(true); setError(""); setNotice("");
  try { await request("/production-orders/" + order._id + "/status", token, { method: "PATCH", body: JSON.stringify({ status }) }); setNotice("Order lifecycle updated."); await load(); }
  catch (e) { setError(e instanceof Error ? e.message : "Unable to update order."); } finally { setBusy(false); }
 }
 async function startOperation(order: Order, operation: Operation) {
  setBusy(true); setError(""); setNotice("");
  try { await request("/production-orders/" + order._id + "/operations/" + operation._id + "/start", token, { method: "PATCH", body: JSON.stringify({}) }); setNotice("Operation started."); await load(); }
  catch (e) { setError(e instanceof Error ? e.message : "Unable to start operation."); } finally { setBusy(false); }
 }
 async function completeOperation(order: Order, operation: Operation) {
  const value = outputs[operation._id] ?? { good: String(order.plannedQuantity), scrap: "0" };
  setBusy(true); setError(""); setNotice("");
  try {
   await request("/production-orders/" + order._id + "/operations/" + operation._id + "/complete", token, { method: "PATCH", body: JSON.stringify({ goodQuantity: Number(value.good), scrapQuantity: Number(value.scrap) }) });
   setNotice("Operation output recorded."); await load();
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to complete operation."); } finally { setBusy(false); }
 }
 const visible = orders.filter(o => (o.orderNumber + " " + o.skuCode + " " + o.skuName).toLowerCase().includes(search.toLowerCase()));
 const active = orders.filter(o => ["released", "in_progress"].includes(o.status)).length;
 const completed = orders.filter(o => o.status === "completed").length;
 return <section className="production-wrap">
  <div className="registry-heading"><div><span className="eyebrow">EXECUTION / SHOP FLOOR</span><h2>Production orders</h2><p>Release manufacturing work, progress through routing operations and capture verified output.</p></div><button className="registry-refresh" onClick={() => void load()} disabled={busy}><RefreshCw size={14}/> Refresh</button></div>
  <div className="registry-stats"><article><ClipboardList size={17}/><strong>{orders.length}</strong><span>Orders</span></article><article><Activity size={17}/><strong>{active}</strong><span>Active</span></article><article><span className="registry-dot"/><strong>{completed}</strong><span>Completed</span></article></div>
  {canWrite && <form className="panel registry-form production-form" onSubmit={createOrder}>
   <div className="panel-heading"><div><span className="eyebrow">NEW MANUFACTURING ORDER</span><h3>Create production order</h3></div><ClipboardList size={17}/></div>
   <div className="registry-pair"><label>Plant<select required value={form.plantId} onChange={e => setForm(v => ({ ...v, plantId: e.target.value }))}><option value="">Select plant</option>{plants.map(p => <option value={p._id} key={p._id}>{p.code} · {p.name}</option>)}</select></label><label>Order number<input required minLength={2} maxLength={40} value={form.orderNumber} onChange={e => setForm(v => ({ ...v, orderNumber: e.target.value }))} placeholder="MO-2026-001"/></label></div>
   <div className="registry-pair"><label>SKU code<input required value={form.skuCode} onChange={e => setForm(v => ({ ...v, skuCode: e.target.value }))} placeholder="SKU-001"/></label><label>SKU name<input required value={form.skuName} onChange={e => setForm(v => ({ ...v, skuName: e.target.value }))} placeholder="Precision housing"/></label></div>
   <div className="registry-pair"><label>Planned quantity<input type="number" min="1" max="100000000" required value={form.plannedQuantity} onChange={e => setForm(v => ({ ...v, plannedQuantity: e.target.value }))}/></label><label>Priority<select value={form.priority} onChange={e => setForm(v => ({ ...v, priority: e.target.value }))}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label></div>
   <div className="production-route"><strong>Initial routing operation</strong><div className="registry-pair"><label>Operation code<input required value={form.operationCode} onChange={e => setForm(v => ({ ...v, operationCode: e.target.value }))}/></label><label>Operation name<input required value={form.operationName} onChange={e => setForm(v => ({ ...v, operationName: e.target.value }))}/></label></div><div className="registry-pair"><label>Production line code <span className="muted">(optional)</span><input value={form.productionLineCode} onChange={e => setForm(v => ({ ...v, productionLineCode: e.target.value }))} placeholder="LINE-A"/></label><label>Work cell code <span className="muted">(optional)</span><input value={form.workCellCode} onChange={e => setForm(v => ({ ...v, workCellCode: e.target.value }))} placeholder="CELL-01"/></label></div><label>Shift code<input value={form.shiftCode} onChange={e => setForm(v => ({ ...v, shiftCode: e.target.value }))} placeholder="DAY"/></label></div>
   <button className="primary" disabled={busy || !form.plantId}>Create draft order <ArrowRight size={14}/></button>
  </form>}
  <section className="panel registry-table-panel"><div className="panel-heading"><div><span className="eyebrow">SUPERVISOR WORK QUEUE</span><h3>Order execution board</h3></div><label className="registry-search"><Activity size={14}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search order or SKU"/></label></div>
   <div className="production-orders">{visible.map(order => <article className="production-order" key={order._id}>
    <div className="production-order-head"><div><strong>{order.orderNumber}</strong><small>{order.skuCode} · {order.skuName}</small></div><span className={"production-status " + order.status}>{label(order.status)}</span></div>
    <div className="production-progress"><span>Planned <b>{order.plannedQuantity.toLocaleString()}</b></span><span>Good <b>{order.actualGoodQuantity.toLocaleString()}</b></span><span>Scrap <b>{order.scrapQuantity.toLocaleString()}</b></span><span>Priority <b>{label(order.priority)}</b></span></div>
    <div className="production-routing">{order.routing.map((op, index) => <div className="production-operation" key={op._id}><div className="operation-title"><span>{index + 1}. {op.code} · {op.name}</span><small>{label(op.status)}{op.workCellCode ? " · " + op.workCellCode : ""}{op.shiftCode ? " · " + op.shiftCode : ""}</small></div>
     {canWrite && op.status === "ready" && order.status === "released" && <button className="registry-refresh" disabled={busy} onClick={() => void startOperation(order, op)}><Play size={13}/> Start operation</button>}
     {canWrite && op.status === "ready" && order.status === "in_progress" && <button className="registry-refresh" disabled={busy} onClick={() => void startOperation(order, op)}><Play size={13}/> Start operation</button>}
     {canWrite && op.status === "in_progress" && <div className="operation-output"><label>Good<input type="number" min="0" max={order.plannedQuantity} value={outputs[op._id]?.good ?? String(order.plannedQuantity)} onChange={e => setOutputs(v => ({ ...v, [op._id]: { good: e.target.value, scrap: v[op._id]?.scrap ?? "0" } }))}/></label><label>Scrap<input type="number" min="0" max={order.plannedQuantity} value={outputs[op._id]?.scrap ?? "0"} onChange={e => setOutputs(v => ({ ...v, [op._id]: { good: v[op._id]?.good ?? String(order.plannedQuantity), scrap: e.target.value } }))}/></label><button className="primary" disabled={busy} onClick={() => void completeOperation(order, op)}>Record output & complete</button></div>}
    </div>)}</div>
    {canWrite && order.status === "draft" && <button className="registry-refresh" disabled={busy} onClick={() => void changeStatus(order, "released")}>Release order <ArrowRight size={13}/></button>}
    {order.status === "completed" && <small className="production-complete">Execution complete · final output recorded</small>}
   </article>)}{visible.length === 0 && <p className="registry-empty">No production orders match this search.</p>}</div>
  </section>
  {error && <div className="form-error" role="alert">{error}</div>}{notice && <div className="form-success" role="status">{notice}</div>}
  <p className="registry-footnote">Order and operation events retain actor and timestamp. Good and scrap quantities are user-reported records, not machine telemetry. Operator scheduling, shift rosters and external MES/ERP integrations are not connected.</p>
 </section>;
}
