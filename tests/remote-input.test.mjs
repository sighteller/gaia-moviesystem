import test from 'node:test';
import assert from 'node:assert/strict';
import {isConfirmKey} from '../remote-input.js';
test('TV OK and DPAD-center work without consuming ordinary keyboard letters',()=>{
 for(const event of [{key:'Enter'},{key:'Select'},{key:'Accept'},{key:'OK'},{key:'Unidentified',keyCode:23},{key:'Unidentified',keyCode:66},{code:'NumpadEnter'}])assert.equal(isConfirmKey(event),true);
 assert.equal(isConfirmKey({key:'b',code:'KeyB',keyCode:66}),false);
 assert.equal(isConfirmKey({key:'ArrowRight'}),false);
});
