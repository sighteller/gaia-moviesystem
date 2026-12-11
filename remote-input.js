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
let learning=null;
if(typeof document!=='undefined')document.addEventListener('keydown',e=>{
 if(!learning)return;
 const active=learning;if(!active.root.isConnected){learning=null;return;}
 e.preventDefault();e.stopImmediatePropagation();
 if(e.key==='Escape'){learning=null;active.cancel();return;}
 if(e.repeat||ignored.has(e.key)){active.show('Premi il tasto centrale, non una freccia o un tasto di navigazione.');return;}
 const candidate=remoteKey(e);
 if(!candidate.key&&!candidate.code&&!candidate.keyCode){active.show('Nessun codice riconoscibile. Riprova.');return;}
 learning=null;active.candidate(candidate);
},true);
export function mountRemoteSettings(root){
 if(!root)return;
 root.innerHTML='<h3>Telecomando</h3><p>Se il tasto centrale non conferma, associa il suo codice su questo dispositivo.</p><button class="ghost-btn" type="button" data-remote-learn>Rileva tasto centrale</button> <button class="ghost-btn" type="button" data-remote-reset>Ripristina</button><p data-remote-status role="status"></p><button class="ghost-btn" type="button" data-remote-save hidden>Salva tasto centrale</button>';
 const status=root.querySelector('[data-remote-status]'),save=root.querySelector('[data-remote-save]');let candidate=null;
 const initial=()=>{status.textContent=binding()?'Tasto centrale personalizzato attivo su questo dispositivo.':'Sono attivi Invio, OK e il tasto centrale MediaPlayPause (179).';};
 initial();
 root.querySelector('[data-remote-learn]').addEventListener('click',()=>{
  candidate=null;save.hidden=true;status.textContent='Premi una volta il tasto centrale del telecomando. Poi premi Salva tasto centrale. Esc annulla.';
  learning={root,show:msg=>{status.textContent=msg;},cancel:initial,candidate:value=>{candidate=value;status.textContent='Rilevato: '+(value.key||'senza nome')+' · '+(value.code||'senza code')+' · codice '+value.keyCode+'. Premi Salva tasto centrale per usarlo come conferma.';save.hidden=false;}};
 });
 save.addEventListener('click',()=>{if(!candidate)return;try{localStorage.setItem(STORAGE,JSON.stringify(candidate));status.textContent='Tasto centrale salvato. Ora usalo per Guarda, Conferma e gli altri pulsanti.';save.hidden=true;}catch{status.textContent='Non riesco a memorizzare il tasto: controlla le impostazioni del browser.';}});
 root.querySelector('[data-remote-reset]').addEventListener('click',()=>{learning=null;candidate=null;save.hidden=true;try{localStorage.removeItem(STORAGE);initial()}catch{status.textContent='Impossibile ripristinare il telecomando.';}});
}
