// User-provided recordings. Pick one greeting per page access, shared by all prompts.
const base = new URL('./assets/audio/prompts/', import.meta.url);
const greeting = 'hello-' + (1 + Math.floor(Math.random() * 5));
let lastChoiceAlert=0;
const addedKeys=['cartoons','musical','long-movie','episodes','specials','collection',...Array.from({length:20},(_,i)=>'season-'+(i+1))];
export const promptKeys = ['hello','hello-1','hello-2','hello-3','hello-4','hello-5','start','platform','confirm','repeat','wait','watch','live-action','animation','good-viewing','choice-alert-1','choice-alert-2','choice-alert-3','choice-alert-4',...addedKeys];
export function promptRecording(text, key) {
 const normalized = String(text || '').toLocaleLowerCase('it').replace(/[!?.,]/g,'').trim();
 if (!key) {
  if (normalized === 'ciao gaia che film vediamo oggi') key = 'hello';
  else if (normalized === 'ciao gaia vuoi cominciare' || normalized === 'vuoi cominciare') key = 'start';
  else if (normalized === 'sei sicura') key = 'confirm';
  else if (normalized === 'dove lo guardiamo') key = 'platform';
  else if (['animazione','cartoni','vuoi vedere dei cartoni','vuoi vedere dei cartoni animati'].includes(normalized)) key = 'cartoons';
  else if (['musical','vuoi vedere musical','vuoi vedere un musical'].includes(normalized)) key = 'musical';
  else if (['film lungo','vuoi vedere film lungo','vuoi vedere un film lungo'].includes(normalized)) key = 'long-movie';
  else if (['episodi','film con episodi','vuoi vedere degli episodi'].includes(normalized)) key = 'episodes';
  else if (normalized === 'speciali') key = 'specials';
  else if (normalized === 'raccolta completa') key = 'collection';
  else if (/^stagione\s+([1-9]|1[0-9]|20)$/.test(normalized)) key = 'season-'+normalized.match(/\d+$/)[0];
  else if (normalized === 'film') key = 'live-action';
  else if (normalized === 'buona visione') key = 'good-viewing';
  else if (normalized === 'sister non ho capito vuoi ripetere') key = 'repeat';
  else if (normalized === 'va bene aspetto dimmi di sì quando vuoi cominciare') key = 'wait';
  else if (normalized === 'vuoi guardare questo') key = 'watch';
 }
 if (key === 'animation') key='cartoons';
 if (key === 'hello') key = greeting;
 if (key === 'choice-alert') {
  const options=[1,2,3,4].filter(n=>n!==lastChoiceAlert);
  lastChoiceAlert=options[Math.floor(Math.random()*options.length)];
  key='choice-alert-'+lastChoiceAlert;
 }
 return promptKeys.includes(key) ? new URL(key + '.m4a?v='+(addedKeys.includes(key)?'selection-recordings-1':'20261121aacfix'), base).href : null;
}
