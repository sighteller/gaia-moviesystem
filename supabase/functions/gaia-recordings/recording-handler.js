import {clipReference,validateFeatures,normalizeAnnotations} from './session-review-core.js';
export const MAX_RECORDING_BYTES=8*1024*1024;
const MAX_BODY_BYTES=MAX_RECORDING_BYTES+300000;
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
class InputError extends Error{constructor(message,status=400){super(message);this.status=status;}}
function validReview(fn){try{return fn();}catch(e){throw new InputError(e.message);}}
export function sanitizeRecordingMetadata(m,now=Date.now()){
 if(!m||m.version!==1||!uuid(m.clipId)||!uuid(m.sessionId)||!Number.isInteger(m.part)||m.part<1||m.part>10000||!['video/webm','video/mp4'].includes(m.mime))throw new InputError('Registrazione non valida.');
 for(const field of ['sessionStartedAt','startedAt','endedAt'])if(!Number.isSafeInteger(m[field]))throw new InputError('Orario della registrazione non valido.');
 if(m.sessionStartedAt>now+60000||m.startedAt<m.sessionStartedAt||m.endedAt<m.startedAt||m.endedAt>now+60000||m.endedAt-m.startedAt>30*60000)throw new InputError('Orario della registrazione non valido.');
 if(!Array.isArray(m.events)||m.events.length>1000)throw new InputError('Cronologia della registrazione non valida.');
 const allowed=new Set(['start','stop','signal','question','question-stop','offer','decision','pause','context']);
 const events=m.events.map(e=>{if(!e||!allowed.has(e.type)||!Number.isFinite(e.at)||e.at<0||e.at>m.endedAt-m.sessionStartedAt+60000)throw new InputError('Evento della registrazione non valido.');const clean={at:Math.round(e.at),type:e.type};for(const k of ['text','option','optionId','kind','phase','state'])if(typeof e[k]==='string')clean[k]=e[k].slice(0,k==='text'?500:300);for(const k of ['yesMs','noMs'])if(Number.isFinite(e[k]))clean[k]=Math.max(0,Math.round(e[k]));return clean;});
 return {version:1,clipId:m.clipId,sessionId:m.sessionId,part:m.part,sessionStartedAt:m.sessionStartedAt,startedAt:m.startedAt,endedAt:m.endedAt,deviceId:uuid(m.deviceId)?m.deviceId:null,model:String(m.model||'').slice(0,200),mime:m.mime,events,incomplete:m.incomplete===true,stopReason:String(m.stopReason||'segment').slice(0,100)};
}
function same(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
async function boundedBody(req,limit){const reader=req.body?.getReader();if(!reader)return new Uint8Array();const chunks=[];let total=0;try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();throw new InputError('Blocco video troppo grande.',413);}chunks.push(value);}}finally{reader.releaseLock();}const result=new Uint8Array(total);let at=0;for(const c of chunks){result.set(c,at);at+=c.length;}return result;}
function base64(bytes){let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(text);}
export function createRecordingHandler({env,fetchFn=fetch,cryptoImpl=crypto,now=Date.now}={}){
 const origin='https://sighteller.github.io',buckets=new Map();
 const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type,x-gaia-recording-key','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
 const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,'Content-Type':'application/json'}});
 async function bridge(operation,metadata={},data=''){
  const url=env.get('GMAIL_BRIDGE_URL'),secret=env.get('GMAIL_BRIDGE_SECRET');let endpoint;try{endpoint=new URL(url);}catch{throw new InputError('Collegamento Google da configurare.',503);}
  if(endpoint.protocol!=='https:'||endpoint.hostname!=='script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint.pathname)||endpoint.search||endpoint.hash||endpoint.username||endpoint.password||!/^[a-f0-9]{64}$/i.test(secret||''))throw new InputError('Collegamento Google da configurare.',503);
  const payload=[3,operation,metadata,data,Math.floor(now()/1000)];
  const key=await cryptoImpl.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await cryptoImpl.subtle.sign('HMAC',key,new TextEncoder().encode(JSON.stringify(payload)));
  const signature=Array.from(new Uint8Array(sig),n=>n.toString(16).padStart(2,'0')).join('');
  const r=await fetchFn(endpoint.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload,signature}),signal:AbortSignal.timeout(80000)});
  const result=r.ok?await r.json().catch(()=>null):null;
  if(result?.ok!==true){const messages={conflict:'La revisione è stata aggiornata da un altro dispositivo. La tua bozza è conservata: riapri la scheda per confrontarla.',features_conflict:'Esiste già un’estrazione diversa: riapri il video senza sostituire i dati.',video_changed:'Il video è cambiato: conserva l’originale e riapri la scheda.',missing_video:'Video non trovato. Le correzioni già salvate restano disponibili.',invalid_reference:'La sessione non appartiene alla cartella autorizzata.',invalid_review:'Controlla gli intervalli della revisione.',review_incomplete:'Conferma di aver rivisto tutto il blocco prima di salvare.',busy:'Un salvataggio è in corso. Riprova tra poco.'};throw new InputError(messages[result?.code]||'Autorizzazione Drive o script Google da completare. Il video resta in attesa.',result?.code==='conflict'||result?.code==='features_conflict'?409:503);}
  return result;
 }
 return async req=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
  if(req.method!=='POST')return response({error:'Metodo non consentito.'},405);
  if(req.headers.get('origin')&&req.headers.get('origin')!==origin)return response({error:'Origine non consentita.'},403);
  const expected=env.get('GAIA_RECORDINGS_DEVICE_KEY');
  if(!/^[a-f0-9]{64}$/i.test(expected||''))return response({error:'Registrazioni da configurare: manca il codice riservato in Supabase.'},503);
  if(!same(req.headers.get('x-gaia-recording-key'),expected))return response({error:'Codice di collegamento non valido.'},401);
  const bucketKey=req.headers.get('x-forwarded-for')?.split(',')[0]||'device',at=now();let bucket=buckets.get(bucketKey);if(!bucket||at-bucket.at>=60000){bucket={at,n:0};buckets.set(bucketKey,bucket);}if(++bucket.n>16)return response({error:'Troppi caricamenti. Riprova tra un minuto.'},429);if(buckets.size>500)for(const[k,v]of buckets)if(at-v.at>60000)buckets.delete(k);
  try{
   const type=req.headers.get('content-type')||'';
   if(type.startsWith('application/json')){
    const bytes=await boundedBody(req,2500000);const body=JSON.parse(new TextDecoder().decode(bytes));
    if(['sessions','clips','open','review-save'].includes(body.action)){
     let payload={};
     if(body.action==='sessions'){if(body.cursor!==undefined&&(typeof body.cursor!=='string'||body.cursor.length>3000))throw new InputError('Cursore non valido.');payload=body.cursor?{cursor:body.cursor}:{};}
     else if(body.action==='clips'){if(typeof body.folderId!=='string'||!/^[A-Za-z0-9_-]{10,100}$/.test(body.folderId))throw new InputError('Sessione non valida.');payload={folderId:body.folderId};}
     else{payload=validReview(()=>clipReference(body));if(body.action==='review-save'){
      if(!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0||body.reviewed!==true||!Number.isFinite(body.duration)||body.duration<=0||body.duration>1800)throw new InputError('Revisione non valida.');
      const features=body.features?validReview(()=>validateFeatures(body.features)):null,duration=features?.duration||body.duration;
      if(features&&Math.abs(duration-body.duration)>.01)throw new InputError('Durata non coerente.');
      payload={...payload,expectedRevision:body.expectedRevision,duration,annotations:validReview(()=>normalizeAnnotations(body.annotations,duration)),reviewed:body.reviewed,features};
     }}
     const result=await bridge(body.action,payload);delete result.ok;return response(result);
    }
    if(body.action!=='status')throw new InputError('Azione non valida.');
    const state=await bridge('status');if(state.ready!==true||state.deletionPolicy!=='manual')throw new InputError('Completa autorizzazione Drive e conservazione manuale nello script Google.',503);
    return response({ready:true,deletionPolicy:'manual'});
   }
   if(!type.startsWith('multipart/form-data;'))throw new InputError('Formato del caricamento non valido.');
   const bytes=await boundedBody(req,MAX_BODY_BYTES);const form=await new Response(bytes,{headers:{'Content-Type':type}}).formData();const raw=form.get('metadata'),file=form.get('file');
   if(typeof raw!=='string'||raw.length>200000||!(file instanceof Blob)||file.size<32||file.size>MAX_RECORDING_BYTES)throw new InputError('Blocco video non valido.');
   const metadata=sanitizeRecordingMetadata(JSON.parse(raw),now());
   const actual=file.type.split(';')[0];if(actual&&actual!==metadata.mime&&actual!=='application/octet-stream')throw new InputError('Formato del video non coerente.');
   const data=new Uint8Array(await file.arrayBuffer());
   if(metadata.mime==='video/webm'&&!(data[0]===0x1a&&data[1]===0x45&&data[2]===0xdf&&data[3]===0xa3))throw new InputError('Intestazione WebM non valida.');
   if(metadata.mime==='video/mp4'&&String.fromCharCode(...data.slice(4,8))!=='ftyp')throw new InputError('Intestazione MP4 non valida.');
   const result=await bridge('upload',metadata,base64(data));if(result.stored!==true)throw new InputError('Drive non ha confermato il caricamento.',503);
   return response({stored:true,clipId:metadata.clipId,duplicate:result.duplicate===true});
  }catch(e){return response({error:e instanceof InputError?e.message:'Caricamento non riuscito. Il video resta in attesa.'},e instanceof InputError?e.status:500);}
 };
}

