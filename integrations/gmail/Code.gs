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
 return 'Drive pronto. Copiare GAIA_RECORDINGS_DEVICE_KEY dalle proprietà nei secret Supabase e nel collegamento registrazioni di Gaia. Non pubblicare il codice.';
}
function recordingMarker_(data){return JSON.stringify(data);}
function readRecordingMarker_(item){try{return JSON.parse(item.getDescription()||'null');}catch(e){return null;}}
function recordingSession_(root,m){
 var name='Gaia-'+new Date(m.sessionStartedAt).toISOString().replace(/[:.]/g,'-')+'-'+m.sessionId,found=root.getFoldersByName(name),folder;
 if(found.hasNext()){folder=found.next();var marker=readRecordingMarker_(folder);if(!marker||marker.source!=='gaia-camera-session-v1'||marker.sessionId!==m.sessionId)throw Error('Cartella non riconosciuta.');return folder;}
 folder=root.createFolder(name);folder.setDescription(recordingMarker_({source:'gaia-camera-session-v1',sessionId:m.sessionId,startedAt:m.sessionStartedAt}));return folder;
}
function handleGaiaRecording_(request){
 var lock=null;
 try{
  var p=request.payload,secret=PropertiesService.getScriptProperties().getProperty('GAIA_MAIL_SECRET');
  if(!Array.isArray(p)||p.length!==5||p[0]!==3||!['status','upload','sessions','clips','open','review-save'].includes(p[1])||!Number.isSafeInteger(p[4])||typeof secret!=='string'||!/^[a-f0-9]{64}$/i.test(secret))throw Error('Richiesta non valida.');
  var age=Math.floor(Date.now()/1000)-p[4];if(age>300||age< -60||!same_(signature_(p,secret),request.signature))throw Error('Richiesta non autorizzata.');
  var c=recordingConfig_();
  if(p[1]==='status')return json_({ok:true,ready:true,deletionPolicy:'manual',reviewVersion:1});
  if(['sessions','clips','open','review-save'].includes(p[1]))return json_(recordingReviewApi_(c.folder,p[1],p[2]));
  var m=p[2],data=p[3],validId=function(x){return typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);};
  if(!m||m.version!==1||!validId(m.clipId)||!validId(m.sessionId)||!Number.isInteger(m.part)||m.part<1||m.part>10000||!['video/webm','video/mp4'].includes(m.mime)||!Number.isSafeInteger(m.sessionStartedAt)||m.sessionStartedAt>Date.now()+60000||typeof data!=='string'||data.length>11200000||!Array.isArray(m.events)||m.events.length>1000)throw Error('Registrazione non valida.');
  var bytes=Utilities.base64Decode(data);if(bytes.length<32||bytes.length>8*1024*1024)throw Error('Video troppo grande.');
  lock=LockService.getScriptLock();if(!lock.tryLock(20000))throw Error('Caricamento da riprovare.');
  var folder=recordingSession_(c.folder,m),ext=m.mime==='video/mp4'?'mp4':'webm',stem='Blocco-'+String(m.part).padStart(4,'0')+'-'+m.clipId,videoName=stem+'.'+ext,jsonName=stem+'.json',matches=folder.getFilesByName(videoName),duplicate=matches.hasNext();
  var marker={source:'gaia-camera-clip-v1',clipId:m.clipId,sessionId:m.sessionId};
  if(duplicate){var existing=matches.next(),existingMarker=readRecordingMarker_(existing);if(existing.getSize()!==bytes.length||!existingMarker||existingMarker.clipId!==m.clipId)throw Error('Blocco già presente con contenuto diverso.');}
  else folder.createFile(Utilities.newBlob(bytes,m.mime,videoName)).setDescription(recordingMarker_(marker));
  if(!folder.getFilesByName(jsonName).hasNext())folder.createFile(jsonName,JSON.stringify(m,null,2),'application/json').setDescription(recordingMarker_(marker));
  return json_({ok:true,stored:true,duplicate:duplicate,clipId:m.clipId});
 }catch(error){return json_({ok:false,code:error.reviewCode||'recording_error',error:'Registrazione non salvata. Verificare autorizzazione Drive, cartella e inizializzazione.'});}
 finally{if(lock&&lock.hasLock())lock.releaseLock();}
}

/** Review data stays inside the configured private recordings folder. No delete operation. */
function recordingReviewError_(code){var e=Error(code);e.reviewCode=code;throw e;}
function recordingReviewFolder_(root,id){
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{10,100}$/.test(id))recordingReviewError_('invalid_reference');
 var folder=DriveApp.getFolderById(id),parents=folder.getParents(),inside=false;while(parents.hasNext())if(parents.next().getId()===root.getId())inside=true;
 var marker=readRecordingMarker_(folder);if(!inside||!marker||marker.source!=='gaia-camera-session-v1'||folder.getSharingAccess()!==DriveApp.Access.PRIVATE)recordingReviewError_('invalid_reference');return folder;
}
function recordingReviewClip_(folder,id){
 if(typeof id!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))recordingReviewError_('invalid_reference');
 var files=folder.getFiles(),video=null,metadata=null;
 while(files.hasNext()){var f=files.next(),marker=readRecordingMarker_(f);if(marker&&marker.source==='gaia-camera-clip-v1'&&marker.clipId===id){if(/\.json$/.test(f.getName()))metadata=JSON.parse(f.getBlob().getDataAsString());else if(/\.(webm|mp4)$/.test(f.getName()))video=f;}}
 if(!metadata||metadata.clipId!==id||metadata.sessionId!==readRecordingMarker_(folder).sessionId)recordingReviewError_('missing_clip');return {video:video,metadata:metadata};
}
function recordingReviewLatest_(folder,id){
 var files=folder.getFiles(),latest=null;
 while(files.hasNext()){var f=files.next(),m=readRecordingMarker_(f);if(m&&m.source==='gaia-review-v1'&&m.clipId===id&&(!latest||m.revision>latest.revision))latest={file:f,revision:m.revision};}
 return latest?JSON.parse(latest.file.getBlob().getDataAsString()):null;
}
function recordingFeatureFile_(folder,id){var files=folder.getFilesByName('Movimento-'+id+'.json');if(!files.hasNext())return null;var f=files.next(),marker=readRecordingMarker_(f);if(!marker||marker.source!=='gaia-pose-samples-v1'||marker.clipId!==id||marker.sha256!==recordingDigest_(f.getBlob().getDataAsString()))recordingReviewError_('invalid_features');return f;}
function recordingDigest_(textOrBytes){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,textOrBytes).map(function(b){return ((b+256)%256).toString(16).padStart(2,'0');}).join('');}
function recordingReviewApi_(root,action,m){
 if(action==='sessions'){
  var cursor=m&&m.cursor;if(cursor!==undefined&&(typeof cursor!=='string'||cursor.length>3000))recordingReviewError_('invalid_reference');
  var originals=recordingOriginalSessions_(),folders=cursor?DriveApp.continueFolderIterator(cursor):root.getFolders(),rows=[],scanned=0;
  while(folders.hasNext()&&rows.length<20&&scanned++<100){var f=folders.next(),mark=readRecordingMarker_(f);if(!mark||mark.source!=='gaia-camera-session-v1')continue;var parents=f.getParents(),inside=false;while(parents.hasNext())if(parents.next().getId()===root.getId())inside=true;if(inside)rows.push({folderId:f.getId(),sessionId:mark.sessionId,startedAt:mark.startedAt,originalReview:originals===null||originals.indexOf(f.getId())>=0});}
  return {ok:true,sessions:rows,cursor:folders.hasNext()?folders.getContinuationToken():null};
 }
 var folder=recordingReviewFolder_(root,m.folderId);
 if(action==='clips'){
  var files=folder.getFiles(),rows=[];while(files.hasNext()){var f=files.next(),mark=readRecordingMarker_(f);if(mark&&mark.source==='gaia-camera-clip-v1'&&/\.json$/.test(f.getName())){var data=JSON.parse(f.getBlob().getDataAsString());var saved=recordingReviewLatest_(folder,data.clipId);rows.push({clipId:data.clipId,part:data.part,startedAt:data.startedAt,endedAt:data.endedAt,reviewed:!!(saved&&saved.reviewed),revision:saved?saved.revision:0});if(rows.length>1000)recordingReviewError_('too_many_clips');}}
  return {ok:true,clips:rows.sort(function(a,b){return a.part-b.part;})};
 }
 var clip=recordingReviewClip_(folder,m.clipId),featureFile=recordingFeatureFile_(folder,m.clipId),features=featureFile?JSON.parse(featureFile.getBlob().getDataAsString()):null,latest=recordingReviewLatest_(folder,m.clipId);
 if(action==='open'){
  var video=null;if(clip.video){if(clip.video.getSize()>8*1024*1024)recordingReviewError_('too_large');var bytes=clip.video.getBlob().getBytes();video={base64:Utilities.base64Encode(bytes),mime:clip.metadata.mime,sha256:recordingDigest_(bytes)};}
  return {ok:true,metadata:clip.metadata,video:video,features:features,review:latest};
 }
 if(action!=='review-save')recordingReviewError_('invalid_action');
 if(m.reviewed!==true)recordingReviewError_('review_incomplete');
 var lock=LockService.getScriptLock();if(!lock.tryLock(20000))recordingReviewError_('busy');
 try{
  latest=recordingReviewLatest_(folder,m.clipId);if((latest?latest.revision:0)!==m.expectedRevision)recordingReviewError_('conflict');
  featureFile=recordingFeatureFile_(folder,m.clipId);features=featureFile?JSON.parse(featureFile.getBlob().getDataAsString()):null;
  if(m.features){
   if(features&&JSON.stringify(features)!==JSON.stringify(m.features))recordingReviewError_('features_conflict');
   if(!features){if(!clip.video)recordingReviewError_('missing_video');if(recordingDigest_(clip.video.getBlob().getBytes())!==m.features.videoSha256)recordingReviewError_('video_changed');
    var featureText=JSON.stringify(m.features);featureFile=folder.createFile('Movimento-'+m.clipId+'.json',featureText,'application/json');featureFile.setDescription(recordingMarker_({source:'gaia-pose-samples-v1',clipId:m.clipId,sha256:recordingDigest_(featureText)}));features=m.features;
   }
  }
  var duration=features?features.duration:m.duration;if(!Number.isFinite(duration)||duration<=0||duration>1800)recordingReviewError_('invalid_review');
  var annotations=m.annotations,ids={},end=0;if(!Array.isArray(annotations)||annotations.length>2000)recordingReviewError_('invalid_review');
  annotations.forEach(function(a){if(!a||typeof a.id!=='string'||ids[a.id]||!['yes','no','rest','unavailable'].includes(a.label)||!Number.isFinite(a.start)||!Number.isFinite(a.end)||a.start<0||a.end<=a.start||a.end>duration+.001||a.start<end-.001||typeof a.note!=='string'||a.note.length>500)recordingReviewError_('invalid_review');ids[a.id]=true;end=a.end;});
  var confirmedSamples=recordingConfirmedSamples_(features,annotations,clip.metadata),reviewed=true,ready=!!features&&confirmedSamples.length>=5;
  var review={version:1,kind:'gaia-session-review',reviewPolicy:'corrections-only-v1',confirmedSamples:confirmedSamples,clipId:m.clipId,sessionId:clip.metadata.sessionId,revision:(latest?latest.revision:0)+1,duration:duration,annotations:annotations,reviewed:reviewed,videoEliminabile:ready,featuresSha256:features?recordingDigest_(JSON.stringify(features)):null,videoSha256:features?features.videoSha256:null,updatedAt:Date.now(),sessionOffset:(clip.metadata.startedAt-clip.metadata.sessionStartedAt)/1000};
  var file=folder.createFile('Revisione-'+m.clipId+'-v'+String(review.revision).padStart(8,'0')+'.json',JSON.stringify(review),'application/json');file.setDescription(recordingMarker_({source:'gaia-review-v1',clipId:m.clipId,revision:review.revision}));
  var verified=JSON.parse(file.getBlob().getDataAsString());if(verified.revision!==review.revision)recordingReviewError_('save_unconfirmed');
  return {ok:true,stored:true,review:verified};
 }finally{if(lock.hasLock())lock.releaseLock();}
}


function recordingConfirmedSamples_(features,annotations,metadata){
 if(!features)return [];
 var events=metadata.events||[],offset=metadata.startedAt-metadata.sessionStartedAt;
 return features.frames.reduce(function(rows,frame){
  if(frame[1]===null)return rows;
  var correction=annotations.find(function(a){return frame[0]>=a.start&&frame[0]<a.end;});
  if(correction){if(correction.label!=='unavailable')rows.push([frame[0],correction.label,'correction']);return rows;}
  var at=offset+frame[0]*1000,last=null;events.forEach(function(e){if(e.type==='signal'&&Number.isFinite(e.at)&&e.at<=at&&(!last||e.at>=last.at))last=e;});
  if(!last||at-last.at>1000||events.some(function(e){return e.type==='pause'&&e.at>last.at&&e.at<=at;}))return rows;
  if(['yes','no','rest'].includes(last.state))rows.push([frame[0],last.state,'confirmed']);return rows;
 },[]);
}

function recordingOriginalSessions_(){
 try{var data=JSON.parse(PropertiesService.getScriptProperties().getProperty('GAIA_REVIEW_ORIGINAL_SESSIONS')||'null');return data&&data.version===1&&Array.isArray(data.folderIds)&&data.folderIds.every(function(id){return typeof id==='string'&&/^[A-Za-z0-9_-]{10,100}$/.test(id);})?data.folderIds:null;}catch(e){return null;}
}

