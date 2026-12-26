export const MAX_CLIP_BYTES=8*1024*1024;
export const MAX_PENDING_BYTES=120*1024*1024;
export const CLIP_DURATION_MS=60000;
export function supportedRecordingType(Recorder=globalThis.MediaRecorder){return ['video/webm;codecs=vp8,opus','video/mp4','video/webm'].find(t=>Recorder?.isTypeSupported?.(t))||null;}
export function createSessionRecorder({store,onChange=()=>{},onReady=()=>{},Recorder=globalThis.MediaRecorder,now=Date.now,monotonic=()=>performance.now(),uuid=()=>crypto.randomUUID(),setTimer=setTimeout,clearTimer=clearTimeout}={}){
 let current=null,pending=Promise.resolve();
 const queue=fn=>{pending=pending.then(fn);return pending;};
 function emit(text,state='recording'){onChange({text,state});}
 function log(type,data={}){if(!current)return;const at=Math.round(monotonic()-current.origin);const event={at,type,...data};current.events.push(event);if(current.events.length>1000)current.events.shift();}
 function segment(session){
  if(current!==session||session.stopping)return;
  const recorder=new Recorder(session.stream,{mimeType:session.mime,videoBitsPerSecond:384000,audioBitsPerSecond:48000});
  const part={id:uuid(),sessionId:session.id,sessionStartedAt:session.startedAt,part:++session.part,startedAt:now(),startMs:Math.round(monotonic()-session.origin),lastDataAt:now(),mime:recorder.mimeType||session.mime,status:'capturing',bytes:0};
  session.recorder=recorder;session.clip=part;session.chunk=0;session.timer=setTimer(()=>{if(recorder.state!=='inactive')recorder.stop();},CLIP_DURATION_MS);
  queue(()=>store.saveClip({...part})).catch(fail);
  recorder.ondataavailable=event=>{
   if(!event.data?.size)return;const index=session.chunk++;part.bytes+=event.data.size;part.lastDataAt=now();
   part.events=session.events.filter(e=>e.at>=part.startMs);part.endMs=Math.round(monotonic()-session.origin);
   queue(async()=>{await store.append(part.id,index,event.data);await store.saveClip({...part});}).catch(fail);
   if(part.bytes>=4*1024*1024&&recorder.state==='recording')recorder.stop();
  };
  recorder.onerror=()=>{session.stopping=true;log('stop',{text:'Errore del registratore'});if(recorder.state!=='inactive')recorder.stop();emit('Registrazione interrotta: riprova a riattivare la webcam.','error');};
  recorder.onstop=()=>{
   clearTimer(session.timer);const endMs=Math.round(monotonic()-session.origin),endedAt=now();
   queue(async()=>{
    const blob=await store.blob(part);if(!blob.size){await store.dropClip(part.id);return;}
    const events=session.events.filter(e=>e.at>=part.startMs&&e.at<=endMs);
    await store.saveClip({...part,bytes:blob.size,endedAt,endMs,events,status:'ready',stopReason:session.reason||'segment'});
    await store.saveSession({id:session.id,startedAt:session.startedAt,deviceId:session.deviceId,model:session.model,endedAt:session.stopping?endedAt:null,reason:session.reason||null});
    Promise.resolve(onReady()).catch(()=>{});
    const queued=(await store.clips()).reduce((sum,c)=>sum+(c.bytes||0),0);
    if(blob.size>MAX_CLIP_BYTES||queued>MAX_PENDING_BYTES){session.stopping=true;emit('Registrazione fermata: troppi video in attesa di caricamento. Controlla Drive nelle impostazioni.','error');}
    if(current===session&&!session.stopping)segment(session);
    else if(current===session){current=null;session.resolveDone();}
   }).catch(fail);
  };
  recorder.start(1000);emit('Registrazione attiva · video e microfono');
 }
 function fail(){if(current){current.stopping=true;current.reason='storage-error';try{if(current.recorder?.state!=='inactive')current.recorder.stop();}catch{}current.resolveDone();current=null;}emit('Registrazione fermata: salvataggio temporaneo non riuscito. La scelta dei film continua.','error');pending=Promise.resolve();}
 return {
  async start(stream,{deviceId='',model=''}={}){
   if(current){if(!current.stopping)return false;await current.done;}const mime=supportedRecordingType(Recorder);if(!mime)throw Error('Registrazione video non supportata da questo browser.');
   if(!stream.getVideoTracks().length||!stream.getAudioTracks().length)throw Error('Per registrare servono sia webcam sia microfono.');
   const session={id:uuid(),deviceId,model:String(model).slice(0,200),startedAt:now(),origin:monotonic(),stream,mime,part:0,events:[],stopping:false};
   session.done=new Promise(resolve=>session.resolveDone=resolve);
   await store.saveSession({id:session.id,startedAt:session.startedAt,deviceId,model:session.model});current=session;log('start',{text:'Video e microfono'});segment(session);return true;
  },
  log,
  stop(reason='camera-off'){
   const session=current;if(!session||session.stopping)return;log('stop',{text:reason});session.reason=reason;session.stopping=true;clearTimer(session.timer);
   try{if(session.recorder?.state!=='inactive')session.recorder.stop();else if(!session.recorder){current=null;session.resolveDone();}}catch{current=null;session.resolveDone();emit('Ultimo blocco della registrazione non completato.','error');}
  },
  isRecording:()=>!!current&&!current.stopping,
  settled:()=>pending
 };
}
