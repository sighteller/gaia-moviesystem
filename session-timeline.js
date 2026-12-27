import {normalizeAnnotations} from './session-review-core.js?v=review2';
export function continuousAllowed(session){return session?.originalReview===false;}
export function buildTimeline(parts){
 if(!Array.isArray(parts)||!parts.length||parts.length>200)throw Error('La sessione non contiene parti leggibili.');
 const ids=new Set(),numbers=new Set();let offset=0;
 return [...parts].sort((a,b)=>a.part-b.part).map(p=>{if(!p.clipId||ids.has(p.clipId)||numbers.has(p.part)||!Number.isInteger(p.part)||!Number.isFinite(p.duration)||p.duration<=0||p.duration>1800)throw Error('La durata o l’ordine delle parti non è valido.');ids.add(p.clipId);numbers.add(p.part);const row={...p,offset,end:offset+p.duration};offset=row.end;return row;});
}
export function locateTime(parts,time){
 if(!parts.length||!Number.isFinite(time))throw Error('Posizione non valida.');
 const t=Math.max(0,Math.min(parts.at(-1).end,time)),index=parts.findIndex(p=>t<p.end);
 const i=index<0?parts.length-1:index;return {index:i,localTime:Math.max(0,Math.min(parts[i].duration,t-parts[i].offset))};
}
export function globalCorrections(parts){
 const rows=parts.flatMap(p=>p.annotations.map(a=>({...a,start:a.start+p.offset,end:a.end+p.offset,refs:[{clipId:p.clipId,id:a.id}]}))).sort((a,b)=>a.start-b.start||a.end-b.end),out=[];
 for(const row of rows){const previous=out.at(-1);if(previous&&previous.label===row.label&&previous.note===row.note&&Math.abs(previous.end-row.start)<.002&&previous.refs.at(-1).clipId!==row.refs[0].clipId){previous.end=row.end;previous.refs.push(...row.refs);}else out.push(row);}
 return out;
}
export function applyCorrection(parts,correction,oldRefs=[],uuid=()=>crypto.randomUUID()){
 const total=parts.at(-1)?.end;if(!Number.isFinite(correction.start)||!Number.isFinite(correction.end)||correction.start<0||correction.end<=correction.start||correction.end>total+.001)throw Error('Controlla inizio e fine dell’intervallo.');
 return parts.map(p=>{const keep=p.annotations.filter(a=>!oldRefs.some(r=>r.clipId===p.clipId&&r.id===a.id));const start=Math.max(p.offset,correction.start),end=Math.min(p.end,correction.end);if(end>start+.000001)keep.push({id:oldRefs.find(r=>r.clipId===p.clipId)?.id||uuid(),start:start-p.offset,end:end-p.offset,label:correction.label,note:correction.note});return {...p,annotations:normalizeAnnotations(keep,p.duration)};});
}
export function removeCorrection(parts,refs){return parts.map(p=>({...p,annotations:p.annotations.filter(a=>!refs.some(r=>r.clipId===p.clipId&&r.id===a.id))}));}
export function sessionProgress(parts){return {reviewed:parts.length>0&&parts.every(p=>p.reviewed===true),saved:parts.length>0&&parts.every(p=>!p.dirty&&p.review?.reviewed===true),deletable:parts.length>0&&parts.every(p=>!p.dirty&&p.review?.videoEliminabile===true),extracted:parts.length>0&&parts.every(p=>!!p.features)};}
export function clock(t){t=Math.max(0,t);return `${Math.floor(t/60).toString().padStart(2,'0')}:${(t%60).toFixed(1).padStart(4,'0')}`;}
