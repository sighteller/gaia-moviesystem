import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHmac} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../integrations/gmail/Code.gs',import.meta.url),'utf8');
function fixture(){
 const secret='b'.repeat(64),deleted=[],sent=[],properties=new Map([['GAIA_MAIL_SECRET',secret],['GAIA_MAIL_SENDER','sender@example.test'],['GAIA_MAIL_RECIPIENT','recipient@example.test'],['GAIA_RECORDINGS_FOLDER_ID','private-folder-test']]);
 const iterator=rows=>({hasNext:()=>rows.length>0,next:()=>rows.shift()});
 const file=(id,marker)=>({getId:()=>id,getDescription:()=>JSON.stringify(marker)});
 const now=Date.now(),session={source:'gaia-camera-session-v1',sessionId:'test-session',expiresAt:now-1};
 const files=[file('expired-video',{source:'gaia-camera-clip-v1',sessionId:'test-session',expiresAt:now-1}),file('fresh-video',{source:'gaia-camera-clip-v1',sessionId:'test-session',expiresAt:now+86400000}),file('unrelated-note',{source:'other',expiresAt:now-1})];
 const folder={getDescription:()=>JSON.stringify(session),getFiles:()=>iterator([...files]),getFolders:()=>iterator([])};
 const root={getSharingAccess:()=> 'private',getFolders:()=>iterator([folder])};
 const context=vm.createContext({console,Date,JSON,Number,Array,String,PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties.get(k),setProperty:(k,v)=>properties.set(k,v)})},DriveApp:{Access:{PRIVATE:'private'},getFolderById:()=>root},ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType(){return JSON.parse(text);}})},Utilities:{getUuid:()=> 'test-device-uuid',Charset:{UTF_8:'utf8'},computeHmacSha256Signature:(text,key)=>[...createHmac('sha256',key).update(text).digest()].map(x=>x>127?x-256:x)},Session:{getEffectiveUser:()=>({getEmail:()=> 'sender@example.test'})},MailApp:{getRemainingDailyQuota:()=>100,sendEmail:mail=>sent.push(mail)},LockService:{getScriptLock:()=>({tryLock:()=>true,hasLock:()=>true,releaseLock(){}})},UrlFetchApp:{fetch:(url,init)=>(deleted.push({url,method:init.method}),{getResponseCode:()=>204})}});
 vm.runInContext(source,context);return {context,deleted,sent,secret};
}
function signed(payload,secret){return {postData:{contents:JSON.stringify({payload,signature:createHmac('sha256',secret).update(JSON.stringify(payload)).digest('hex')})}};}
test('recording health uses a signed request while legacy email requests still work',()=>{
 const f=fixture(),at=Math.floor(Date.now()/1000),id='28712d51-6675-46e6-9678-e11126ab3920';
 assert.equal(f.context.doPost(signed([3,'status',{},'',at],f.secret)).ready,true);
 assert.equal(f.context.doPost(signed([1,id,'Titolo test',at],f.secret)).ok,true);assert.equal(f.sent.length,1);
 const bad=signed([3,'status',{},'',at],'c'.repeat(64));assert.equal(f.context.doPost(bad).ok,false);
});
test('initialization and health preserve files without creating deletion triggers',()=>{
 const f=fixture();assert.match(f.context.initialiseGaiaRecordings(),/Drive pronto/);const status=f.context.doPost(signed([3,'status',{},'',Math.floor(Date.now()/1000)],f.secret));assert.equal(status.deletionPolicy,'manual');assert.equal(f.context.deleteGaiaExpiredRecordings,undefined);assert.equal(f.deleted.length,0);assert.doesNotMatch(source,/newTrigger|setTrashed|method:\s*['"]delete['"]/);
});
