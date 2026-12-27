import test from 'node:test';
import assert from 'node:assert/strict';
import {allTimePosterIds,monthKey,pageTokens,carouselAngle,validateTitleSelection} from '../add-title-core.js';
test('all-time favorites only, ranked and capped at 20 with usable images',()=>{
 const titles=Array.from({length:25},(_,id)=>({id,poster_url:'https://example.test/cover.jpg'}));titles[0].active=false;titles[1].poster_url=null;
 const favorites=titles.map(({id})=>({titleId:id,rank:id+1,period:'all'})).reverse();favorites.push({titleId:24,rank:1,period:'month'});
 assert.deepEqual(allTimePosterIds({favorites},titles),Array.from({length:20},(_,i)=>i+2));
});
test('monthly key follows Italian calendar, including UTC crossover',()=>{assert.equal(monthKey(new Date('2026-12-31T23:30:00Z')),'2027-01');});
test('pagination includes current and boundary pages and unknown continuation',()=>{assert.deepEqual(pageTokens(5,10,true),[1,'…',4,5,6,'…',10,'…']);assert.deepEqual(pageTokens(1,1,false),[1]);});
test('arc wraps identically after the full cycle without reordering visible cards',()=>{for(let i=0;i<20;i++)assert.equal(carouselAngle(i,1.25,20),carouselAngle(i,21.25,20));assert.equal(carouselAngle(0,0,20),0);assert.equal(carouselAngle(19,0,20),-10);});
test('required category and type must be explicit and consistent with selected provider identity',()=>{assert.deepEqual(validateTitleSelection('','','movie',false),{category:true,format:true,platforms:true});assert.deepEqual(validateTitleSelection('film','series','movie',true),{category:false,format:true,platforms:false});assert.deepEqual(validateTitleSelection('animation','movie','movie',true),{category:false,format:false,platforms:false});});
