const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function sendGmailNotification({url,secret,titleId,title},{fetchFn=fetch,cryptoImpl=crypto,now=Date.now}={}){
 const endpoint=new URL(url);
 if(endpoint.protocol!=='https:'||endpoint.hostname!=='script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint.pathname)||endpoint.search||endpoint.hash||endpoint.username||endpoint.password)throw Error('Configurazione Gmail non valida');
 if(!/^[a-f0-9]{64}$/i.test(secret)||!uuid.test(titleId)||typeof title!=='string'||!title.trim()||title.length>300)throw Error('Notifica non valida');
 const payload=[1,titleId,title,Math.floor(now()/1000)];
 const key=await cryptoImpl.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=await cryptoImpl.subtle.sign('HMAC',key,new TextEncoder().encode(JSON.stringify(payload)));
 const signature=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
 const response=await fetchFn(endpoint.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload,signature}),redirect:'follow',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('Invio Gmail da riprovare');
 let result;try{result=await response.json()}catch{throw Error('Risposta Gmail non valida')}
 if(result?.ok!==true)throw Error('Invio Gmail da riprovare');
 return {sent:true,duplicate:result.duplicate===true};
}

export async function sendAvailabilityMail(mail,{env=Deno.env,fetchFn=fetch,cryptoImpl=crypto}={}){
 const url=env.get('GMAIL_BRIDGE_URL'),secret=env.get('GMAIL_BRIDGE_SECRET');
 if(url&&secret){
  const payload=[2,mail.id,mail.subject.replace(/[\r\n]/g,' ').slice(0,200),mail.body.slice(0,10000),Math.floor(Date.now()/1000)];
  const key=await cryptoImpl.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await cryptoImpl.subtle.sign('HMAC',key,new TextEncoder().encode(JSON.stringify(payload)));
  const signature=Array.from(new Uint8Array(sig),b=>b.toString(16).padStart(2,'0')).join('');
  const endpoint=new URL(url);
  if(endpoint.protocol!=='https:'||endpoint.hostname!=='script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint.pathname)||endpoint.search||endpoint.hash||endpoint.username||endpoint.password)throw Error('Configurazione Gmail non valida');
  const response=await fetchFn(endpoint.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload,signature}),redirect:'follow',signal:AbortSignal.timeout(20000)});
  const result=response.ok?await response.json().catch(()=>null):null;
  if(result?.ok===true)return {sent:true};
  // Compatibility with the existing signed bridge until its deployed version supports rich notices.
  return sendGmailNotification({url,secret,titleId:mail.id,title:mail.legacyTitle},{fetchFn,cryptoImpl});
 }
 const apiKey=env.get('RESEND_API_KEY'),from=env.get('FILM_REQUEST_EMAIL_FROM');
 if(!apiKey||!from)throw Error('Email non configurata');
 const r=await fetchFn('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':'gaia-availability-'+mail.id},body:JSON.stringify({from,to:['iacopomagli@gmail.com'],subject:mail.subject,text:mail.body}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('Invio email da riprovare');return {sent:true};
}
export async function flushAvailabilityMail(rpc,mailId=null){
 const mails=await rpc('gaia_availability_tasks',{operation:'claimMail',payload:mailId?{mailId}:{}});
 for(const mail of mails){let error=null;try{await sendAvailabilityMail(mail)}catch(e){error=e.message||'Invio da riprovare'}
  await rpc('gaia_availability_tasks',{operation:'mailResult',payload:{id:mail.id,lease:mail.lease,sent:!error,error}});
 }
 return {processed:mails.length};
}
