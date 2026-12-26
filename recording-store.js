export const RECORDING_RETENTION_MS=10*24*60*60*1000;
export function createRecordingStore({indexedDB=globalThis.indexedDB,now=Date.now,databaseName='gaia-camera-recordings-v1'}={}){
 let opening;
 function db(){if(!indexedDB)throw Error('Il browser non consente il salvataggio temporaneo delle registrazioni.');return opening??=new Promise((resolve,reject)=>{const r=indexedDB.open(databaseName,1);r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('settings',{keyPath:'name'});d.createObjectStore('sessions',{keyPath:'id'});d.createObjectStore('clips',{keyPath:'id'});const c=d.createObjectStore('chunks',{keyPath:['clipId','index']});c.createIndex('clipId','clipId');};r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Chiudi le altre schede di Gaia e riprova.'));});}
 async function transaction(stores,mode,operation){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction(stores,mode);let value;try{value=operation(t);}catch(e){t.abort();reject(e);return;}t.oncomplete=()=>resolve(typeof value==='function'?value():value);t.onerror=()=>reject(t.error||Error('Salvataggio temporaneo non riuscito.'));t.onabort=()=>reject(t.error||Error('Salvataggio temporaneo interrotto.'));});}
 const all=store=>transaction([store],'readonly',t=>{const r=t.objectStore(store).getAll();return()=>r.result;});
 const get=(store,id)=>transaction([store],'readonly',t=>{const r=t.objectStore(store).get(id);return()=>r.result;});
 const put=(store,value)=>transaction([store],'readwrite',t=>{t.objectStore(store).put(value);});
 async function dropClip(id){await transaction(['clips','chunks'],'readwrite',t=>{t.objectStore('clips').delete(id);const r=t.objectStore('chunks').index('clipId').openKeyCursor(IDBKeyRange.only(id));r.onsuccess=()=>{const c=r.result;if(c){t.objectStore('chunks').delete(c.primaryKey);c.continue();}};});}
 return {
  setting:async name=>(await get('settings',name))?.value,
  setSetting:(name,value)=>put('settings',{name,value}),
  saveSession:session=>put('sessions',session),
  saveClip:clip=>put('clips',clip),
  async append(clipId,index,blob){await put('chunks',{clipId,index,blob});},
  async blob(clip){const rows=await transaction(['chunks'],'readonly',t=>{const r=t.objectStore('chunks').index('clipId').getAll(IDBKeyRange.only(clip.id));return()=>r.result;});rows.sort((a,b)=>a.index-b.index);return new Blob(rows.map(r=>r.blob),{type:clip.mime});},
  clips:()=>all('clips'),session:id=>get('sessions',id),dropClip,
  async purge(){const clips=await all('clips');for(const c of clips)if(now()-c.sessionStartedAt>=RECORDING_RETENTION_MS)await dropClip(c.id);const remaining=new Set((await all('clips')).map(c=>c.sessionId));for(const s of await all('sessions'))if(!remaining.has(s.id)&&now()-s.startedAt>=RECORDING_RETENTION_MS)await transaction(['sessions'],'readwrite',t=>t.objectStore('sessions').delete(s.id));},
  async recover(){await this.purge();for(const c of await all('clips'))if(c.status==='capturing'){const blob=await this.blob(c);if(blob.size)await put('clips',{...c,status:'ready',incomplete:true,endedAt:c.lastDataAt||c.startedAt});else await dropClip(c.id);}}
 };
}
