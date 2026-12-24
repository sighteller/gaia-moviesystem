const SETTING='gaia_rii_pointer_confirm';
export function riiPointerEnabled(){try{return localStorage.getItem(SETTING)==='1'}catch{return false}}
export function setRiiPointerEnabled(value){localStorage.setItem(SETTING,value?'1':'0');}
export function initRiiPointer({win=window,doc=document,enabled=riiPointerEnabled}={}){
 let keyboard=true,previous=null,redirecting=false;
 const app=()=>doc.querySelector('#app');
 const valid=el=>el&&el.isConnected!==false&&!el.disabled&&!el.closest?.('[hidden]')&&el.getClientRects?.().length>0;
 function current(){
  const root=app();if(!root)return null;
  const focused=doc.activeElement;
  if(root.contains(focused)&&valid(focused)){
   if(focused.matches('input[type="checkbox"],input[type="radio"]'))return focused;
   if(focused.matches('input,textarea,select,[contenteditable="true"]'))return null;
   if(focused.matches('button,a[href],.movie-stage,.platform-retry-screen'))return focused;
  }
  const overlay=root.querySelector('[data-overlay],dialog[open]');
  if(overlay)return [...overlay.querySelectorAll('button,a[href],input,select')].find(valid)||null;
  return root.querySelector('.intro-start,.category-card.preselected,.mode-card.preselected,.movie-stage,.platform-retry-screen,.catalog-search input');
 }
 function applies(e){
  return !redirecting&&enabled()&&keyboard&&e.button===0&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&app()?.contains(e.target);
 }
 function move(e){
  if(e.pointerType&&e.pointerType!=='mouse')return;
  const point={x:e.clientX,y:e.clientY};
  if(Math.abs(e.movementX||0)+Math.abs(e.movementY||0)>2||previous&&Math.hypot(point.x-previous.x,point.y-previous.y)>4)keyboard=false;
  previous=point;
 }
 function key(e){if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Tab'].includes(e.key))keyboard=true;}
 function down(e){if(applies(e)&&current()){e.preventDefault();e.stopImmediatePropagation();}}
 function click(e){
  if(!applies(e))return;const target=current();if(!target)return;
  e.preventDefault();e.stopImmediatePropagation();
  redirecting=true;
  try{target.focus({preventScroll:true});if(target.matches('input[type="checkbox"],input[type="radio"]'))target.click();else target.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));}
  finally{redirecting=false;}
 }
 win.addEventListener('keydown',key,true);win.addEventListener('pointermove',move,true);
 win.addEventListener('pointerdown',down,true);win.addEventListener('mousedown',down,true);win.addEventListener('click',click,true);
 return {dispose(){win.removeEventListener('keydown',key,true);win.removeEventListener('pointermove',move,true);win.removeEventListener('pointerdown',down,true);win.removeEventListener('mousedown',down,true);win.removeEventListener('click',click,true);}};
}
