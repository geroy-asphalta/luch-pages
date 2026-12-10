// Administrative replacement appointments within an existing physician-set HLT plan.
// Never changes the requested count, a treatment dose, past administrations, or issued referrals.
import {schedule,addDays} from './planner.mjs';
import {isWorkingDay,nextWorkingDay,priorWorkingDay} from './work-calendar.mjs';
import {chemoAdministrationState} from './chemo-administration.mjs';
const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d));
const infusion=e=>e.type==='chemo'&&e.source==='hlt';
const booked=(e,today)=>['planned','assumed','confirmed'].includes(chemoAdministrationState(e,today));
const eligible=(s,c)=>c.treatmentType==='ХЛТ'&&['active','planned'].includes(c.status)&&
 !s.people?.some(p=>p.id===c.personId&&p.archived)&&valid(c.start)&&valid(c.chemo?.firstDate)&&
 Number.isInteger(c.chemo?.count)&&c.chemo.count>0&&c.chemo.count<=52;
export function reconcileChemoMakeupDraft(state,today){
 if(!valid(today))return {state,changed:false,added:[],removed:[],issues:[]};
 let next=state;
 const added=[],removed=[],issues=[];
 const write=()=>{if(next===state)next=JSON.parse(JSON.stringify(state));return next;};
 const log=(kind,c,e,detail)=>(write().audit??=[]).push({date:new Date().toISOString(),kind,patientId:c.id,day:e.date,detail});
 for(const c of state.patients||[]){
  if(!eligible(state,c))continue;
  const target=c.chemo.count;
  let series=()=>next.events.filter(e=>e.patientId===c.id&&infusion(e));
  // Only reconcile courses with a complete original series. Do not repair corrupt data silently.
  const originals=series().filter(e=>!e.autoMakeup);
  if(originals.length!==target||new Set(originals.map(e=>e.chemoIndex)).size!==target)continue;
  if(!series().some(e=>e.autoMakeup||['cancelled','not-given'].includes(chemoAdministrationState(e,today))))continue;
  const final=[...schedule(c,next,addDays(c.start,700))].find(([,e])=>e.kind==='session'&&e.final)?.[0]||'';
  const count=()=>series().filter(e=>booked(e,today)).length;
  // Remove only untouched future replacement plans if restored originals fill the
  // quota or if an administrative shortening moves the end of LT before them.
  for(const e of series().filter(e=>e.autoMakeup&&e.status==='planned'&&!e.administrationOutcome)
    .sort((a,b)=>b.date.localeCompare(a.date))){
   if(count()<=target&&final&&e.date<=final)continue;
   const labs=next.events.filter(x=>x.type==='lab'&&x.source==='hlt'&&x.patientId===c.id&&x.chemoIndex===e.chemoIndex);
   const blood=priorWorkingDay(next,e.date);
   const protectedLab=next.events.some(x=>x.patientId===c.id&&x.type==='lab'&&x.status==='issued'&&
     (x.date===blood||labs.includes(x)));
   if(e.manualChange||e.date<=today||protectedLab||labs.some(x=>x.status!=='todo'||x.date<today))continue;
   const draft=write(),ids=new Set([e.id,...labs.map(x=>x.id)]);
   draft.events=draft.events.filter(x=>!ids.has(x.id));
   removed.push({courseId:c.id,date:e.date});
   log('chemo-makeup-remove',c,e,'Свободное дополнительное введение снято при пересчёте плана ХТ');
  }
  if(count()>target){issues.push({courseId:c.id,kind:'excess',count:count()-target});continue;}
  if(series().some(e=>e.autoMakeup&&booked(e,today)&&e.date>today&&(!final||e.date>final)))
   issues.push({courseId:c.id,kind:'outside',count:1});
  if(count()>=target)continue;
  if(final&&final>=today){
   const last=series().slice().sort((a,b)=>b.chemoIndex-a.chemoIndex)[0];
   let nominal=addDays(last.nominalDate||last.date,7),previous=series().map(e=>e.date).sort().at(-1);
   // Extend the existing weekly anchor, never add historical administrations.
   for(let guard=0;guard<105&&nominal<=final&&count()<target;guard++,nominal=addDays(nominal,7)){
    const date=isWorkingDay(next,nominal)?nominal:nextWorkingDay(next,nominal);
    if(!date||date<=today||date<=previous||date>final)continue;
    const labDate=priorWorkingDay(next,date);
    if(!labDate||labDate<today)continue;
    // Do not create two appointments for the same person on a date.
    if(next.events.some(e=>infusion(e)&&e.date===date&&e.status!=='cancelled'&&
      (e.patientId===c.id||next.patients.some(p=>p.id===e.patientId&&p.personId===c.personId))))continue;
    const index=Math.max(-1,...series().map(e=>e.chemoIndex))+1;
    const id='hlt-chem-'+c.id+'-'+index,labId='hlt-lab-'+c.id+'-'+index;
    if(next.events.some(e=>e.id===id||e.id===labId))continue;
    const event={id,patientId:c.id,date,type:'chemo',status:'planned',source:'hlt',chemoIndex:index,
      nominalDate:nominal,autoMakeup:true};
    const draft=write();draft.events.push(event);
    if(!draft.events.some(e=>e.patientId===c.id&&e.type==='lab'&&e.date===labDate&&['todo','issued'].includes(e.status)))
     draft.events.push({id:labId,patientId:c.id,date:labDate,type:'lab',status:'todo',source:'hlt',chemoIndex:index,chemoDate:date,autoMakeup:true});
    added.push({courseId:c.id,date,labDate,index});previous=date;
    log('chemo-makeup-add',c,event,'Дополнительное плановое введение для достижения заданного количества ХТ; анализ '+labDate);
   }
  }
  if(count()<target)issues.push({courseId:c.id,kind:'shortfall',count:target-count()});
 }
 return {state:next,changed:next!==state,added,removed,issues};
}
