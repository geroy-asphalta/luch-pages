// Optional two-step patient creation island. Loaded only when Add patient is pressed.
// All draft validation/planning comes from the existing patient-model and patient-ui.
// Never save the person on Next: Save is the one atomic commit for person + course.
const el=(root,selector)=>root.querySelector(selector);
const reduced=win=>{try{return win.matchMedia('(prefers-reduced-motion: reduce)').matches;}catch{return true;}};
const OPEN_MS=230,CLOSE_MS=170,STEP_MS=165;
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
 let stage=1,dirty=false,source=null,animation=null,timer=null,closing=false,token=0;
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
   data.displayDose=form.elements.displayDose.checked;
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
   const form=currentCourseForm();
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
