import test from 'node:test';
import assert from 'node:assert/strict';
import {allTimePosterIds,monthKey,pageTokens,carouselPhase,carouselAngle,CAROUSEL_CYCLE_MS,validateTitleSelection} from '../add-title-core.js';
test('all-time favorites only, ranked and capped at 20 with usable images',()=>{
 const titles=Array.from({length:25},(_,id)=>({id,poster_url:'https://example.test/cover.jpg'}));titles[0].active=false;titles[1].poster_url=null;
 const favorites=titles.map(({id})=>({titleId:id,rank:id+1,period:'all'})).reverse();favorites.push({titleId:24,rank:1,period:'month'});
 assert.deepEqual(allTimePosterIds({favorites},titles),Array.from({length:20},(_,i)=>i+2));
});
test('monthly key follows Italian calendar, including UTC crossover',()=>{assert.equal(monthKey(new Date('2026-12-31T23:30:00Z')),'2027-01');});
test('pagination includes current and boundary pages and unknown continuation',()=>{assert.deepEqual(pageTokens(5,10,true),[1,'…',4,5,6,'…',10,'…']);assert.deepEqual(pageTokens(1,1,false),[1]);});
test('arc wraps identically after the full cycle without reordering visible cards',()=>{for(let i=0;i<20;i++)assert.equal(carouselAngle(i,1.25,20),carouselAngle(i,21.25,20));assert.equal(carouselAngle(0,0,20),0);assert.equal(carouselAngle(19,0,20),-10);});
test('required category and type must be explicit and consistent with selected provider identity',()=>{assert.deepEqual(validateTitleSelection('','','movie',false),{category:true,format:true,platforms:true});assert.deepEqual(validateTitleSelection('film','series','movie',true),{category:false,format:true,platforms:false});assert.deepEqual(validateTitleSelection('animation','movie','movie',true),{category:false,format:false,platforms:false});});

test('carousel matches the reference acceleration, deceleration and still beat',()=>{
 assert.equal(carouselPhase(0),0);
 assert.equal(carouselPhase(1075),0);
 // Poster displacement estimated from frames of the supplied reference.
 for(const [ms,expected] of [[1500,.044],[1667,.102],[1833,.235],[2000,.564],[2167,.855],[2333,.929],[2500,.975]]){
   assert.ok(Math.abs(carouselPhase(ms)-expected)<.035,'reference motion at '+ms+' ms');
 }
 const speed=(a,b)=>carouselPhase(b)-carouselPhase(a);
 assert.ok(speed(1900,2100)>5*speed(1100,1300));
 assert.ok(speed(1900,2100)>5*speed(2500,2700));
 assert.ok(carouselPhase(CAROUSEL_CYCLE_MS-1)>.999);
 assert.equal(carouselPhase(CAROUSEL_CYCLE_MS+500),1);
 assert.ok(Math.abs(carouselPhase(CAROUSEL_CYCLE_MS+2000)-carouselPhase(2000)-1)<1e-8);
});
