import {italianAvailability} from './availability-core.js';
import {flushAvailabilityMail} from './availability-mailer.js';
const base=Deno.env.get('SUPABASE_URL')+'/rest/v1/';
const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
async function rpc(name,payload){
 const r=await fetch(base+'rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
 const data=await r.json();if(!r.ok)throw Error(data.message||'Operazione non riuscita');return data;
}
async function tmdbCheck(item){
 const token=Deno.env.get('TMDB_READ_ACCESS_TOKEN')||await rpc('curator_provider_token',{}),apiKey=Deno.env.get('TMDB_API_KEY');
 if(!token&&!apiKey)throw Error('TMDb non configurato');
 const path=(item.mediaType==='series'?'tv':'movie')+'/'+item.tmdbId+'/watch/providers';
 const url=new URL('https://api.themoviedb.org/3/'+path);if(!token)url.searchParams.set('api_key',apiKey);
 const r=await fetch(url,{headers:token?{Authorization:'Bearer '+token}:{},signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('TMDb HTTP '+r.status);
 return {titleId:item.titleId,...italianAvailability(await r.json())};
}
Deno.serve(async req=>{
 if(req.method!=='POST')return new Response('Method not allowed',{status:405});
 const token=req.headers.get('x-gaia-worker')||'';
 if(!/^[a-f0-9]{64}$/i.test(token))return new Response('Unauthorized',{status:401});
 try{
  if(!await rpc('gaia_availability_authorize',{provided_token:token}))return new Response('Unauthorized',{status:401});
  const claim=await rpc('gaia_availability_tasks',{operation:'claim',payload:{}});
  const results=[],items=[...claim.items];
  await Promise.all(Array.from({length:Math.min(3,items.length)},async()=>{while(items.length){const item=items.shift();try{results.push(await tmdbCheck(item));}catch(e){results.push({titleId:item.titleId,state:'error',error:e.message});}}}));
  if(results.length)await rpc('gaia_availability_tasks',{operation:'apply',payload:{runId:claim.runId,lease:claim.lease,results}});
  await rpc('gaia_availability_tasks',{operation:'finish',payload:{}});
  await flushAvailabilityMail(rpc);
  return Response.json({ok:true,checked:results.length});
 }catch{return Response.json({error:'Controllo da riprovare'},{status:503});}
});