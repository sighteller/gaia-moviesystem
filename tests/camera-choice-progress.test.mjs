import test from 'node:test';
import assert from 'node:assert/strict';
import {CameraChoiceFlow} from '../camera-choice-flow.js';
import {choiceProgress,initCameraChoiceProgress} from '../camera-choice-progress.js';
const context={key:'movie:1',kind:'movie',options:[{id:'one',label:'Film'}]};
const feed=(flow,label,start,end,options={})=>{let event;for(let now=start;now<=end;now+=100)event=flow.update(now,label,context,options)||event;return event;};
test('feedback follows the actual 1.5s yes evidence and resets for confirmation',()=>{
 const flow=new CameraChoiceFlow();feed(flow,'yes',0,800);
 assert.equal(choiceProgress(flow,context,{label:'yes'}).elapsed,800);
 assert.equal(choiceProgress(flow,context,{label:'yes'}).required,1500);
 feed(flow,'uncertain',900,1200);
 assert.equal(choiceProgress(flow,context,{label:'uncertain'}).elapsed,800);
 assert.equal(choiceProgress(flow,context,{label:'uncertain'}).quality,'uncertain');
 assert.equal(feed(flow,'yes',1300,1900).type,'ask');
 assert.equal(choiceProgress(flow,context,{label:'yes'}).percent,0);
 assert.equal(choiceProgress(flow,context,{label:'yes'}).stage,'confirm');
});
test('No uses the configured timer instead of the yes threshold',()=>{
 const flow=new CameraChoiceFlow();feed(flow,'rest',0,2900);
 const value=choiceProgress(flow,context,{label:'rest'});
 assert.equal(value.kind,'no');assert.equal(value.elapsed,2900);assert.equal(value.required,3000);assert.equal(value.percent,96);
 assert.equal(flow.update(3000,'rest',context).type,'advance');
 assert.equal(choiceProgress(flow,context,{label:'rest'}).kind,'waiting');
 const slow=new CameraChoiceFlow();feed(slow,'rest',0,4000,{duration:5000});assert.equal(choiceProgress(slow,context,{label:'rest',duration:5000}).ratio,.8);
});
test('pauses, a new context and lost evidence cannot retain a misleading bar',()=>{
 const flow=new CameraChoiceFlow();feed(flow,'yes',0,800);
 assert.equal(choiceProgress(flow,context,{label:'yes',paused:true}).percent,0);
 assert.equal(choiceProgress(flow,{...context,key:'movie:2'},{label:'yes'}).percent,0);
 feed(flow,'uncertain',900,4000);assert.equal(choiceProgress(flow,context,{label:'uncertain'}).percent,0);
 flow.reset();assert.equal(choiceProgress(flow,context,{label:'rest'}).percent,0);
});
test('feedback never rounds an unconfirmed response up to 100 percent',()=>{
 const flow=new CameraChoiceFlow();feed(flow,'yes',0,1400);flow.yesMs=1499;
 assert.equal(choiceProgress(flow,context,{label:'yes'}).percent,99);
 assert.ok(choiceProgress(flow,context,{label:'yes'}).ratio<1);
});
test('DOM feedback flashes acquisition once, then pauses and clears on close',()=>{
 class Node{constructor(){this.dataset={};this.style={};this.attributes={};this.textContent='';this.hidden=false;this.nodes=new Map();}setAttribute(k,v){this.attributes[k]=v;}querySelector(s){if(!this.nodes.has(s))this.nodes.set(s,new Node());return this.nodes.get(s);}append(n){this.child=n;}}
 const host=new Node(),previous=globalThis.document;globalThis.document={createElement:()=>new Node()};let now=0;
 try{
  const ui=initCameraChoiceProgress({host,clock:()=>now});const element=host.child,track=element.querySelector('[role="progressbar"]'),fill=element.querySelector('[data-progress-fill]');
  assert.equal(element.hidden,true);ui.show();assert.equal(element.hidden,false);
  const flow=new CameraChoiceFlow();feed(flow,'yes',0,800);ui.update(flow,context,{label:'yes',optionLabel:'Film'});assert.equal(track.attributes['aria-valuenow'],'53');
  ui.acquired('yes',{optionLabel:'Film'});assert.equal(track.attributes['aria-valuenow'],'100');assert.equal(fill.style.transform,'scaleX(1)');
  ui.update(flow,context,{label:'yes',paused:true});assert.equal(track.attributes['aria-valuenow'],'100');
  now=700;ui.update(flow,context,{label:'yes',paused:true});assert.equal(track.attributes['aria-valuenow'],'0');
  ui.acquired('no',{duration:3000});assert.equal(element.querySelector('[data-progress-label]').textContent,'No acquisito · avanti');
  ui.hide();assert.equal(element.hidden,true);assert.equal(track.attributes['aria-valuenow'],'0');
 }finally{globalThis.document=previous;}
});

test('No feedback retains its cumulative value while the signal is uncertain',()=>{
 const flow=new CameraChoiceFlow();feed(flow,'rest',0,1200);feed(flow,'uncertain',1300,1800);
 const value=choiceProgress(flow,context,{label:'uncertain'});assert.equal(value.kind,'no');assert.equal(value.elapsed,1200);assert.equal(value.quality,'uncertain');assert.equal(value.percent,40);
 feed(flow,'rest',1900,2300);assert.equal(choiceProgress(flow,context,{label:'rest'}).elapsed,1700);
});
