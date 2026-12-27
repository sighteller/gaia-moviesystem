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
export function reviewReadiness(features,annotations,reviewed){
 if(!features)return {ready:false,reason:'Estrai e salva i dati del movimento prima di eliminare il video.'};
 const rows=normalizeAnnotations(annotations,features.duration);let end=0;for(const a of rows){if(a.start>end+.001)return {ready:false,reason:'Ci sono parti del video ancora da etichettare.'};end=a.end;}
 if(end<features.duration-.001)return {ready:false,reason:'Completa le etichette fino alla fine del video.'};
 if(!reviewed)return {ready:false,reason:'Conferma di aver terminato la revisione.'};
 const usable=features.frames.filter(r=>r[1]!==null&&rows.some(a=>a.label!=='unavailable'&&r[0]>=a.start&&r[0]<a.end)).length;
 if(usable<5)return {ready:false,reason:'Troppi pochi dati del viso utilizzabili: conserva il video.'};
 return {ready:true,reason:'Dati e correzioni completi. Il video può essere eliminato manualmente da Drive; conserva i file JSON.'};
}
export function recordedAt(metadata,seconds){return (metadata.startedAt-metadata.sessionStartedAt)/1000+seconds;}
export function recordedState(events,metadata,seconds){const at=recordedAt(metadata,seconds)*1000;return events.filter(e=>e.type==='signal'&&e.at<=at).at(-1)||null;}
