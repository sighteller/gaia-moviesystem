/**
 * Gaia email bridge. Configure Script Properties, never public source:
 * GAIA_MAIL_SENDER, GAIA_MAIL_RECIPIENT, GAIA_MAIL_SECRET.
 * Deploy as a web app: execute as owner; POST requires a signed payload.
 */
function json_(value){return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);}
function same_(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;var diff=0;for(var i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
function signature_(payload,secret){return Utilities.computeHmacSha256Signature(JSON.stringify(payload),secret,Utilities.Charset.UTF_8).map(function(b){return ((b+256)%256).toString(16).padStart(2,'0');}).join('');}
function configuration_(){
 var p=PropertiesService.getScriptProperties(),sender=p.getProperty('GAIA_MAIL_SENDER'),recipient=p.getProperty('GAIA_MAIL_RECIPIENT');
 var email=/^[^\s,@;<>]+@[^\s,@;<>]+\.[^\s,@;<>]+$/;
 if(!sender||!recipient||!email.test(sender)||!email.test(recipient))throw Error('Impostare mittente e destinatario nelle proprietà dello script.');
 if(Session.getEffectiveUser().getEmail().toLowerCase()!==sender.toLowerCase())throw Error('Lo script deve essere eseguito dall’account mittente configurato.');
 return {properties:p,sender:sender,recipient:recipient};
}
function initialiseGaiaMailer(){
 var c=configuration_();
 if(!c.properties.getProperty('GAIA_MAIL_SECRET'))c.properties.setProperty('GAIA_MAIL_SECRET',Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,''));
 return 'Configurazione pronta. Copiare GAIA_MAIL_SECRET dalle proprietà dello script nei secret Supabase; non pubblicarla.';
}
function sendGaiaTestEmail(){
 var c=configuration_();
 if(MailApp.getRemainingDailyQuota()<1)throw Error('Quota giornaliera terminata.');
 MailApp.sendEmail({to:c.recipient,subject:'Gaia: email di prova',body:'Le notifiche delle richieste film di Gaia sono configurate.\n\nCatalogo: https://sighteller.github.io/gaia-moviesystem/disponibilita.html',name:'Gaia | Movie System'});
 return 'Email di prova inviata.';
}
function doGet(){return json_({ok:false,error:'Usare una richiesta POST firmata.'});}
function doPost(e){
 var lock=null;
 try{
  var body=e&&e.postData&&e.postData.contents;
  if(typeof body!=='string'||body.length>12000000)return json_({ok:false,error:'Richiesta non valida.'});
  var envelope=JSON.parse(body);if(Array.isArray(envelope.payload)&&envelope.payload[0]===3)return handleGaiaRecording_(envelope);
  if(body.length>16000)return json_({ok:false,error:'Richiesta non valida.'});
  var request=JSON.parse(body),p=request.payload,secret=PropertiesService.getScriptProperties().getProperty('GAIA_MAIL_SECRET');
  var rich=Array.isArray(p)&&p[0]===2,at=Array.isArray(p)?p[rich?4:3]:null;
  if(!Array.isArray(p)||(rich?p.length!==5:p.length!==4||p[0]!==1)||typeof p[1]!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p[1])||typeof p[2]!=='string'||!p[2].trim()||p[2].length>(rich?200:300)||(rich&&(typeof p[3]!=='string'||!p[3].trim()||p[3].length>10000))||!Number.isSafeInteger(at)||typeof secret!=='string'||!/^[a-f0-9]{64}$/i.test(secret))return json_({ok:false,error:'Richiesta non valida.'});
  var age=Math.floor(Date.now()/1000)-at;
  if(age>300||age< -60||!same_(signature_(p,secret),request.signature))return json_({ok:false,error:'Richiesta non autorizzata.'});
  var c=configuration_();
  lock=LockService.getScriptLock();
  if(!lock.tryLock(10000))return json_({ok:false,error:'Invio da riprovare.'});
  var ledgerKey='GAIA_SENT_'+p[1].toLowerCase();
  if(c.properties.getProperty(ledgerKey))return json_({ok:true,duplicate:true});
  if(MailApp.getRemainingDailyQuota()<1)return json_({ok:false,error:'Quota giornaliera terminata.'});
  MailApp.sendEmail({to:c.recipient,subject:rich?p[2]:'Gaia: nuovo titolo richiesto',body:rich?p[3]:'È stato richiesto: '+p[2]+'\n\nApri il catalogo: https://sighteller.github.io/gaia-moviesystem/disponibilita.html',name:'Gaia | Movie System'});
  c.properties.setProperty(ledgerKey,String(Date.now()));
  return json_({ok:true,duplicate:false});
 }catch(error){return json_({ok:false,error:'Notifica non inviata. Verificare autorizzazione e configurazione.'});}
 finally{if(lock&&lock.hasLock())lock.releaseLock();}
}

/** Private webcam recording bridge. Reuses the existing signed Gmail bridge. */
function recordingConfig_(){
 var p=PropertiesService.getScriptProperties(),id=p.getProperty('GAIA_RECORDINGS_FOLDER_ID');
 if(!id||!/^[A-Za-z0-9_-]{10,}$/.test(id))throw Error('Impostare GAIA_RECORDINGS_FOLDER_ID nelle proprietà dello script.');
 var folder=DriveApp.getFolderById(id);
 if(folder.getSharingAccess()!==DriveApp.Access.PRIVATE)throw Error('La cartella delle registrazioni deve essere privata: rimuovere accessi pubblici o di dominio.');
 return {properties:p,folder:folder};
}
function initialiseGaiaRecordings(){
 var c=recordingConfig_();
 if(!c.properties.getProperty('GAIA_RECORDINGS_DEVICE_KEY'))c.properties.setProperty('GAIA_RECORDINGS_DEVICE_KEY',Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,''));
 if(!ScriptApp.getProjectTriggers().some(function(t){return t.getHandlerFunction()==='deleteGaiaExpiredRecordings';}))ScriptApp.newTrigger('deleteGaiaExpiredRecordings').timeBased().everyHours(1).create();
 return 'Drive pronto. Copiare GAIA_RECORDINGS_DEVICE_KEY dalle proprietà nei secret Supabase e nel collegamento registrazioni di Gaia. Non pubblicare il codice.';
}
function recordingMarker_(data){return JSON.stringify(data);}
function readRecordingMarker_(item){try{return JSON.parse(item.getDescription()||'null');}catch(e){return null;}}
function recordingSession_(root,m){
 var name='Gaia-'+new Date(m.sessionStartedAt).toISOString().replace(/[:.]/g,'-')+'-'+m.sessionId,found=root.getFoldersByName(name),folder;
 if(found.hasNext()){folder=found.next();var marker=readRecordingMarker_(folder);if(!marker||marker.source!=='gaia-camera-session-v1'||marker.sessionId!==m.sessionId)throw Error('Cartella non riconosciuta.');return folder;}
 folder=root.createFolder(name);folder.setDescription(recordingMarker_({source:'gaia-camera-session-v1',sessionId:m.sessionId,startedAt:m.sessionStartedAt,expiresAt:m.sessionStartedAt+10*86400000}));return folder;
}
function handleGaiaRecording_(request){
 var lock=null;
 try{
  var p=request.payload,secret=PropertiesService.getScriptProperties().getProperty('GAIA_MAIL_SECRET');
  if(!Array.isArray(p)||p.length!==5||p[0]!==3||!['status','upload'].includes(p[1])||!Number.isSafeInteger(p[4])||typeof secret!=='string'||!/^[a-f0-9]{64}$/i.test(secret))throw Error('Richiesta non valida.');
  var age=Math.floor(Date.now()/1000)-p[4];if(age>300||age< -60||!same_(signature_(p,secret),request.signature))throw Error('Richiesta non autorizzata.');
  var c=recordingConfig_(),installed=ScriptApp.getProjectTriggers().some(function(t){return t.getHandlerFunction()==='deleteGaiaExpiredRecordings';});
  if(!installed)throw Error('Inizializzare la cancellazione automatica.');
  if(p[1]==='status')return json_({ok:true,ready:true,retentionDays:10});
  var m=p[2],data=p[3],validId=function(x){return typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);};
  if(!m||m.version!==1||!validId(m.clipId)||!validId(m.sessionId)||!Number.isInteger(m.part)||m.part<1||m.part>10000||!['video/webm','video/mp4'].includes(m.mime)||!Number.isSafeInteger(m.sessionStartedAt)||m.sessionStartedAt>Date.now()+60000||m.sessionStartedAt<=Date.now()-10*86400000||typeof data!=='string'||data.length>11200000||!Array.isArray(m.events)||m.events.length>1000)throw Error('Registrazione non valida.');
  var bytes=Utilities.base64Decode(data);if(bytes.length<32||bytes.length>8*1024*1024)throw Error('Video troppo grande.');
  lock=LockService.getScriptLock();if(!lock.tryLock(20000))throw Error('Caricamento da riprovare.');
  var folder=recordingSession_(c.folder,m),ext=m.mime==='video/mp4'?'mp4':'webm',stem='Blocco-'+String(m.part).padStart(4,'0')+'-'+m.clipId,videoName=stem+'.'+ext,jsonName=stem+'.json',matches=folder.getFilesByName(videoName),duplicate=matches.hasNext();
  var marker={source:'gaia-camera-clip-v1',clipId:m.clipId,sessionId:m.sessionId,expiresAt:m.sessionStartedAt+10*86400000};
  if(duplicate){var existing=matches.next(),existingMarker=readRecordingMarker_(existing);if(existing.getSize()!==bytes.length||!existingMarker||existingMarker.clipId!==m.clipId)throw Error('Blocco già presente con contenuto diverso.');}
  else folder.createFile(Utilities.newBlob(bytes,m.mime,videoName)).setDescription(recordingMarker_(marker));
  if(!folder.getFilesByName(jsonName).hasNext())folder.createFile(jsonName,JSON.stringify(m,null,2),'application/json').setDescription(recordingMarker_(marker));
  return json_({ok:true,stored:true,duplicate:duplicate,clipId:m.clipId});
 }catch(error){return json_({ok:false,error:'Registrazione non salvata. Verificare autorizzazione Drive, cartella e inizializzazione.'});}
 finally{if(lock&&lock.hasLock())lock.releaseLock();}
}
function deleteGaiaExpiredRecordings(){
 var c=recordingConfig_(),folders=c.folder.getFolders(),now=Date.now(),removed=0,token=ScriptApp.getOAuthToken();
 while(folders.hasNext()&&removed<200){
  var folder=folders.next(),session=readRecordingMarker_(folder);if(!session||session.source!=='gaia-camera-session-v1')continue;
  var files=folder.getFiles();
  while(files.hasNext()&&removed<200){var file=files.next(),marker=readRecordingMarker_(file);if(!marker||marker.source!=='gaia-camera-clip-v1'||marker.sessionId!==session.sessionId||!Number.isSafeInteger(marker.expiresAt)||marker.expiresAt>now)continue;
   var r=UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(file.getId()),{method:'delete',headers:{Authorization:'Bearer '+token},muteHttpExceptions:true});if(r.getResponseCode()!==204&&r.getResponseCode()!==200&&r.getResponseCode()!==404)throw Error('Pulizia Drive da riprovare.');removed++;
  }
  if(session.expiresAt<=now&&!folder.getFiles().hasNext()&&!folder.getFolders().hasNext()){var deleted=UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(folder.getId()),{method:'delete',headers:{Authorization:'Bearer '+token},muteHttpExceptions:true});if([200,204,404].indexOf(deleted.getResponseCode())<0)throw Error('Pulizia cartella da riprovare.');}
 }
 return 'Registrazioni scadute rimosse: '+removed;
}
