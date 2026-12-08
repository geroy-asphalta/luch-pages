// Weekly read-only list of everyone whose LAST PLANNED fraction falls in
// the chosen Monday–Sunday week; independent of actual discharge confirmation.
import {addDays,weekBounds} from './planner.mjs';
import {localToday} from './course-progress.mjs';
import {dischargeTextReport,nextDischargeWeekStart} from './discharge-text-report.mjs';
import {createDialogZoomMotion} from './dialog-zoom-motion.mjs?v=1';
const el=id=>document.getElementById(id);
const shortDate=date=>date.slice(8,10)+'.'+date.slice(5,7);


// Optional visual enhancement. No new import enters the main application's
// dependency graph: when non-modal dialogs, measurements or animations fail,
// the established zoom dialog remains available.
export function createSafeDischargeIsland({
 dialog,button,doc=typeof document!=='undefined'?document:null,
 win=typeof window!=='undefined'?window:null
}={}){
 let opened=false,closing=false,motion=null,closeTimer=null,source=null;
 const motionAllowed=()=>!win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
 const stopMotion=()=>{
  if(closeTimer!==null){win?.clearTimeout?.(closeTimer);closeTimer=null;}
  if(motion){try{motion.cancel();}catch{}motion=null;}
 };
 const viewport=()=>({
  width:Math.min(win?.innerWidth??Infinity,win?.visualViewport?.width??Infinity,
   win?.screen?.width??Infinity),
  height:Math.min(win?.innerHeight??Infinity,win?.visualViewport?.height??Infinity,
   win?.screen?.height??Infinity)
 });
 const pickSource=()=>{
  const {width,height}=viewport();
  const visible=node=>{
   const rect=node?.getBoundingClientRect?.();
   return rect?.width>0&&rect?.height>0&&rect.bottom>0&&rect.right>0&&
    rect.top<height-8&&rect.left<width-8?node:null;
  };
  // Mobile's "export" command may be scrolled off screen; anchor to its
  // persistent "More" tab instead of rendering the island below the viewport.
  return visible(button)||visible(doc?.querySelector?.('[data-mobile-command="export"]'))||
   visible(doc?.querySelector?.('[data-mobile-tab="more"]'));
 };
 const cleanup=()=>{
  stopMotion();opened=false;closing=false;source=null;
  dialog?.classList?.remove('luch-discharge-island');
  dialog?.style?.removeProperty?.('left');
  dialog?.style?.removeProperty?.('top');
  dialog?.style?.removeProperty?.('width');
  dialog?.style?.removeProperty?.('max-height');
  button?.setAttribute?.('aria-expanded','false');
  doc?.removeEventListener?.('pointerdown',onOutside,true);
  doc?.removeEventListener?.('keydown',onKey,true);
  win?.removeEventListener?.('resize',place);
 };
 const finishClose=()=>{
  try{if(dialog?.open)dialog.close();}catch{dialog?.removeAttribute?.('open');}
  const focus=source||button;
  cleanup();
  try{focus?.focus?.({preventScroll:true});}catch{focus?.focus?.();}
 };
 function place(){
  if(!opened||!source||!win||!dialog?.style)return;
  const r=source.getBoundingClientRect(),{width:vw,height:vh}=viewport();
  if(!Number.isFinite(vw)||!Number.isFinite(vh)||vw<50||vh<100)return;
  const width=Math.min(520,vw-20);
  dialog.style.width=width+'px';
  dialog.style.maxHeight=Math.max(80,vh-20)+'px';
  const h=Math.min(dialog.getBoundingClientRect().height,vh-20);
  const left=Math.max(10,Math.min(vw-width-10,r.left+r.width/2-width/2));
  const below=r.bottom+8,above=r.top-h-8;
  const desired=below+h<=vh-10?below:above>=10?above:below;
  const top=Math.max(10,Math.min(vh-h-10,desired));
  dialog.style.left=left+'px';dialog.style.top=top+'px';
 }
 function onOutside(event){
  if(!opened||closing||dialog.contains?.(event.target)||button?.contains?.(event.target)||
     source?.contains?.(event.target))return;
  close();
 }
 function onKey(event){
  if(!opened||event.key!=='Escape')return;
  event.preventDefault?.();event.stopPropagation?.();close();
 }
 function frames(){
  const a=source?.getBoundingClientRect?.(),b=dialog?.getBoundingClientRect?.();
  if(!a?.width||!a?.height||!b?.width||!b?.height)return null;
  const compact={transform:'translate3d('+(a.left-b.left)+'px,'+(a.top-b.top)+'px,0) scale('+
    Math.max(.07,Math.min(1,a.width/b.width))+','+
    Math.max(.07,Math.min(1,a.height/b.height))+')',
    transformOrigin:'top left',opacity:.25,borderRadius:'999px'};
  return [compact,{transform:'translate3d(0,0,0) scale(1,1)',
    transformOrigin:'top left',opacity:1,borderRadius:'22px'}];
 }
 function animate(reverse,done){
  if(!motionAllowed()||typeof dialog.animate!=='function')return false;
  const pair=frames();
  if(!pair)return false;
  const duration=reverse?270:380;
  try{
   motion=dialog.animate(reverse?pair.slice().reverse():pair,{
    duration,easing:reverse?'cubic-bezier(.4,0,.7,1)':'cubic-bezier(.18,1,.28,1)',fill:'both'
   });
   // The fallback timer covers missing Web Animations completion callbacks.
   const finished=()=>{if(!motion)return;stopMotion();done();};
   motion.finished?.then(finished,()=>{});
   closeTimer=win?.setTimeout?.(finished,duration+100)??null;
   return true;
  }catch{stopMotion();return false;}
 }
 function open(){
  if(opened)return true;
  if(!dialog||typeof dialog.show!=='function'||!dialog.style||!win||!doc)return false;
  const candidate=pickSource();
  if(!candidate)return false;
  source=candidate;
  try{
   dialog.classList.add('luch-discharge-island');
   dialog.show(); // Non-modal: calendar remains accessible, like today's tasks.
   opened=true;
   place();
   button?.setAttribute?.('aria-expanded','true');
   doc.addEventListener?.('pointerdown',onOutside,true);
   doc.addEventListener?.('keydown',onKey,true);
   win.addEventListener?.('resize',place);
   if(!animate(false,()=>{}))stopMotion();
   return true;
  }catch{
   try{if(dialog.open)dialog.close();}catch{}
   cleanup();return false;
  }
 }
 function close(){
  if(!opened||closing)return false;
  closing=true;stopMotion();
  doc?.removeEventListener?.('pointerdown',onOutside,true);
  doc?.removeEventListener?.('keydown',onKey,true);
  if(!animate(true,finishClose))finishClose();
  return true;
 }
 return {open,close,get isOpen(){return opened;}};
}

export function setupDischargeTextReportUI({
 getState,notice,getToday=localToday,
 clipboard=typeof navigator!=='undefined'?navigator.clipboard:null,
 doc=typeof document!=='undefined'?document:null
}){
 const dialog=el('discharge-text-dialog');
 const zoom=createDialogZoomMotion({dialog,button:el('discharge-text-open')});
 const island=createSafeDischargeIsland({dialog,button:el('discharge-text-open'),doc});
 const dateInput=el('discharge-text-date');
 const weekLabel=el('discharge-text-week-label');
 const output=el('discharge-text-output');
 const summary=el('discharge-text-summary');
 const copyButton=el('discharge-text-copy');
 let selectedWeek='',generated='';
 function render(){
  const result=dischargeTextReport(getState(),{weekStart:selectedWeek});
  generated=result.text||'';
  output.value=generated;
  copyButton.disabled=!generated;
  if(result.error){
   summary.textContent=result.error;
   weekLabel.textContent='Выбери неделю';
   return;
  }
  selectedWeek=result.weekStart;
  dateInput.value=selectedWeek;
  weekLabel.textContent=shortDate(result.weekStart)+' – '+shortDate(result.weekEnd)+'.'+
   result.weekEnd.slice(0,4);
  summary.textContent=result.dates?
   'Дат: '+result.dates+' · Пациентов: '+result.people+' · Плановые последние фракции':
   'На выбранной неделе нет пациентов с запланированной последней фракцией.';
 }
 function setWeek(date){
  const week=weekBounds(date);
  if(!week){notice('Выбери корректную дату недели.');dateInput.value=selectedWeek;return;}
  selectedWeek=week.start;
  render();
 }
 function showDialog(){if(!island.open())zoom.open();}
 function open(){
  if(island.isOpen){close();return;}
  const next=nextDischargeWeekStart(getToday());
  if(!next){notice('Не удалось определить следующую неделю.');return;}
  selectedWeek=next;
  render();
  showDialog();
 }
 function close(){if(!island.close())zoom.close();}
 function selectAll(){output.focus();output.select();}
 async function copy(){
  if(!generated){notice('Нет текста для копирования.');return;}
  try{
   if(clipboard?.writeText){
    await clipboard.writeText(generated);
    notice('Список выписок скопирован');
    return;
   }
  }catch{ /* Local/offline browsers can restrict Clipboard API. */ }
  // The toolbar/weekly-task action can copy without opening this dialog.
  // If browser clipboard permissions block it, show the same report so the
  // user can select its text manually, even from a historical Thursday.
  showDialog();
  selectAll();
  let copied=false;
  try{copied=Boolean(doc?.execCommand?.('copy'));}catch{}
  notice(copied?'Список выписок скопирован':'Текст выделен — нажми Ctrl+C или ⌘+C');
 }
 async function copyNextWeek(fromDate=getToday()){
  const next=nextDischargeWeekStart(fromDate);
  if(!next){notice('Не удалось определить следующую неделю.');return false;}
  selectedWeek=next;
  render();
  if(!generated){
   notice('На следующей неделе нет запланированных выписок.');
   return false;
  }
  await copy();
  return true;
 }
 el('discharge-text-open').addEventListener('click',open);
 el('discharge-text-close').addEventListener('click',close);
 el('discharge-text-prev').addEventListener('click',()=>setWeek(addDays(selectedWeek,-7)));
 el('discharge-text-next').addEventListener('click',()=>setWeek(addDays(selectedWeek,7)));
 el('discharge-text-default').addEventListener('click',()=>setWeek(nextDischargeWeekStart(getToday())));
 dateInput.addEventListener('change',()=>setWeek(dateInput.value));
 copyButton.addEventListener('click',copy);
 // The native zoom remains the fallback if the optional island is unsupported.
 return {open,render,close,copyNextWeek};
}
