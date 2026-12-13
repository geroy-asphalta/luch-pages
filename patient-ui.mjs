// Patient cards and course editing for synthetic local-only demo data.
import {MACHINES,pretty,schedule,addDays} from './planner.mjs';
import {ICD_C_GROUPS,ICD_C_FAVORITES,ICD_C_LOOKUP,ICD_C_GROUP_LOOKUP} from './clinical-dictionaries.mjs';
import {schemesForDiagnosis,ctvSuggestion,ctvGroupFor,ctvConflict,schemeByName} from './ctv-logic.mjs';
import {MANUAL_CTV,calculateManualDose,manualDoseZones,createCourseWithCatalogDraft} from './manual-ctv.mjs?v=1';
import {fieldText,zoneSummary,asDoseText,courseIsBreast} from './dose-zones.mjs';
import {registerRows,registerStats} from './patient-register.mjs?v=3';
import {currentCtvName} from './ctv-display.mjs';
import {notesColumnWidth} from './notes-column-width.mjs';
import {courseProgress,localToday} from './course-progress.mjs';
import {courseCardProgress} from './course-card-progress.mjs?v=2';
import {isBreastDiagnosis,firstRadiationFraction,weeklyChemoDates,chemoEventsFor,chemoWarningsFor} from './chemo-schedule.mjs';
import {chemoAdministrationState,chemoAdministrationSummary} from './chemo-administration.mjs';
import {COURSE_STATUSES,TREATMENT_TYPES,coursesFor,createPersonDraft,updatePersonDraft,setPersonArchivedDraft,createCourseDraft,updateCourseDraft,setCourseArchivedDraft,previewCourse,formatPhoneRU,phoneDigitsRU,ELN_VALUES} from './patient-model.mjs';
import {setupEarlyDischargeUI} from './patient-early-ui.mjs?v=3';
import {EARLY_DISCHARGE_REASONS} from './patient-early-discharge.mjs?v=2';

const el=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const datestr=d=>d?pretty(d):'—';
const opts=(entries,selected)=>entries.map(([value,label])=>'<option value="'+esc(value)+'" '+(value===selected?'selected':'')+'>'+esc(label)+'</option>').join('');
const stat=p=>COURSE_STATUSES[p.status]||p.status;
const dateMax='2026-11-10'; // A clearly synthetic initial value; the operator may replace it.
const elnClass=v=>v==='Да'?'eln-yes':v==='Нет'?'eln-no':'';
const elnBadge=v=>ELN_VALUES.includes(v)?'<span class="eln-badge '+elnClass(v)+'">'+esc(v)+'</span>':esc(v||'—');
function phoneCaret(formatted,digitsBefore){
 if(!digitsBefore)return formatted.startsWith('+7 (')?4:0;
 if(digitsBefore>=phoneDigitsRU(formatted).length)return formatted.length;
 let count=0;
 for(let i=4;i<formatted.length;i++){
   if(/\d/.test(formatted[i]))count++;
   if(count===digitsBefore)return i+1;
 }
 return formatted.length;
}
function wirePatientFields(form){
 const phone=form.elements.phone,eln=form.elements.eln;
 eln.addEventListener('change',()=>{eln.classList.remove('eln-yes','eln-no');const cls=elnClass(eln.value);if(cls)eln.classList.add(cls)});
 let previous=phone.value;
 phone.addEventListener('input',event=>{
   const raw=phone.value,caret=phone.selectionStart??raw.length;
   let digits=phoneDigitsRU(raw),before=phoneDigitsRU(raw.slice(0,caret)).length;
   // Backspace over a formatting separator should remove a digit rather than get stuck.
   if(event.inputType?.startsWith('delete')&&digits===phoneDigitsRU(previous)&&raw!==previous&&digits.length){
     const at=Math.max(0,Math.min(digits.length-1,event.inputType==='deleteContentForward'?before:before-1));
     digits=digits.slice(0,at)+digits.slice(at+1);
     before=at;
   }
   const formatted=formatPhoneRU(digits);
   phone.value=formatted;
   const pos=phoneCaret(formatted,Math.min(before,phoneDigitsRU(formatted).length));
   try{phone.setSelectionRange(pos,pos)}catch{}
   previous=formatted;
 });
 phone.addEventListener('blur',()=>{phone.value=formatPhoneRU(phone.value);previous=phone.value});
}



const icdGroup=code=>String(code||'').slice(0,3).toUpperCase();
const favoriteOrder=new Map(ICD_C_FAVORITES.map((c,i)=>[c,i]));
const favoriteGroups=[...ICD_C_GROUPS].sort((a,b)=>(favoriteOrder.get(a.code)??99)-(favoriteOrder.get(b.code)??99)||a.code.localeCompare(b.code));
const normalizedCode=query=>{
 const term=String(query||'').trim().toUpperCase().replace(/\s/g,'').replace(/^С/,'C');
 return /^\d{2}(?:\.[0-9A-Z]+)?$/.test(term)?'C'+term:term;
};
function diagnosisPicker(value){
 return '<div class="icd-field wide">'+
  '<label for="diagnosis-search">Диагноз (МКБ-10, категория C)</label>'+
  '<input id="diagnosis-search" type="search" autocomplete="off" placeholder="Поиск: 61, 67.2, C50 или название">'+
  '<div class="icd-picker"><div id="diagnosis-list" class="icd-list" role="group" aria-label="Основные категории МКБ-10"></div>'+
  '<div id="diagnosis-subpanel" class="icd-subpanel"><p class="muted">Выбери основную категорию, затем уточнение после точки.</p></div></div>'+
  '<input name="diagnosis" type="hidden" value="'+esc(value||'')+'">'+
  '<div id="diagnosis-selected" class="icd-current"></div></div>';
}
function wireDiagnosis(form,onGroupChange=()=>{}){
 const finder=form.querySelector('#diagnosis-search'),list=form.querySelector('#diagnosis-list');
 const panel=form.querySelector('#diagnosis-subpanel'),summary=form.querySelector('#diagnosis-selected');
 const field=form.elements.diagnosis;
 let group=ICD_C_GROUP_LOOKUP.get(icdGroup(field.value))||null;
 const updateSummary=()=>{
   const entry=ICD_C_LOOKUP.get(field.value);
   summary.textContent=entry?'Выбрано: '+entry.code+' — '+entry.name:'Диагноз не выбран';
 };
 const drawSub=()=>{
   if(!group){panel.innerHTML='<p class="muted">Выбери основную категорию, затем уточнение после точки.</p>';return;}
   if(!group.subcodes.length){panel.innerHTML='<div class="icd-sub-title">Уточнений нет</div><p class="muted">Выбран основной код '+esc(group.code)+'.</p>';return;}
   const code=group.subcodes.some(c=>c.code===field.value)?field.value:group.code;
   panel.innerHTML='<label for="diagnosis-sub-select">Уточнение по локализации</label>'+
     '<select id="diagnosis-sub-select">'+
     '<option value="'+esc(group.code)+'" '+(code===group.code?'selected':'')+'>'+esc(group.code)+' — без уточнения</option>'+
     group.subcodes.map(sub=>'<option value="'+esc(sub.code)+'" '+(code===sub.code?'selected':'')+'>'+esc(sub.code)+' · '+esc(sub.name)+'</option>').join('')+
     '</select><small>Подкоды появляются только после выбора основной категории.</small>';
   panel.querySelector('select').onchange=e=>{field.value=e.target.value;updateSummary()};
 };
 const matches=(g,query)=>{
   const q=query.trim().toLocaleLowerCase('ru-RU');
   if(!q)return true;
   const code=normalizedCode(q).toLocaleLowerCase('ru-RU');
   return g.code.toLocaleLowerCase('ru-RU').includes(code)||g.name.toLocaleLowerCase('ru-RU').includes(q)||
    g.subcodes.some(sub=>sub.code.toLocaleLowerCase('ru-RU').includes(code)||sub.name.toLocaleLowerCase('ru-RU').includes(q));
 };
 const drawGroups=()=>{
   const q=finder.value;
   const groups=favoriteGroups.filter(g=>matches(g,q));
   list.innerHTML=(q?'':'<div class="icd-list-head">★ Избранные · C61, C67, C50</div>')+
     (groups.length?groups.map(g=>'<button type="button" class="icd-group '+(group?.code===g.code?'active':'')+'" data-icd-group="'+g.code+'">'+
     '<strong>'+g.code+'</strong><span>'+esc(g.name)+'</span>'+(!q&&favoriteOrder.has(g.code)?'<small>★</small>':'')+'</button>').join(''):
     '<p class="muted">Нет совпадений. Проверь код или название.</p>');
 };
 function setChoice(code){
   const resolved=ICD_C_LOOKUP.get(code);
   if(!resolved)return;
   group=ICD_C_GROUP_LOOKUP.get(icdGroup(code));
   field.value=code;
   drawGroups();drawSub();updateSummary();onGroupChange(group?.code||'');
 }
 list.addEventListener('click',e=>{
   const target=e.target.closest('[data-icd-group]');
   if(target)setChoice(target.dataset.icdGroup);
 });
 finder.addEventListener('input',()=>{
   const exact=normalizedCode(finder.value);
   if(ICD_C_LOOKUP.has(exact))setChoice(exact);
   else drawGroups();
 });
 finder.addEventListener('keydown',e=>{
   if(e.key==='Enter'){
     e.preventDefault();
     const exact=normalizedCode(finder.value);
     if(ICD_C_LOOKUP.has(exact))setChoice(exact);
     else{
       const first=favoriteGroups.find(g=>matches(g,finder.value));
       if(first)setChoice(first.code);
     }
   }
 });
 if(group&&!ICD_C_LOOKUP.has(field.value))field.value=group.code;
 drawGroups();drawSub();updateSummary();onGroupChange(group?.code||'');
}
function wireChemo(form,course,getState){
 const treatment=form.elements.treatmentType;
 const count=form.elements.chemoCount,manualDate=form.elements.chemoFirstDate;
 const block=form.querySelector('#chemo-fields'),manual=form.querySelector('#chemo-manual-date');
 const automatic=form.querySelector('#chemo-auto-note'),reanchor=form.querySelector('#chemo-reanchor-wrap');
 let countAutomaticallySet=false,compactSingle=false,otherCount='';
 const compact=block.classList.contains('course-compact-hlt');
 const inline=form.classList.contains('inline-course-form');
 const update=()=>{
   const hlt=treatment.value==='ХЛТ';
   const breast=isBreastDiagnosis(form.elements.diagnosis.value);
   block.classList.toggle('hidden',!hlt);
   manual.classList.toggle('hidden',!hlt||!breast);
   automatic.classList.toggle('hidden',!hlt||breast);
   count.required=hlt;
   const single=compact&&hlt&&breast&&!form.classList.contains('compact-course-editor-form');
   if(compact){
     if(single&&!compactSingle)otherCount=count.value;
     if(!single&&compactSingle)count.value=otherCount;
     compactSingle=single;
     count.closest('label').classList.toggle('hidden',single||(inline&&!hlt));
     if(single){count.value='1';count.required=false;}
   }
   manualDate.required=hlt&&breast;
   reanchor.classList.toggle('hidden',inline||!hlt||breast||!course?.chemo?.firstDate);
   if(inline){form.elements.chemoReanchor.checked=false;form.elements.chemoReanchor.disabled=true;}
   if((!compact||form.classList.contains('compact-course-editor-form'))&&hlt&&breast&&!count.value&&!countAutomaticallySet){
     // Breast courses may have a single administration; operator can choose more.
     count.value='1';countAutomaticallySet=true;
   }
   if(hlt&&!breast){
     const p={...(course||{}),id:course?.id||'preview-new-hlt',status:form.elements.status.value,diagnosis:form.elements.diagnosis.value,
       machine:form.elements.machine.value,start:form.elements.start.value,total:Number(form.elements.total.value)||1};
     const proposal=firstRadiationFraction(p,getState());
     const existing=course?.chemo?.mode==='first-fraction'&&course?.chemo?.firstDate&&!form.elements.chemoReanchor.checked?course.chemo.firstDate:null;
     automatic.innerHTML=existing?
       '<p>Первое ХТ закреплено на '+esc(datestr(existing))+'. Переносы ЛТ не изменят его автоматически.'+(inline?'':' Для новой привязки отметь поле ниже.')+'</p>':
       proposal?'<p>Первое ХТ: <b>'+esc(datestr(proposal))+'</b> (первая плановая фракция ЛТ). Следующие — через 7 календарных дней.</p>':
       '<p>Пока не указана дата начала ЛТ или нет доступного первого сеанса, расписание ХТ будет ожидать дату.</p>';
   }
   if(block.classList.contains('course-compact-hlt')){
     count.title=hlt&&!breast?automatic.textContent.trim():'';
   }
 };
 for(const field of [treatment,form.elements.start,form.elements.machine,form.elements.status,form.elements.total])
   field.addEventListener('change',update);
 form.elements.chemoReanchor.addEventListener('change',update);
 count.addEventListener('input',()=>{countAutomaticallySet=Boolean(count.value)});
 return {update};
}
// Read-only ring geometry: reuse the existing administrative counts, not a new
// treatment or delivery calculation. Keep previous offsets for smooth updates.
function previousCourseRingOffsets(root){
 const previous=new Map();
 root.querySelectorAll?.('.course-progress-bars[data-course-id]').forEach(group=>{
  previous.set(group.dataset.courseId,[...group.querySelectorAll('.course-progress-ring-fill')].map(ring=>ring.style.strokeDashoffset));
 });
 return previous;
}
function animateCourseRingUpdates(root,previous){
 if(!previous.size||typeof requestAnimationFrame!=='function'||
    (typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))return;
 const updates=[];
 root.querySelectorAll('.course-progress-bars[data-course-id]').forEach(group=>{
  const offsets=previous.get(group.dataset.courseId);
  if(!offsets)return;
  [...group.querySelectorAll('.course-progress-ring-fill')].forEach((ring,index)=>{
   const target=ring.style.strokeDashoffset,old=offsets[index];
   if(old===undefined||old===target)return;
   ring.style.strokeDashoffset=old;updates.push({ring,target});
  });
 });
 if(!updates.length)return;
 void root.offsetWidth;
 requestAnimationFrame(()=>{for(const {ring,target} of updates)if(ring.isConnected)ring.style.strokeDashoffset=target;});
}
function courseProgressRow(label,metric,{chemo=false,courseId='',expanded=false}={}){
 const value=metric.counted;
 const percent=Math.max(0,Math.min(100,metric.confirmedPercent+metric.inferredPercent));
 const tag=chemo?'button':'div';
 return '<'+tag+' class="course-progress-item'+(chemo?' course-progress-chemo course-progress-chemo-trigger':'')+'"'+
   (chemo?' type="button" data-c-action="chemo-details" data-course-id="'+esc(courseId)+'" aria-controls="course-chemo-'+esc(courseId)+'" aria-expanded="'+expanded+'" aria-label="Даты ХТ: '+value+' из '+metric.total+'"':'')+'>'+
   '<span class="course-progress-ring" role="progressbar" aria-label="'+esc(label+' (учёт по календарю)')+
   '" aria-valuemin="0" aria-valuemax="'+Math.max(1,metric.total)+'" aria-valuenow="'+value+'" aria-valuetext="'+value+' из '+metric.total+'">'+
   '<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false"><circle class="course-progress-ring-base" cx="60" cy="60" r="51"/>'+
   '<circle class="course-progress-ring-fill" cx="60" cy="60" r="51" pathLength="100" stroke-dasharray="100 100" style="stroke-dashoffset:'+ (100-percent).toFixed(2)+'"'+(percent===0?' visibility="hidden"':'')+'/></svg>'+
   '<strong class="course-progress-ring-number">'+value+' <small>/ '+metric.total+'</small></strong></span>'+
   '<span class="course-progress-label">'+esc(label)+(chemo?'<svg class="course-chemo-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>':'')+'</span></'+tag+'>';
}
const cardPencil='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m15 5 4 4M4 20l5-1 11-11a2.8 2.8 0 0 0-4-4L5 15z"/></svg>';
function courseProgressMarkup(state,course,expanded=false){
 const metrics=courseCardProgress(state,course,localToday());
 const early=course.earlyDischarge;
 const info=early?
   '<div class="course-progress-closure">'+(early.beforeStart?'Выписан до начала лечения ':'Досрочно завершён ')+esc(datestr(early.date))+
   ' · '+esc(EARLY_DISCHARGE_REASONS[early.reason]||'Другая причина')+
   (early.comment?' · '+esc(early.comment):'')+'</div>':
   course.dischargeReview?.decision==='yes'?
     '<div class="course-progress-closure">Выписка подтверждена</div>':
     course.dischargeReview?.decision==='no'?
       '<div class="course-progress-closure">Выписка отложена</div>':'';
 return '<div class="course-progress-bars" data-course-id="'+esc(course.id)+'" aria-label="Прогресс лечения">'+
   courseProgressRow('Сеансы ЛТ',metrics.lt)+
   (metrics.chemo?courseProgressRow('Капельницы ХТ',metrics.chemo,{chemo:true,courseId:course.id,expanded}):'')+
   '<div class="course-progress-caption">Прошедшие даты учтены автоматически; пропуски исключаются вручную</div>'+info+'</div>';
}
function chemoCourseMarkup(state,course){
 if(course.treatmentType!=='ХЛТ')return '';
 const chemo=course.chemo;
 if(!chemo?.count)return '<p class="course-hint">ХЛТ · расписание введений ещё не задано.</p>';
 if(!chemo.firstDate)return '<p class="course-hint">ХЛТ · '+chemo.count+' введений. Ожидается дата начала ЛТ для первого ХТ.</p>';
 const dates=weeklyChemoDates(chemo.firstDate,chemo.count);
 const summary=course.earlyDischarge?.beforeStart
  ?chemoAdministrationSummary(state,course.id,course.earlyDischarge.date)
  :chemoAdministrationSummary(state,course.id,localToday());
 const extra=(state.events||[]).filter(e=>e.patientId===course.id&&e.type==='chemo'&&e.source==='hlt'&&e.autoMakeup).sort((a,b)=>a.chemoIndex-b.chemoIndex);
 const slots=dates.map((date,i)=>({date,i})).concat(extra.map(e=>({date:e.date,i:e.chemoIndex})));
 // The timeline uses the existing infusion events and their actual plan dates.
 // A checkmark counts an elapsed date; it does not assert clinical delivery.
 const list=slots.map(({date:baseDate,i},index)=>{
   const infusion=(state.events||[]).find(e=>e.patientId===course.id&&e.type==='chemo'&&e.source==='hlt'&&e.chemoIndex===i);
   const date=infusion?.date||baseDate;
   const outcome=course.earlyDischarge?.beforeStart
    ?chemoAdministrationState(infusion,course.earlyDischarge.date)
    :chemoAdministrationState(infusion,localToday());
   const counted=outcome==='confirmed'||outcome==='assumed';
   const moved=Boolean(infusion?.originalDate&&infusion.originalDate!==date||infusion?.nominalDate&&infusion.nominalDate!==date);
   const label={confirmed:'Учтено: есть ручная отметка',assumed:'Учтена выполненной по прошедшей дате','not-given':'ХТ не проводилась',cancelled:'Введение отменено',planned:course.earlyDischarge?.beforeStart?'План сохранён для проверки':'По плану',untracked:'Запись требует проверки'}[outcome]||'Статус требует проверки';
   const note=(infusion?.autoMakeup?'Дополнительное · ':'')+(moved?'Перенесено · ':'')+label;
   const full='ХТ №'+(i+1)+' · '+datestr(date)+' · '+note;
   const glyph=counted?'<path class="chemo-tick" d="m6 12 4 4 8-8" pathLength="1"/>':
    outcome==='cancelled'||outcome==='not-given'?'<path d="m8 8 8 8m0-8-8 8"/>':
    outcome==='untracked'?'<path d="M12 6v6m0 5h.01"/>':
    '<circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/>';
   const shortDate=date?date.slice(8,10)+'.'+date.slice(5,7):'—';
   const flag=outcome==='cancelled'?'Отмена':outcome==='not-given'?'Пропуск':outcome==='untracked'?'Проверить':moved?'Перенос':infusion?.autoMakeup?'Доп.':'';
   return '<li class="chemo-timeline-node is-'+outcome+(counted?' is-counted':'')+(moved?' is-moved':'')+'" style="--step:'+Math.min(index,8)+'" title="'+esc(full)+'" aria-label="'+esc(full)+'">'+
    '<span class="chemo-timeline-index">№'+(i+1)+'</span>'+
    '<span class="chemo-timeline-dot"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+glyph+'</svg></span>'+
    '<time class="chemo-timeline-date" datetime="'+esc(date||'')+'">'+esc(shortDate)+'</time>'+
    (flag?'<span class="chemo-timeline-flag">'+esc(flag)+'</span>':'')+'</li>';
 }).join('');
 return '<div class="course-chemo-plan chemo-timeline-plan">'+
   '<div class="chemo-timeline-connector" aria-hidden="true"></div>'+
   '<div class="chemo-timeline-scroll"><ol class="chemo-timeline" aria-label="Даты введений ХТ">'+list+'</ol></div>'+
   (summary.completed+summary.upcoming<summary.total?'<p class="hlt-alert">Не хватает введений до заданного количества: '+(summary.total-summary.completed-summary.upcoming)+'. Проверь доступные даты до окончания ЛТ.</p>':'')+
   (summary.completed+summary.upcoming>summary.total?'<p class="hlt-alert">Количество введений превышает заданное. Проверь план.</p>':'')+
   (['active','planned'].includes(course.status)&&extra.some(e=>e.status==='planned'&&e.administrationOutcome!=='not-given'&&e.date>=localToday()&&e.date>(courseProgress(state,course,localToday()).finalDate||''))?'<p class="hlt-alert">Дополнительное введение выходит за границы ЛТ. Проверь план и выданные направления.</p>':'')+
   (chemoWarningsFor(state,course).length?'<div class="hlt-alert">'+chemoWarningsFor(state,course).map(w=>'<p>'+esc(w)+'</p>').join('')+'</div>':'')+'</div>';
}

function renderCtvOptions(form,group='',state=null){
 const select=form.querySelector('#ctv-quick');
 const matching=schemesForDiagnosis(group,state);
 const label=!group?'Сначала выбери диагноз (МКБ-10)':
   matching.length?'Выбрать CTV для '+group+' ('+matching.length+')':'Для '+group+' пока нет CTV в справочнике';
 const manual=form.classList?.contains('compact-course-form')===true;
 select.innerHTML='<option value=""'+(manual?' hidden disabled':'')+'>'+esc(label)+'</option>'+
   matching.map(x=>'<option value="'+esc(x.name)+'">'+esc(x.name)+'</option>').join('')+
   (manual&&group?'<option value="'+MANUAL_CTV+'">Ввести вручную…</option>':'');
 select.disabled=manual?!group:!matching.length;
 const current=form.elements.ctv.value;
 const editing=form.classList?.contains('compact-course-editor-form')===true;
 const unmatched=Boolean(editing&&current&&!matching.some(x=>x.name===current));
 if(unmatched){
   const option=form.ownerDocument.createElement('option');
   option.value=current;option.textContent=current+' · сохранённая схема';select.append(option);
   select.disabled=false;
 }
 select.value=manual&&group&&form.dataset.ctvManual==='true'?MANUAL_CTV:matching.some(x=>x.name===current)||unmatched?current:'';
 if(editing&&form.dataset.ctvManual!=='true'){
   const box=form.querySelector('.course-ctv-manual');
   if(box){box.hidden=!unmatched;box.classList.toggle('hidden',!unmatched);}
 }
 return matching;
}
export function wireCtv(form,{existing=false,getState=()=>null}={}){
 const select=form.querySelector('#ctv-quick'),notice=form.querySelector('#ctv-dose-suggestion');
 const ctvField=form.elements.ctv,fracField=form.elements.total,rodField=form.elements.dose,sodField=form.elements.sod;
 const boost=form.elements.boost,boostWrap=form.querySelector('#ctv-boost-wrap');
 let manualTouched=false,basis='rod',previousGroup='';
 const manualBox=form.querySelector('.course-ctv-manual');
 const manualEnabled=()=>Boolean(manualBox&&form.dataset.ctvManual==='true');
 const saveTemplate=form.elements.saveCtvTemplate;
 const calcNote=form.querySelector('.course-ctv-calculation-note');
 function showManual(active){
   if(!manualBox)return;
   form.dataset.ctvManual=String(active);
   manualBox.hidden=!active;manualBox.classList.toggle('hidden',!active);
   ctvField.required=active;
   saveTemplate.disabled=!active||form.classList.contains('compact-course-editor-form');
   if(!active)saveTemplate.checked=false;
   if(calcNote)calcNote.textContent='';
   if(!active){rodField.setCustomValidity('');sodField.setCustomValidity('');}
 }
 function calculate(){
   if(!manualEnabled())return;
   const zoneCount=manualDoseZones({diagnosis:form.elements.diagnosis.value,ctv:ctvField.value,boost:boost.checked},getState()).length;
   const result=calculateManualDose({total:fracField.value,rod:rodField.value,sod:sodField.value,basis,zoneCount});
   const target=basis==='rod'?sodField:rodField;
   const source=basis==='rod'?rodField:sodField;
   rodField.setCustomValidity('');sodField.setCustomValidity('');
   if(result.error)source.setCustomValidity(result.error);
   target.value=result.error?'':result.value;
   if(calcNote)calcNote.textContent=result.error||result.warning||'';
 }
 const norm=x=>String(x??'').replace(/\s/g,'').replace(/\./g,',');
 function updateBoostVisibility(){
   const available=courseIsBreast(form.elements.diagnosis.value);
   boostWrap.classList.toggle('hidden',!available);
   if(!available)boost.checked=false;
 }
 for(const field of [fracField,rodField,sodField])field.addEventListener('input',()=>{
   manualTouched=true;
   if(manualEnabled()){
    if(field===rodField)basis='rod';else if(field===sodField)basis='sod';
    calculate();
   }
   showSuggestion(false);
 });
 function apply(suggestion){
   fracField.value=suggestion.fractions==null?'':String(suggestion.fractions);
   rodField.value=suggestion.rodText;
   sodField.value=suggestion.sodText;
   showSuggestion(false);
 }
 function showSuggestion(tryAuto=false){
   const diagnosis=form.elements.diagnosis.value,ctv=ctvField.value.trim();
   const existingScheme=schemeByName(ctv,getState());
   if(ctvConflict(diagnosis,ctv,getState())){
     notice.innerHTML='<p class="ctv-caution">Этот CTV относится к '+esc(existingScheme.group)+', а выбран '+esc(ctvGroupFor(diagnosis))+'. Выбери подходящий CTV или исправь название.</p>';
     return;
   }
   const suggestion=ctvSuggestion(diagnosis,ctv,{boost:boost.checked,state:getState()});
   if(!suggestion){
     if(manualEnabled()){notice.innerHTML='';return;}
     notice.innerHTML=!diagnosis?'<p class="muted">Выбери диагноз МКБ-10 — список CTV зависит от него.</p>':
       '<p class="muted">Для этого CTV нет согласованного шаблона. Значения фракций, РОД и СОД введи вручную.</p>';
     return;
   }
   if(tryAuto&&!existing&&!manualTouched){apply(suggestion);return;}
   const matches=Number(fracField.value)===suggestion.fractions &&
     norm(rodField.value)===norm(suggestion.rodText) && norm(sodField.value)===norm(suggestion.sodText);
   const zoneRows=suggestion.zones.map(z=>
     '<div class="ctv-zone-row"><b>'+esc(z.label)+'</b><span>РОД '+(z.rod==null?'—':asDoseText(z.rod))+' Гр · СОД '+(z.sod==null?'—':asDoseText(z.sod))+' Гр</span></div>').join('');
   notice.innerHTML='<div class="ctv-suggest-details"><b>'+esc(suggestion.name)+(suggestion.boost?' · с интегрированным бустом':'')+'</b>'+
     '<span>'+suggestion.fractions+' фракций · РОД '+esc(suggestion.rodText||'—')+' Гр · СОД '+esc(suggestion.sodText||'—')+' Гр</span>'+
     (suggestion.zones.length>1?'<div class="ctv-zones">'+zoneRows+'</div>':'')+
     '<small>Источник: '+esc(suggestion.source)+'. Параметры взяты из шаблона, проверь их перед сохранением; это не клиническое подтверждение дозы.</small>'+ 
     (suggestion.discrepancies?.length?'<small class="ctv-caution">Внимание: СОД отличается от РОД × фракции: '+esc(suggestion.discrepancies.join('; '))+'</small>':'')+
     (matches?'<span class="ctv-applied">Поля соответствуют шаблону</span>':
       '<small class="ctv-caution">Поля отличаются от шаблона. Чтобы заполнить их заново, выбери CTV в списке.</small>')+
     '</div>';
 }
 boost.addEventListener('change',()=>{
   const suggestion=ctvSuggestion(form.elements.diagnosis.value,ctvField.value,{boost:boost.checked,state:getState()});
   if(manualEnabled()){calculate();showSuggestion(false);}
   else if(suggestion&&!manualTouched)apply(suggestion);
   else showSuggestion(false);
 });
 select.onchange=()=>{
   if(manualBox&&select.value===MANUAL_CTV){
    if(!manualEnabled()){
     if(!form.classList.contains('compact-course-editor-form')){ctvField.value='';rodField.value='';sodField.value='';}
     basis='rod';manualTouched=true;
    }
    showManual(true);showSuggestion(false);ctvField.focus();return;
   }
   if(manualEnabled()){showManual(false);if(!form.classList.contains('compact-course-editor-form')){ctvField.value='';rodField.value='';sodField.value='';}}
   if(!select.value){showSuggestion(false);return;}
   showManual(false);
   ctvField.value=select.value;
   // Choosing a CTV explicitly fills the editor; changes reach storage only on Save.
   // Existing courses are not modified merely by opening the editor.
   const suggestion=ctvSuggestion(form.elements.diagnosis.value,ctvField.value,{boost:boost.checked,state:getState()});
   if(suggestion){manualTouched=false;apply(suggestion);}
   else showSuggestion(false);
 };
 ctvField.addEventListener('change',()=>{
   if(manualEnabled()){calculate();showSuggestion(false);return;}
   renderCtvOptions(form,ctvGroupFor(form.elements.diagnosis.value),getState());showSuggestion(true)
 });
 return {onDiagnosis(group){
   updateBoostVisibility();
   if(manualEnabled()&&group!==previousGroup){saveTemplate.checked=false;calculate();}
   previousGroup=group;
   renderCtvOptions(form,group,getState());
   showSuggestion(false);
 }};
}

export function createPatientUI({getState,commitState,renderApp,notice,onDischargeRequest=()=>{},onOpenCard=()=>{},getSort=()=> 'order',onSortChange=()=>{},onPersonCreated=()=>{}}){
 let selectedId=null,editor=null,pending=null,search='',statusFilter='all',createIsland=null,createIslandLoading=null,compactEditorCleanup=null;
 const expandedChemoCourses=new Set();
 const people=()=>getState().people||[];
 const selected=()=>people().find(p=>p.id===selectedId);
 function closeEditor(){
   compactEditorCleanup?.();compactEditorCleanup=null;
   el('patient-editor').classList.remove('patient-create-island','compact-course-editor');
   editor=null;pending=null;
   el('patient-editor').innerHTML='';el('patient-editor').classList.add('hidden');
   el('patient-preview').innerHTML='';el('patient-preview').classList.add('hidden');
 }
 function selectPerson(id){
   if(selectedId!==id)expandedChemoCourses.clear();
   selectedId=id;
   closeEditor();
   render();
   onOpenCard();
 }
 function personRows(){
   const rows=registerRows(getState(),{search,filter:statusFilter,sort:getSort()});
   const info=registerStats(getState(),rows);
   el('patient-register-count').textContent='Показано: '+info.shownRows+' строк · '+info.shownPeople+' пациентов (всего '+info.people+')';
   const th=[
    ['ID','id'],['ФИО','name'],['Курс','course'],['Ds','dx'],['CTV','ctv'],
    ['Установка','machine'],['ЭЛН','eln'],['Телефон','phone'],['Примечания','notes'],
    ['ЛТ / ХЛТ','type'],['Начало ЛТ','start'],['Статус','status'],
    ['Фракций','fractions'],['Учтено по датам','progress'],['РОД, Гр','rod'],['СОД, Гр','sod'],
    ['Первое ХТ','chemo'],['Конец ЛТ (план)','end'],['Действия','actions']
   ];
   const header='<thead><tr>'+th.map(([label,key])=>
    '<th scope="col" class="reg-'+key+'">'+esc(label)+'</th>').join('')+'</tr></thead>';
   const td=(text,klass='',title='')=>'<td class="'+klass+'"'+(title?' title="'+esc(title)+'"':'')+'>'+text+'</td>';
   const blank='<span class="reg-empty">—</span>';
   const val=v=>v?esc(String(v)):blank;
   const day=v=>v?esc(datestr(v)):blank;
   const statusCls=s=>s==='На лечении'?'reg-status-active':s==='Ожидает начала'?'reg-status-planned':s==='В архиве'?'reg-status-archived':s==='Завершён'?'reg-status-done':s==='Досрочно завершён'?'reg-status-early':'reg-status-none';
   const body=rows.map(row=>{
     const pid=esc(row.personId),cid=esc(row.courseId),arch=row.archived;
     const pname='<div class="reg-person-wrap"><button type="button" class="reg-person-open" data-table-action="open" data-person-id="'+pid+'">'+esc(row.name)+'</button>'+ 
      '<button type="button" class="reg-menu-button" data-table-action="menu" data-person-id="'+pid+'" data-course-id="'+cid+'" aria-label="Действия с '+(row.courseId?'курсом':'пациентом')+'" title="Другие действия">⋯</button></div>';
     const diagnosis=row.diagnosis?'<b>'+esc(row.diagnosis)+'</b>':blank;
     const ctv=row.ctv?esc(row.ctv)+(row.boost?'<small class="reg-boost">+ буст</small>':''):blank;
     const record=people().find(p=>p.id===row.personId),course=getState().patients.find(c=>c.id===row.courseId);
     const actions='<div class="reg-actions"><button type="button" data-table-action="edit-person" data-person-id="'+pid+'" title="Изменить ЭЛН, телефон, ФИО или примечания">Данные</button>'+
      (row.courseId&&!row.earlyCompleted?'<button type="button" data-table-action="edit-course" data-person-id="'+pid+'" data-course-id="'+cid+'" title="Редактировать курс лечения">Курс</button>':
       '')+
      (!record?.archived?'<button type="button" data-table-action="add-course" data-person-id="'+pid+'">+ Курс</button>':'')+
      '<button type="button" data-table-action="archive-person" data-person-id="'+pid+'">'+(record?.archived?'Восстановить пациента':'В архив пациента')+'</button>'+
      (course?'<button type="button" data-table-action="archive-course" data-person-id="'+pid+'" data-course-id="'+cid+'">'+(course.status==='archived'?'Восстановить курс':'В архив курс')+'</button>':'')+
      '</div>';
     const cells=[
      td(esc(row.id),'reg-id'),
      td(pname,'reg-name'),
      td(val(row.courseName),'reg-course'),
      td(diagnosis,'reg-dx',row.diagnosisName),
      td(ctv,'reg-ctv'),
      td(val(row.machine),'reg-machine'),
      td(elnBadge(row.eln),'reg-eln'),
      td(val(row.phone),'reg-phone'),
      td(val(row.notes),'reg-notes',row.notes),
      td(val(row.treatmentType),'reg-type'),
      td(day(row.start),'reg-start'),
      td('<span class="reg-status '+statusCls(row.status)+'">'+esc(row.status)+'</span>','reg-status-cell'),
      td(row.total==null?blank:String(row.total),'reg-number'),
      td(val(row.progress),'reg-progress'),
      td(val(row.rod),'reg-dose'),
      td(val(row.sod),'reg-dose'),
      td(day(row.chemoDate),'reg-chemo'),
      td(day(row.plannedEnd),'reg-end'),
      td(actions,'reg-actions-cell')
     ];
     return '<tr class="register-row '+(row.personId===selectedId?'reg-selected':'')+
      '" data-person-id="'+pid+'" data-course-id="'+cid+'">'+cells.join('')+'</tr>';
   }).join('');
   el('patient-list').innerHTML=rows.length?
    '<table class="patient-register-table" style="--notes-column-width:'+notesColumnWidth(rows.map(row=>row.notes))+'px"><caption class="sr-only">Список пациентов и курсов лечения</caption>'+
    header+'<tbody>'+body+'</tbody></table>':
    '<p class="reg-no-results">Ничего не найдено. Измени поиск или фильтр.</p>';
 }

 function detail(){
   const p=selected();
   const discharge=el('patient-card-discharge');
   if(discharge)discharge.disabled=!dischargeCourses().length&&!canDischargeWithoutCourse();
   el('patient-detail').classList.toggle('hidden',!p);
   if(!p){el('patient-detail').innerHTML='';return;}
   const cs=coursesFor(getState(),p.id).slice().sort((a,b)=>a.start.localeCompare(b.start));
   const personEditing=editor?.kind==='person-edit'&&editor.personId===p.id;
   // Preserve unsaved inline fields if another part of the app re-renders.
   if(personEditing&&el('patient-detail').querySelector?.('#patient-person-form'))return;
   if(editor?.kind==='course-edit'&&editor.personId===p.id&&el('patient-detail').querySelector?.('.inline-course-form'))return;
   const patientOverview=
    '<div class="patient-header"><div><h3>'+esc(p.name)+'</h3><p>'+esc(p.id)+' '+(p.archived?'· В архиве':'· Карточка активна')+'</p></div><div class="patient-header-actions">'+
    '<button type="button" class="patient-card-edit-icon" data-p-action="edit" aria-label="Редактировать данные пациента" title="Редактировать данные пациента">'+cardPencil+'</button></div></div>'+
    '<div class="patient-info patient-bento-info"><span class="patient-bento-phone"><b>Телефон</b><span>'+esc(p.phone||'—')+'</span></span><span class="patient-bento-eln"><b>ЭЛН</b><span>'+elnBadge(p.eln)+'</span></span><span class="full"><b>Примечание</b><span>'+esc(p.notes||'—')+'</span></span></div>';
   const detailRoot=el('patient-detail');
   const previousWidths=previousCourseRingOffsets(detailRoot);
   detailRoot.innerHTML=(personEditing?personInlineForm(p):patientOverview)+
    '<div class="patient-courses-title"><h3>Схема лечения</h3></div>'+
    (cs.length?cs.map(c=>
       '<div class="course-card" data-course-card-id="'+esc(c.id)+'"><div class="course-heading"><div><b>'+esc(c.courseName)+'</b></div><span class="course-type'+(c.treatmentType==='ХЛТ'?' course-type-hlt':'')+'">'+esc(c.treatmentType||'ЛТ')+'</span><span class="course-status">'+esc(stat(c))+'</span>'+
       ((c.status==='early_completed'||c.status==='archived'&&c.previousStatus==='early_completed')?'':'<button type="button" class="patient-card-edit-icon" data-c-action="edit" data-course-id="'+esc(c.id)+'" aria-label="Редактировать курс" title="Редактировать курс">'+cardPencil+'</button>')+
       '</div>'+
       '<div class="course-facts course-bento-facts">'+
       '<span class="course-fact-diagnosis"><b>Диагноз · МКБ-10</b><span>'+esc(c.diagnosis||'—')+'</span></span>'+
       '<span class="course-fact-ctv"><b>Схема лечения · CTV</b><span>'+esc(currentCtvName(getState(),c)||'—')+(c.boost?' · Буст':'')+'</span></span>'+
       '<span class="course-fact-machine"><b>Аппарат</b><span>'+esc(c.machine)+'</span></span>'+
       '<span class="course-fact-period"><b>Даты лечения</b><span>'+ (c.start?esc(datestr(c.start)):'—')+' — '+esc(datestr(courseProgress(getState(),c,localToday()).finalDate))+'</span><small>Окончание по плану</small></span>'+
       '<span class="course-dose-tile"><b>РОД, Гр</b><span>'+esc(fieldText(c,'rod')||'—')+'</span></span>'+
       '<span class="course-dose-tile"><b>СОД, Гр</b><span>'+esc(fieldText(c,'sod')||'—')+'</span></span>'+
       '<span class="course-dose-tile"><b>Фракции</b><span>'+esc(c.total)+'</span></span></div>'+
       (zoneSummary(c).length?'<div class="course-zone-details">'+zoneSummary(c).map(z=>'<span>'+esc(z.label)+': '+(z.rod==null?'—':asDoseText(z.rod))+' / '+(z.sod==null?'—':asDoseText(z.sod))+' Гр (РОД / СОД)</span>').join('')+'</div>':'')+
       courseProgressMarkup(getState(),c,expandedChemoCourses.has(c.id))+
       (c.treatmentType==='ХЛТ'?'<div id="course-chemo-'+esc(c.id)+'" class="course-chemo-reveal'+(expandedChemoCourses.has(c.id)?' is-expanded':'')+'" aria-hidden="'+!expandedChemoCourses.has(c.id)+'"'+(expandedChemoCourses.has(c.id)?'':' inert')+'><div class="course-chemo-reveal-inner">'+chemoCourseMarkup(getState(),c)+'</div></div>':'')+'</div>'
      ).join(''):'<div class="patient-empty">У этого пациента пока нет курсов.'+(!p.archived?' Добавить первый можно в разделе «Все пациенты / архив».':'')+'</div>');
   animateCourseRingUpdates(detailRoot,previousWidths);
 }
 function render(){
   el('patient-sort').value=getSort();
   if(selectedId&&!people().some(p=>p.id===selectedId))selectedId=null;
   personRows();detail();
 }
 function personForm(p,{wizard=false}={}){
   const eln=p?.eln||'';
   return '<h3>'+(p?'Редактирование пациента':'Новый пациент')+'</h3><form id="'+(wizard?'patient-create-person-form':'patient-person-form')+'" class="patient-form">'+
    '<label>ФИО <input name="name" value="'+esc(p?.name||'')+'" required maxlength="100"></label>'+
    '<label>ЭЛН <select name="eln" class="eln-select '+elnClass(eln)+'">'+opts([['','Не выбрано'],['Да','Да'],['Нет','Нет']],eln)+'</select></label>'+
    '<label>Телефон <input name="phone" type="tel" inputmode="tel" autocomplete="off" placeholder="+7 (999) 123-45-67" value="'+esc(formatPhoneRU(p?.phone||''))+'" maxlength="18"></label>'+
    '<label class="wide">Примечания <textarea name="notes" maxlength="500" rows="3">'+esc(p?.notes||'')+'</textarea></label>'+
    (wizard?'<div class="patient-form-actions patient-create-form-actions"><button type="button" data-create-cancel>Отмена</button><button type="button" class="primary" data-create-person-save>Сохранить</button><button type="button" class="patient-create-next" data-create-next>Далее</button></div>':
     '<div class="patient-form-actions"><button type="submit" class="primary">Сохранить</button><button type="button" id="patient-edit-cancel">Отмена</button></div>')+
    '</form>';
 }
 function personInlineForm(p){
   const eln=p?.eln||'';
   // Edit the existing summary area, never create a second form below courses.
   return '<form id="patient-person-form" class="patient-detail-inline-form" aria-label="Редактирование данных пациента">'+
    '<div class="patient-header"><div class="patient-inline-name">'+
    '<label>ФИО <input name="name" value="'+esc(p.name)+'" required maxlength="100"></label>'+
    '<p>'+esc(p.id)+' '+(p.archived?'· В архиве':'· Карточка активна')+'</p></div>'+
    '<div class="patient-header-actions"><button type="submit" class="primary">Сохранить</button>'+
    '<button type="button" id="patient-edit-cancel">Отмена</button></div></div>'+
    '<div class="patient-info patient-info-editing">'+
    '<label>Телефон<input name="phone" type="tel" inputmode="tel" autocomplete="off" placeholder="+7 (999) 123-45-67" value="'+esc(formatPhoneRU(p.phone||''))+'" maxlength="18"></label>'+
    '<label>ЭЛН<select name="eln" class="eln-select '+elnClass(eln)+'">'+opts([['','Не выбрано'],['Да','Да'],['Нет','Нет']],eln)+'</select></label>'+
    '<label class="full">Примечание<textarea name="notes" maxlength="500" rows="2">'+esc(p.notes||'')+'</textarea></label>'+
    '</div></form>';
 }
 function courseForm(c,person,{wizard=false,compact=false}={}){
   const d=c||{courseName:'Курс '+(coursesFor(getState(),person.id).length+1),diagnosis:'',ctv:'',machine:'Halcyon-kV',start:'',total:wizard||compact?'':20,dose:null,sod:null,displayDose:false,treatmentType:'ЛТ',status:'planned',notes:''};
   const dose=fieldText(d,'rod');
   const sod=fieldText(d,'sod');
   const currentName=c?currentCtvName(getState(),c):'';
   const renamedNote=c&&currentName!==d.ctv?
    '<small class="muted wide course-ctv-rename-note">В справочнике это CTV теперь называется «'+esc(currentName)+'». В курсе хранится прежнее название; его изменение требует отдельного подтверждения, а дозы не меняются автоматически.</small>':'';
   return '<h3>'+(c?'Редактирование курса':'Новый курс')+' · <span data-create-person-name>'+esc(person.name)+'</span></h3><form id="'+(wizard?'patient-create-course-form':'patient-course-form')+'" class="patient-form">'+
    '<label>Название курса / этапа <input name="courseName" value="'+esc(d.courseName)+'" maxlength="80" required></label>'+
    '<label>Тип лечения <select name="treatmentType">'+opts(TREATMENT_TYPES.map(x=>[x,x]),d.treatmentType)+'</select></label>'+
    diagnosisPicker(d.diagnosis)+
    '<label class="wide">CTV / область лечения <select id="ctv-quick" aria-label="Выбрать CTV из справочника"></select>'+
    '<input name="ctv" value="'+esc(d.ctv||'')+'" maxlength="100" placeholder="Можно выбрать выше или вписать вручную"></label>'+renamedNote+ 
    '<label id="ctv-boost-wrap" class="patient-tt wide hidden"><input name="boost" type="checkbox" '+(d.boost?'checked':'')+'> Буст (интегрированное облучение, C50, 15 фракций)</label>'+ 
    '<div id="ctv-dose-suggestion" class="ctv-dose-suggestion wide" aria-live="polite"></div>'+
    '<label>Аппарат <select name="machine" required>'+(d.machine?'':'<option value="" selected disabled>Выбери аппарат</option>')+opts(MACHINES.map(x=>[x,x]),d.machine)+'</select></label>'+
    '<label>Начало ЛТ (можно оставить пустым) <input name="start" type="date" value="'+esc(d.start||'')+'"></label>'+
    '<label>РОД, Гр <input name="dose" type="text" inputmode="decimal" maxlength="36" value="'+esc(dose)+'"'+(wizard||compact?'':' placeholder="2,67 / 3,2"')+'></label>'+
    '<label>СОД, Гр <input name="sod" type="text" inputmode="decimal" maxlength="36" value="'+esc(sod)+'"'+(wizard||compact?'':' placeholder="40,05 / 48"')+'></label>'+
    '<label>Количество фракций <input name="total" type="number" min="1" max="100" value="'+esc(d.total)+'" required></label>'+
    '<label class="patient-tt"><input name="displayDose" type="checkbox" '+(d.displayDose?'checked':'')+'> Показывать накопленную дозу вместо номера фракции</label>'+
    '<label'+(wizard?' hidden class="hidden"':'')+'>Статус <select name="status">'+opts(Object.entries(COURSE_STATUSES).filter(([key])=>key!=='early_completed'),d.status)+'</select></label>'+
    '<div id="chemo-fields" class="hlt-fields wide hidden"><h4>План введений ХТ</h4>'+
    '<label>Количество введений ХТ <input name="chemoCount" type="number" min="1" max="52" value="'+esc(d.chemo?.count||'')+'" placeholder="Укажи количество"></label>'+
    '<label id="chemo-manual-date" class="hidden">Дата первого введения ХТ (C50) <input name="chemoFirstDate" type="date" value="'+esc(d.chemo?.mode==='manual'?d.chemo.firstDate||'':'')+'"></label>'+
    '<div id="chemo-auto-note" class="hlt-auto-note hidden"></div>'+
    '<label id="chemo-reanchor-wrap" class="hlt-reanchor hidden"><input name="chemoReanchor" type="checkbox"> Пересчитать дату первого ХТ по первому сеансу ЛТ</label>'+
    '<p class="muted wide">Все последующие введения — с интервалом в 7 дней от первого. Направление на кровь создаётся автоматически за один календарный день до каждой ХТ. Число введений задаёшь ты.</p>'+
    '</div>'+
    '<label class="wide">Примечания к курсу <textarea name="notes" maxlength="500" rows="3">'+esc(d.notes||'')+'</textarea></label>'+
    '<div class="patient-hlt-note wide">Даты ХТ — административный план, а не подтверждение проведения или медицинское назначение. Перед сохранением проверь их и направления на анализы.</div>'+
    (wizard?'<div class="patient-form-actions wide patient-create-form-actions"><button type="button" data-create-back>Назад</button><button type="submit" class="primary">Сохранить</button></div>':
     '<div class="patient-form-actions wide"><button type="submit" class="primary">Сохранить</button><button type="button" id="patient-edit-cancel">Закрыть</button></div>')+
    '</form>';
 }
 async function edit(kind,courseId=null){
   const creating=kind==='person-create',s=getState(),p=creating?null:selected();
   if(!creating&&!p){notice('Сначала выбери пациента.');return;}
   const wasPersonEditing=editor?.kind==='person-edit';
   closeEditor();
   if(wasPersonEditing)detail();
   // Creating a new patient is independent of the currently selected card.
   // Hide that card and clear the row selection before showing the blank form.
   if(creating){selectedId=null;personRows();detail();}
   editor={kind,personId:creating?null:p.id,courseId:creating?null:courseId};
   const course=!creating&&courseId?s.patients.find(x=>x.id===courseId):null;
   if(kind==='person-edit'){
     detail();
     const form=el('patient-person-form');
     wirePatientFields(form);
     form.onsubmit=submitPerson;
     el('patient-edit-cancel').onclick=()=>{closeEditor();detail();};
     form.elements.name?.focus?.();
     el('patient-detail').scrollIntoView?.({block:'nearest',behavior:'smooth'});
     return;
   }
   // Load the same optional compact course component as patient creation.
   // Keep the legacy mobile editor and a working fallback if loading fails.
   const ticket=editor;
   let compose=null,placeInline=null;
   if(kind.startsWith('course')&&globalThis.matchMedia?.('(min-width:701px)').matches){
     try{
       const component=await import('./patient-create-island.mjs?v=15');
       compose=component.setupCompactCourse;placeInline=component.placeCompactCourseInCard;
     }
     catch(error){console.warn('Compact course editor unavailable',error);}
     if(editor!==ticket)return;
   }
   const html=creating?personForm(null):courseForm(course,p,{compact:Boolean(compose)});
   el('patient-editor').innerHTML=html;
   let inlineCard=null;
   if(compose){
     try{
       const form=el('patient-course-form');
       compactEditorCleanup=compose(form,{editing:true});
       const card=kind==='course-edit'&&course&&placeInline?
         [...el('patient-detail').querySelectorAll('[data-course-card-id]')].find(n=>n.dataset.courseCardId===course.id):null;
       if(card){
         const dispose=compactEditorCleanup;
         const restore=placeInline(form,card);
         compactEditorCleanup=()=>{dispose?.();restore();};
         inlineCard=card;
         el('patient-editor').innerHTML='';
       }else el('patient-editor').classList.add('patient-create-island','compact-course-editor');
     }catch(error){
       compactEditorCleanup?.();compactEditorCleanup=null;
       console.warn('Compact course composition failed; using original editor',error);
       el('patient-editor').innerHTML=courseForm(course,p);
     }
   }
   el('patient-editor').classList.toggle('hidden',Boolean(inlineCard));
   el('patient-edit-cancel').onclick=()=>{closeEditor();detail();};
   if(kind.startsWith('person')){const form=el('patient-person-form');wirePatientFields(form);form.onsubmit=submitPerson;form.elements.name?.focus?.();}
   else {
     const form=el('patient-course-form');
     const ctvControl=wireCtv(form,{existing:Boolean(course),getState});
     const chemoControl=wireChemo(form,course,getState);
     wireDiagnosis(form,group=>{ctvControl.onDiagnosis(group);chemoControl.update();});
     chemoControl.update();
     form.onsubmit=submitCourse;
   }
   if(inlineCard)inlineCard.scrollIntoView({block:'nearest',behavior:'smooth'});
   else el('patient-editor').scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 function showPreview(result,description,details='',afterCommitId=null,isNewPerson=false){
   if(result.error){notice(result.error);return;}
   pending={state:result.state,personId:afterCommitId||selectedId,isNewPerson};
   el('patient-preview').innerHTML='<h3>Предварительный просмотр</h3><p>'+description+'</p>'+details+
    '<p class="safety-note">Изменения касаются только демонстрационного расписания. Это не подтверждение лечебного плана, дозы или фактического проведения процедуры.</p>'+
    '<div class="preview-actions"><button type="button" id="patient-confirm" class="primary">Подтвердить</button><button type="button" id="patient-cancel">Отмена</button></div>';
   el('patient-preview').classList.remove('hidden');
   el('patient-confirm').onclick=()=>{
     if(!pending)return;
     const next=pending.state,personId=pending.personId,isNewPerson=pending.isNewPerson;
     closeEditor();
     selectedId=personId;
     commitState(next);
     if(isNewPerson){
       // A saved new patient is always visible in the first position.
       search='';statusFilter='all';
       el('patient-search').value='';
       el('patient-status-filter').value='all';
       onPersonCreated();
     }
     renderApp();
     if(isNewPerson){
       const listScroller=el('patient-list').closest?.('.scroll');
       if(listScroller)listScroller.scrollTop=0;
     }
     notice('Изменения карточки сохранены');
   };
   el('patient-cancel').onclick=()=>{pending=null;el('patient-preview').classList.add('hidden');};
   el('patient-preview').scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 function submitPerson(event){
   event.preventDefault();
   if(!editor||!['person-create','person-edit'].includes(editor.kind))return;
   const data=Object.fromEntries(new FormData(event.currentTarget));
   const isNew=editor.kind==='person-create';
   const s=getState();
   const result=isNew?createPersonDraft(s,data):updatePersonDraft(s,editor.personId,data);
   if(result.error){notice(result.error);return;}
   const personId=result.entry.id;
   closeEditor();
   selectedId=personId;
   commitState(result.state);
   if(isNew){
     search='';statusFilter='all';
     el('patient-search').value='';
     el('patient-status-filter').value='all';
     onPersonCreated();
   }
   renderApp();
   if(isNew){
     const listScroller=el('patient-list').closest?.('.scroll');
     if(listScroller)listScroller.scrollTop=0;
   }
   notice(isNew?'Пациент добавлен':'Данные пациента сохранены');
 }
 function submitCourse(event){
   event.preventDefault();
   if(!editor||!['course-create','course-edit'].includes(editor.kind))return;
   const form=event.currentTarget,data=Object.fromEntries(new FormData(form));
   data.displayDose=form.elements.displayDose.checked;
   data.boost=form.elements.boost.checked;
   data.chemoReanchor=form.elements.chemoReanchor.checked;
   const state=getState();
   const result=editor.kind==='course-create'?
     createCourseDraft(state,editor.personId,data):updateCourseDraft(state,editor.courseId,data);
   if(result.error){notice(result.error);return;}
   // Keep the existing administrative overlap warnings, without requiring a
   // second confirmation. Explicit Save is the only action that commits data.
   const before=state.patients.find(c=>c.id===result.entry.id);
   const plannedDays=c=>c.start?[...schedule(c,result.state,addDays(c.start,200))]
     .filter(([,value])=>value.kind==='session').map(([date])=>date):[];
   const newDates=new Set(plannedDays(result.entry));
   const overlaps=result.state.patients
     .filter(c=>c.personId===result.entry.personId&&c.id!==result.entry.id&&['active','planned'].includes(c.status))
     .filter(c=>plannedDays(c).some(date=>newDates.has(date)))
     .map(c=>c.courseName);
   const warnings=[];
   if(overlaps.length)warnings.push('Проверь совпадающие даты с курсами: '+overlaps.join(', '));
   if(before&&before.machine!==result.entry.machine)warnings.push('При смене аппарата проверь расписание переводов');
   if(result.chemoWarnings?.length)warnings.push('Проверь план ХТ и анализов: '+result.chemoWarnings.join('; '));
   const personId=editor.personId;
   closeEditor();
   selectedId=personId;
   commitState(result.state);
   renderApp();
   notice('Курс сохранён'+(warnings.length?'. '+warnings.join('. '):''));
 }
 function archivePerson(){
   const p=selected();if(!p)return;
   const result=setPersonArchivedDraft(getState(),p.id,!p.archived);
   showPreview(result,p.archived?'Восстановить карточку и снова показывать её курсы в календаре?':'Архивировать карточку? Все её курсы будут скрыты из активного календаря без удаления данных.','',p.id);
 }
 function archiveCourse(courseId){
   const c=getState().patients.find(x=>x.id===courseId);
   if(!c)return;
   const result=setCourseArchivedDraft(getState(),courseId,c.status!=='archived');
   const prev=previewCourse(getState(),result.state,courseId);
   showPreview(result,c.status==='archived'?'Восстановить курс в его прежнем статусе?':'Архивировать курс? История событий останется сохранена.',
    '<p>В календаре до изменения: '+prev.old.length+' плановых дат; после: '+prev.next.length+'.</p>',selectedId);
 }
 let earlyUI=null;
 function dischargeCourses(){
   const p=selected();
   return !p||p.archived?[]:coursesFor(getState(),p.id).filter(c=>['active','planned'].includes(c.status));
 }
 function canDischargeWithoutCourse(){
   const p=selected();
   return Boolean(p&&!p.archived&&!coursesFor(getState(),p.id).length);
 }
 function requestCardDischarge(courseId){
   const course=dischargeCourses().find(c=>c.id===courseId);
   if(!course){notice('Нет незавершённого курса для выписки.');return;}
   const today=localToday(),progress=courseProgress(getState(),course,today);
   if(progress.finalDate&&progress.finalDate<=today)onDischargeRequest(course.id);
   else earlyUI?.openDischarge(course.id);
 }
 function openCardDischarge(){
   if(editor||pending){notice('Сначала сохрани или отмени редактирование.');return;}
   const candidates=dischargeCourses();
   if(!candidates.length&&canDischargeWithoutCourse()){
     const p=selected();
     showPreview(setPersonArchivedDraft(getState(),p.id,true),'Выписать пациента без курса лечения? Карточка будет перемещена в архив. Лечение не будет отмечено проведённым.','',p.id);
     return;
   }
   if(!candidates.length){notice('Нет незавершённого курса для выписки.');return;}
   if(candidates.length===1){requestCardDischarge(candidates[0].id);return;}
   const dialog=el('patient-discharge-course-dialog'),select=el('patient-discharge-course-select');
   if(!dialog?.showModal||!select)return;
   select.innerHTML='<option value="">Выбери курс</option>'+candidates.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.courseName)+' · '+esc(c.machine)+' · '+esc(datestr(c.start))+'</option>').join('');
   dialog.showModal();
 }
 function setup(){
   earlyUI=setupEarlyDischargeUI({getState,commitState,renderApp,notice,selectPerson,
     editCourse:courseId=>edit('course-edit',courseId),addCourse:()=>edit('course-create')});
   const discharge=el('patient-card-discharge'),chooser=el('patient-discharge-course-dialog'),chooserForm=el('patient-discharge-course-form');
   if(discharge)discharge.onclick=openCardDischarge;
   if(chooserForm)chooserForm.onsubmit=event=>{
     event.preventDefault();
     const courseId=el('patient-discharge-course-select').value;
     if(!courseId)return;
     chooser.close();requestCardDischarge(courseId);
   };
   const chooserCancel=el('patient-discharge-course-cancel');
   if(chooserCancel)chooserCancel.onclick=()=>chooser.close();
   el('patient-new').onclick=()=>createNew(el('patient-new'));
   el('patient-search').oninput=e=>{search=e.target.value;personRows();};
   el('patient-status-filter').onchange=e=>{statusFilter=e.target.value;personRows();};
   el('patient-sort').onchange=e=>{onSortChange(e.target.value);};
   el('patient-list').onclick=e=>{
     const button=e.target.closest('[data-table-action]');
     const row=e.target.closest('tr[data-person-id]');
     const personId=button?.dataset.personId||row?.dataset.personId;
     if(!personId)return;
     const action=button?.dataset.tableAction||'open';
     if(action==='menu'){
       const rect=button.getBoundingClientRect();
       earlyUI?.openMenu({personId,courseId:button.dataset.courseId,x:rect.right,y:rect.bottom});
       return;
     }
     selectPerson(personId);
     if(action==='edit-person')edit('person-edit');
     else if(action==='edit-course')edit('course-edit',button.dataset.courseId);
     else if(action==='add-course')edit('course-create');
     else if(action==='archive-person')archivePerson();
     else if(action==='archive-course')archiveCourse(button.dataset.courseId);
     else el('patient-detail').scrollIntoView({block:'start',behavior:'smooth'});
   };
   el('patient-detail').onclick=e=>{
     const btn=e.target.closest('[data-p-action],[data-c-action]');
     if(!btn)return;
     if(btn.dataset.cAction==='chemo-details'){
       const id=btn.dataset.courseId,panel=btn.closest('.course-card')?.querySelector('.course-chemo-reveal');
       if(!panel)return;
       const expanded=btn.getAttribute('aria-expanded')!=='true';
       if(expanded)expandedChemoCourses.add(id);else expandedChemoCourses.delete(id);
       btn.setAttribute('aria-expanded',String(expanded));
       panel.setAttribute('aria-hidden',String(!expanded));panel.inert=!expanded;
       panel.classList.toggle('is-expanded',expanded);
       return;
     }
     if(btn.dataset.pAction==='edit')edit('person-edit');
     if(btn.dataset.pAction==='archive')archivePerson();
     if(btn.dataset.pAction==='add-course')edit('course-create');
     if(btn.dataset.cAction==='edit')edit('course-edit',btn.dataset.courseId);
     if(btn.dataset.cAction==='discharge')onDischargeRequest(btn.dataset.courseId);
     if(btn.dataset.cAction==='archive')archiveCourse(btn.dataset.courseId);
   };
   render();
 }
 function commitCreatedFromIsland({state:next,person,withCourse,warnings}){
   closeEditor();
   selectedId=person.id;
   // Same one-action commit path as the existing new-person form, but when
   // course data was supplied both drafts have been validated as ONE state.
   commitState(next);
   search='';statusFilter='all';
   el('patient-search').value='';
   el('patient-status-filter').value='all';
   onPersonCreated();
   renderApp();
   const listScroller=el('patient-list').closest?.('.scroll');
   if(listScroller)listScroller.scrollTop=0;
   notice(withCourse?'Пациент и курс сохранены'+(warnings?.length?'. Проверь план ХТ и анализов: '+warnings.join('; '):''):'Пациент добавлен');
 }
 function createNew(source){
   const dialog=el('patient-create-dialog');
   // Fail-safe: older browsers and isolated tests still get the existing
   // working patient editor, never a broken main calendar at startup.
   const legacy=()=>{onOpenCard();edit('person-create');};
   if(!dialog||typeof dialog.showModal!=='function'){legacy();return;}
   if(createIsland){createIsland.open(source);return;}
   // Deliberately lazy: a visual effect must not become a mandatory module
   // in the application's startup dependency graph.
   if(createIslandLoading)return createIslandLoading;
   createIslandLoading=import('./patient-create-island.mjs?v=15').then(({createPatientCreationIsland})=>{
     createIsland=createPatientCreationIsland({
       dialog,getState,notice,
       personMarkup:()=>personForm(null,{wizard:true}),
       courseMarkup:person=>courseForm(null,person,{wizard:true}),
       bindPerson:form=>wirePatientFields(form),
       bindCourse:form=>{
         const ctvControl=wireCtv(form,{existing:false,getState});
         const chemoControl=wireChemo(form,null,getState);
         wireDiagnosis(form,group=>{ctvControl.onDiagnosis(group);chemoControl.update()});
         chemoControl.update();
       },
       createPerson:createPersonDraft,createCourse:createCourseWithCatalogDraft,
       onSaved:commitCreatedFromIsland
     });
     createIsland.open(source);
   }).catch(error=>{
     console.error('Patient creation island unavailable; using original form',error);
     if(dialog.open){try{dialog.close();}catch{}}
     notice('Открыт обычный редактор пациента');legacy();
   }).finally(()=>{createIslandLoading=null;});
   return createIslandLoading;
 }
 function editPerson(id){
   if(!people().some(person=>person.id===id))return;
   selectPerson(id);
   edit('person-edit');
 }
 function reset(){expandedChemoCourses.clear();earlyUI?.close();createIsland?.close({force:true,immediate:true});selectedId=null;search='';statusFilter='all';el('patient-search').value='';el('patient-status-filter').value='all';el('patient-sort').value='order';closeEditor();}
 return {setup,render,selectPerson,editPerson,createNew,openContextMenu:(request)=>earlyUI?.openMenu(request),reset,
  isEditing:()=>Boolean(editor||pending||createIsland?.isOpen)};
}
