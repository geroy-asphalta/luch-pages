// Read-only print projection; never changes the calendar state or selection.
import {addDays,pretty,schedule,labAt,machineAt,MACHINES,weekBounds} from './planner.mjs';
import {isWorkingDay} from './work-calendar.mjs';
import {calendarRosterRows} from './calendar-roster-rows.mjs';
import {calendarContact} from './calendar-contact.mjs';
import {currentCtvName} from './ctv-display.mjs';
import {localToday,radiationSessionCompletion} from './course-progress.mjs';
import {chemoAdministrationState} from './chemo-administration.mjs';
import {createDialogZoomMotion} from './dialog-zoom-motion.mjs?v=1';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fullDate=d=>d.split('-').reverse().join('.');
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
export function printDates(start,end){
 if(!validDate(start)||!validDate(end)||start>end)return [];
 const out=[];
 for(let d=start;d<=end&&out.length<=366;d=addDays(d,1))out.push(d);
 return out.length<=366?out:[];
}
export function printRoster(state,sort='order'){
 const people=new Map((state.people||[]).map(p=>[p.id,p]));
 const courses=(state.patients||[]).filter(p=>['active','planned'].includes(p.status)&&!people.get(p.personId)?.archived)
   .map(p=>({...p,name:people.get(p.personId)?.name||p.name}));
 return calendarRosterRows(state,courses,{sort});
}
export function printCell(state,row,date,plan,today){
 if(row.noCourse)return {text:'',classes:!isWorkingDay(state,date)?'rest':''};
 const entry=plan.get(date),lab=labAt(state,row.id,date);
 const events=(state.events||[]).filter(e=>e.patientId===row.id&&e.date===date&&e.type==='chemo');
 const chemo=events.find(e=>['planned','administered','given','cancelled'].includes(e.status));
 const outcome=chemoAdministrationState(chemo,today);
 const marks=[],classes=[];
 if(!isWorkingDay(state,date))classes.push('rest');
 if(entry){
  marks.push(entry.kind==='maintenance'?'ТО':entry.kind==='breakdown'?'!':String(entry.label??''));
  if(entry.kind==='skip')classes.push('skip');
  if(entry.kind==='maintenance')classes.push('maintenance');
  if(entry.kind==='breakdown')classes.push('breakdown');
  if(entry.final){classes.push('final');marks.push('Ф');}
  if(entry.beforeMaintenance)marks.push('до ТО');
  const completion=radiationSessionCompletion(entry,date,today);
  if(completion.source==='confirmed')marks.push('✓');
  else if(completion.source==='calendar')marks.push('✓*');
 }
 if(lab){classes.push('lab');marks.push(lab==='issued'?'К✓':'К');}
 if(chemo){classes.push('chemo');marks.push(outcome==='cancelled'||outcome==='not-given'?'ХТ×':outcome==='confirmed'?'ХТ✓':outcome==='assumed'?'ХТ*':'ХТ');}
 if((state.transfers||[]).some(t=>t.patientId===row.id&&t.date===date))marks.push('↗ '+machineAt(row,state,date));
 return {text:marks.filter(Boolean).join('\n'),classes:classes.join(' ')};
}
export function buildPrintCalendar(state,rows,ids,{start,end,monochrome=false,notes=false,phones=false,today=localToday()}={}){
 const dates=printDates(start,end),chosen=rows.filter(p=>ids.has(p.personId));
 if(!dates.length||!chosen.length)return '';
 const plans=new Map(chosen.map(p=>[p.id,p.noCourse?new Map():schedule(p,state,end)]));
 // The legend follows only the printed roster. Keep the key if an actual
 // printed chemotherapy event remains on a course whose type has changed.
 const courseIds=new Set(chosen.filter(p=>!p.noCourse).map(p=>p.id));
 const hasChemo=chosen.some(p=>!p.noCourse&&p.treatmentType==='ХЛТ')||
  (state.events||[]).some(e=>courseIds.has(e.patientId)&&e.type==='chemo'&&
   ['planned','administered','given','cancelled'].includes(e.status)&&e.date>=start&&e.date<=end);
 const chemoLegend=hasChemo?'ХТ — введение; ХТ× — отмена/не проведено; ':'';

 // Keep the date cells legible even with extra contact columns. The
 // column widths are shared by preview and the physical print document.
 const daysPerSheet=notes&&phones?10:notes||phones?12:14;
 const extraCols=(phones?'<col class="print-phone-col">':'')+(notes?'<col class="print-notes-col">':'');
 const extraHeads=(phones?'<th scope="col">Телефон</th>':'')+(notes?'<th scope="col">Примечание</th>':'');
 const sections=[];
 const dow=['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
 for(let i=0;i<dates.length;i+=daysPerSheet){
  const part=dates.slice(i,i+daysPerSheet);
  const headers=part.map(d=>'<th class="'+(!isWorkingDay(state,d)?'rest':'')+'">'+pretty(d)+'<small>'+dow[new Date(d+'T00:00:00Z').getUTCDay()]+'</small></th>').join('');
  const body=chosen.map(row=>{
   const contact=calendarContact(state,row);
   const meta=[row.noCourse?'Без курса':currentCtvName(state,row),row.treatmentType].filter(Boolean).join(' · ');
   const contactCells=(phones?'<td class="print-phone">'+esc(contact.phone||'—')+'</td>':'')+
    (notes?'<td class="print-notes">'+esc(contact.notes||'—')+'</td>':'');
   const cells=part.map(d=>{const cell=printCell(state,row,d,plans.get(row.id),today);return '<td class="'+cell.classes+'">'+esc(cell.text)+'</td>';}).join('');
   return '<tr data-print-person="'+esc(row.personId)+'"><td class="print-person"><strong>'+esc(row.name)+'</strong><small>'+esc(meta)+'</small></td>'+contactCells+cells+'</tr>';
  }).join('');
  sections.push('<section class="print-sheet"><h2>ЛУЧ · Расписание</h2><p>'+fullDate(part[0])+' — '+fullDate(part.at(-1))+' · '+ids.size+' пациентов</p><table><colgroup><col class="print-person-col">'+extraCols+part.map(()=>'<col>').join('')+'</colgroup><thead><tr><th>Пациент</th>'+extraHeads+headers+'</tr></thead><tbody>'+body+'</tbody></table><p class="print-legend">К — анализ крови; К✓ — направление выдано; '+chemoLegend+'✓ — подтверждено; * — учёт по календарю, не подтверждение; Ф — последняя плановая фракция; ТО — обслуживание; ! — поломка; ↗ — перевод. Плановое расписание, не лечебное назначение.</p></section>');
 }
 return '<div class="calendar-print-document'+(monochrome?' monochrome':'')+(phones?' has-phone':'')+(notes?' has-notes':'')+'">'+sections.join('')+'</div>';
}
export function setupCalendarPrintUI({getState,getSort=()=> 'order',getFilter=()=>'',doc=document,win=window}){
 const el=id=>doc.getElementById(id);
 const dialog=el('calendar-print-dialog'),button=el('calendar-print-open');
 if(!dialog||!button)return;
 const motion=createDialogZoomMotion({dialog,button,win});
 const start=el('print-start'),end=el('print-end'),machine=el('print-machine'),search=el('print-search');
 const list=el('print-people'),summary=el('print-selection'),preview=el('print-preview'),error=el('print-error'),print=el('print-confirm'),view=el('print-preview-open');
 let state,rows=[],chosen=new Set(),markup='';
 function clearPreview(){markup='';preview.replaceChildren();preview.hidden=true;print.disabled=true;}
 function visibleGroups(){
  const groups=new Map(),dates=printDates(start.value,end.value),q=search.value.trim().toLocaleLowerCase('ru');
  for(const row of rows){
   if(machine.value&& (row.noCourse||!(dates.length?dates.some(d=>machineAt(row,state,d)===machine.value):row.machine===machine.value)))continue;
   if(q&&!String(row.name).toLocaleLowerCase('ru').includes(q)&&!String(row.personId).toLocaleLowerCase('ru').includes(q))continue;
   const g=groups.get(row.personId)||{id:row.personId,name:row.name,info:new Set()};
   g.info.add(row.noCourse?'Без курса':[row.machine,row.treatmentType].filter(Boolean).join(' · '));groups.set(g.id,g);
  }
  return [...groups.values()];
 }
 function update(){
  const dates=printDates(start.value,end.value),count=chosen.size;
  summary.textContent='Выбрано: '+count+' из '+new Set(rows.map(r=>r.personId)).size;
  error.textContent=!dates.length?'Укажи корректный период (до 366 дней).':!count?'Выбери хотя бы одного пациента.':'';
  view.disabled=!dates.length||!count;
  clearPreview();
 }
 function draw(){
  list.replaceChildren();
  for(const g of visibleGroups()){
   const label=doc.createElement('label'),check=doc.createElement('input'),text=doc.createElement('span'),sub=doc.createElement('small');
   check.type='checkbox';check.checked=chosen.has(g.id);check.dataset.printPerson=g.id;check.setAttribute('aria-label',g.name);
   text.textContent=g.name;sub.textContent=[...g.info].join(' / ');text.append(sub);
   check.onchange=()=>{check.checked?chosen.add(g.id):chosen.delete(g.id);update();};
   label.append(check,text);list.append(label);
  }
  if(!list.children.length)list.textContent='Нет пациентов по выбранным условиям.';
  update();
 }
 function open(){
  state=getState();rows=printRoster(state,getSort());chosen=new Set();
  const today=localToday();
  start.value=today;end.value=addDays(today,13);search.value='';machine.value=getFilter()||'';
  for(const g of visibleGroups())chosen.add(g.id);
  draw();motion.open();
 }
 for(const name of MACHINES){const opt=doc.createElement('option');opt.value=name;opt.textContent=name;machine.append(opt);}
 button.onclick=open;
 el('print-close').onclick=()=>motion.close();
 el('print-cancel').onclick=()=>motion.close();
 dialog.addEventListener('close',()=>{clearPreview();list.replaceChildren();rows=[];chosen.clear();state=null;});
 for(const field of [start,end,machine,search])field.addEventListener('input',draw);
 el('print-select-all').onclick=()=>{for(const g of visibleGroups())chosen.add(g.id);draw();};
 el('print-select-none').onclick=()=>{for(const g of visibleGroups())chosen.delete(g.id);draw();};
 dialog.querySelectorAll('[data-print-range]').forEach(b=>b.onclick=()=>{
  const today=localToday(),week=weekBounds(today);
  if(b.dataset.printRange==='week'){start.value=week.start;end.value=addDays(week.start,6);}
  else if(b.dataset.printRange==='next'){start.value=addDays(week.start,7);end.value=addDays(week.start,13);}
  else{start.value=today.slice(0,7)+'-01';const d=new Date(start.value+'T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);end.value=d.toISOString().slice(0,10);}
  draw();
 });
 for(const id of ['print-color','print-notes','print-phones'])el(id).addEventListener('change',clearPreview);
 view.onclick=()=>{
  markup=buildPrintCalendar(state,rows,chosen,{start:start.value,end:end.value,monochrome:el('print-color').value==='bw',notes:el('print-notes').checked,phones:el('print-phones').checked});
  if(!markup)return;
  preview.innerHTML=markup;preview.hidden=false;print.disabled=false;preview.scrollIntoView({block:'nearest'});
 };
 print.onclick=()=>{
  if(!markup)return;
  doc.getElementById('calendar-print-output')?.remove();
  const output=doc.createElement('div');output.id='calendar-print-output';output.innerHTML=markup;
  doc.body.append(output);doc.body.classList.add('calendar-print-active');
  const cleanup=()=>{output.remove();doc.body.classList.remove('calendar-print-active');win.removeEventListener('afterprint',cleanup);};
  win.addEventListener('afterprint',cleanup,{once:true});
  try{win.print();}catch(e){cleanup();error.textContent='Не удалось открыть окно печати.';}
 };
}
