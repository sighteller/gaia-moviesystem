import {createRecordingStore,RECORDING_RETENTION_MS} from './recording-store.js?v=recordings1';
import {createSessionRecorder,MAX_CLIP_BYTES} from './camera-recorder-core.js?v=recordings1';
const endpoint='https://mahjewznwqvdgtdjtekc.supabase.co/functions/v1/gaia-recordings';
export function createCameraRecordings({deviceId,store=createRecordingStore(),fetchFn=fetch,schedule=setTimeout,cancel=clearTimeout}={}){
 let key='',enabled=false,uploading=false,retryTimer=null,lastSample=-Infinity,lastState='',lastText='Registrazione da collegare nelle impostazioni.',listeners=new Set();
 const notice=document.createElement('p');notice.className='camera-recording-upload-status';notice.hidden=true;notice.setAttribute('role','status');document.body.append(notice);let noticeTimer=null;
 const recorder=createSessionRecorder({store,onChange:change=>notify(change.text,change.state),onReady:()=>flush()});
 function notify(text,state='idle'){lastText=text;cancel(noticeTimer);notice.textContent=text;notice.hidden=!key||recorder.isRecording()||!['uploading','error','saved'].includes(state);if(state==='saved')noticeTimer=schedule(()=>notice.hidden=true,5000);for(const listener of listeners)listener({text,state,enabled,recording:recorder.isRecording()});}
 async function request(action,data){
  const headers={'x-gaia-recording-key':key};let body;
  if(action==='status'){headers['Content-Type']='application/json';body=JSON.stringify({action});}
  else{body=new FormData();body.set('metadata',JSON.stringify(data.metadata));body.set('file',data.blob,'recording');}
  const r=await fetchFn(endpoint,{method:'POST',headers,body,signal:AbortSignal.timeout(90000)});const result=await r.json().catch(()=>({}));if(!r.ok||result.error)throw Error(result.error||'Caricamento Drive non riuscito.');return result;
 }
 async function uploadQueue(){
  if(uploading||!key)return;uploading=true;cancel(retryTimer);retryTimer=null;
  try{
   await store.purge();const clips=(await store.clips()).filter(c=>c.status==='ready').sort((a,b)=>a.startedAt-b.startedAt);
   for(const c of clips){
    if(Date.now()-c.sessionStartedAt>=RECORDING_RETENTION_MS){await store.dropClip(c.id);continue;}
    const blob=await store.blob(c);if(!blob.size){await store.dropClip(c.id);continue;}if(blob.size>MAX_CLIP_BYTES)throw Error('Un blocco video supera il limite di caricamento.');
    const session=await store.session(c.sessionId);notify('Caricamento della registrazione su Drive…','uploading');
    const metadata={version:1,clipId:c.id,sessionId:c.sessionId,part:c.part,sessionStartedAt:c.sessionStartedAt,startedAt:c.startedAt,endedAt:c.endedAt,deviceId:session?.deviceId||'',model:session?.model||'',mime:c.mime.split(';')[0],events:c.events||[],incomplete:!!c.incomplete,stopReason:c.stopReason||'interrupted'};
    const result=await request('upload',{metadata,blob});if(result.stored!==true)throw Error('Drive non ha confermato il salvataggio.');await store.dropClip(c.id);
   }
   notify(recorder.isRecording()?'Registrazione attiva · video e microfono':'Registrazioni salvate su Drive · conservazione 10 giorni.',recorder.isRecording()?'recording':'saved');
  }catch(error){notify(error.message+' I blocchi salvati restano temporaneamente in questo browser; il caricamento verrà riprovato.','error');retryTimer=schedule(()=>flush(),60000);}
  finally{uploading=false;if(!retryTimer&&(await store.clips()).some(c=>c.status==='ready'))retryTimer=schedule(()=>{retryTimer=null;flush();},1000);}
 }
 async function flush(){if(globalThis.navigator?.locks)return navigator.locks.request('gaia-camera-recording-upload',{ifAvailable:true},lock=>lock?uploadQueue():undefined);return uploadQueue();}
 const ready=(async()=>{try{key=await store.setting('device-key')||'';enabled=!!key&&(await store.setting('enabled'))===true;await store.recover();if(key)flush();notify(enabled?'Registrazione abilitata · si avvia con la webcam.':'Registrazione da collegare nelle impostazioni.');}catch{notify('Registrazioni non disponibili: consenti il salvataggio dei dati del sito.','error');}})();
 function mountSettings(host){
  host.innerHTML='<h3>Registrazioni webcam</h3><p>Video e microfono durante la scelta. Le registrazioni vengono caricate nella cartella privata Drive e conservate per 10 giorni. Durante il caricamento o se manca la connessione, i blocchi restano temporaneamente nei dati di questo browser.</p><label><input type="checkbox" data-recording-enabled> Registra quando attivo la webcam</label><label>Codice di collegamento del dispositivo<input type="password" data-recording-key autocomplete="off" maxlength="64" placeholder="Codice riservato dalle proprietà dello script Google"></label><button type="button" data-recording-connect>Collega e verifica Drive</button> <button type="button" data-recording-retry>Riprova caricamenti</button><p data-recording-settings-status role="status"></p>';
  const checkbox=host.querySelector('[data-recording-enabled]'),input=host.querySelector('[data-recording-key]'),status=host.querySelector('[data-recording-settings-status]'),connect=host.querySelector('[data-recording-connect]');
  const update=state=>{if(!host.isConnected){listeners.delete(update);return;}status.textContent=state.text;checkbox.checked=enabled;checkbox.disabled=!key;};listeners.add(update);update({text:lastText});
  checkbox.addEventListener('change',async()=>{enabled=checkbox.checked;await store.setSetting('enabled',enabled);if(!enabled)recorder.stop('disabled-in-settings');notify(enabled?'Registrazione abilitata dalla prossima attivazione della webcam.':'Registrazione disattivata.');});
  connect.addEventListener('click',async()=>{const previous=key,candidate=input.value.trim()||key;if(!/^[a-f0-9]{64}$/i.test(candidate)){status.textContent='Inserisci il codice di collegamento completo.';return;}connect.disabled=true;key=candidate;try{const result=await request('status');if(!result.ready||result.retentionDays!==10)throw Error('Completa prima l’autorizzazione Google e la pulizia automatica.');await store.setSetting('device-key',key);await store.setSetting('enabled',true);enabled=true;input.value='';notify('Drive collegato. Video e microfono saranno registrati dalla prossima attivazione della webcam.','saved');flush();}catch(e){key=previous;status.textContent=e.message;}finally{connect.disabled=false;}});
  host.querySelector('[data-recording-retry]').addEventListener('click',()=>flush());
 }
 window.addEventListener('online',()=>flush());window.addEventListener('pagehide',()=>recorder.stop('page-closed'));
 return {ready,retry:flush,isEnabled:()=>enabled,mountSettings,subscribe(listener){listeners.add(listener);listener({text:lastText,enabled,recording:recorder.isRecording()});return()=>listeners.delete(listener);},
  async start(stream,model){await ready;if(!enabled)return false;lastSample=-Infinity;lastState='';try{return await recorder.start(stream,{deviceId:deviceId(),model});}catch(e){notify(e.message,'error');return false;}},
  stop:reason=>recorder.stop(reason),log:(type,data)=>recorder.log(type,data),
  sample(result,flow){const now=performance.now();if(now-lastSample<500&&result.state===lastState)return;lastSample=now;lastState=result.state;recorder.log('signal',{state:result.state,phase:flow.phase,yesMs:Math.round(flow.yesMs||0),noMs:Math.round(flow.elapsed||0)});}
 };
}
