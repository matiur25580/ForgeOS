import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Activity, RefreshCw, Users } from "lucide-react";

type Plant = { _id: string; code: string; name: string };
type Technician = { id: string; firstName: string; lastName: string; email: string; role: string };
type WorkforceProfile = { plantIds: string[]; skills: string[]; weeklyCapacityMinutes: number; status: "active" | "inactive" };
type WorkforceMember = Technician & { profile: WorkforceProfile };
type Capacity = { scheduledMinutes: number; availableCapacityMinutes: number; remainingCapacityMinutes: number; utilizationPercent: number; overCapacity: boolean; overlaps: { first: string; second: string }[] };
type ApiBody<T> = { success: boolean; data?: T; error?: { message?: string } };
const API = (import.meta.env.VITE_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
 const response = await fetch(API + path, { ...options, credentials: "include", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...options.headers } });
 const body = await response.json().catch(() => ({})) as ApiBody<T>;
 if (!response.ok || body.data === undefined) throw new Error(body.error?.message ?? "The request could not be completed.");
 return body.data;
}
export function Workforce({ token, profile }: { token: string; profile: { role: string } }) {
 const canManage = ["owner", "admin", "plant_manager", "maintenance_manager"].includes(profile.role);
 const [plants, setPlants] = useState<Plant[]>([]), [technicians, setTechnicians] = useState<Technician[]>([]), [members, setMembers] = useState<WorkforceMember[]>([]);
 const [capacity, setCapacity] = useState<Record<string, Capacity>>({});
 const [selectedUserId, setSelectedUserId] = useState("");
 const [plantIds, setPlantIds] = useState<string[]>([]);
 const [skills, setSkills] = useState("mechanical_repair, inspection");
 const [weeklyCapacityMinutes, setWeeklyCapacityMinutes] = useState("2400");
 const [status, setStatus] = useState<"active" | "inactive">("active");
 const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
 const profileByUser = useMemo(() => new Map(members.map(member => [member.id, member.profile])), [members]);
 async function load() {
  try {
   const [p, t, w] = await Promise.all([
    request<{ plants: Plant[] }>("/plants", token),
    request<{ technicians: Technician[] }>("/maintenance-work-orders/technicians", token),
    request<{ workforce: WorkforceMember[] }>("/workforce", token)
   ]);
   setPlants(p.plants); setTechnicians(t.technicians); setMembers(w.workforce);
   const now = new Date(), to = new Date(now.getTime() + 7 * 86400000);
   const fromValue = now.toISOString(), toValue = to.toISOString();
   const capacities = await Promise.all(w.workforce.filter(member => member.profile.status === "active").map(async member => {
    try { const value = await request<Capacity>(`/workforce/${member.id}/capacity?from=${encodeURIComponent(fromValue)}&to=${encodeURIComponent(toValue)}`, token); return [member.id, value] as const; }
    catch { return [member.id, undefined] as const; }
   }));
   setCapacity(Object.fromEntries(capacities.filter((entry): entry is readonly [string, Capacity] => entry[1] !== undefined)));
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to load workforce."); }
 }
 useEffect(() => { if (canManage) void load(); }, [token, profile.role]);
 function edit(member: Technician) {
  const current = profileByUser.get(member.id);
  setSelectedUserId(member.id);
  setPlantIds(current?.plantIds ?? []);
  setSkills(current?.skills.join(", ") ?? "");
  setWeeklyCapacityMinutes(String(current?.weeklyCapacityMinutes ?? 2400));
  setStatus(current?.status ?? "active");
 }
 function togglePlant(id: string) { setPlantIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]); }
 async function save(event: FormEvent<HTMLFormElement>) {
  event.preventDefault(); setBusy(true); setError(""); setNotice("");
  try {
   await request(`/workforce/${selectedUserId}`, token, { method: "PUT", body: JSON.stringify({
    plantIds, skills: skills.split(",").map(value => value.trim()).filter(Boolean),
    weeklyCapacityMinutes: Number(weeklyCapacityMinutes), status
   }) });
   setNotice("Workforce profile saved and audit recorded."); await load();
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to save workforce profile."); }
  finally { setBusy(false); }
 }
 if (!canManage) return null;
 return <section className="workforce-wrap">
  <div className="registry-heading"><div><span className="eyebrow">PEOPLE / COMPETENCY / CAPACITY</span><h2>Maintenance workforce</h2><p>Maintain technician skills, plant eligibility and weekly workload limits before assigning maintenance work.</p></div><button className="registry-refresh" onClick={() => void load()} disabled={busy}><RefreshCw size={14}/> Refresh</button></div>
  <div className="registry-stats"><article><Users size={17}/><strong>{technicians.length}</strong><span>Eligible members</span></article><article><Activity size={17}/><strong>{members.filter(member => member.profile.status === "active").length}</strong><span>Profiles active</span></article><article><Activity size={17}/><strong>{Object.values(capacity).filter(value => value.overCapacity).length}</strong><span>Over capacity</span></article></div>
  <div className="workforce-grid">
   <section className="panel"><div className="panel-heading"><div><span className="eyebrow">TENANT WORKFORCE</span><h3>Technician directory</h3></div></div>
    <div className="workforce-list">{technicians.map(member => {
     const current = profileByUser.get(member.id), loadValue = capacity[member.id];
     return <article key={member.id} className="workforce-member"><div><strong>{member.firstName} {member.lastName}</strong><small>{member.email} · {member.role.replaceAll("_", " ")}</small><small>{current ? current.skills.join(" · ") || "No skills configured" : "Profile not configured"}</small></div><span className={"workforce-state " + (current?.status ?? "missing")}>{current?.status ?? "setup required"}</span>{loadValue && <small className="workforce-load">{loadValue.scheduledMinutes} / {loadValue.availableCapacityMinutes} min · {loadValue.utilizationPercent}%</small>}<button className="registry-refresh" onClick={() => edit(member)}>{current ? "Edit profile" : "Configure"}</button></article>;
    })}{technicians.length === 0 && <p className="registry-empty">No active maintenance technicians or managers are available in this organization.</p>}</div>
   </section>
   <form className="panel registry-form workforce-form" onSubmit={save}><div className="panel-heading"><div><span className="eyebrow">COMPETENCY & CAPACITY</span><h3>{selectedUserId ? "Configure workforce profile" : "Select a technician"}</h3></div><Users size={17}/></div>
    <label>Technician<select required value={selectedUserId} onChange={event => { const member = technicians.find(item => item.id === event.target.value); if (member) edit(member); else setSelectedUserId(""); }}><option value="">Select technician</option>{technicians.map(member => <option key={member.id} value={member.id}>{member.firstName} {member.lastName} · {member.email}</option>)}</select></label>
    <div className="workforce-plant-picker"><strong>Eligible plants</strong>{plants.map(plant => <label key={plant._id}><input type="checkbox" checked={plantIds.includes(plant._id)} onChange={() => togglePlant(plant._id)}/>{plant.code} · {plant.name}</label>)}</div>
    <label>Skills <span className="muted">Comma-separated competency codes</span><input value={skills} onChange={event => setSkills(event.target.value)} placeholder="mechanical_repair, electrical, inspection"/></label>
    <label>Weekly capacity (minutes)<input type="number" min="60" max="10080" step="15" required value={weeklyCapacityMinutes} onChange={event => setWeeklyCapacityMinutes(event.target.value)}/></label>
    <label>Profile status<select value={status} onChange={event => setStatus(event.target.value as "active" | "inactive")}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
    <button className="primary" disabled={busy || !selectedUserId || plantIds.length === 0}>Save workforce profile</button>
   </form>
  </div>
  <section className="panel workforce-capacity-panel"><div className="panel-heading"><div><span className="eyebrow">NEXT 7 DAYS</span><h3>Technician capacity snapshot</h3></div></div>
   <div className="workforce-capacity-list">{members.filter(member => member.profile.status === "active").map(member => {
    const value = capacity[member.id]; return <article key={member.id}><div><strong>{member.firstName} {member.lastName}</strong><small>{value ? `${value.scheduledMinutes} scheduled / ${value.availableCapacityMinutes} capacity minutes` : "Capacity data unavailable"}</small></div><div className="workforce-meter"><span style={{ width: `${Math.min(100, Math.max(0, value?.utilizationPercent ?? 0))}%` }}/></div><b>{value ? `${value.utilizationPercent}%` : "—"}</b>{value?.overCapacity && <span className="workforce-warning">Over capacity</span>}{value?.overlaps.length ? <small className="workforce-warning">Overlapping assignments: {value.overlaps.map(pair => pair.first + " / " + pair.second).join(", ")}</small> : null}</article>;
   })}{members.length === 0 && <p className="registry-empty">Configure profiles to start seeing capacity.</p>}</div>
  </section>
  {error && <div className="form-error" role="alert">{error}</div>}{notice && <div className="form-success" role="status">{notice}</div>}
  <p className="registry-footnote">Capacity is based on estimated effort minutes for scheduled, assigned, in-progress and on-hold work orders. It is a planning control, not timesheet or payroll evidence. Windows are evaluated in UTC calendar weeks.</p>
 </section>;
}
