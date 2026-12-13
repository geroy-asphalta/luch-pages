// Optional two-step patient creation island. Loaded only when Add patient is pressed.
// All draft validation/planning comes from the existing patient-model and patient-ui.
// Never save the person on Next: Save is the one atomic commit for person + course.
const el=(root,selector)=>root.querySelector(selector);
const reduced=win=>{try{return win.matchMedia('(prefers-reduced-motion: reduce)').matches;}catch{return true;}};
const OPEN_MS=230,CLOSE_MS=170,STEP_MS=165;
import {ICD_C_GROUPS,ICD_C_FAVORITES,ICD_C_LOOKUP} from './clinical-dictionaries.mjs';

// A search is only a preview. The existing diagnosis wiring receives an exact
// code only after an explicit selection; CTV and HLT keep their original logic.
export function icdPickerResults(query='',category=''){
 const raw=String(query).trim().toLocaleLowerCase('ru-RU');
 let code=raw.replace(/^с/,'c').replace(/\s/g,'');
 if(/^\d{2}(?:\.[0-9a-z]*)?$/.test(code))code='c'+code;
 const group=ICD_C_GROUPS.find(g=>g.code===category);
 if(group&&!raw)return [group,...group.subcodes];
 if(!raw){
  const rank=new Map(ICD_C_FAVORITES.map((x,i)=>[x,i]));
  return [...ICD_C_GROUPS].sort((a,b)=>(rank.get(a.code)??99)-(rank.get(b.code)??99)||a.code.localeCompare(b.code));
 }
 const matches=x=>x.code.toLowerCase().includes(code)||x.name.toLocaleLowerCase('ru-RU').includes(raw);
 return ICD_C_GROUPS.flatMap(g=>[g,...g.subcodes]).filter(matches);
}
function setupFloatingDiagnosis(form,legacy,make){
 const doc=form.ownerDocument,win=doc.defaultView;
 const box=make('div','course-compact-diagnosis');
 const trigger=make('button','course-compact-summary course-icd-trigger');
 trigger.type='button';trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');
 const caption=make('span','course-compact-caption','Диагноз · МКБ-10');
 const value=make('span','course-compact-value','Выбрать диагноз');
 trigger.append(caption,value);
 const popup=make('dialog','course-icd-popup');
 popup.setAttribute('aria-label','Выбор диагноза по МКБ-10');
 const head=make('div','course-icd-head');
 const title=make('h3','course-icd-title','Выбор диагноза');
 const close=make('button','course-icd-close','×');close.type='button';close.autofocus=true;close.setAttribute('aria-label','Закрыть выбор диагноза');
 head.append(title,close);
 const search=make('input','course-icd-search');search.type='search';search.placeholder='Код или название диагноза';search.autocomplete='off';search.setAttribute('aria-label','Поиск по МКБ-10');
 const favorites=make('div','course-icd-favorites');
 const nav=make('div','course-icd-nav');
 const back=make('button','course-icd-back','← Все категории');back.type='button';
 const status=make('span','course-icd-status');
 nav.append(back,status);
 const list=make('div','course-icd-results');list.setAttribute('role','group');list.setAttribute('aria-label','Результаты поиска МКБ-10');
 popup.append(head,search,favorites,nav,list);
 // Keep the original hidden input, finder and summary inside the form so
 // wireDiagnosis remains the single authoritative commit path.
 legacy.hidden=true;legacy.classList.add('hidden');
 box.append(trigger,legacy,popup);
 let category='',motion=null,timer=null,closing=false;
 function stop(){
  if(timer!==null){win.clearTimeout(timer);timer=null;}
  const old=motion;motion=null;old?.cancel?.();
 }
 function draw(){
  const q=search.value.trim(),items=icdPickerResults(q,category);
  favorites.hidden=Boolean(q||category);back.hidden=!category;
  status.textContent=q?'Результаты поиска':category?'Уточнение диагноза · '+category:'Все категории МКБ-10';
  list.replaceChildren();
  if(!items.length){list.append(make('p','course-icd-empty','Ничего не найдено. Проверь код или название.'));return;}
  for(const entry of items){
   const expandable=Boolean(entry.subcodes?.length)&&!(category===entry.code&&!q);
   const button=make('button','course-icd-item');button.type='button';button.dataset.icdCode=entry.code;
   button.setAttribute('aria-pressed',String(form.elements.diagnosis.value===entry.code));
   button.append(make('span','course-icd-code',entry.code),make('span','course-icd-name',entry.name),
    make('span','course-icd-arrow',expandable?'›':form.elements.diagnosis.value===entry.code?'✓':''));
   button.addEventListener('click',()=>{if(closing)return;if(expandable)enterGroup(entry.code);else commit(entry.code);});
   list.append(button);
  }
  list.scrollTop=0;
 }
 function enterGroup(code){
  const group=ICD_C_GROUPS.find(g=>g.code===code);
  if(!group)return;
  if(!group.subcodes.length){commit(code);return;}
  category=code;search.value='';draw();
 }
 for(const code of ICD_C_FAVORITES){
  const button=make('button','course-icd-favorite',code);button.type='button';
  button.dataset.icdFavorite=code;button.title=ICD_C_LOOKUP.get(code)?.name||code;
  button.addEventListener('click',()=>{if(!closing)enterGroup(code);});favorites.append(button);
 }
 function animate(reverse,done){
  stop();
  if(reduced(win)||!popup.animate){done();return;}
  const a=trigger.getBoundingClientRect(),b=popup.getBoundingClientRect();
  if(!a.width||!a.height||!b.width||!b.height){done();return;}
  const mini={transform:'translate3d('+(a.left-b.left)+'px,'+(a.top-b.top)+'px,0) scale('+Math.min(1,a.width/b.width)+','+Math.min(1,a.height/b.height)+')',transformOrigin:'top left',opacity:.25};
  const full={transform:'translate3d(0,0,0) scale(1,1)',transformOrigin:'top left',opacity:1};
  const duration=reverse?170:230;
  let m;
  try{m=popup.animate(reverse?[full,mini]:[mini,full],{duration,easing:reverse?'cubic-bezier(.4,0,.7,1)':'cubic-bezier(.18,1,.28,1)',fill:'both'});}catch{done();return;}
  motion=m;
  const finish=()=>{if(motion!==m)return;stop();done();};
  m.finished?.then(finish,()=>{});timer=win.setTimeout(finish,duration+70);
 }
 function dismiss(){
  if(!popup.open||closing)return;
  closing=true;
  animate(true,()=>{popup.close();trigger.setAttribute('aria-expanded','false');closing=false;trigger.focus({preventScroll:true});});
 }
 function commit(code){
  if(closing||!ICD_C_LOOKUP.has(code))return;
  const finder=legacy.querySelector('#diagnosis-search');
  finder.value=code;
  finder.dispatchEvent(new win.Event('input',{bubbles:true}));
  // Exact-code search invokes existing setChoice synchronously.
  dismiss();
 }
 trigger.addEventListener('click',()=>{
  if(popup.open||closing)return;
  category='';search.value='';draw();
  popup.showModal();trigger.setAttribute('aria-expanded','true');
  animate(false,()=>{});
  if(!win.matchMedia('(pointer:coarse)').matches)search.focus({preventScroll:true});
  else close.focus({preventScroll:true});
 });
 search.addEventListener('input',event=>{event.stopPropagation();category='';draw();});
 search.addEventListener('keydown',event=>{
  if(event.key!=='Enter')return;
  event.preventDefault();event.stopPropagation();
  const raw=search.value.trim().toUpperCase().replace(/^С/,'C').replace(/\s/g,'');
  const code=/^\d{2}(?:\.[0-9A-Z]+)?$/.test(raw)?'C'+raw:raw;
  const exact=ICD_C_LOOKUP.get(code);
  if(exact){if(exact.subcodes?.length)enterGroup(code);else commit(code);}
 });
 back.addEventListener('click',()=>{category='';search.value='';draw();});
 close.addEventListener('click',dismiss);
 popup.addEventListener('cancel',event=>{event.preventDefault();event.stopPropagation();dismiss();});
 popup.addEventListener('click',event=>{if(event.target===popup){
  const r=popup.getBoundingClientRect();
  if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dismiss();
 }});
 return {box,value,dispose:()=>{stop();if(popup.open)popup.close();}};
}

// UI-only composition: move existing controls, never clone named fields.
// Clinical wiring and FormData still operate on exactly the original nodes.
export function setupCompactCourse(form,{editing=false}={}){
 const doc=form.ownerDocument;
 const label=name=>form.elements[name]?.closest('label');
 const course=label('courseName'),treatment=label('treatmentType'),diagnosis=form.querySelector('.icd-field');
 const scheme=label('ctv'),boost=form.querySelector('#ctv-boost-wrap'),suggestion=form.querySelector('#ctv-dose-suggestion');
 const machine=label('machine'),start=label('start'),total=label('total'),rod=label('dose'),sod=label('sod');
 const status=label('status'),displayDose=label('displayDose'),chemo=form.querySelector('#chemo-fields');
 const notes=label('notes'),warning=form.querySelector('.patient-hlt-note'),actions=form.querySelector('.patient-form-actions');
 if(![course,treatment,diagnosis,scheme,boost,suggestion,machine,start,total,rod,sod,status,displayDose,chemo,notes,warning,actions].every(Boolean))return ()=>{};
 const make=(tag,cls,text='')=>{
  const node=doc.createElement(tag);node.className=cls;if(text)node.textContent=text;return node;
 };
 const group=(cls,...nodes)=>{const box=make('div',cls);box.append(...nodes);return box;};
 function disclosure(cls,title,...nodes){
  const box=make('details','course-compact-details '+cls);
  const summary=make('summary','course-compact-summary');
  const caption=make('span','course-compact-caption',title),value=make('span','course-compact-value');
  summary.append(caption,value);box.append(summary,group('course-compact-body',...nodes));
  return {box,summary,value};
 }
 const select=form.elements.treatmentType;
 const segmented=make('div','course-compact-treatment');
 const segmentLabel=make('span','course-compact-label','Тип лечения');
 const segments=make('div','course-compact-segments');
 segments.setAttribute('role','group');segments.setAttribute('aria-label','Тип лечения');
 select.hidden=true;select.tabIndex=-1;
 const buttons=[...select.options].map(option=>{
  const button=make('button','course-compact-segment',option.textContent);
  button.type='button';button.dataset.courseTreatment=option.value;
  button.addEventListener('click',()=>{
   if(select.value===option.value)return;
   select.value=option.value;
   select.dispatchEvent(new doc.defaultView.Event('change',{bubbles:true}));
  });
  segments.append(button);return button;
 });
 const syncTreatment=()=>buttons.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.courseTreatment===select.value)));
 select.addEventListener('change',syncTreatment);syncTreatment();
 segmented.append(segmentLabel,select,segments);
 const diag=setupFloatingDiagnosis(form,diagnosis,make);
 const ctv=form.elements.ctv;
 const manualLabel=make('label','course-compact-manual-label','Схема лечения вручную');
 manualLabel.append(ctv);
 const textNode=[...scheme.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());
 if(textNode)textNode.textContent='Схема лечения · CTV';
 const saveLabel=make('label','patient-tt course-ctv-save');
 const saveTemplate=make('input','');saveTemplate.type='checkbox';saveTemplate.name='saveCtvTemplate';saveTemplate.disabled=true;
 saveLabel.append(saveTemplate,doc.createTextNode(' Сохранить схему в справочник CTV'));
 const manual=group('course-ctv-manual hidden',manualLabel,saveLabel);manual.hidden=true;
 if(editing){saveLabel.hidden=true;saveLabel.classList.add('hidden');}
 const calcNote=make('div','course-ctv-calculation-note');calcNote.setAttribute('aria-live','polite');
 // Keep the original clinical validation output, but show only actionable warnings.
 suggestion.classList.add('course-compact-warning','hidden');
 const doses=group('course-compact-doses',rod,sod,total);
 total.firstChild.textContent='Фракции';
 displayDose.classList.add('course-compact-dose-display');
 const boostText=[...boost.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());
 if(boostText)boostText.textContent=' Буст';
 const doseOptions=group('course-compact-dose-options',boost,displayDose);
 const doseRow=group('course-compact-dose-row',doses,doseOptions);
 const clinical=group('course-compact-card course-compact-clinical wide',diag.box,scheme,manual,doseRow,calcNote,suggestion);
 course.classList.add('course-compact-name');
 const replaceLabel=(node,text)=>{const part=[...node.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());if(part)part.textContent=text;};
 replaceLabel(course,'Курс / этап ');
 replaceLabel(label('chemoCount'),'Введений ХТ ');
 replaceLabel(label('chemoFirstDate'),'Дата введения ');
 form.elements.chemoCount.removeAttribute('placeholder');
 chemo.classList.add('course-compact-hlt');
 // Keep the original HLT inputs and controller; only the presentation moves.
 // The existing automatic-date preview stays available as a tooltip.
 chemo.append(warning);
 const identity=group('course-compact-identity wide',course,segmented,chemo);
 const schedule=group('course-compact-schedule wide',machine,start);
 if(!editing){
  status.hidden=true;status.classList.add('hidden');
  form.elements.status.value='planned';
  // Only the new-patient wizard hides these fields.
  notes.hidden=true;notes.classList.add('hidden');
 }else{
  form.classList.add('compact-course-editor-form');
  status.classList.add('wide');
  notes.classList.add('wide');
  const cancel=actions.querySelector('#patient-edit-cancel');
  if(cancel){cancel.textContent='Отмена';actions.prepend(cancel);}
 }
 form.append(identity,clinical,schedule,status,notes,actions);
 if(editing){const renamed=form.querySelector('.course-ctv-rename-note');if(renamed)clinical.insertBefore(renamed,manual);}
 treatment.remove();
 form.classList.add('compact-course-form');
 const update=()=>{
  const selected=form.querySelector('#diagnosis-selected')?.textContent||'';
  diag.value.textContent=form.elements.diagnosis.value?selected.replace(/^Выбрано:\s*/,''):'Выбрать диагноз';
  const caution=suggestion.querySelector('.ctv-caution');
  const hasTemplate=Boolean(suggestion.querySelector('.ctv-suggest-details'));
  const noTemplate=Boolean(ctv.value.trim()&&!hasTemplate&&suggestion.textContent.trim());
  suggestion.classList.toggle('hidden',!caution&&!noTemplate);
 };
 form.addEventListener('input',update);form.addEventListener('change',update);
 form.addEventListener('invalid',event=>{
  for(let parent=event.target.parentElement;parent&&parent!==form;parent=parent.parentElement)
   if(parent.tagName==='DETAILS')parent.open=true;
 },true);
 const observer=new doc.defaultView.MutationObserver(update);
 observer.observe(form.querySelector('#diagnosis-selected'),{childList:true,subtree:true,characterData:true});
 observer.observe(suggestion,{childList:true,subtree:true,characterData:true});
 update();
 return ()=>{observer.disconnect();diag.dispose();};
}

/* Compose the already wired compact editor into the original course card.
   Move the named fields, not copies; leave saved progress and timeline intact. */
export function placeCompactCourseInCard(form,card){
 const doc=form.ownerDocument;
 const label=name=>form.elements[name].closest('label');
 const node=(cls,...children)=>{const div=doc.createElement('div');div.className=cls;div.append(...children);return div;};
 const saved=[...card.childNodes];
 const progress=card.querySelector('.course-progress-bars');
 const timeline=card.querySelector('.course-chemo-reveal');
 const treatment=form.querySelector('.course-compact-treatment');
 const diag=form.querySelector('.course-compact-diagnosis');
 const scheme=form.querySelector('#ctv-quick').closest('label');
 const doseOptions=form.querySelector('.course-compact-dose-options');
 const manual=form.querySelector('.course-ctv-manual');
 const calc=form.querySelector('.course-ctv-calculation-note');
 const suggestion=form.querySelector('#ctv-dose-suggestion');
 const chemo=form.querySelector('#chemo-fields');
 const actions=form.querySelector('.patient-form-actions');
 const rename=form.querySelector('.course-ctv-rename-note');
 if(![progress,treatment,diag,scheme,doseOptions,manual,calc,suggestion,chemo,actions].every(Boolean))throw Error('Missing course editor controls');
 const tile=(field,cls)=>{field.classList.add('inline-course-tile',cls);return field;};
 const status=label('status'),count=label('chemoCount');
 status.classList.remove('wide');status.classList.add('inline-course-status');
 count.classList.add('inline-course-chemo-count');
 count.classList.toggle('hidden',form.elements.treatmentType.value!=='ХЛТ');
 const heading=node('course-heading inline-course-heading wide',label('courseName'),treatment,count,status);
 const facts=node('course-facts course-bento-facts inline-course-facts wide',
  tile(diag,'course-fact-diagnosis'),tile(scheme,'course-fact-ctv'),
  tile(label('machine'),'course-fact-machine'),tile(label('start'),'course-fact-period'),
  tile(label('dose'),'course-dose-tile'),tile(label('sod'),'course-dose-tile'),tile(label('total'),'course-dose-tile'));
 const notes=doc.createElement('details');notes.className='inline-course-notes wide';
 const summary=doc.createElement('summary');summary.textContent='Примечания к курсу';
 notes.append(summary,label('notes'));
 const body=node('inline-course-options wide',...(rename?[rename]:[]),manual,doseOptions,calc,suggestion);
 const chemoSection=node('inline-course-chemo wide',chemo);
 form.replaceChildren(heading,facts,body,progress,...(timeline?[timeline]:[]),chemoSection,notes,actions);
 form.classList.add('inline-course-form');
 card.classList.add('patient-create-island','compact-course-editor','is-course-editing');
 card.replaceChildren(form);
 return ()=>{
  card.replaceChildren(...saved);
  card.classList.remove('patient-create-island','compact-course-editor','is-course-editing');
 };
}

export function createPatientCreationIsland({
 dialog,doc=document,win=window,getState,personMarkup,courseMarkup,
 bindPerson,bindCourse,createPerson,createCourse,onSaved,notice
}={}){
 if(!dialog||typeof dialog.showModal!=='function')throw new Error('Patient wizard dialog is unavailable');
 const personStep=el(dialog,'[data-create-person-step]');
 const courseStep=el(dialog,'[data-create-course-step]');
 const discard=el(dialog,'[data-create-discard]');
 const closeButton=el(dialog,'[data-create-close]');
 const firstStep=el(dialog,'[data-create-indicator="1"]');
 const secondStep=el(dialog,'[data-create-indicator="2"]');
 if(!personStep||!courseStep||!discard||!closeButton)throw new Error('Patient wizard controls missing');
 let stage=1,dirty=false,source=null,animation=null,timer=null,closing=false,token=0,compactCleanup=null;
 const sourceRect=()=>{
  const r=source?.getBoundingClientRect?.();
  return r?.width>0&&r?.height>0?r:null;
 };
 const clearAnimation=()=>{
  ++token;
  if(timer!==null){win.clearTimeout(timer);timer=null;}
  if(animation){try{animation.cancel();}catch{}animation=null;}
  dialog.classList.remove('patient-create-is-animating');
 };
 function framePair(){
  const a=sourceRect(),b=dialog.getBoundingClientRect();
  if(!a||!b.width||!b.height)return null;
  const compact={transform:'translate3d('+(a.left-b.left)+'px,'+(a.top-b.top)+'px,0) scale('+
    Math.max(.07,Math.min(1,a.width/b.width))+','+
    Math.max(.07,Math.min(1,a.height/b.height))+')',
   transformOrigin:'top left',opacity:.30};
  const full={transform:'translate3d(0,0,0) scale(1,1)',
   transformOrigin:'top left',opacity:1};
  return [compact,full];
 }
 function animate(reverse,complete){
  if(reduced(win)||typeof dialog.animate!=='function')return false;
  const frames=framePair();
  if(!frames)return false;
  const duration=reverse?CLOSE_MS:OPEN_MS;
  let motion;
  try{motion=dialog.animate(reverse?frames.slice().reverse():frames,{
   duration,easing:reverse?'cubic-bezier(.4,0,.7,1)':'cubic-bezier(.18,1,.28,1)',fill:'both'
  });}catch{return false;}
  if(!motion)return false;
  animation=motion;dialog.classList.add('patient-create-is-animating');const current=++token;
  const finish=()=>{
   if(token!==current)return;
   clearAnimation();complete();
  };
  motion.finished?.then(finish,()=>{});
  timer=win.setTimeout(finish,duration+100);
  return true;
 }
 // One layout change, then a short compositor-only FLIP: unlike animating
 // CSS width every frame, this does not continuously reflow the large CTV form.
 function animateStepResize(previous){
  if(reduced(win)||typeof dialog.animate!=='function'||!previous)return;
  const after=dialog.getBoundingClientRect();
  if(!after.width||!after.height)return;
  const dx=previous.left-after.left,dy=previous.top-after.top;
  const scaleX=previous.width/after.width,scaleY=previous.height/after.height;
  if(Math.abs(dx)<1&&Math.abs(dy)<1&&Math.abs(scaleX-1)<.01&&Math.abs(scaleY-1)<.01)return;
  const frames=[
   {transform:'translate3d('+dx+'px,'+dy+'px,0) scale('+scaleX+','+scaleY+')',
    transformOrigin:'top left'},
   {transform:'translate3d(0,0,0) scale(1,1)',transformOrigin:'top left'}
  ];
  let motion;
  try{motion=dialog.animate(frames,{
   duration:STEP_MS,easing:'cubic-bezier(.18,1,.28,1)',fill:'both'
  });}catch{return;}
  if(!motion)return;
  animation=motion;
  dialog.classList.add('patient-create-is-animating');
  const current=++token;
  const finish=()=>{
   if(token!==current)return;
   clearAnimation();
  };
  motion.finished?.then(finish,()=>{});
  timer=win.setTimeout(finish,STEP_MS+80);
 }
 function focusSource(){
  const target=source?.isConnected===false?doc.getElementById('calendar-add-patient'):source;
  try{target?.focus?.({preventScroll:true});}catch{target?.focus?.();}
 }
 function resetMarkup(){
  compactCleanup?.();compactCleanup=null;
  el(dialog,'#patient-create-title').textContent='Добавить пациента';
  el(dialog,'#patient-create-subtitle').textContent='Данные пациента сохраняются только после нажатия «Сохранить».';
  el(dialog,'#patient-create-subtitle').hidden=false;
  dialog.setAttribute('aria-describedby','patient-create-subtitle');
  if(firstStep?.querySelector('b'))firstStep.querySelector('b').textContent='1';
  personStep.innerHTML='';courseStep.innerHTML='';
  personStep.classList.remove('hidden');
  courseStep.classList.add('hidden');
  discard.classList.add('hidden');dialog.classList.remove('is-course');
  firstStep?.classList.remove('is-current','is-complete');
  secondStep?.classList.remove('is-current');
  stage=1;dirty=false;source=null;closing=false;
 }
 function finishClose(){
  clearAnimation();
  if(dialog.open)dialog.close();
  focusSource();resetMarkup();
 }
 function close({force=false,immediate=false}={}){
  if(!dialog.open||closing)return;
  if(dirty&&!force){
   discard.classList.remove('hidden');
   discard.querySelector('[data-create-confirm-discard]')?.focus?.({preventScroll:true});
   return;
  }
  closing=true;clearAnimation();
  if(immediate||!animate(true,finishClose))finishClose();
 }
 function currentPersonForm(){return personStep.querySelector('form');}
 function currentCourseForm(){return courseStep.querySelector('form');}
 function personDraft(){
  const form=currentPersonForm();
  if(form.reportValidity&&!form.reportValidity())return null;
  const result=createPerson(getState(),Object.fromEntries(new FormData(form)));
  if(result.error){notice(result.error);return null;}
  return result;
 }
 function save({withCourse=false}={}){
  if(closing)return;
  const person=personDraft();
  if(!person)return;
  let state=person.state,warnings=[];
  if(withCourse){
   const form=currentCourseForm();
   if(!form||form.reportValidity&&!form.reportValidity())return;
   const data=Object.fromEntries(new FormData(form));
   // New courses begin as planned; createCourseDraft computes active/planned
   // from the existing first-scheduled-fraction algorithm, including holidays.
   data.status='planned';
   data.displayDose=form.elements.displayDose.checked;
   data.saveCtvTemplate=Boolean(form.elements.saveCtvTemplate?.checked&&!form.elements.saveCtvTemplate.disabled);
   data.boost=form.elements.boost.checked;
   data.chemoReanchor=form.elements.chemoReanchor.checked;
   const course=createCourse(state,person.entry.id,data);
   if(course.error){notice(course.error);return;}
   state=course.state;
   warnings=course.chemoWarnings||[];
  }
  // Write before animation, so even a failed/cancelled visual transition
  // never loses a successfully validated new patient.
  onSaved({state,person:person.entry,withCourse,warnings});
  dirty=false;close({force:true});
 }
 function displayStep(next){
  // Cancel an unfinished open morph before measuring the current size.
  clearAnimation();
  const previous=dialog.open?dialog.getBoundingClientRect():null;
  stage=next;
  el(dialog,'#patient-create-title').textContent=next===2?
   courseStep.querySelector('[data-create-person-name]')?.textContent||currentPersonForm()?.elements.name.value.trim()||'Пациент':
   'Добавить пациента';
  const subtitle=el(dialog,'#patient-create-subtitle');
  subtitle.hidden=next===2;
  subtitle.textContent=next===2?'':'Данные пациента сохраняются только после нажатия «Сохранить».';
  if(next===2)dialog.removeAttribute('aria-describedby');
  else dialog.setAttribute('aria-describedby','patient-create-subtitle');
  if(firstStep?.querySelector('b'))firstStep.querySelector('b').textContent=next===2?'✓':'1';
  personStep.classList.toggle('hidden',next!==1);
  courseStep.classList.toggle('hidden',next!==2);
  dialog.classList.toggle('is-course',next===2);
  firstStep?.classList.toggle('is-current',next===1);
  firstStep?.classList.toggle('is-complete',next===2);
  secondStep?.classList.toggle('is-current',next===2);
  firstStep?.setAttribute('aria-current',next===1?'step':'false');
  secondStep?.setAttribute('aria-current',next===2?'step':'false');
  discard.classList.add('hidden');
  dialog.querySelector('.patient-create-island-scroll')?.scrollTo?.({top:0,behavior:'instant'});
  animateStepResize(previous);
  const first=next===1?currentPersonForm()?.elements.name:currentCourseForm()?.elements.courseName;
  try{first?.focus?.({preventScroll:true});}catch{first?.focus?.();}
 }
 function next(){
  const result=personDraft();
  if(!result)return;
  if(!currentCourseForm()){
   courseStep.innerHTML=courseMarkup(result.entry);
   let form=currentCourseForm();
   try{compactCleanup=setupCompactCourse(form);}catch(error){
    console.warn('Compact course unavailable; using original course form',error);
    courseStep.innerHTML=courseMarkup(result.entry);form=currentCourseForm();
   }
   bindCourse(form);
   form.addEventListener('submit',event=>{event.preventDefault();save({withCourse:true});});
   courseStep.querySelector('[data-create-back]')?.addEventListener('click',()=>displayStep(1));
  }else{
   const heading=courseStep.querySelector('[data-create-person-name]');
   if(heading)heading.textContent=result.entry.name;
  }
  displayStep(2);
 }
 function open(trigger){
  if(dialog.open){if(closing)return false;currentPersonForm()?.elements.name?.focus?.();return true;}
  clearAnimation();resetMarkup();
  source=trigger||doc.getElementById('calendar-add-patient');
  personStep.innerHTML=personMarkup();
  const form=currentPersonForm();
  if(!form)throw new Error('Patient form missing');
  bindPerson(form);
  form.addEventListener('submit',event=>{event.preventDefault();save();});
  personStep.querySelector('[data-create-person-save]')?.addEventListener('click',()=>save());
  personStep.querySelector('[data-create-next]')?.addEventListener('click',next);
  personStep.querySelector('[data-create-cancel]')?.addEventListener('click',()=>close());
  dialog.showModal();
  firstStep?.classList.add('is-current');
  secondStep?.classList.remove('is-current');
  if(!animate(false,()=>{}))clearAnimation();
  try{form.elements.name?.focus?.({preventScroll:true});}catch{}
  return true;
 }
 closeButton.addEventListener('click',()=>close());
 discard.querySelector('[data-create-keep]')?.addEventListener('click',()=>{
  discard.classList.add('hidden');(stage===1?currentPersonForm():currentCourseForm())?.focus?.();
 });
 discard.querySelector('[data-create-confirm-discard]')?.addEventListener('click',()=>close({force:true}));
 dialog.addEventListener('input',()=>{dirty=true;discard.classList.add('hidden')});
 dialog.addEventListener('change',()=>{dirty=true;discard.classList.add('hidden')});
 dialog.addEventListener('cancel',event=>{event.preventDefault();close()});
 dialog.addEventListener('click',event=>{if(event.target===dialog)close()});
 dialog.addEventListener('close',()=>{if(!dialog.open&&!closing){clearAnimation();focusSource();resetMarkup()}});
 return {open,close,get isOpen(){return Boolean(dialog.open)},get step(){return stage}};
}
