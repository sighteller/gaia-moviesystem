import {YES_SELECTION_MS,DEFAULT_CHOICE_SECONDS} from './camera-choice-flow.js?v=cumulative-no1';

// Read the decision engine's counters; the feedback never owns a selection timer.
export function choiceProgress(flow,context,{label='unavailable',paused=false,duration=DEFAULT_CHOICE_SECONDS*1000}={}){
 const stage=flow.phase==='confirm'?'confirm':'scan';
 const waiting={kind:'waiting',elapsed:0,required:YES_SELECTION_MS,ratio:0,percent:0,quality:'waiting',stage};
 if(paused||!context?.options?.length||context.key!==flow.key||flow.phase==='busy')return waiting;
 let kind,elapsed,required,quality;
 if(flow.yesMs>0){kind='yes';elapsed=flow.yesMs;required=YES_SELECTION_MS;quality=label==='yes'?'tracking':'uncertain';}
 else if((label==='rest'||flow.elapsed>0)&&stage==='scan'&&!context.confirming){kind='no';elapsed=flow.elapsed;required=Number.isFinite(duration)&&duration>0?duration:DEFAULT_CHOICE_SECONDS*1000;quality=label==='rest'?'tracking':'uncertain';}
 else return waiting;
 // Only an actual decision event may show 100% and the acquired message.
 const ratio=Math.max(0,Math.min(.999,elapsed/required));
 return {kind,elapsed,required,ratio,percent:Math.min(99,Math.floor(ratio*100)),quality,stage};
}

const seconds=ms=>(Math.floor(Math.max(0,ms)/100)/10).toFixed(1).replace('.',',');
export function initCameraChoiceProgress({host=document.body,clock=()=>performance.now()}={}){
 const element=document.createElement('section');element.className='camera-choice-progress';element.hidden=true;
 element.setAttribute('aria-label','Avanzamento della risposta webcam');
 element.innerHTML='<div class="camera-choice-progress-heading"><strong data-progress-label aria-live="polite">In attesa della domanda</strong><span data-progress-time aria-hidden="true"></span></div><div class="camera-choice-progress-track" role="progressbar" aria-label="Conferma della risposta" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-progress-fill></span></div><p data-progress-option></p>';
 host.append(element);
 const label=element.querySelector('[data-progress-label]'),time=element.querySelector('[data-progress-time]'),track=element.querySelector('[role="progressbar"]'),fill=element.querySelector('[data-progress-fill]'),option=element.querySelector('[data-progress-option]');
 let flash=null;
 const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
 function draw(value,{message='',optionLabel='',complete=false}={}){
  element.dataset.kind=value.kind;element.dataset.quality=complete?'complete':value.quality;
  const heading=message||(value.kind==='yes'?(value.quality==='uncertain'?'Sì · segnale incerto':value.stage==='confirm'?'Sì · conferma la scelta':'Sì · mantieni la posizione'):value.kind==='no'?(value.quality==='uncertain'?'No · conteggio in pausa':'No · prossima opzione'):'In attesa di una risposta');
  text(label,heading);text(time,value.kind==='waiting'?'':seconds(value.elapsed)+' / '+seconds(value.required)+' s');text(option,optionLabel);
  fill.style.transform='scaleX('+(complete?1:value.ratio)+')';
  track.setAttribute('aria-valuenow',String(complete?100:value.percent));
  track.setAttribute('aria-valuetext',heading+(value.kind==='waiting'?'':': '+seconds(value.elapsed)+' di '+seconds(value.required)+' secondi'));
 }
 function reset(message='In attesa della domanda'){flash=null;draw({kind:'waiting',elapsed:0,required:YES_SELECTION_MS,ratio:0,percent:0,quality:'waiting',stage:'scan'},{message});}
 function update(flow,context,options={}){
  if(element.hidden)return;
  if(flash&&clock()<flash.until)return;
  flash=null;draw(choiceProgress(flow,context,options),options);
 }
 function acquired(kind,{confirming=false,optionLabel='',duration=DEFAULT_CHOICE_SECONDS*1000}={}){
  if(element.hidden)return;
  const required=kind==='no'?duration:YES_SELECTION_MS;
  flash={until:clock()+650};
  draw({kind,elapsed:required,required,ratio:1,percent:100,quality:'complete',stage:'scan'},{complete:true,optionLabel,message:kind==='no'?'No acquisito · avanti':confirming?'Sì confermato':'Sì acquisito'});
 }
 return {show(message){element.hidden=false;reset(message||'Preparo la webcam…');},hide(){element.hidden=true;reset();},reset,update,acquired};
}
