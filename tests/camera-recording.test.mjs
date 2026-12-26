import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createSessionRecorder,supportedRecordingType} from '../camera-recorder-core.js';
import {createRecordingHandler,sanitizeRecordingMetadata} from '../supabase/functions/gaia-recordings/recording-handler.js';
const clipId='5d28dc0a-970c-4132-9aa4-204153c658b0',sessionId='28712d51-6675-46e6-9678-e11126ab3920',timestamp=Date.UTC(2026,11,26,12);
function memory(){const clips=new Map(),chunks=new Map(),sessions=new Map();return {clips:async()=>[...clips.values()],saveClip:async c=>clips.set(c.id,structuredClone(c)),saveSession:async s=>sessions.set(s.id,structuredClone(s)),append:async(id,index,b)=>chunks.set(id+':'+index,{id,index,b}),blob:async c=>new Blob([...chunks.values()].filter(x=>x.id===c.id).sort((a,b)=>a.index-b.index).map(x=>x.b),{type:c.mime}),dropClip:async id=>clips.delete(id),sessions};}
function mockRecorder(){const created=[];class Recorder{static isTypeSupported(type){return type==='video/webm;codecs=vp8,opus';}constructor(stream,options){this.stream=stream;this.mimeType=options.mimeType;this.state='inactive';created.push(this);}start(){this.state='recording';}stop(){this.state='inactive';queueMicrotask(()=>{this.ondataavailable?.({data:new Blob([new Uint8Array(64)],{type:this.mimeType})});this.onstop?.();});}}return {Recorder,created};}
const stream={getVideoTracks:()=>[{}],getAudioTracks:()=>[{}]};
async function drain(recorder){for(let i=0;i<5;i++){await Promise.resolve();await recorder.settled();}}
test('record video and microphone, flush the last data and keep timestamped decisions',async()=>{
 const store=memory(),{Recorder,created}=mockRecorder();let clock=0,id=0,ready=0;const r=createSessionRecorder({store,Recorder,uuid:()=>String(++id),now:()=>timestamp+clock,monotonic:()=>clock,setTimer:()=>1,clearTimer:()=>{},onReady:()=>ready++});
 await r.start(stream,{deviceId:sessionId,model:'Modello test'});assert.equal(created[0].stream,stream);clock=1500;r.log('question',{text:'Sei sicura?'});clock=3000;r.log('decision',{text:'choose',option:'Film'});r.stop('film-confirmed');await drain(r);
 const [clip]=await store.clips();assert.equal(clip.status,'ready');assert.equal(clip.stopReason,'film-confirmed');assert.equal((await store.blob(clip)).size,64);assert.ok(clip.events.some(e=>e.type==='decision'&&e.at===3000));assert.equal(ready,1);assert.equal(r.isRecording(),false);
});
test('segments are separate complete recordings and a fast restart waits for the old stop',async()=>{
 const store=memory(),{Recorder,created}=mockRecorder();let timer,id=0;const r=createSessionRecorder({store,Recorder,uuid:()=>String(++id),now:()=>timestamp,monotonic:()=>0,setTimer:fn=>(timer=fn,1),clearTimer:()=>{}});
 await r.start(stream);timer();await drain(r);assert.equal(created.length,2);assert.equal((await store.clips()).filter(c=>c.status==='ready').length,1);
 r.stop();const restart=r.start(stream);await drain(r);await restart;assert.equal(created.length,3);r.stop();await drain(r);
});
test('missing microphone and unsupported formats never start a misleading recording',async()=>{
 const {Recorder}=mockRecorder(),r=createSessionRecorder({store:memory(),Recorder});await assert.rejects(()=>r.start({getVideoTracks:()=>[{}],getAudioTracks:()=>[]}),/microfono/);assert.equal(supportedRecordingType({isTypeSupported:()=>false}),null);
});
const token='a'.repeat(64),secret='b'.repeat(64),env={get:n=>({GAIA_RECORDINGS_DEVICE_KEY:token,GMAIL_BRIDGE_URL:'https://script.google.com/macros/s/recording-test/exec',GMAIL_BRIDGE_SECRET:secret}[n])};
function handler(fetchFn){return createRecordingHandler({env,fetchFn,cryptoImpl:webcrypto,now:()=>timestamp});}
function metadata(overrides={}){return {version:1,clipId,sessionId,part:1,sessionStartedAt:timestamp-10000,startedAt:timestamp-10000,endedAt:timestamp,deviceId:sessionId,model:'test',mime:'video/webm',events:[{type:'decision',at:1500,text:'choose',secret:'must not persist'}],...overrides};}
function request(body,key=token,origin='https://sighteller.github.io'){return new Request('https://example.test',{method:'POST',headers:{'Content-Type':'application/json','x-gaia-recording-key':key,origin},body:JSON.stringify(body)});}
test('the upload service rejects missing or wrong device credentials before contacting Drive',async()=>{let calls=0;const h=handler(async()=>{calls++;});assert.equal((await h(request({action:'status'},''))).status,401);assert.equal((await h(request({action:'status'},'c'.repeat(64)))).status,401);assert.equal((await h(request({action:'status'},token,'https://other.test'))).status,403);assert.equal(calls,0);});
test('health only becomes ready after Drive confirms the 10-day cleanup',async()=>{const h=handler(async()=>new Response(JSON.stringify({ok:true,ready:true,retentionDays:10})));const r=await h(request({action:'status'}));assert.equal(r.status,200);assert.deepEqual(await r.json(),{ready:true,retentionDays:10});const old=handler(async()=>new Response(JSON.stringify({ok:false})));assert.equal((await old(request({action:'status'}))).status,503);});
test('signed upload preserves video and sanitized logs without exposing the bridge secret',async()=>{
 let payload;const h=handler(async(url,init)=>{assert.equal(url,env.get('GMAIL_BRIDGE_URL'));const body=JSON.parse(init.body);payload=body.payload;const key=await webcrypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);assert.ok(await webcrypto.subtle.verify('HMAC',key,Uint8Array.from(body.signature.match(/../g),x=>parseInt(x,16)),new TextEncoder().encode(JSON.stringify(body.payload))));return new Response(JSON.stringify({ok:true,stored:true}));});
 const form=new FormData();form.set('metadata',JSON.stringify(metadata()));form.set('file',new Blob([new Uint8Array([0x1a,0x45,0xdf,0xa3,...new Array(60).fill(0)])],{type:'video/webm'}),'recording');const r=await h(new Request('https://example.test',{method:'POST',headers:{'x-gaia-recording-key':token,origin:'https://sighteller.github.io'},body:form}));assert.equal(r.status,200);assert.equal((await r.json()).stored,true);assert.equal(payload[0],3);assert.equal(payload[2].events[0].secret,undefined);assert.equal(Buffer.from(payload[3],'base64').length,64);assert.equal(payload[2].expiresAt,metadata().sessionStartedAt+10*86400000);
});
test('expired recordings, invalid events and future timestamps cannot be uploaded',()=>{assert.throws(()=>sanitizeRecordingMetadata(metadata({sessionStartedAt:timestamp-10*86400000}),timestamp),/scaduta/);assert.throws(()=>sanitizeRecordingMetadata(metadata({endedAt:timestamp+120000}),timestamp),/orario/);assert.throws(()=>sanitizeRecordingMetadata(metadata({events:[{type:'unknown',at:1}]}),timestamp),/Evento/);});
