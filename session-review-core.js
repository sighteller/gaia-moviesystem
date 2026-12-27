export const SAMPLE_HZ=8, EXTRACTOR='gaia-pose-expression-1';
export const LABELS={yes:'Sì',no:'No',rest:'Riposo / nessuna risposta',unavailable:'Non valutabile'};
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function clipReference(v){if(!v||typeof v.folderId!=='string'||!/^[A-Za-z0-9_-]{10,100}$/.test(v.folderId)||!uuid(v.clipId))throw Error('Sessione non valida.');return {folderId:v.folderId,clipId:v.clipId};}
export function validateFeatures(v){
 if(!v||v.version!==1||v.kind!=='gaia-pose-samples'||v.extractor!==EXTRACTOR||v.sdk!=='MediaPipe Web 0.10.21 IMAGE CPU'||!hash(v.videoSha256)||!Number.isFinite(v.duration)||v.duration<=0||v.duration>1800||v.sampleHz!==SAMPLE_HZ||v.complete!==true||!Array.isArray(v.frames)||v.frames.length!==Math.ceil(v.duration*SAMPLE_HZ)||v.frames.length>14400)throw Error('Estrazione incompleta o non compatibile.');
 const frames=v.frames.map((r,i)=>{if(!Array.isArray(r)||r.length!==8||!Number.isFinite(r[0])||Math.abs(r[0]-i/SAMPLE_HZ)>.002||![0,1,2].includes(r[4]))throw Error('Fotogrammi non coerenti con il video.');const pose=r.slice(1,4),roi=r.slice(5,8);if(!(pose.every(x=>x===null)||pose.every(x=>Number.isFinite(x)&&Math.abs(x)<=Math.PI+.01))||r[4]!==1&&pose.some(x=>x!==null))throw Error('Movimento non valido.');if(!(roi.every(x=>x===null)||roi.every(Number.isFinite)&&roi[0]>=0&&roi[1]>=0&&roi[2]>=.125&&roi[2]<=1&&roi[0]+roi[2]<=1.00001&&roi[1]+roi[2]<=1.00001))throw Error('Ritaglio non valido.');return r.slice();});
 return {version:1,kind:'gaia-pose-samples',extractor:EXTRACTOR,sdk:v.sdk,videoSha256:v.videoSha256,duration:v.duration,sampleHz:SAMPLE_HZ,complete:true,frames};
}
export function normalizeAnnotations(rows,duration){
 if(!Array.isArray(rows)||rows.length>2000)throw Error('Troppe correzioni.');const ids=new Set();return rows.map(a=>{if(!a||!uuid(a.id)||ids.has(a.id)||!Object.hasOwn(LABELS,a.label)||!Number.isFinite(a.start)||!Number.isFinite(a.end)||a.start<0||a.end<=a.start||a.end>duration+.001||typeof a.note!=='string'||a.note.length>500)throw Error('Controlla tempi e risposta degli intervalli.');ids.add(a.id);return {id:a.id,start:a.start,end:Math.min(duration,a.end),label:a.label,note:a.note};}).sort((a,b)=>a.start-b.start||a.end-b.end).map((a,i,all)=>{if(i&&a.start<all[i-1].end-.001)throw Error('Gli intervalli si sovrappongono: correggili prima di salvare.');return a;});
}
export function trainingSamples(features,annotations,metadata={},reviewed=false){
 if(!features||!reviewed)return [];
 const rows=normalizeAnnotations(annotations,features.duration),events=metadata.events||[];
 return features.frames.flatMap(frame=>{
  if(frame[1]===null)return [];
  const correction=rows.find(a=>frame[0]>=a.start&&frame[0]<a.end);
  if(correction)return correction.label==='unavailable'?[]:[[frame[0],correction.label,'correction']];
  const event=recordedState(events,metadata,frame[0]);
  return event&&['yes','no','rest'].includes(event.state)?[[frame[0],event.state,'confirmed']]:[];
 });
}
export function reviewReadiness(features,annotations,reviewed,metadata={}){
 if(!reviewed)return {ready:false,reason:'Spunta la conferma dopo aver rivisto tutto il blocco: le risposte registrate senza correzioni saranno confermate.'};
 if(!features)return {ready:false,reason:'Revisione completata. Estrai e salva i dati del movimento prima di eliminare il video.'};
 if(trainingSamples(features,annotations,metadata,true).length<5)return {ready:false,reason:'Troppi pochi dati confermati e leggibili: conserva il video.'};
 return {ready:true,reason:'Revisione completa e dati utilizzabili. Dopo il salvataggio, il video può essere eliminato manualmente da Drive; conserva tutti i file JSON.'};
}
export function recordedAt(metadata,seconds){return (metadata.startedAt-metadata.sessionStartedAt)/1000+seconds;}
export function recordedState(events,metadata,seconds){
 const at=recordedAt(metadata,seconds)*1000;
 let last=null;for(const e of events)if(e.type==='signal'&&Number.isFinite(e.at)&&e.at<=at&&(!last||e.at>=last.at))last=e;
 if(!last||at-last.at>1000)return null;
 if(events.some(e=>e.type==='pause'&&e.at>last.at&&e.at<=at))return null;
 return last;
}
export function signalPresentation(event){
 const state=event?.state;
 const labels={yes:'Sì',no:'No',rest:'No / Riposo',uncertain:'Incerto',unavailable:'Non valutabile'};
 return Object.hasOwn(labels,state)?{state,label:labels[state]}:{state:'unavailable',label:'Nessuna lettura'};
}
