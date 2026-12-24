const SETTING='gaia_rii_pointer_confirm';
export function riiPointerEnabled(){try{return localStorage.getItem(SETTING)==='1'}catch{return false}}
export function setRiiPointerEnabled(value){localStorage.setItem(SETTING,value?'1':'0');}
export function initRiiPointer({win=window,doc=document,enabled=riiPointerEnabled}={}){
 let redirecting=false;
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
  return [...root.querySelectorAll('.intro-start,.category-card.preselected,.mode-card.preselected,.movie-stage,.platform-retry-screen,[data-choice-platform],.viewing-screen button,.catalog-search input')].find(valid)||null;
 }
 function applies(e){
  return !redirecting&&enabled()&&e.button===0&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.shiftKey&&!!app();
 }
 // The gyro can emit movement while pressing OK. Keep the explicit profile stable.
 function hover(e){if(enabled()&&!redirecting&&(!e.pointerType||e.pointerType==='mouse'))e.stopImmediatePropagation();}
 function home(e){
  if(!['BrowserHome','Home'].includes(e.key)||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing||e.target.closest?.('input,textarea,select,[contenteditable="true"]'))return;
  if(e.altKey&&e.key!=='Home')return;
  const button=app()?.querySelector('[data-action="home"]');if(!button)return;
  e.preventDefault();e.stopImmediatePropagation();if(e.repeat)return;
  redirecting=true;try{button.click();}finally{redirecting=false;}
 }
 function down(e){if(applies(e)&&current()){e.preventDefault();e.stopImmediatePropagation();}}
 function click(e){
  if(!applies(e))return;const target=current();if(!target)return;
  e.preventDefault();e.stopImmediatePropagation();
  redirecting=true;
  try{target.focus({preventScroll:true});if(target.matches('input[type="checkbox"],input[type="radio"]'))target.click();else target.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));}
  finally{redirecting=false;}
 }
 win.addEventListener('keydown',home,true);
 for(const type of ['pointerover','mouseover'])win.addEventListener(type,hover,true);
 win.addEventListener('pointerdown',down,true);win.addEventListener('mousedown',down,true);win.addEventListener('click',click,true);
 return {dispose(){win.removeEventListener('keydown',home,true);for(const type of ['pointerover','mouseover'])win.removeEventListener(type,hover,true);win.removeEventListener('pointerdown',down,true);win.removeEventListener('mousedown',down,true);win.removeEventListener('click',click,true);}};
}
