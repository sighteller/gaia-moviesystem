import test from 'node:test';
import assert from 'node:assert/strict';
import {createCameraRecordings} from '../camera-recording.js';
const settle=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r));};
function fixture(){
 const oldDocument=globalThis.document,oldWindow=globalThis.window;globalThis.document={createElement:()=>({hidden:true,setAttribute(){}}),body:{append(){}}};globalThis.window={addEventListener(){}};
 const clips=new Map(),timers=[];const first={id:crypto.randomUUID(),sessionId:crypto.randomUUID(),part:1,sessionStartedAt:Date.now()-10000,startedAt:Date.now()-10000,endedAt:Date.now(),status:'ready',mime:'video/webm',bytes:64,events:[]};clips.set(first.id,first);
 const store={setting:async name=>name==='device-key'?'a'.repeat(64):true,recover:async()=>{},purge:async()=>{},clips:async()=>[...clips.values()],blob:async()=>new Blob([new Uint8Array(64)],{type:'video/webm'}),session:async()=>({deviceId:crypto.randomUUID(),model:'test'}),dropClip:async id=>clips.delete(id)};
 return {clips,timers,first,store,schedule:(fn,delay)=>(timers.push({fn,delay}),timers.length),cancel(){},restore(){globalThis.document=oldDocument;globalThis.window=oldWindow;}};
}
test('a failed upload keeps the video and schedules a retry',async()=>{
 const f=fixture();try{const client=createCameraRecordings({deviceId:()=>'',store:f.store,schedule:f.schedule,cancel:f.cancel,fetchFn:async()=>new Response(JSON.stringify({error:'Test offline'}),{status:503})});await client.ready;await settle();assert.equal(f.clips.size,1);assert.ok(f.timers.some(t=>t.delay===60000));}finally{f.restore();}
});
test('a clip arriving during an upload is retried rather than left behind',async()=>{
 const f=fixture();let release,uploads=0;try{const client=createCameraRecordings({deviceId:()=>'',store:f.store,schedule:f.schedule,cancel:f.cancel,fetchFn:async()=>{uploads++;if(uploads===1)await new Promise(r=>release=r);return new Response(JSON.stringify({stored:true}));}});await client.ready;await settle();assert.equal(uploads,1);const next={...f.first,id:crypto.randomUUID(),part:2};f.clips.set(next.id,next);await client.retry();release();await settle();assert.equal(f.clips.size,1);const retry=f.timers.find(t=>t.delay===1000);assert.ok(retry);retry.fn();await settle();assert.equal(uploads,2);assert.equal(f.clips.size,0);}finally{f.restore();}
});

test('a recording older than ten days is uploaded rather than discarded',async()=>{
 const f=fixture();let uploaded=0;f.first.sessionStartedAt=Date.now()-90*86400000;f.first.startedAt=f.first.sessionStartedAt;f.first.endedAt=f.first.startedAt+10000;try{const client=createCameraRecordings({deviceId:()=>'',store:f.store,schedule:f.schedule,cancel:f.cancel,fetchFn:async()=>{uploaded++;return new Response(JSON.stringify({stored:true}));}});await client.ready;await settle();assert.equal(uploaded,1);assert.equal(f.clips.size,0);}finally{f.restore();}
});
