import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';import {createHmac,createHash,webcrypto} from 'node:crypto';
import {validateFeatures,normalizeAnnotations,reviewReadiness,recordedState,trainingSamples,signalPresentation} from '../session-review-core.js';
import {createRecordingHandler} from '../supabase/functions/gaia-recordings/recording-handler.js';
const id='5d28dc0a-970c-4132-9aa4-204153c658b0',sid='28712d51-6675-46e6-9678-e11126ab3920',folderId='private-session-folder',token='a'.repeat(64),secret='b'.repeat(64),now=Date.now();
const feature=()=>({version:1,kind:'gaia-pose-samples',extractor:'gaia-pose-expression-1',sdk:'MediaPipe Web 0.10.21 IMAGE CPU',videoSha256:'c'.repeat(64),duration:2,sampleHz:8,complete:true,frames:Array.from({length:16},(_,i)=>[i/8,.1,.2,.3,1,0,0,1])});
const label=(start=0,end=2)=>({id,start,end,label:'yes',note:''});
test('complete extraction and complete human review are both required before deletion',()=>{const f=validateFeatures(feature());assert.equal(reviewReadiness(f,[label()],true).ready,true);assert.equal(reviewReadiness(f,[label(0,1)],true).ready,true);assert.equal(reviewReadiness(f,[label()],false).ready,false);assert.equal(reviewReadiness(null,[label()],true).ready,false);});
test('missing faces are retained and cannot make an unusable video deletable',()=>{const f=feature();f.frames.forEach(r=>{r[1]=r[2]=r[3]=null;r[4]=0;});assert.equal(validateFeatures(f).frames.length,16);assert.equal(reviewReadiness(f,[label()],true).ready,false);});
test('truncated, duplicated or invalid samples cannot be called a complete extraction',()=>{for(const modify of [f=>f.frames.pop(),f=>f.frames[2][0]=0,f=>f.frames[0][1]=Infinity,f=>f.complete=false,f=>f.videoSha256='bad']){const f=feature();modify(f);assert.throws(()=>validateFeatures(f));}});
test('annotations reject overlaps, unknown labels and invalid bounds',()=>{assert.throws(()=>normalizeAnnotations([label(),{...label(1,2),id:sid}],2),/sovrappongono/);assert.throws(()=>normalizeAnnotations([{...label(),label:'maybe'}],2));assert.throws(()=>normalizeAnnotations([label(2,1)],2));});
test('recorded signals use session offsets and do not confuse prompts with responses',()=>{const m={startedAt:4000,sessionStartedAt:1000};assert.equal(recordedState([{type:'signal',at:3200,state:'yes'},{type:'question',at:3300,text:'Ciao'}],m,.4).state,'yes');});
const env={get:n=>({GAIA_RECORDINGS_DEVICE_KEY:token,GMAIL_BRIDGE_SECRET:secret,GMAIL_BRIDGE_URL:'https://script.google.com/macros/s/test/exec'}[n])};
function req(body,key=token){return new Request('https://test',{method:'POST',headers:{'content-type':'application/json','x-gaia-recording-key':key,origin:'https://sighteller.github.io'},body:JSON.stringify(body)});}
test('review reads stay behind device authentication and cannot select arbitrary Drive files',async()=>{let calls=0;const h=createRecordingHandler({env,cryptoImpl:webcrypto,fetchFn:async()=>{calls++;return new Response('{}');}});assert.equal((await h(req({action:'sessions'},''))).status,401);assert.equal((await h(req({action:'open',folderId:'../another',clipId:id}))).status,400);assert.equal(calls,0);});
test('review save is signed, normalized and protects concurrent revisions',async()=>{let payload;const h=createRecordingHandler({env,cryptoImpl:webcrypto,fetchFn:async(u,init)=>{const b=JSON.parse(init.body);payload=b.payload;assert.equal(createHmac('sha256',secret).update(JSON.stringify(payload)).digest('hex'),b.signature);return new Response(JSON.stringify({ok:false,code:'conflict'}));}});const r=await h(req({action:'review-save',folderId,clipId:id,expectedRevision:2,duration:2,annotations:[label()],reviewed:true,features:feature(),secret:'not forwarded'}));assert.equal(r.status,409);assert.equal(payload[2].secret,undefined);assert.equal(payload[1],'review-save');});
const source=await readFile(new URL('../integrations/gmail/Code.gs',import.meta.url),'utf8');
function gas(){const map=new Map(),seq={n:0};class Folder{constructor(id,parent,mark){this.id=id;this.parent=parent;this.description=JSON.stringify(mark);this.files=[];this.folders=[];map.set(id,this);}getId(){return this.id;}getSharingAccess(){return 'private';}getDescription(){return this.description;}getParents(){return iter(this.parent?[this.parent]:[]);}getFolders(){return iter([...this.folders]);}getFiles(){return iter([...this.files]);}getFilesByName(n){return iter(this.files.filter(f=>f.name===n));}createFile(name,text,mime){if(typeof name!=='string')throw Error('Unexpected blob');const f=new File(name,Buffer.from(text));this.files.push(f);return f;}}
 const iter=rows=>({hasNext:()=>rows.length>0,next:()=>rows.shift(),getContinuationToken:()=>''});class File{constructor(name,bytes,marker){this.name=name;this.bytes=bytes;this.description=JSON.stringify(marker);}getName(){return this.name;}getDescription(){return this.description;}setDescription(s){this.description=s;return this;}getSize(){return this.bytes.length;}getBlob(){return {getBytes:()=>this.bytes,getDataAsString:()=>this.bytes.toString()};}}
 const root=new Folder('private-root-folder',null,{}),folder=new Folder(folderId,root,{source:'gaia-camera-session-v1',sessionId:sid,startedAt:now-2000}),other=new Folder('outside-session-folder',null,{source:'gaia-camera-session-v1',sessionId:sid});root.folders.push(folder);const metadata={clipId:id,sessionId:sid,part:1,mime:'video/webm',startedAt:now-2000,endedAt:now,sessionStartedAt:now-2000};const bytes=Buffer.from('test video bytes with identity hash');folder.files.push(new File('clip.json',Buffer.from(JSON.stringify(metadata)),{source:'gaia-camera-clip-v1',clipId:id}),new File('clip.webm',bytes,{source:'gaia-camera-clip-v1',clipId:id}));
 const context=vm.createContext({console,Date,JSON,Number,Array,String,DriveApp:{Access:{PRIVATE:'private'},getFolderById:id=>{if(!map.has(id))throw Error('not found');return map.get(id);}},LockService:{getScriptLock:()=>({tryLock:()=>true,hasLock:()=>true,releaseLock(){}})},Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(algo,v)=>[...createHash('sha256').update(v).digest()],base64Encode:v=>Buffer.from(v).toString('base64')}});vm.runInContext(source,context);return{context,root,folder,other,bytes};}
test('Drive listing and opening cannot escape the configured private folder',()=>{const f=gas();assert.equal(f.context.recordingReviewApi_(f.root,'sessions',{}).sessions.length,1);assert.throws(()=>f.context.recordingReviewApi_(f.root,'clips',{folderId:f.other.id}),/invalid_reference/);const data=f.context.recordingReviewApi_(f.root,'open',{folderId,clipId:id});assert.equal(Buffer.from(data.video.base64,'base64').toString(),f.bytes.toString());});
test('features are kept once, revisions append and a stale save cannot overwrite them',()=>{const f=gas(),features=feature();features.videoSha256=createHash('sha256').update(f.bytes).digest('hex');const payload={folderId,clipId:id,expectedRevision:0,duration:2,features,annotations:[label()],reviewed:true};const r=f.context.recordingReviewApi_(f.root,'review-save',payload);assert.equal(r.review.videoEliminabile,true);assert.equal(r.review.revision,1);const files=f.folder.files.length;assert.throws(()=>f.context.recordingReviewApi_(f.root,'review-save',payload),/conflict/);assert.equal(f.folder.files.length,files);const next=f.context.recordingReviewApi_(f.root,'review-save',{...payload,features:null,expectedRevision:1,annotations:[{...label(),note:'correzione aggiornata'}],reviewed:true});assert.equal(next.review.revision,2);assert.equal(next.review.videoEliminabile,true);assert.equal(f.folder.files.filter(x=>x.name.startsWith('Movimento')).length,1);assert.equal(f.folder.files.filter(x=>x.name.startsWith('Revisione')).length,2);});
test('data and revisions remain readable after manual video removal',()=>{const f=gas(),features=feature();features.videoSha256=createHash('sha256').update(f.bytes).digest('hex');f.context.recordingReviewApi_(f.root,'review-save',{folderId,clipId:id,expectedRevision:0,duration:2,features,annotations:[label()],reviewed:true});f.folder.files=f.folder.files.filter(x=>!x.name.endsWith('webm'));const data=f.context.recordingReviewApi_(f.root,'open',{folderId,clipId:id});assert.equal(data.video,null);assert.equal(data.features.frames.length,16);assert.equal(data.review.revision,1);});
test('changed video bytes and tampered feature files cannot be marked deletable',()=>{const f=gas();assert.throws(()=>f.context.recordingReviewApi_(f.root,'review-save',{folderId,clipId:id,expectedRevision:0,duration:2,features:feature(),annotations:[label()],reviewed:true}),/video_changed/);});

test('unmarked answers are confirmed only after whole-block review, while explicit corrections win',()=>{
 const f=feature(),m={startedAt:1000,sessionStartedAt:1000,events:[{type:'signal',at:0,state:'yes'},{type:'signal',at:500,state:'rest'},{type:'signal',at:1000,state:'uncertain'},{type:'signal',at:1500,state:'unavailable'}]};
 const a=[{...label(.25,.5),label:'no'}],samples=trainingSamples(f,a,m,true);
 assert.equal(trainingSamples(f,a,m,false).length,0);
 assert.deepEqual(samples.find(r=>r[0]===.25),[.25,'no','correction']);
 assert.deepEqual(samples.find(r=>r[0]===.5),[.5,'rest','confirmed']);
 assert.equal(samples.some(r=>r[0]>=1),false);
 assert.equal(reviewReadiness(f,[],true,m).ready,true);
});
test('gaps and pauses never turn into implicit No labels',()=>{
 const f=feature(),m={startedAt:1000,sessionStartedAt:1000,events:[{type:'signal',at:0,state:'yes'},{type:'pause',at:500}]};
 assert.ok(trainingSamples(f,[],m,true).every(r=>r[0]<.5));
 assert.equal(recordedState([{type:'signal',at:0,state:'yes'}],m,1.2),null);
});
test('signal presentation keeps readable text as well as color categories',()=>{
 assert.deepEqual(signalPresentation({state:'yes'}),{state:'yes',label:'Sì'});
 assert.equal(signalPresentation({state:'rest'}).label,'No / Riposo');
 assert.equal(signalPresentation({state:'uncertain'}).label,'Incerto');
 assert.equal(signalPresentation(null).state,'unavailable');
});
test('Drive rejects unchecked reviews and stores implicit confirmed labels without requiring full intervals',()=>{
 const f=gas(),features=feature();features.videoSha256=createHash('sha256').update(f.bytes).digest('hex');
 const metadata=f.folder.files.find(x=>x.name==='clip.json');const m=JSON.parse(metadata.bytes);m.events=[{type:'signal',at:0,state:'yes'},{type:'signal',at:500,state:'rest'},{type:'signal',at:1000,state:'uncertain'},{type:'signal',at:1500,state:'yes'}];metadata.bytes=Buffer.from(JSON.stringify(m));
 const payload={folderId,clipId:id,expectedRevision:0,duration:2,features,annotations:[],reviewed:false};
 assert.throws(()=>f.context.recordingReviewApi_(f.root,'review-save',payload),/review_incomplete/);
 const saved=f.context.recordingReviewApi_(f.root,'review-save',{...payload,reviewed:true});
 assert.equal(saved.review.videoEliminabile,true);
 assert.equal(saved.review.reviewPolicy,'corrections-only-v1');
 assert.equal(saved.review.confirmedSamples.some(r=>r[0]>=1&&r[0]<1.5),false);
 const list=f.context.recordingReviewApi_(f.root,'clips',{folderId});
 assert.equal(list.clips[0].reviewed,true);
 assert.equal(list.clips[0].revision,1);
});

test('protected session configuration is fail-closed and listing never changes reviewed files',()=>{
 const f=gas(),before=JSON.stringify(f.folder.files);
 assert.equal(f.context.recordingOriginalSessions_(),null);
 assert.equal(f.context.recordingReviewApi_(f.root,'sessions',{}).sessions[0].originalReview,true);
 f.context.PropertiesService={getScriptProperties:()=>({getProperty:()=>JSON.stringify({version:1,folderIds:[folderId]})})};
 assert.equal(f.context.recordingReviewApi_(f.root,'sessions',{}).sessions[0].originalReview,true);
 f.context.PropertiesService={getScriptProperties:()=>({getProperty:()=>JSON.stringify({version:1,folderIds:['another-protected-folder']})})};
 assert.equal(f.context.recordingReviewApi_(f.root,'sessions',{}).sessions[0].originalReview,false);
 assert.equal(JSON.stringify(f.folder.files),before);
});

