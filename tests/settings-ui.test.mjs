import test from 'node:test';
import assert from 'node:assert/strict';
import {SETTINGS_SECTIONS} from '../settings-ui.js';
import {initStatistics} from '../statistics.js';

test('settings preserve the four categories and existing review, test and catalog destinations',()=>{
 assert.deepEqual(SETTINGS_SECTIONS.map(s=>s.id),['camera','remote','catalog','stats']);
 const items=SETTINGS_SECTIONS.flatMap(s=>s.items);
 assert.equal(new Set(items.map(i=>i.id)).size,items.length);
 assert.deepEqual(SETTINGS_SECTIONS[0].items.map(i=>i.id),['model','recordings','review','test']);
 assert.deepEqual(items.filter(i=>i.href).map(i=>i.href),['sessioni.html','camera-test.html','disponibilita.html','citazioni.html']);
});
test('embedded statistics keep the current session and stop tab changes bubbling to the full-screen statistics',async()=>{
 const state={session:{id:'current'},currentAudio:{pause(){throw Error('embedded statistics must not pause audio');}},titles:[]};
 let listener,stopped=false,focused=false;
 const app={innerHTML:'',addEventListener(type,fn){assert.equal(type,'click');listener=fn;},querySelector(){return {focus(){focused=true;}};}};
 const render=initStatistics({app,state,embedded:true,call:async()=>({algorithm:[],favorites:[],calculatedAt:'2027-01-01T10:00:00Z'})});
 await render('favorites');
 assert.equal(state.session.id,'current');assert.match(app.innerHTML,/data-stats-tab="favorites" aria-pressed="true"/);assert.doesNotMatch(app.innerHTML,/class="shell"/);
 const b={dataset:{statsTab:'algorithm'}};
 listener({target:{closest(selector){return selector==='[data-stats-retry]'?null:b;}},stopPropagation(){stopped=true;}});
 assert.ok(stopped);assert.ok(focused);assert.match(app.innerHTML,/data-stats-tab="algorithm" aria-pressed="true"/);
});
