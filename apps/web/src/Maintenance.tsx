import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, CalendarClock, ClipboardCheck, RefreshCw, Wrench } from "lucide-react";

type Plant = { _id: string; code: string; name: string };
type Asset = { _id: string; plantId: string | Plant; assetCode: string; name: string; status: string; criticality: string };
type Technician = { id: string; firstName: string; lastName: string; email: string; role: string };
type WorkOrder = { _id: string; workOrderNumber: string; title: string; description?: string; type: string; priority: string; status: string; plantId: Plant | string; assetId: Asset | string; assignedTechnicianId?: Technician | string; scheduledWorkStartAt?: string; scheduledWorkEndAt?: string; estimatedEffortMinutes?: number; requiredSkills?: string[]; dueAt?: string; plannedDowntimeStartAt?: string; plannedDowntimeEndAt?: string; totalDowntimeMinutes: number; downtimeIntervals: { startedAt: string; endedAt?: string; durationMinutes?: number; reason?: string }[]; completionNotes?: string };
type ApiBody<T> = { success: boolean; data?: T; error?: { message?: string } };
const API = (import.meta.env.VITE_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
 const response = await fetch(API + path, { ...options, credentials: "include", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...options.headers } });
 const body = await response.json().catch(() => ({})) as ApiBody<T>;
 if (!response.ok || body.data === undefined) throw new Error(body.error?.message ?? "The request could not be completed.");
 return body.data;
}
const managers = ["owner", "admin", "plant_manager", "maintenance_manager"];
const workers = [...managers, "maintenance_technician"];
const human = (value: string) => value.replaceAll("_", " ");
const idOf = (value: string | { _id: string } | { id: string } | undefined) => typeof value === "string" ? value : value && "_id" in value ? value._id : value?.id ?? "";
export function Maintenance({ token, profile }: { token: string; profile: { role: string } }) {
 const [plants, setPlants] = useState<Plant[]>([]), [assets, setAssets] = useState<Asset[]>([]), [technicians, setTechnicians] = useState<Technician[]>([]), [orders, setOrders] = useState<WorkOrder[]>([]);
 const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState(""), [search, setSearch] = useState("");
 const [form, setForm] = useState({ plantId: "", assetId: "", workOrderNumber: "", title: "", description: "", type: "corrective", priority: "normal", assignedTechnicianId: "", dueAt: "", plannedDowntimeStartAt: "", plannedDowntimeEndAt: "", scheduledWorkStartAt: "", scheduledWorkEndAt: "", estimatedEffortMinutes: "120", requiredSkills: "mechanical_repair" });
 const [completionNotes, setCompletionNotes] = useState<Record<string, string>>({});
 const canManage = managers.includes(profile.role), canWork = workers.includes(profile.role);
 async function load() {
  try {
   const [p, a, o] = await Promise.all([
    request<{ plants: Plant[] }>("/plants", token),
    request<{ assets: Asset[] }>("/assets?limit=100", token),
    request<{ workOrders: WorkOrder[] }>("/maintenance-work-orders?limit=50&sort=createdAt&order=desc", token)
   ]);
   setPlants(p.plants); setAssets(a.assets); setOrders(o.workOrders);
   setForm(v => ({ ...v, plantId: v.plantId || p.plants[0]?._id || "", assetId: v.assetId || a.assets[0]?._id || "" }));
   if (canManage) { const t = await request<{ technicians: Technician[] }>("/maintenance-work-orders/technicians", token); setTechnicians(t.technicians); }
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to load maintenance workspace."); }
 }
 useEffect(() => { void load(); }, [token, profile.role]);
 const plantAssets = useMemo(() => assets.filter(a => idOf(a.plantId) === form.plantId), [assets, form.plantId]);
 const visible = orders.filter(o => (o.workOrderNumber + " " + o.title + " " + human(o.status)).toLowerCase().includes(search.toLowerCase()));
 const open = orders.filter(o => !["completed", "cancelled"].includes(o.status)).length;
 const activeDowntime = orders.filter(o => o.downtimeIntervals?.some(d => !d.endedAt)).length;
 async function mutate(path: string, method: string, body: unknown, success: string) {
  setBusy(true); setError(""); setNotice("");
  try { await request(path, token, { method, body: JSON.stringify(body) }); setNotice(success); await load(); }
  catch (e) { setError(e instanceof Error ? e.message : "The maintenance action failed."); }
  finally { setBusy(false); }
 }
 async function create(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  await mutate("/maintenance-work-orders", "POST", { plantId: form.plantId, assetId: form.assetId, workOrderNumber: form.workOrderNumber, title: form.title, description: form.description, type: form.type, priority: form.priority, ...(form.assignedTechnicianId ? { assignedTechnicianId: form.assignedTechnicianId } : {}), ...(form.dueAt ? { dueAt: new Date(form.dueAt).toISOString() } : {}), ...(form.scheduledWorkStartAt && form.scheduledWorkEndAt ? { scheduledWorkStartAt: new Date(form.scheduledWorkStartAt).toISOString(), scheduledWorkEndAt: new Date(form.scheduledWorkEndAt).toISOString(), estimatedEffortMinutes: Number(form.estimatedEffortMinutes), requiredSkills: form.requiredSkills.split(",").map(value => value.trim()).filter(Boolean) } : {}), ...(form.plannedDowntimeStartAt && form.plannedDowntimeEndAt ? { plannedDowntimeStartAt: new Date(form.plannedDowntimeStartAt).toISOString(), plannedDowntimeEndAt: new Date(form.plannedDowntimeEndAt).toISOString() } : {}) }, "Maintenance work order created.");
  setForm(v => ({ ...v, workOrderNumber: "", title: "", description: "", scheduledWorkStartAt: "", scheduledWorkEndAt: "", plannedDowntimeStartAt: "", plannedDowntimeEndAt: "" }));
 }
 const assignedName = (value?: Technician | string) => typeof value === "object" && value ? value.firstName + " " + value.lastName : "Assigned technician";
 return <section className="maintenance-wrap">
  <div className="registry-heading"><div><span className="eyebrow">ASSET CARE / CMMS</span><h2>Maintenance operations</h2><p>Coordinate corrective and preventive work, technician ownership and verified downtime history.</p></div><button className="registry-refresh" onClick={() => void load()} disabled={busy}><RefreshCw size={14}/> Refresh</button></div>
  <div className="registry-stats"><article><ClipboardCheck size={17}/><strong>{orders.length}</strong><span>Work orders</span></article><article><Wrench size={17}/><strong>{open}</strong><span>Open work</span></article><article><AlertTriangle size={17}/><strong>{activeDowntime}</strong><span>Assets down</span></article></div>
  {canManage && <form className="panel registry-form maintenance-form" onSubmit={create}>
   <div className="panel-heading"><div><span className="eyebrow">NEW MAINTENANCE REQUEST</span><h3>Create work order</h3></div><Wrench size={17}/></div>
   <div className="registry-pair"><label>Plant<select required value={form.plantId} onChange={e => setForm(v => ({ ...v, plantId: e.target.value, assetId: "" }))}><option value="">Select plant</option>{plants.map(p => <option key={p._id} value={p._id}>{p.code} · {p.name}</option>)}</select></label><label>Asset<select required value={form.assetId} onChange={e => setForm(v => ({ ...v, assetId: e.target.value }))}><option value="">Select asset</option>{plantAssets.map(a => <option key={a._id} value={a._id}>{a.assetCode} · {a.name} ({human(a.status)})</option>)}</select></label></div>
   <div className="registry-pair"><label>Work order number<input required minLength={2} maxLength={40} value={form.workOrderNumber} onChange={e => setForm(v => ({ ...v, workOrderNumber: e.target.value }))} placeholder="WO-2026-001"/></label><label>Title<input required minLength={3} maxLength={140} value={form.title} onChange={e => setForm(v => ({ ...v, title: e.target.value }))} placeholder="Replace spindle bearing"/></label></div>
   <label>Description<textarea rows={2} maxLength={2000} value={form.description} onChange={e => setForm(v => ({ ...v, description: e.target.value }))} placeholder="Symptoms, inspection findings or planned maintenance scope"/></label>
   <div className="registry-pair"><label>Work type<select value={form.type} onChange={e => setForm(v => ({ ...v, type: e.target.value }))}><option value="preventive">Preventive</option><option value="corrective">Corrective</option><option value="inspection">Inspection</option><option value="emergency">Emergency</option></select></label><label>Priority<select value={form.priority} onChange={e => setForm(v => ({ ...v, priority: e.target.value }))}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label></div>
   <div className="registry-pair"><label>Assign technician <span className="muted">(optional)</span><select value={form.assignedTechnicianId} onChange={e => setForm(v => ({ ...v, assignedTechnicianId: e.target.value }))}><option value="">Unassigned</option>{technicians.map(t => <option key={t.id} value={t.id}>{t.firstName} {t.lastName} · {t.email}</option>)}</select></label><label>Due date <span className="muted">(optional)</span><input type="datetime-local" value={form.dueAt} onChange={e => setForm(v => ({ ...v, dueAt: e.target.value }))}/></label></div>
   <div className="registry-pair"><label>Scheduled work starts <span className="muted">(required for assignment)</span><input type="datetime-local" value={form.scheduledWorkStartAt} onChange={e => setForm(v => ({ ...v, scheduledWorkStartAt: e.target.value }))}/></label><label>Scheduled work ends <span className="muted">(required for assignment)</span><input type="datetime-local" min={form.scheduledWorkStartAt || undefined} value={form.scheduledWorkEndAt} onChange={e => setForm(v => ({ ...v, scheduledWorkEndAt: e.target.value }))}/></label></div>
   <div className="registry-pair"><label>Estimated effort (minutes)<input type="number" min="15" max="10080" step="15" value={form.estimatedEffortMinutes} onChange={e => setForm(v => ({ ...v, estimatedEffortMinutes: e.target.value }))}/></label><label>Required skills <span className="muted">(comma-separated)</span><input value={form.requiredSkills} onChange={e => setForm(v => ({ ...v, requiredSkills: e.target.value }))} placeholder="mechanical_repair, inspection"/></label></div>
   <div className="registry-pair"><label>Planned downtime starts <span className="muted">(optional)</span><input type="datetime-local" value={form.plannedDowntimeStartAt} onChange={e => setForm(v => ({ ...v, plannedDowntimeStartAt: e.target.value }))}/></label><label>Planned downtime ends <span className="muted">(optional)</span><input type="datetime-local" min={form.plannedDowntimeStartAt || undefined} value={form.plannedDowntimeEndAt} onChange={e => setForm(v => ({ ...v, plannedDowntimeEndAt: e.target.value }))}/></label></div>
   <small className="muted">Technician assignment requires a scheduled work window, estimated effort, an active workforce profile, matching plant scope and required skills. Planned downtime is a separate asset reservation.</small>
   <button className="primary" disabled={busy || !form.plantId || !form.assetId}>Create work order</button>
  </form>}
  <section className="panel registry-table-panel"><div className="panel-heading"><div><span className="eyebrow">MAINTENANCE QUEUE</span><h3>Work order register</h3></div><label className="registry-search"><Wrench size={14}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search work orders"/></label></div>
   <div className="maintenance-orders">{visible.map(order => {
    const asset = typeof order.assetId === "object" ? order.assetId : undefined;
    const technician = typeof order.assignedTechnicianId === "object" ? order.assignedTechnicianId : undefined;
    const downtimeOpen = order.downtimeIntervals?.some(d => !d.endedAt) ?? false;
    return <article className="maintenance-order" key={order._id}>
     <div className="maintenance-order-head"><div><strong>{order.workOrderNumber}</strong><small>{order.title} · {asset?.assetCode ?? "Asset"}</small></div><span className={"production-status " + order.status}>{human(order.status)}</span></div>
     <div className="maintenance-meta"><span>{human(order.type)} · {human(order.priority)} priority</span><span>{technician ? assignedName(technician) : "Unassigned"}</span><span><CalendarClock size={12}/> {order.dueAt ? new Date(order.dueAt).toLocaleDateString() : "No due date"}</span></div>
     {order.scheduledWorkStartAt && order.scheduledWorkEndAt && <div className="maintenance-downtime"><span>Technician work window <b>{order.estimatedEffortMinutes ?? 0} effort min</b></span><small>{new Date(order.scheduledWorkStartAt).toLocaleString()} – {new Date(order.scheduledWorkEndAt).toLocaleString()} · Skills: {(order.requiredSkills ?? []).join(", ") || "None specified"}</small></div>}
     {order.plannedDowntimeStartAt && order.plannedDowntimeEndAt && <div className="maintenance-downtime"><span>Reserved maintenance window</span><small>{new Date(order.plannedDowntimeStartAt).toLocaleString()} – {new Date(order.plannedDowntimeEndAt).toLocaleString()}</small></div>}
     <div className="maintenance-downtime"><span>Total downtime <b>{order.totalDowntimeMinutes ?? 0} min</b></span>{order.downtimeIntervals?.map((d,i)=><small key={i}>{new Date(d.startedAt).toLocaleString()} – {d.endedAt ? new Date(d.endedAt).toLocaleString() : "Ongoing"}{d.durationMinutes !== undefined ? " · "+d.durationMinutes+" min" : ""}</small>)}</div>
     {canManage && ["requested","assigned"].includes(order.status) && <div className="maintenance-actions"><select aria-label="Assign technician" value={idOf(order.assignedTechnicianId)} onChange={e => { if(e.target.value) void mutate("/maintenance-work-orders/"+order._id+"/assign","PATCH",{assignedTechnicianId:e.target.value},"Technician assigned."); }}><option value="">Assign technician…</option>{technicians.map(t=><option key={t.id} value={t.id}>{t.firstName} {t.lastName}</option>)}</select></div>}
     {canWork && order.status === "assigned" && <button className="registry-refresh" disabled={busy} onClick={() => void mutate("/maintenance-work-orders/"+order._id+"/status","PATCH",{status:"in_progress"},"Maintenance work started.")}>Start work</button>}
     {canWork && order.status === "in_progress" && <div className="maintenance-actions">
      {!downtimeOpen ? <button className="registry-refresh" disabled={busy} onClick={() => void mutate("/maintenance-work-orders/"+order._id+"/downtime/start","POST",{reason:"Maintenance downtime"},"Downtime interval started; asset marked in maintenance.")}>Start downtime</button> : <button className="registry-refresh" disabled={busy} onClick={() => void mutate("/maintenance-work-orders/"+order._id+"/downtime/end","POST",{},"Downtime ended and duration recorded.")}>End downtime</button>}
      <button className="registry-refresh" disabled={busy || downtimeOpen} onClick={() => void mutate("/maintenance-work-orders/"+order._id+"/status","PATCH",{status:"on_hold"},"Work order put on hold.")}>Put on hold</button>
      <input aria-label="Completion notes" placeholder="Completion notes" value={completionNotes[order._id] ?? ""} onChange={e => setCompletionNotes(v => ({...v,[order._id]:e.target.value}))}/>
      <button className="primary" disabled={busy || downtimeOpen} onClick={() => void mutate("/maintenance-work-orders/"+order._id+"/status","PATCH",{status:"completed",completionNotes:completionNotes[order._id] ?? ""},"Work order completed.")}>Complete work</button>
     </div>}
     {canWork && order.status === "on_hold" && <button className="registry-refresh" disabled={busy} onClick={() => void mutate("/maintenance-work-orders/"+order._id+"/status","PATCH",{status:"in_progress"},"Work resumed.")}>Resume work</button>}
     {order.status === "completed" && <small className="maintenance-complete">Completed · {order.completionNotes || "No completion notes"}</small>}
    </article>;
   })}{visible.length===0&&<p className="registry-empty">No maintenance work orders match this search.</p>}</div>
  </section>
  {error&&<div className="form-error" role="alert">{error}</div>}{notice&&<div className="form-success" role="status">{notice}</div>}
  <p className="registry-footnote">Downtime is explicitly recorded and calculated from start/end timestamps. Work-order, asset-status and event writes are not yet transactionally coupled; this workflow requires database-backed concurrency and failure-recovery tests before production deployment.</p>
 </section>;
}
