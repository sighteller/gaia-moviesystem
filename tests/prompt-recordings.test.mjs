import {strict as assert} from 'node:assert';
import {promptKeys,promptRecording} from '../prompt-recordings.js';
const cases=[['Cartoni?','cartoons'],['Vuoi vedere dei cartoni animati?','cartoons'],['Musical?','musical'],['Vuoi vedere un musical?','musical'],['Film lungo?','long-movie'],['Vuoi vedere un film lungo?','long-movie'],['Episodi?','episodes'],['Film con episodi','episodes'],['Speciali?','specials'],['Raccolta completa?','collection'],...Array.from({length:20},(_,i)=>['Stagione '+(i+1)+'?','season-'+(i+1)])];
for(const [text,key] of cases){const value=promptRecording(text);assert.ok(value,text);assert.equal(new URL(value).pathname.split('/').pop(),key+'.m4a');assert.ok(promptKeys.includes(key));}
assert.equal(new URL(promptRecording('Cartoni','animation')).pathname.split('/').pop(),'cartoons.m4a');
assert.equal(new URL(promptRecording('Film')).pathname.split('/').pop(),'live-action.m4a');
assert.equal(new URL(promptRecording('Sei sicura?')).pathname.split('/').pop(),'confirm.m4a');
assert.match(promptRecording('Ciao Gaia! Che film vediamo oggi?'),/hello-[1-5]\.m4a/);
assert.equal(promptRecording('Stagione 21'),null);
assert.equal(promptRecording('Stagione 0'),null);
console.log('Selection prompt recordings: all mappings passed.');
