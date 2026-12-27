import {BrowserFaceEngine} from './browser-face-engine.js?v=20261120browser';
import {refreshSharedModel} from './browser-model-store.js?v=20261120shared';
import {SAMPLE_HZ,EXTRACTOR,validateFeatures} from './session-review-core.js?v=review1';
export async function extractMovements(video,videoSha256,{signal,onProgress=()=>{},engineFactory=()=>new BrowserFaceEngine()}={}){
 const engine=engineFactory(),original={time:video.currentTime,muted:video.muted,rate:video.playbackRate};const duration=video.duration;
 if(!Number.isFinite(duration)||duration<=0||duration>1800)throw Error('Durata del video non leggibile.');
 const abort=()=>{if(signal?.aborted)throw new DOMException('Estrazione annullata.','AbortError');};
 const seek=time=>new Promise((resolve,reject)=>{let timer;const clean=()=>{clearTimeout(timer);video.removeEventListener('seeked',done);signal?.removeEventListener('abort',cancel);};const done=()=>{clean();Math.abs(video.currentTime-time)>.05?reject(Error('Un fotogramma non è leggibile: estrazione incompleta.')):resolve();};const cancel=()=>{clean();reject(new DOMException('Estrazione annullata.','AbortError'));};if(signal?.aborted)return cancel();if(Math.abs(video.currentTime-time)<.001&&video.readyState>=2)return resolve();video.addEventListener('seeked',done,{once:true});signal?.addEventListener('abort',cancel,{once:true});timer=setTimeout(()=>{clean();reject(Error('Il video non risponde. I dati incompleti non vengono segnati come pronti.'));},15000);video.currentTime=time;});
 video.pause();video.muted=true;
 try{abort();const shared=await refreshSharedModel({force:true,allowCache:true});if(!shared.model)throw Error('Manca il modello necessario ad avviare il lettore del viso.');await engine.start(shared.model);await engine.reset(null);const frames=[],count=Math.ceil(duration*SAMPLE_HZ);
  for(let i=0;i<count;i++){abort();if(document.hidden)throw Error('Estrazione sospesa: mantieni questa scheda visibile e riprova.');const t=i/SAMPLE_HZ;await seek(t);abort();const f=await engine.frame(video,t,0);frames.push([t,...(f.pose||[null,null,null]),f.face_count,...(f.roi||[null,null,null])]);onProgress((i+1)/count);}
  abort();return validateFeatures({version:1,kind:'gaia-pose-samples',extractor:EXTRACTOR,sdk:'MediaPipe Web 0.10.21 IMAGE CPU',videoSha256,duration,sampleHz:SAMPLE_HZ,complete:true,frames});
 }finally{engine.close();video.muted=original.muted;video.playbackRate=original.rate;video.currentTime=Math.min(original.time,duration);}
}
