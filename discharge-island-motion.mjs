// Presentation-only anchored popover for the weekly discharge text report.
// It retains the existing read-only report, week navigation and clipboard workflow.
const clamp=(value,min,max)=>Math.max(min,Math.min(value,max));

export function dischargeIslandPlacement(anchor,{viewportWidth,viewportHeight,width=520,height=400,gap=9,padding=10}={}){
 if(!anchor||!Number.isFinite(anchor.left)||!Number.isFinite(anchor.top)||
    !Number.isFinite(anchor.width)||!Number.isFinite(anchor.height)||
    !Number.isFinite(viewportWidth)||!Number.isFinite(viewportHeight))return null;
 const availableWidth=Math.max(1,viewportWidth-2*padding);
 const availableHeight=Math.max(1,viewportHeight-2*padding);
 const w=Math.min(width,availableWidth),h=Math.min(height,availableHeight);
 const left=clamp(anchor.left+anchor.width/2-w/2,padding,Math.max(padding,viewportWidth-w-padding));
 const below=anchor.top+anchor.height+gap;
 const above=anchor.top-h-gap;
 const top=below+h<=viewportHeight-padding?below:
  above>=padding?above:clamp(below,padding,Math.max(padding,viewportHeight-h-padding));
 return {left,top,width:w,maxHeight:availableHeight};
}

export function createDischargeIslandMotion({
 dialog,button,doc=typeof document!=='undefined'?document:null,
 win=typeof window!=='undefined'?window:null
}={}){
 if(!dialog)throw new Error('Discharge island dialog is required');
 let phase='closed',animation=null,timer=null,generation=0,anchor=button;
 const actualAnchor=()=>{
  const rect=button?.getBoundingClientRect?.();
  if(rect?.width>0&&rect?.height>0)return button;
  const mobile=doc?.querySelector?.('[data-mobile-command="export"]');
  const mobileRect=mobile?.getBoundingClientRect?.();
  return mobileRect?.width>0&&mobileRect?.height>0?mobile:button;
 };
 const reduced=()=>{
  try{return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);}
  catch{return false;}
 };
 function clear(){
  ++generation;
  if(timer!==null){(win?.clearTimeout||clearTimeout)(timer);timer=null;}
  if(animation){try{animation.cancel();}catch{}animation=null;}
  dialog.classList?.remove('discharge-island-opening','discharge-island-closing');
 }
 function coordinates(){
  if(!dialog.style||!win||!anchor?.getBoundingClientRect)return null;
  const r=anchor.getBoundingClientRect(),width=Math.min(520,Math.max(1,win.innerWidth-20));
  dialog.style.width=width+'px';
  dialog.style.maxHeight=Math.max(1,win.innerHeight-20)+'px';
  const measured=dialog.getBoundingClientRect?.();
  const placement=dischargeIslandPlacement(r,{
   viewportWidth:win.innerWidth,viewportHeight:win.innerHeight,
   width,height:measured?.height||dialog.scrollHeight||400
  });
  if(!placement)return null;
  dialog.style.left=placement.left+'px';
  dialog.style.top=placement.top+'px';
  dialog.style.width=placement.width+'px';
  dialog.style.maxHeight=placement.maxHeight+'px';
  return placement;
 }
 function compactKeyframe(){
  const source=anchor?.getBoundingClientRect?.(),target=dialog.getBoundingClientRect?.();
  if(!source?.width||!source?.height||!target?.width||!target?.height)return null;
  return {transform:'translate3d('+(source.left-target.left)+'px,'+
    (source.top-target.top)+'px,0) scale('+
    clamp(source.width/target.width,.06,1)+','+
    clamp(source.height/target.height,.06,1)+')',
   transformOrigin:'top left',opacity:.28,borderRadius:'999px'};
 }
 const full={transform:'translate3d(0,0,0) scale(1,1)',transformOrigin:'top left',
  opacity:1,borderRadius:'22px'};
 function run(reverse,finish){
  if(reduced()||typeof dialog.animate!=='function')return false;
  const compact=compactKeyframe();
  if(!compact)return false;
  let current;
  const duration=reverse?270:370;
  try{current=dialog.animate(reverse?[full,compact]:[compact,full],{
   duration,easing:reverse?'cubic-bezier(.4,0,.7,1)':'cubic-bezier(.18,1,.28,1)',
   fill:'both'
  });}catch{return false;}
  if(!current)return false;
  animation=current;const ticket=++generation;
  const done=()=>{
   if(ticket!==generation)return;
   if(timer!==null){(win?.clearTimeout||clearTimeout)(timer);timer=null;}
   animation=null;
   // Clear the held transform once the visual state is committed.
   try{current.cancel();}catch{}
   finish();
  };
  if(current.finished?.then)current.finished.then(done,()=>{});
  timer=(win?.setTimeout||setTimeout)(done,duration+100);
  return true;
 }
 function focusTrigger(){
  const target=anchor?.isConnected===false?button:anchor;
  try{target?.focus?.({preventScroll:true});}catch{target?.focus?.();}
 }
 function finishClose(){
  if(dialog.open){if(typeof dialog.close==='function')dialog.close();
   else dialog.removeAttribute?.('open');}
  clear();phase='closed';
  button?.setAttribute?.('aria-expanded','false');
  button?.classList?.remove('discharge-island-active');
  focusTrigger();
 }
 function open(){
  if(dialog.open){
   if(phase==='closing'){clear();phase='open';}
   return;
  }
  clear();anchor=actualAnchor();
  dialog.classList?.add('discharge-island');
  dialog.setAttribute?.('aria-modal','false');
  if(typeof dialog.show==='function')dialog.show();
  else if(typeof dialog.showModal==='function')dialog.showModal();
  else dialog.setAttribute?.('open','');
  coordinates();
  button?.setAttribute?.('aria-expanded','true');
  button?.classList?.add('discharge-island-active');
  phase='opening';
  dialog.classList?.add('discharge-island-opening');
  if(!run(false,()=>{dialog.classList?.remove('discharge-island-opening');phase='open';})){
   dialog.classList?.remove('discharge-island-opening');phase='open';
  }
 }
 function close(){
  if(!dialog.open||phase==='closing')return;
  clear();phase='closing';dialog.classList?.add('discharge-island-closing');
  if(!run(true,finishClose))finishClose();
 }
 doc?.addEventListener?.('pointerdown',event=>{
  if(!dialog.open||phase==='closing')return;
  if(dialog.contains?.(event.target)||button?.contains?.(event.target)||
     anchor?.contains?.(event.target))return;
  close();
 });
 doc?.addEventListener?.('keydown',event=>{
  if(event.key!=='Escape'||!dialog.open)return;
  event.preventDefault?.();event.stopPropagation?.();close();
 });
 dialog.addEventListener?.('cancel',event=>{event.preventDefault?.();close();});
 dialog.addEventListener?.('close',()=>{
  if(phase!=='closed'){clear();phase='closed';button?.setAttribute?.('aria-expanded','false');
   button?.classList?.remove('discharge-island-active');}
 });
 win?.addEventListener?.('resize',()=>{if(dialog.open&&phase!=='closing')coordinates();});
 doc?.addEventListener?.('scroll',()=>{if(dialog.open&&phase==='open')coordinates();},true);
 return {open,close,get isOpen(){return Boolean(dialog.open&&phase!=='closing');},
  get phase(){return phase;}};
}
