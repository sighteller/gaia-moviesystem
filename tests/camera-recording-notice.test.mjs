import test from 'node:test';
import assert from 'node:assert/strict';
import {createCameraRecordings} from '../camera-recording.js';
function setup(pending=[]){
 const previous={document:globalThis.document,window:globalThis.window};const notices=[];
 globalThis.document={body:{append:node=>notices.push(node)},createElement:()=>({hidden:false,setAttribute(){}})};
 globalThis.window={addEventListener(){}};
 let clips=pending.slice(),requests=0;
 const store={setting:async key=>key==='device-key'?'a'.repeat(64):true,recover:async()=>{},clips:async()=>clips,blob:async()=>new Blob([new Uint8Array(64)]),session:async()=>null,dropClip:async()=>{clips=[];}};
 const client=createCameraRecordings({deviceId:()=>'',store,fetchFn:async()=>{requests++;return new Response(JSON.stringify({stored:true}));},schedule:()=>1,cancel(){}});
 return {client,notices,get requests(){return requests;},restore(){globalThis.document=previous.document;globalThis.window=previous.window;}};
}
test('opening the site with an empty recording queue shows no Drive upload or saved toast',async()=>{
 const env=setup();const states=[];env.client.subscribe(state=>states.push(state.state));
 try{await env.client.ready;await new Promise(setImmediate);await env.client.retry();assert.equal(env.requests,0);assert.ok(env.notices.every(node=>node.hidden));assert.ok(!states.includes('saved'));}finally{env.restore();}
});
test('a real pending recording still reports upload and saved status',async()=>{
 const env=setup([{id:'clip',sessionId:'session',startedAt:1,endedAt:2,sessionStartedAt:1,part:1,mime:'video/webm',status:'ready'}]);const states=[];
 const done=new Promise(resolve=>env.client.subscribe(state=>{states.push(state.state);if(state.state==='saved')resolve();}));
 try{await env.client.ready;await done;assert.equal(env.requests,1);assert.ok(states.includes('uploading'));assert.equal(env.notices[0].hidden,false);assert.match(env.notices[0].textContent,/salvate su Drive/);}finally{env.restore();}
});
