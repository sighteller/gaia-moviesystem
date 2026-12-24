import {riiPointerEnabled,setRiiPointerEnabled} from './rii-pointer.js?v=rii2';
// Shared keyboard/remote confirmation. A device-specific binding is learned explicitly.
const STORAGE='gaia_remote_confirm_v1';
const ignored=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Escape','Backspace','Tab','Shift','Control','Alt','Meta']);
export function remoteKey(event){
 return {key:typeof event.key==='string'?event.key:'',code:typeof event.code==='string'?event.code:'',keyCode:Number(event.keyCode||event.which||0)};
}
function binding(){try{return JSON.parse(localStorage.getItem(STORAGE)||'null')}catch{return null}}
export function matchesRemoteKey(event,saved){
 if(!saved||event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return false;
 const e=remoteKey(event),key=saved.key;
 if(key&&!['Unidentified','Dead','Process'].includes(key))return e.key===key;
 if(saved.code&&saved.code!=='Unidentified')return e.code===saved.code;
 return saved.keyCode>0&&e.keyCode===saved.keyCode;
}
export function isConfirmKey(event){
 if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return false;
 return ['Enter','NumpadEnter','Select','Accept','OK','DPadCenter','DPAD_CENTER','MediaPlayPause',' '].includes(event.key)||
 ['Enter','NumpadEnter','Space','MediaPlayPause'].includes(event.code)||[13,23,179].includes(event.keyCode||event.which)||
 (['Unidentified','',undefined].includes(event.key)&&[66].includes(event.keyCode||event.which))||
 matchesRemoteKey(event,binding());
}
let learning=null,lastConfirmDown=0,lastActivation=0,confirmHeld=false,dispatching=false;
const clock=()=>Date.now();
function describe(event,source){const k=remoteKey(event);return source+': '+(k.key||'senza nome')+' · '+(k.code||'senza code')+' · codice '+k.keyCode;}
function captureLearning(event,source){
 if(!learning)return false;
 const active=learning;if(!active.root.isConnected){learning=null;return false;}
 event.preventDefault?.();event.stopImmediatePropagation?.();
 if(event.key==='Escape'){learning=null;active.cancel();return true;}
 if(event.repeat||ignored.has(event.key)){active.show('Premi il tasto centrale, non una freccia o un tasto di navigazione.');return true;}
 const candidate=remoteKey(event);
 if(!candidate.key&&!candidate.code&&!candidate.keyCode){active.show('Nessun codice riconoscibile. Riprova.');return true;}
 learning=null;active.candidate(candidate,source);return true;
}
export function initRemoteFallbacks({targetWindow=window,targetDocument=document,mediaSession=globalThis.navigator?.mediaSession}={}){
 function confirm(source){
  if(targetDocument.visibilityState==='hidden'||!targetDocument.hasFocus())return;
  const now=clock();if(now-lastActivation<450||now-lastConfirmDown<450)return;
  lastActivation=now;
  const el=targetDocument.activeElement||targetDocument.body;
  if(el.closest?.('input,textarea,select,[contenteditable="true"]'))return;
  dispatching=true;try{el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}));}finally{dispatching=false;}
 }
 const onDown=e=>{
  if(dispatching)return;
  if(captureLearning(e,'pressione')){lastConfirmDown=clock();confirmHeld=isConfirmKey(e);return;}
  if(isConfirmKey(e)){lastConfirmDown=clock();confirmHeld=true;}
 };
 const onUp=e=>{
  if(captureLearning(e,'rilascio')){lastConfirmDown=clock();return;}
  if(isConfirmKey(e)){const hadDown=confirmHeld;confirmHeld=false;if(!hadDown){e.preventDefault();confirm('rilascio');}}
 };
 targetWindow.addEventListener('keydown',onDown,true);
 targetWindow.addEventListener('keyup',onUp,true);
 const media=action=>{
  const event={key:'MediaPlayPause',code:'MediaPlayPause',keyCode:179};
  if(targetDocument.visibilityState==='hidden'||!targetDocument.hasFocus())return;
  if(captureLearning(event,'comando multimediale '+action)){lastConfirmDown=clock();return;}
  confirm('multimediale '+action);
 };
 function install(){
  if(!mediaSession)return;
  for(const action of ['play','pause'])try{mediaSession.setActionHandler(action,()=>media(action));}catch{}
 }
 function release(){if(!mediaSession)return;for(const action of ['play','pause'])try{mediaSession.setActionHandler(action,null);}catch{}}
 function visibility(){if(targetDocument.visibilityState==='hidden')release();else install();}
 targetDocument.addEventListener('visibilitychange',visibility);install();
 return {dispose(){release();targetWindow.removeEventListener('keydown',onDown,true);targetWindow.removeEventListener('keyup',onUp,true);targetDocument.removeEventListener('visibilitychange',visibility);}};
}
export function mountRemoteSettings(root){
 if(!root)return;
 root.innerHTML='<h3>Telecomando</h3><label class="checkbox"><input type="checkbox" data-rii-pointer>Rii Mini i7: OK conferma la selezione delle frecce</label><p class="hint">Sul Rii i7 OK è un clic del mouse. Disattiva il mouse giroscopico dal telecomando per navigare con le frecce. Con questa opzione attiva, OK e i clic confermano il controllo selezionato con le frecce, indipendentemente dal puntatore. Per usare normalmente il mouse disattiva questa opzione.</p><p>Se il tasto centrale non conferma, associa il suo codice su questo dispositivo.</p><button class="ghost-btn" type="button" data-remote-learn>Rileva tasto centrale</button> <button class="ghost-btn" type="button" data-remote-reset>Ripristina</button><p data-remote-status role="status"></p><button class="ghost-btn" type="button" data-remote-save hidden>Salva tasto centrale</button>';
 const status=root.querySelector('[data-remote-status]'),save=root.querySelector('[data-remote-save]');let candidate=null;
 const rii=root.querySelector('[data-rii-pointer]');rii.checked=riiPointerEnabled();
 rii.addEventListener('change',()=>{try{setRiiPointerEnabled(rii.checked);status.textContent=rii.checked?'Modalità Rii i7 attiva. Usa le frecce e poi OK per confermare.':'Modalità Rii i7 disattivata.';}catch{status.textContent='Non riesco a salvare la modalità Rii i7.';}});
 const initial=()=>{status.textContent=binding()?'Tasto centrale personalizzato attivo su questo dispositivo.':'Sono attivi Invio, OK e il tasto centrale MediaPlayPause (179).';};
 initial();
 root.querySelector('[data-remote-learn]').addEventListener('click',()=>{
  candidate=null;save.hidden=true;status.textContent='Premi una volta il tasto centrale del telecomando. Poi premi Salva tasto centrale. Esc annulla. Se non compare alcun codice, il browser non sta ricevendo il comando.';
  learning={root,show:msg=>{status.textContent=msg;},cancel:initial,candidate:(value,source)=>{candidate=value;status.textContent='Rilevato ('+source+'): '+(value.key||'senza nome')+' · '+(value.code||'senza code')+' · codice '+value.keyCode+'. Premi Salva tasto centrale per usarlo come conferma.';save.hidden=false;}};
 });
 save.addEventListener('click',()=>{if(!candidate)return;try{localStorage.setItem(STORAGE,JSON.stringify(candidate));status.textContent='Tasto centrale salvato. Ora usalo per Guarda, Conferma e gli altri pulsanti.';save.hidden=true;}catch{status.textContent='Non riesco a memorizzare il tasto: controlla le impostazioni del browser.';}});
 root.querySelector('[data-remote-reset]').addEventListener('click',()=>{learning=null;candidate=null;save.hidden=true;try{localStorage.removeItem(STORAGE);initial()}catch{status.textContent='Impossibile ripristinare il telecomando.';}});
}
