// Arithmetic only: no prescription, fraction count or dose is selected automatically.
// Keep named course fields and use the same validated catalog as the catalog editor.
import {parseDoseInput,doseZoneLabels,courseIsBreast,asDoseText} from './dose-zones.mjs';
import {schemeByName,ctvGroupFor} from './ctv-logic.mjs';
import {saveCatalogTemplateDraft} from './ctv-catalog.mjs';
import {createCourseDraft} from './patient-model.mjs';

export const MANUAL_CTV='__luch_manual_ctv__';
export function calculateManualDose({total,rod,sod,basis='rod',zoneCount=1}){
 const n=Number(total);
 if(!Number.isInteger(n)||n<1||n>100)return {error:'Укажи число фракций от 1 до 100.'};
 if(!['rod','sod'].includes(basis))return {error:'Неизвестный параметр расчёта.'};
 const source=basis==='rod'?rod:sod,target=basis==='rod'?'sod':'rod';
 if(!String(source??'').trim())return {target,value:'',warning:''};
 const parsed=parseDoseInput(source,basis==='rod'?'РОД':'СОД',basis==='rod'?30:500,zoneCount);
 if(parsed.error)return {error:parsed.error,target};
 const raw=parsed.values.map(x=>basis==='rod'?x*n:x/n);
 const result=raw.map(x=>Math.round(x*1000)/1000);
 if(result.some(x=>x<=0||x>(basis==='rod'?500:30)))return {error:'Расчётное значение выходит за допустимые пределы поля.',target};
 const warning=basis==='sod'&&result.some((x,i)=>Math.abs(x*n-parsed.values[i])>0.005)?
  'РОД округлена до 0,001 Гр. Проверь соответствие СОД и числу фракций перед сохранением.':'';
 return {target,value:result.map(asDoseText).join(' / '),warning};
}
export function manualDoseZones(data,state){
 const scheme=schemeByName(data.ctv,state),group=ctvGroupFor(data.diagnosis);
 return doseZoneLabels(data.diagnosis,data.ctv,Boolean(data.boost),scheme?.group===group?scheme.zones:null);
}
export function createCourseWithCatalogDraft(state,personId,data){
 if(!data.saveCtvTemplate)return createCourseDraft(state,personId,data);
 const name=String(data.ctv??'').trim(),group=ctvGroupFor(data.diagnosis);
 if(name===MANUAL_CTV)return {error:'Укажи название CTV.'};
 const labels=manualDoseZones(data,state);
 const rod=parseDoseInput(data.dose,'РОД',30,labels.length);
 const sod=parseDoseInput(data.sod,'СОД',500,labels.length);
 if(rod.error||sod.error)return {error:rod.error||sod.error};
 if(rod.values.length!==labels.length||sod.values.length!==labels.length)return {error:'Для сохранения схемы заполни РОД и СОД для всех зон.'};
 const zones=labels.map((label,i)=>({label,rod:rod.values[i],sod:sod.values[i]}));
 const boost=courseIsBreast(data.diagnosis)&&Boolean(data.boost)?zones.pop():null;
 const catalog=saveCatalogTemplateDraft(state,{group,name,fractions:Number(data.total),zones,boostRod:boost?.rod,boostSod:boost?.sod});
 if(catalog.error)return catalog;
 // Both drafts must succeed before the caller commits either one.
 const course=createCourseDraft(catalog.state,personId,{...data,ctv:name});
 return course.error?course:{...course,catalogSaved:catalog.entry};
}
