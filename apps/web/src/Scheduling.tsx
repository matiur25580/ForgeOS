import { useEffect, useState, type FormEvent } from "react";
import { CalendarClock, RefreshCw, ShieldAlert } from "lucide-react";

type Operation = { _id: string; code: string; name: string; status: string };
type Plant = { _id: string; code: string; name: string };
type Order = { _id: string; orderNumber: string; skuCode: string; status: string; plantId: Plant | string; routing: Operation[] };
type Schedule = { _id: string; productionOrderId: { orderNumber: string; skuCode: string } | string; plantId: Plant | string; resourceType: string; workCellCode?: string; scheduledStartAt: string; scheduledEndAt: string; durationMinutes: number; status: string; revision: number };
type Body<T> = { success: boolean; data?: T; error?: { message?: string } };
const API=(import.meta.env.VITE_API_URL??"http://localhost:4000/api/v1").replace(/\/$/,"");
async function request<T>(path:string,token:string,options:RequestInit={}):Promise<T>{
 const response=await fetch(API+path,{...options,credentials:"include",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token,...options.headers}});
 const body=await response.json().catch(()=>({})) as Body<T>;
 if(!response.ok||body.data===undefined)throw new Error(body.error?.message??"The request could not be completed.");
 return body.data;
}
const writers=["owner","admin","plant_manager","production_supervisor"];
const localDateTime=(date:Date)=>new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
export function Scheduling({token,profile}:{token:string;profile:{role:string}}){
 const [orders,setOrders]=useState<Order[]>([]),[schedules,setSchedules]=useState<Schedule[]>([]);
 const [orderId,setOrderId]=useState(""),[operationId,setOperationId]=useState(""),[workCellCode,setWorkCellCode]=useState("");
 const [start,setStart]=useState(localDateTime(new Date(Date.now()+3600000))),[duration,setDuration]=useState("120");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const canWrite=writers.includes(profile.role);
 async function load(){
  try{const [o,s]=await Promise.all([request<{orders:Order[]}>("/production-orders?limit=100&sort=dueDate&order=asc",token),request<{schedules:Schedule[]}>("/production-schedules?limit=100",token)]);
   setOrders(o.orders.filter(x=>["released","in_progress"].includes(x.status)));
   setSchedules(s.schedules);
  }catch(e){setError(e instanceof Error?e.message:"Unable to load production planning.");}
 }
 useEffect(()=>{void load();},[token]);
 const selectedOrder=orders.find(o=>o._id===orderId);
 const operations=selectedOrder?.routing.filter(op=>!["completed","blocked"].includes(op.status))??[];
 async function create(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setBusy(true);setError("");setNotice("");
  try{
   await request("/production-schedules",token,{method:"POST",body:JSON.stringify({plantId:typeof selectedOrder?.plantId==="string"?selectedOrder.plantId:selectedOrder?.plantId._id,productionOrderId:orderId,operationId,resourceType:"work_cell",workCellCode,scheduledStartAt:new Date(start).toISOString(),durationMinutes:Number(duration)})});
   setNotice("Production operation scheduled.");setWorkCellCode("");await load();
  }catch(e){setError(e instanceof Error?e.message:"Unable to create schedule.");}finally{setBusy(false);}
 }
 async function setStatus(schedule:Schedule,status:"published"|"cancelled"){
  setBusy(true);setError("");setNotice("");
  try{await request("/production-schedules/"+schedule._id+"/status",token,{method:"PATCH",body:JSON.stringify({status})});setNotice(status==="published"?"Schedule published.":"Schedule cancelled.");await load();}
  catch(e){setError(e instanceof Error?e.message:"Unable to update schedule.");}finally{setBusy(false);}
 }
 const active=schedules.filter(s=>s.status!=="cancelled");
 return <section className="production-wrap">
  <div className="registry-heading"><div><span className="eyebrow">PLANNING / RESOURCE ALLOCATION</span><h2>Production scheduling</h2><p>Allocate released operations to plant work cells and publish a traceable execution plan.</p></div><button className="registry-refresh" disabled={busy} onClick={()=>void load()}><RefreshCw size={14}/> Refresh</button></div>
  <div className="registry-stats"><article><CalendarClock size={17}/><strong>{schedules.length}</strong><span>Schedule records</span></article><article><CalendarClock size={17}/><strong>{active.length}</strong><span>Active plans</span></article><article><ShieldAlert size={17}/><strong>Live</strong><span>Conflict checks</span></article></div>
  {canWrite&&<form className="panel registry-form production-form" onSubmit={create}>
   <div className="panel-heading"><div><span className="eyebrow">NEW RESOURCE ALLOCATION</span><h3>Schedule an operation</h3></div><CalendarClock size={17}/></div>
   <label>Released production order<select required value={orderId} onChange={e=>{setOrderId(e.target.value);setOperationId("");}}><option value="">Select production order</option>{orders.map(o=><option value={o._id} key={o._id}>{o.orderNumber} · {o.skuCode}</option>)}</select></label>
   <label>Routing operation<select required value={operationId} onChange={e=>setOperationId(e.target.value)}><option value="">Select operation</option>{operations.map(op=><option value={op._id} key={op._id}>{op.code} · {op.name} ({op.status.replaceAll("_"," ")})</option>)}</select></label>
   <div className="registry-pair"><label>Work cell code<input required minLength={2} maxLength={32} value={workCellCode} onChange={e=>setWorkCellCode(e.target.value)} placeholder="CELL-A"/></label><label>Duration (minutes)<input type="number" min="1" max="10080" required value={duration} onChange={e=>setDuration(e.target.value)}/></label></div>
   <label>Scheduled start (your local time)<input type="datetime-local" required value={start} onChange={e=>setStart(e.target.value)}/></label>
   <button className="primary" disabled={busy||!orderId||!operationId}>Create planned schedule</button>
  </form>}
  <section className="panel registry-table-panel"><div className="panel-heading"><div><span className="eyebrow">PLANT RESOURCE CALENDAR</span><h3>Scheduled operations</h3></div><span className="status-pill">{active.length} active</span></div>
   <div className="production-orders">{schedules.map(s=>{const order=typeof s.productionOrderId==="string"?s.productionOrderId:s.productionOrderId.orderNumber;return <article className="production-order" key={s._id}>
    <div className="production-order-head"><div><strong>{order}</strong><small>{s.resourceType==="work_cell"?"Work cell "+s.workCellCode:"Assigned asset"}</small></div><span className={"production-status "+s.status}>{s.status}</span></div>
    <div className="production-progress"><span>Start <b>{new Date(s.scheduledStartAt).toLocaleString()}</b></span><span>End <b>{new Date(s.scheduledEndAt).toLocaleString()}</b></span><span>Duration <b>{s.durationMinutes} min</b></span><span>Revision <b>v{s.revision}</b></span></div>
    {canWrite&&s.status==="planned"&&<div className="registry-pair"><button className="registry-refresh" disabled={busy} onClick={()=>void setStatus(s,"published")}>Publish schedule</button><button className="registry-refresh" disabled={busy} onClick={()=>void setStatus(s,"cancelled")}>Cancel</button></div>}
   </article>;})}{schedules.length===0&&<p className="registry-empty">No schedules yet. Release a production order to begin planning.</p>}</div>
  </section>
  <p className="registry-footnote">Resource conflicts are checked against planned and published schedules. Shift calendars, machine throughput, labor rosters, maintenance windows and finite-capacity constraints are not inferred without source records.</p>
  {error&&<div className="form-error" role="alert">{error}</div>}{notice&&<div className="form-success" role="status">{notice}</div>}
 </section>;
}
