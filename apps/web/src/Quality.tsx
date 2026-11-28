import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ClipboardCheck, FilePlus2, RefreshCw, ShieldAlert } from "lucide-react";

type Plant = { _id: string; code: string; name: string };
type Check = { code: string; name: string; method: string; unit?: string; minimum?: number; maximum?: number; required: boolean };
type Plan = { _id: string; plantId: string; planCode: string; name: string; appliesTo: string; checks: Check[]; status: string; version: number };
type Inspection = { _id: string; inspectionNumber: string; status: string; overallOutcome?: string; sampleSize: number; planId: { name: string; planCode: string } | string; createdAt: string };
type NC = { _id: string; ncNumber: string; checkCode: string; description: string; severity: string; status: string; disposition?: string; quantityAffected: number };
type Action = { _id: string; actionNumber: string; title: string; status: string; dueAt?: string; assignedTo?: { firstName: string; lastName: string } };
type ApiBody<T> = { success: boolean; data?: T; error?: { message?: string } };
const API = (import.meta.env.VITE_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
 const response = await fetch(API + path, { ...options, credentials: "include", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...options.headers } });
 const body = await response.json().catch(() => ({})) as ApiBody<T>;
 if (!response.ok || body.data === undefined) throw new Error(body.error?.message ?? "The request could not be completed.");
 return body.data;
}
const managers = ["owner", "admin", "plant_manager", "quality_manager"];
const inspectors = [...managers, "quality_inspector"];
const human = (value: string) => value.replaceAll("_", " ");
type Profile = { role: string; user: { id: string } };
export function Quality({ token, profile }: { token: string; profile: Profile }) {
 const [plants, setPlants] = useState<Plant[]>([]), [plans, setPlans] = useState<Plan[]>([]);
 const [inspections, setInspections] = useState<Inspection[]>([]), [ncs, setNcs] = useState<NC[]>([]), [actions, setActions] = useState<Action[]>([]);
 const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
 const [planForm, setPlanForm] = useState({ plantId: "", planCode: "", name: "", appliesTo: "production_order", checkCode: "VISUAL", checkName: "Visual finish", method: "Visual inspection", minimum: "", maximum: "" });
 const [inspectionForm, setInspectionForm] = useState({ planId: "", inspectionNumber: "", subjectId: "", lotCode: "", sampleSize: "1" });
 const [outcomes, setOutcomes] = useState<Record<string, { outcome: string; observedValue: string; note: string }>>({});
 const [actionDrafts, setActionDrafts] = useState<Record<string, { actionNumber: string; title: string; actionPlan: string }>>({});
 const canManage = managers.includes(profile.role), canInspect = inspectors.includes(profile.role);
 const selectedPlan = plans.find(plan => plan._id === inspectionForm.planId);
 async function load() {
  try {
   const [p, pl, ins, nc, ca] = await Promise.all([
    request<{ plants: Plant[] }>("/plants", token),
    request<{ plans: Plan[] }>("/quality/plans?limit=100", token),
    request<{ inspections: Inspection[] }>("/quality/inspections?limit=50", token),
    request<{ nonConformances: NC[] }>("/quality/non-conformances?limit=50", token),
    request<{ correctiveActions: Action[] }>("/quality/corrective-actions?limit=50", token)
   ]);
   setPlants(p.plants); setPlans(pl.plans); setInspections(ins.inspections); setNcs(nc.nonConformances); setActions(ca.correctiveActions);
   setPlanForm(v => ({ ...v, plantId: v.plantId || p.plants[0]?._id || "" }));
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to load quality records."); }
 }
 useEffect(() => { void load(); }, [token]);
 async function submitPlan(event: FormEvent<HTMLFormElement>) {
  event.preventDefault(); setBusy(true); setError(""); setNotice("");
  try {
   await request("/quality/plans", token, { method: "POST", body: JSON.stringify({
    plantId: planForm.plantId, planCode: planForm.planCode, name: planForm.name, appliesTo: planForm.appliesTo,
    checks: [{ code: planForm.checkCode, name: planForm.checkName, method: planForm.method, required: true,
     ...(planForm.minimum !== "" ? { minimum: Number(planForm.minimum) } : {}),
     ...(planForm.maximum !== "" ? { maximum: Number(planForm.maximum) } : {}) }]
   }) });
   setNotice("Inspection plan created."); setPlanForm(v => ({ ...v, planCode: "", name: "" })); await load();
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to create plan."); } finally { setBusy(false); }
 }
 async function submitInspection(event: FormEvent<HTMLFormElement>) {
  event.preventDefault(); if (!selectedPlan) return; setBusy(true); setError(""); setNotice("");
  try {
   const subject = selectedPlan.appliesTo === "production_order" ? { productionOrderId: inspectionForm.subjectId } : selectedPlan.appliesTo === "asset" ? { assetId: inspectionForm.subjectId } : { lotCode: inspectionForm.lotCode };
   const results = selectedPlan.checks.map(check => {
    const result = outcomes[check.code] ?? { outcome: "pass", observedValue: "", note: "" };
    return { checkCode: check.code, outcome: result.outcome, ...(result.observedValue !== "" ? { observedValue: Number(result.observedValue) } : {}), ...(result.note ? { note: result.note } : {}) };
   });
   await request("/quality/inspections", token, { method: "POST", body: JSON.stringify({ planId: selectedPlan._id, inspectionNumber: inspectionForm.inspectionNumber, sampleSize: Number(inspectionForm.sampleSize), ...subject, results }) });
   setNotice("Draft inspection recorded. Complete it to calculate the outcome and raise non-conformances."); setInspectionForm(v => ({ ...v, inspectionNumber: "" })); await load();
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to record inspection."); } finally { setBusy(false); }
 }
 async function completeInspection(id: string) {
  setBusy(true); setError(""); setNotice("");
  try { const result = await request<{ nonConformances: NC[] }>("/quality/inspections/" + id + "/complete", token, { method: "PATCH", body: "{}" }); setNotice("Inspection completed. " + result.nonConformances.length + " non-conformance record(s) raised."); await load(); }
  catch (e) { setError(e instanceof Error ? e.message : "Unable to complete inspection."); } finally { setBusy(false); }
 }
 async function disposition(nc: NC, value: string) {
  setBusy(true); setError(""); setNotice("");
  try { await request("/quality/non-conformances/" + nc._id + "/disposition", token, { method: "PATCH", body: JSON.stringify({ disposition: value, dispositionNotes: "Disposition recorded by quality management." }) }); setNotice("Product disposition recorded."); await load(); }
  catch (e) { setError(e instanceof Error ? e.message : "Unable to record disposition."); } finally { setBusy(false); }
 }
 async function createAction(nc: NC) {
  const draft = actionDrafts[nc._id]; if (!draft?.actionNumber || !draft.title || !draft.actionPlan) return;
  setBusy(true); setError(""); setNotice("");
  try { await request("/quality/corrective-actions", token, { method: "POST", body: JSON.stringify({ ...draft, nonConformanceId: nc._id, assignedTo: profile.user.id }) }); setNotice("Corrective action assigned to your account."); await load(); }
  catch (e) { setError(e instanceof Error ? e.message : "Unable to create corrective action."); } finally { setBusy(false); }
 }
 async function changeAction(action: Action, status: string) {
  setBusy(true); setError(""); setNotice("");
  try { await request("/quality/corrective-actions/" + action._id + "/status", token, { method: "PATCH", body: JSON.stringify({ status, ...(status === "verification" ? { verificationNotes: "Implementation evidence reviewed by quality management." } : {}) }) }); setNotice("Corrective action status updated."); await load(); }
  catch (e) { setError(e instanceof Error ? e.message : "Unable to update corrective action."); } finally { setBusy(false); }
 }
 const openNcs = useMemo(() => ncs.filter(nc => nc.status !== "closed"), [ncs]);
 return <section className="quality-wrap">
  <div className="registry-heading"><div><span className="eyebrow">QUALITY / ASSURANCE</span><h2>Quality management</h2><p>Control inspection plans, capture results, contain non-conformance and drive corrective action.</p></div><button className="registry-refresh" onClick={() => void load()} disabled={busy}><RefreshCw size={14}/> Refresh</button></div>
  <div className="registry-stats"><article><ClipboardCheck size={17}/><strong>{plans.length}</strong><span>Active plans</span></article><article><ShieldAlert size={17}/><strong>{openNcs.length}</strong><span>Open non-conformances</span></article><article><FilePlus2 size={17}/><strong>{inspections.filter(i => i.status === "completed").length}</strong><span>Completed inspections</span></article></div>
  {canManage && <form className="panel registry-form quality-form" onSubmit={submitPlan}><div className="panel-heading"><div><span className="eyebrow">CONTROL PLAN</span><h3>Create inspection plan</h3></div><FilePlus2 size={17}/></div>
   <div className="registry-pair"><label>Plant<select required value={planForm.plantId} onChange={e => setPlanForm(v => ({ ...v, plantId: e.target.value }))}><option value="">Select plant</option>{plants.map(p => <option value={p._id} key={p._id}>{p.code} · {p.name}</option>)}</select></label><label>Applies to<select value={planForm.appliesTo} onChange={e => setPlanForm(v => ({ ...v, appliesTo: e.target.value }))}><option value="production_order">Production order</option><option value="asset">Asset</option><option value="incoming_material">Incoming material</option></select></label></div>
   <div className="registry-pair"><label>Plan code<input required value={planForm.planCode} onChange={e => setPlanForm(v => ({ ...v, planCode: e.target.value }))} placeholder="FINAL-QA-01"/></label><label>Plan name<input required value={planForm.name} onChange={e => setPlanForm(v => ({ ...v, name: e.target.value }))} placeholder="Final assembly inspection"/></label></div>
   <div className="registry-pair"><label>Check code<input required value={planForm.checkCode} onChange={e => setPlanForm(v => ({ ...v, checkCode: e.target.value }))}/></label><label>Check name<input required value={planForm.checkName} onChange={e => setPlanForm(v => ({ ...v, checkName: e.target.value }))}/></label></div>
   <label>Inspection method<input required value={planForm.method} onChange={e => setPlanForm(v => ({ ...v, method: e.target.value }))}/></label>
   <div className="registry-pair"><label>Minimum value <span className="muted">(optional)</span><input type="number" value={planForm.minimum} onChange={e => setPlanForm(v => ({ ...v, minimum: e.target.value }))}/></label><label>Maximum value <span className="muted">(optional)</span><input type="number" value={planForm.maximum} onChange={e => setPlanForm(v => ({ ...v, maximum: e.target.value }))}/></label></div>
   <button className="primary" disabled={busy || !planForm.plantId}>Create plan</button>
  </form>}
  {canInspect && <form className="panel registry-form quality-form" onSubmit={submitInspection}><div className="panel-heading"><div><span className="eyebrow">INSPECTION RECORD</span><h3>Record quality inspection</h3></div><ClipboardCheck size={17}/></div>
   <div className="registry-pair"><label>Quality plan<select required value={inspectionForm.planId} onChange={e => { setInspectionForm(v => ({ ...v, planId: e.target.value, subjectId: "" })); setOutcomes({}); }}><option value="">Select plan</option>{plans.filter(p => p.status === "active").map(p => <option value={p._id} key={p._id}>{p.planCode} · {p.name}</option>)}</select></label><label>Inspection number<input required value={inspectionForm.inspectionNumber} onChange={e => setInspectionForm(v => ({ ...v, inspectionNumber: e.target.value }))} placeholder="INSP-2026-001"/></label></div>
   {selectedPlan && selectedPlan.appliesTo !== "incoming_material" && <label>{selectedPlan.appliesTo === "asset" ? "Asset ID" : "Production order ID"}<input required value={inspectionForm.subjectId} onChange={e => setInspectionForm(v => ({ ...v, subjectId: e.target.value }))} placeholder="Paste record ID"/></label>}
   {selectedPlan?.appliesTo === "incoming_material" && <label>Material lot code<input required value={inspectionForm.lotCode} onChange={e => setInspectionForm(v => ({ ...v, lotCode: e.target.value }))}/></label>}
   <label>Sample size<input type="number" min="1" max="1000000" required value={inspectionForm.sampleSize} onChange={e => setInspectionForm(v => ({ ...v, sampleSize: e.target.value }))}/></label>
   {selectedPlan?.checks.map(check => <div className="quality-check" key={check.code}><strong>{check.code} · {check.name}</strong><small>{check.method}{check.minimum !== undefined || check.maximum !== undefined ? " · limits " + (check.minimum ?? "—") + " to " + (check.maximum ?? "—") : ""}</small><div className="registry-pair"><label>Outcome<select value={outcomes[check.code]?.outcome ?? "pass"} onChange={e => setOutcomes(v => ({ ...v, [check.code]: { outcome: e.target.value, observedValue: v[check.code]?.observedValue ?? "", note: v[check.code]?.note ?? "" } }))}><option value="pass">Pass</option><option value="fail">Fail</option><option value="not_applicable">Not applicable</option></select></label><label>Observed value<input type="number" value={outcomes[check.code]?.observedValue ?? ""} onChange={e => setOutcomes(v => ({ ...v, [check.code]: { outcome: v[check.code]?.outcome ?? "pass", observedValue: e.target.value, note: v[check.code]?.note ?? "" } }))}/></label></div></div>)}
   <button className="primary" disabled={busy || !selectedPlan}>Save draft inspection</button>
  </form>}
  <section className="panel registry-table-panel"><div className="panel-heading"><div><span className="eyebrow">INSPECTION REGISTER</span><h3>Recent inspections</h3></div></div><div className="quality-records">{inspections.map(i => <article key={i._id}><div><strong>{i.inspectionNumber}</strong><small>{typeof i.planId === "object" ? i.planId.name : "Quality plan"} · sample {i.sampleSize}</small></div><span className={"production-status " + (i.overallOutcome ?? i.status)}>{human(i.overallOutcome ?? i.status)}</span>{i.status === "draft" && canInspect && <button className="secondary" disabled={busy} onClick={() => void completeInspection(i._id)}>Complete & evaluate</button>}</article>)}{!inspections.length && <p className="registry-empty">No inspections recorded yet.</p>}</div></section>
  <section className="panel registry-table-panel"><div className="panel-heading"><div><span className="eyebrow">NON-CONFORMANCE REGISTER</span><h3>Containment & disposition</h3></div></div><div className="quality-records">{ncs.map(nc => <article className="quality-nc" key={nc._id}><div><strong>{nc.ncNumber} · {nc.checkCode}</strong><small>{nc.description} · {nc.quantityAffected} affected</small></div><span className={"production-status " + nc.status}>{human(nc.status)}</span>{canManage && nc.status === "open" && <select aria-label="Product disposition" defaultValue="" onChange={e => { if(e.target.value) void disposition(nc, e.target.value); }}><option value="">Set disposition</option><option value="rework">Rework</option><option value="reject">Reject</option><option value="use_as_is">Use as is</option><option value="return_to_supplier">Return to supplier</option></select>}{canManage && nc.status === "dispositioned" && <button className="secondary" disabled={busy} onClick={() => void request("/quality/non-conformances/" + nc._id + "/close", token, { method: "PATCH", body: "{}" }).then(load).catch(e => setError(e instanceof Error ? e.message : "Unable to close record."))}>Close record</button>}{canManage && nc.status !== "closed" && <div className="quality-action-create"><input placeholder="CAPA number" value={actionDrafts[nc._id]?.actionNumber ?? ""} onChange={e => setActionDrafts(v => ({ ...v, [nc._id]: { actionNumber: e.target.value, title: v[nc._id]?.title ?? "", actionPlan: v[nc._id]?.actionPlan ?? "" } }))}/><input placeholder="Corrective action title" value={actionDrafts[nc._id]?.title ?? ""} onChange={e => setActionDrafts(v => ({ ...v, [nc._id]: { actionNumber: v[nc._id]?.actionNumber ?? "", title: e.target.value, actionPlan: v[nc._id]?.actionPlan ?? "" } }))}/><input placeholder="Action plan" value={actionDrafts[nc._id]?.actionPlan ?? ""} onChange={e => setActionDrafts(v => ({ ...v, [nc._id]: { actionNumber: v[nc._id]?.actionNumber ?? "", title: v[nc._id]?.title ?? "", actionPlan: e.target.value } }))}/><button className="secondary" disabled={busy} onClick={() => void createAction(nc)}>Create CAPA</button></div>}</article>)}{!ncs.length && <p className="registry-empty">No non-conformances have been raised.</p>}</div></section>
  <section className="panel registry-table-panel"><div className="panel-heading"><div><span className="eyebrow">CORRECTIVE ACTIONS</span><h3>CAPA work queue</h3></div></div><div className="quality-records">{actions.map(action => <article key={action._id}><div><strong>{action.actionNumber} · {action.title}</strong><small>{action.assignedTo ? action.assignedTo.firstName + " " + action.assignedTo.lastName : "Assigned member"}{action.dueAt ? " · Due " + new Date(action.dueAt).toLocaleDateString() : ""}</small></div><span className={"production-status " + action.status}>{human(action.status)}</span>{canManage && action.status === "open" && <button className="secondary" disabled={busy} onClick={() => void changeAction(action, "in_progress")}>Start</button>}{canManage && action.status === "in_progress" && <button className="secondary" disabled={busy} onClick={() => void changeAction(action, "verification")}>Submit verification</button>}{canManage && action.status === "verification" && <button className="secondary" disabled={busy} onClick={() => void changeAction(action, "completed")}>Approve completion</button>}</article>)}{!actions.length && <p className="registry-empty">No corrective actions yet.</p>}</div></section>
  {error && <div className="form-error" role="alert">{error}</div>}{notice && <div className="form-success" role="status">{notice}</div>}
  <p className="registry-footnote">Inspection outcomes are evaluated against versioned plan limits. Failed checks create tenant-scoped non-conformance records; dispositions and corrective-action transitions require quality-management permissions. Evidence fields store references only; uploads and external lab integrations are not enabled.</p>
 </section>;
}
