// Floating note editor anchored to a calendar cell, outside the scrolling table.
// The patient note is shared across courses; course-specific notes remain read-only here.
import {updatePersonNotesDraft} from './patient-model.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({
 '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));
const editableRow=(calendar,personId,courseId)=>[...calendar.querySelectorAll('tr[data-person-id]')]
 .find(row=>row.dataset.personId===personId&&row.dataset.courseId===courseId)
 ?.querySelector('td.calendar-notes [data-calendar-note-open]')||null;

// All coordinates are viewport-relative; the table's geometry is never changed.
export function notePanelPosition(anchor,width,height,viewport){
 const {left=0,top=0,width:vw,height:vh}=viewport;
 const margin=10,clamp=(n,min,max)=>Math.max(min,Math.min(n,Math.max(min,max)));
 const x=clamp(anchor.left,left+margin,left+vw-width-margin);
 const y=clamp(anchor.top,top+margin,top+vh-height-margin);
 return {left:x,top:y};
}

export function setupCalendarInlineNotes({
 calendar,getState,commitState,renderApp,notice,
 confirmDiscard=()=>window.confirm('Отменить несохранённое примечание?'),onClosed=()=>{}
}){
 const doc=calendar.ownerDocument||document,win=doc.defaultView||globalThis;
 let active=null,motion=null,motionTimer=null,panel=null,frame=null;
 const viewport=()=>({
  left:win.visualViewport?.offsetLeft||0,top:win.visualViewport?.offsetTop||0,
  width:win.visualViewport?.width||win.innerWidth||1024,
  height:win.visualViewport?.height||win.innerHeight||768
 });
 function currentAnchor(){
  const button=active&&editableRow(calendar,active.personId,active.courseId);
  const rect=button?.getBoundingClientRect?.();
  if(rect?.width&&rect.height)active.source=rect;
  return button;
 }
 function position(){
  if(!active||!panel||active.closing)return;
  currentAnchor();
  const v=viewport();
  panel.style.width=Math.max(0,Math.min(340,v.width-20))+'px';
  panel.style.maxHeight=Math.max(0,v.height-20)+'px';
  const p=notePanelPosition(active.source,panel.offsetWidth,panel.offsetHeight,v);
  panel.style.left=p.left+'px';panel.style.top=p.top+'px';
 }
 function queuePosition(){
  if(frame!==null)return;
  if(!win.requestAnimationFrame){position();return;}
  frame=win.requestAnimationFrame(()=>{frame=null;position();});
 }
 function removePanel(){
  stopMotion();
  if(frame!==null){win.cancelAnimationFrame?.(frame);frame=null;}
  doc.removeEventListener('scroll',queuePosition,true);
  win.removeEventListener?.('resize',queuePosition);
  win.visualViewport?.removeEventListener('resize',queuePosition);
  win.visualViewport?.removeEventListener('scroll',queuePosition);
  panel?.remove();panel=null;
 }
 function makePanel(){
  const element=doc.createElement('div');
  element.className='calendar-note-floating';
  element.setAttribute('role','dialog');
  element.setAttribute('aria-label','Примечание пациента');
  Object.assign(element.style,{
   position:'fixed',zIndex:'1400',boxSizing:'border-box',overflow:'auto',
   overscrollBehavior:'contain',padding:'11px',borderRadius:'18px',
   background:'var(--glass-floating, Canvas)',color:'var(--clinical-ink, CanvasText)',
   border:'1px solid var(--glass-stroke, GrayText)',
   boxShadow:'0 16px 48px rgba(0,0,0,.24), inset 0 1px 0 var(--glass-top, transparent)'
  });
  doc.body.append(element);
  doc.addEventListener('scroll',queuePosition,true);
  win.addEventListener?.('resize',queuePosition);
  win.visualViewport?.addEventListener('resize',queuePosition);
  win.visualViewport?.addEventListener('scroll',queuePosition);
  element.addEventListener('click',event=>{
   if(event.target.closest('[data-calendar-note-cancel]')){event.preventDefault();cancel();}
  });
  element.addEventListener('submit',event=>{
   if(!event.target.matches('[data-calendar-note-form]'))return;
   event.preventDefault();save();
  });
  element.addEventListener('keydown',event=>{
   if(event.key==='Escape'){
    event.preventDefault();event.stopPropagation();cancel();
   }else if(event.key==='Enter'&&(event.metaKey||event.ctrlKey)){
    event.preventDefault();save();
   }
  });
  return element;
 }
 // Only animate the editor, never the sticky table or its rows.
 function stopMotion(){
  const previous=motion;motion=null;
  if(motionTimer!==null){clearTimeout(motionTimer);motionTimer=null;}
  previous?.cancel?.();
 }
 function playMotion(form,source,reverse,onFinished=()=>{}){
  stopMotion();
  if(!form?.animate||win.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return false;
  const rect=form.getBoundingClientRect?.();
  if(!rect?.width||!rect.height)return false;
  const ratio=(from,to,fallback)=>from?Math.max(.18,Math.min(1,from/to)):fallback;
  const compact={transform:'translate3d('+((source?.left??rect.left)-rect.left)+'px,'+
   ((source?.top??rect.top)-rect.top)+'px,0) scale('+ratio(source?.width,rect.width,.85)+','+
   ratio(source?.height,rect.height,.28)+')',transformOrigin:'top left',opacity:.25,borderRadius:'8px'};
  const full={transform:'translate3d(0,0,0) scale(1,1)',transformOrigin:'top left',opacity:1,borderRadius:'18px'};
  const duration=reverse?180:240;
  let current;
  try{current=form.animate(reverse?[full,compact]:[compact,full],{
   duration,easing:reverse?'cubic-bezier(.4,0,.7,1)':'cubic-bezier(.18,1,.28,1)',fill:'both'
  });}catch{return false;}
  if(!current)return false;
  motion=current;
  const done=()=>{
   if(motion!==current)return;
   stopMotion();onFinished();
  };
  current.finished?.then(done,()=>{});
  motionTimer=setTimeout(done,duration+50);
  return true;
 }
 const isEditing=()=>Boolean(active);
 function beforeRender(){
  if(active&&panel&&!active.closing){
   active.text=panel.querySelector('textarea[name="patientNotes"]')?.value??active.text;
  }
 }
 function draw(){
  if(!active||!panel||active.closing)return;
  // The actual editor remains mounted even when the calendar is rebuilt.
  position();
 }
 function open(button){
  const td=button.closest('td.calendar-notes');
  const row=td?.closest('tr[data-person-id]');
  const personId=row?.dataset.personId,courseId=row?.dataset.courseId;
  const person=(getState().people||[]).find(item=>item.id===personId);
  if(!td||!person)return;
  if(active){
   if(active.closing)return;
   beforeRender();
   if(active.personId===personId&&active.courseId===courseId){
    panel?.querySelector('textarea[name="patientNotes"]')?.focus({preventScroll:true});return;
   }
   if(active.text!==active.expectedNotes&&!confirmDiscard())return;
   removePanel();
  }
  active={personId,courseId,text:String(person.notes??''),expectedNotes:String(person.notes??''),
   source:button.getBoundingClientRect()};
  const course=(getState().patients||[]).find(c=>c.id===courseId);
  const courseNote=String(course?.notes||'').trim();
  panel=makePanel();
  panel.innerHTML='<form class="calendar-note-inline-form" data-calendar-note-form>'+
   '<label class="calendar-note-edit-label">Примечание пациента'+
   '<textarea name="patientNotes" rows="3" maxlength="500" spellcheck="true" placeholder="Добавить примечание…">'+esc(active.text)+'</textarea></label>'+
   (courseNote?'<small class="calendar-note-course-hint">К курсу (только просмотр): '+esc(courseNote)+'</small>':'')+
   '<div class="calendar-note-form-actions">'+
   '<button type="submit" class="calendar-note-save">Сохранить</button>'+
   '<button type="button" data-calendar-note-cancel>Отмена</button></div>'+
   '<small class="calendar-note-shortcut">⌘/Ctrl + Enter — сохранить · Esc — отменить</small></form>';
  position();
  playMotion(panel,active.source,false);
  const input=panel.querySelector('textarea[name="patientNotes"]');
  input?.focus({preventScroll:true});
  try{input?.setSelectionRange(active.text.length,active.text.length)}catch{}
 }
 function closeEditor(afterClose=()=>{}){
  if(!active||active.closing)return;
  const closing=active;
  currentAnchor();
  closing.closing=true;
  const restoreFocus=panel?.contains(doc.activeElement);
  if(panel)panel.inert=true;
  const complete=()=>{
   if(active!==closing)return;
   removePanel();active=null;
   renderApp();
   if(restoreFocus)editableRow(calendar,closing.personId,closing.courseId)?.focus({preventScroll:true});
   queueMicrotask(onClosed);
   afterClose();
  };
  if(!playMotion(panel,closing.source,true,complete))complete();
 }
 function cancel(){closeEditor();}
 function save(){
  if(!active||active.closing)return;
  beforeRender();
  const outcome=updatePersonNotesDraft(getState(),active.personId,active.text,{
   expectedNotes:active.expectedNotes
  });
  if(outcome.error){notice(outcome.error);return;}
  if(outcome.changed)commitState(outcome.state);
  closeEditor(()=>notice(outcome.changed?'Примечание сохранено':'Примечание без изменений'));
 }
 calendar.addEventListener('click',event=>{
  const openButton=event.target.closest('[data-calendar-note-open]');
  if(openButton&&calendar.contains(openButton)){event.preventDefault();open(openButton);}
 });
 return {beforeRender,afterRender:draw,isEditing,abort:()=>{removePanel();active=null;}};
}
