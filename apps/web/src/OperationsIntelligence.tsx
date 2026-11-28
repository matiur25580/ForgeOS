import { useEffect, useMemo, useState } from "react";
import { Activity, BarChart3, CalendarDays, Factory, Gauge, RefreshCw, ShieldCheck, Wrench } from "lucide-react";

type Plant = { _id: string; code: string; name: string };
type Dashboard = {
 reportingWindow: { start: string; end: string; timezone: string; days: number };
 scope: { plantId: string | null; activeAssetCount: number; organizationPlantCount: number };
 production: { goodUnits: number; scrapUnits: number; totalUnits: number; goodYieldPercent: number | null; dailyOutput: Array<{ date: string; good: number; scrap: number; total: number }>; orderCounts: Record<string, number> };
 maintenance: { downtimeMinutes: number; downtimeHours: number; workOrdersWithDowntime: number };
 quality: { completedInspections: number; passedInspections: number; failedInspections: number; inspectionPassPercent: number | null; nonConformanceCounts: Record<string, number> };
 oee: { availabilityPercent: number | null; performancePercent: number | null; qualityPercent: number | null; overallPercent: number | null; unavailableInputs: string[]; explanation: string };
 methodology: { productionOutput: string; downtime: string; quality: string };
};
type ApiBody<T> = { success: boolean; data?: T; error?: { message?: string } };
const API = (import.meta.env.VITE_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
async function request<T>(path: string, token: string): Promise<T> {
 const response = await fetch(API + path, { credentials: "include", headers: { Authorization: "Bearer " + token } });
 const body = await response.json().catch(() => ({})) as ApiBody<T>;
 if (!response.ok || body.data === undefined) throw new Error(body.error?.message ?? "The request could not be completed.");
 return body.data;
}
const fmt = (n: number) => new Intl.NumberFormat().format(n);
const pct = (n: number | null) => n === null ? "Not available" : n.toFixed(2) + "%";
const today = new Date();
const isoDate = (date: Date) => date.toISOString().slice(0, 10);
const initialEnd = isoDate(today);
const initialStart = isoDate(new Date(today.getTime() - 6 * 86400000));
export function OperationsIntelligence({ token }: { token: string }) {
 const [plants, setPlants] = useState<Plant[]>([]);
 const [plantId, setPlantId] = useState("");
 const [startDate, setStartDate] = useState(initialStart), [endDate, setEndDate] = useState(initialEnd);
 const [data, setData] = useState<Dashboard | null>(null);
 const [busy, setBusy] = useState(false), [error, setError] = useState("");
 async function load() {
  setBusy(true); setError("");
  try {
   const params = new URLSearchParams({ startDate: new Date(startDate + "T00:00:00.000Z").toISOString(), endDate: new Date(new Date(endDate + "T00:00:00.000Z").getTime() + 86400000 - 1).toISOString() });
   if (plantId) params.set("plantId", plantId);
   const result = await request<Dashboard>("/operations-intelligence/dashboard?" + params.toString(), token);
   setData(result);
  } catch (e) { setError(e instanceof Error ? e.message : "Unable to load operational intelligence."); }
  finally { setBusy(false); }
 }
 useEffect(() => {
  let active = true;
  request<{ plants: Plant[] }>("/plants", token).then(result => { if (active) setPlants(result.plants); }).catch(e => { if (active) setError(e instanceof Error ? e.message : "Unable to load plants."); });
  return () => { active = false; };
 }, [token]);
 useEffect(() => { if (startDate && endDate && startDate <= endDate) void load(); }, [token, plantId]);
 const maxOutput = useMemo(() => Math.max(1, ...(data?.production.dailyOutput.map(row => row.total) ?? [1])), [data]);
 const openNcs = (data?.quality.nonConformanceCounts.open ?? 0) + (data?.quality.nonConformanceCounts.under_review ?? 0) + (data?.quality.nonConformanceCounts.dispositioned ?? 0);
 return <section className="intelligence-wrap">
  <div className="registry-heading"><div><span className="eyebrow">INTELLIGENCE / PERFORMANCE</span><h2>Operations intelligence</h2><p>Explainable production, downtime and quality metrics from recorded shop-floor events.</p></div><button className="registry-refresh" onClick={() => void load()} disabled={busy}><RefreshCw size={14}/> Refresh</button></div>
  <div className="panel intelligence-filters"><label>Plant<select value={plantId} onChange={e => setPlantId(e.target.value)}><option value="">All organization plants</option>{plants.map(p => <option key={p._id} value={p._id}>{p.code} · {p.name}</option>)}</select></label><label><CalendarDays size={13}/> From<input type="date" value={startDate} max={endDate} onChange={e => setStartDate(e.target.value)}/></label><label><CalendarDays size={13}/> To<input type="date" value={endDate} min={startDate} onChange={e => setEndDate(e.target.value)}/></label><button className="primary" disabled={busy || !startDate || !endDate || startDate > endDate} onClick={() => void load()}>Apply range</button></div>
  {error && <div className="form-error" role="alert">{error}</div>}
  {data && <>
   <div className="intelligence-window">Reporting window: <strong>{new Date(data.reportingWindow.start).toLocaleDateString()} – {new Date(data.reportingWindow.end).toLocaleDateString()}</strong><span>{data.reportingWindow.timezone} · {data.reportingWindow.days} day(s)</span></div>
   <div className="registry-stats intelligence-stats"><article><Factory size={17}/><strong>{fmt(data.production.goodUnits)}</strong><span>Good units</span></article><article><Activity size={17}/><strong>{fmt(data.production.scrapUnits)}</strong><span>Scrap units</span></article><article><Wrench size={17}/><strong>{data.maintenance.downtimeHours.toFixed(2)}h</strong><span>Recorded downtime</span></article><article><ShieldCheck size={17}/><strong>{pct(data.production.goodYieldPercent)}</strong><span>Production good yield</span></article></div>
   <div className="intelligence-grid">
    <section className="panel intelligence-panel"><div className="panel-heading"><div><span className="eyebrow">OUTPUT TREND</span><h3>Daily production output</h3></div><BarChart3 size={17}/></div><div className="output-chart">{data.production.dailyOutput.map(row => <div className="output-column" key={row.date}><div className="output-bar-track"><div className="output-bar-total" style={{height: (row.total / maxOutput * 100) + "%"}}><div className="output-bar-scrap" style={{height: (row.total ? row.scrap / row.total * 100 : 0) + "%"}}/></div></div><strong>{fmt(row.total)}</strong><small>{new Date(row.date + "T00:00:00Z").toLocaleDateString(undefined, { day: "2-digit", month: "short", timeZone: "UTC" })}</small></div>)}</div><div className="chart-legend"><span><i/> Good + scrap output</span><span><i/> Scrap share</span></div><p className="intelligence-note">Daily totals are sourced from output.reported events. Days without recorded output are shown as zero.</p></section>
    <section className="panel intelligence-panel"><div className="panel-heading"><div><span className="eyebrow">OEE COMPONENTS</span><h3>Overall equipment effectiveness</h3></div><Gauge size={17}/></div><div className="oee-value">{pct(data.oee.overallPercent)}</div><p className="intelligence-note">{data.oee.explanation}</p><div className="oee-components"><div><span>Availability</span><strong>{pct(data.oee.availabilityPercent)}</strong></div><div><span>Performance</span><strong>{pct(data.oee.performancePercent)}</strong></div><div><span>Quality component</span><strong>{pct(data.oee.qualityPercent)}</strong></div></div><div className="oee-missing"><strong>Required data not yet configured</strong>{data.oee.unavailableInputs.map(item => <span key={item}>• {item}</span>)}</div></section>
   </div>
   <div className="intelligence-grid">
    <section className="panel intelligence-panel"><div className="panel-heading"><div><span className="eyebrow">PRODUCTION FLOW</span><h3>Order lifecycle</h3></div></div><div className="intelligence-breakdown">{Object.entries(data.production.orderCounts).map(([status,count]) => <div key={status}><span>{status.replaceAll("_"," ")}</span><strong>{fmt(count)}</strong></div>)}</div><div className="intelligence-total">Total units reported <strong>{fmt(data.production.totalUnits)}</strong></div></section>
    <section className="panel intelligence-panel"><div className="panel-heading"><div><span className="eyebrow">QUALITY ASSURANCE</span><h3>Inspection & non-conformance</h3></div></div><div className="quality-summary"><div><span>Completed inspections</span><strong>{fmt(data.quality.completedInspections)}</strong></div><div><span>Inspection pass rate</span><strong>{pct(data.quality.inspectionPassPercent)}</strong></div><div><span>Failed inspections</span><strong>{fmt(data.quality.failedInspections)}</strong></div><div><span>Open NCR / dispositioned</span><strong>{fmt(openNcs)}</strong></div></div></section>
   </div>
   <section className="panel intelligence-panel methodology-panel"><div className="panel-heading"><div><span className="eyebrow">METRIC DEFINITIONS</span><h3>How to interpret these numbers</h3></div></div><p><strong>Production:</strong> {data.methodology.productionOutput}</p><p><strong>Downtime:</strong> {data.methodology.downtime}</p><p><strong>Quality:</strong> {data.methodology.quality}</p><p className="intelligence-note">Asset basis: {data.scope.activeAssetCount} active/standby/maintenance assets in this scope. Organization plant count: {data.scope.organizationPlantCount}. These counts are context only and are not used to fabricate an availability percentage.</p></section>
  </>}
 </section>;
}
