import {flushAvailabilityMail} from './availability-mailer.js';
import {createCentralHandler} from './central.js';

const cors = {
  "Access-Control-Allow-Origin": "https://sighteller.github.io",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

const base = Deno.env.get("SUPABASE_URL") + "/rest/v1";
const publishable = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}")["default"];

async function api(path, init = {}) {
  const headers = {
    "apikey": publishable,
    "Content-Type": "application/json",
    ...(init.headers || {}),
  };
  const r = await fetch(base + "/" + path, { ...init, headers });
  const text = await r.text();
  if (!r.ok) throw new Error(text);
  return text ? JSON.parse(text) : null;
}

async function catalogData(){
 const [titles,platforms,links]=await Promise.all([api('titles?select=*&active=eq.true&order=name.asc'),api('platforms?select=*&active=eq.true&order=name.asc'),api('title_platforms?select=*&active=eq.true')]);
 return {titles,platforms,links};
}
async function serviceRpc(name,payload){
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!key)throw new Error('Central recommendations unavailable');
 return await api('rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key},body:JSON.stringify(payload)});
}
const central=createCentralHandler({catalog:catalogData,rpc:serviceRpc});

const reportRates=new Map();
function allowReport(req){
 const ip=req.headers.get('x-forwarded-for')?.split(',')[0]||'shared',now=Date.now();
 let b=reportRates.get(ip);if(!b||now-b.at>600000){b={at:now,n:0};reportRates.set(ip,b);}
 if(reportRates.size>2000)for(const[k,v]of reportRates)if(now-v.at>600000)reportRates.delete(k);
 return ++b.n<=10;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);

  try {
    const { action, payload = {} } = await req.json();
    if(action==='reportLink'||action==='switchPlatform'||action==='abandonPlatformRetry'){
      const valid=x=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x||'');
      if(!valid(payload.deviceId))return response({error:'Dispositivo non valido'},400);
      if(action==='reportLink'){
        if(!allowReport(req))return response({error:'Troppe segnalazioni. Riprova tra qualche minuto.'},429);
        if(!valid(payload.titleId)||!valid(payload.platformId)||!valid(payload.requestId)||!['unavailable','broken'].includes(payload.reason)||typeof payload.expectedUrl!=='string'||payload.expectedUrl.length>2000||(!valid(payload.selectionId)&&!valid(payload.sessionId)))return response({error:'Segnalazione non valida'},400);
        const result=await serviceRpc('gaia_report_link',{target_device:payload.deviceId,target_title:payload.titleId,target_platform:payload.platformId,problem:payload.reason,expected_url:payload.expectedUrl,request_id:payload.requestId,target_selection:payload.selectionId||null,target_session:payload.sessionId||null});
        let notification='pending';try{await flushAvailabilityMail(serviceRpc,result.reportId);notification='processed'}catch{}
        return response({...result,notification});
      }
      if(!valid(payload.selectionId)||(action==='switchPlatform'&&!valid(payload.platformId)))return response({error:'Visione non valida'},400);
      return response(await serviceRpc('gaia_retry_platform',{target_device:payload.deviceId,target_selection:payload.selectionId,new_platform:action==='switchPlatform'?payload.platformId:null}));
    }
    if(action==='recommendationStats')return response({error:'Historical statistics are private'},403);
    if(String(action).startsWith('recommendation')||(action==='finalize'&&payload.central===true)){
      const result=await central(action,payload);
      // Public UI receives catalog identifiers/badges, never scores, history or model data.
      if(result.proposal)result.proposal={titleId:result.proposal.titleId,kind:result.proposal.kind};
      return response(result);
    }

    if (action === "catalog") {
      if(payload.deviceId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.deviceId))return response({error:'Invalid device'},400);
      const [data,dailyBlockedTitleIds,homePosters]=await Promise.all([catalogData(),serviceRpc('gaia_daily_title_blocks',{target_device:payload.deviceId||null}),serviceRpc('gaia_home_posters',{}).catch(()=>({titleIds:[]}))]);
      return response({...data,dailyBlockedTitleIds,homePosters});
    }

    if (action === "resume") {
      const cutoff = new Date(Date.now() - 20 * 60 * 1000).toISOString();
      await api("sessions?device_id=eq." + payload.deviceId + "&status=eq.active&last_interaction_at=lt." + encodeURIComponent(cutoff), {
        method: "PATCH",
        body: JSON.stringify({ status: "expired" }),
      });
      const rows = await api("sessions?select=*&device_id=eq." + payload.deviceId + "&status=eq.active&last_interaction_at=gte." + encodeURIComponent(cutoff) + "&order=last_interaction_at.desc&limit=1");
      return response({ session: rows?.[0] || null });
    }

    if (action === "start") {
      const now = new Date();
      const rows = await api("sessions", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          device_id: payload.deviceId,
          category: payload.category,
          enabled_platform_ids: payload.enabledPlatformIds || [],
          current_title_id: payload.currentTitleId,
          navigation_history: [],
          status: "active",
          started_at: now.toISOString(),
          last_interaction_at: now.toISOString(),
          expires_at: new Date(now.getTime() + 20 * 60 * 1000).toISOString(),
        }),
      });
      return response({ session: rows[0] });
    }

    if (action === "touch") {
      const now = new Date();
      await api("sessions?id=eq." + payload.sessionId, {
        method: "PATCH",
        body: JSON.stringify({
          current_title_id: payload.currentTitleId,
          navigation_history: payload.history || [],
          last_interaction_at: now.toISOString(),
          expires_at: new Date(now.getTime() + 20 * 60 * 1000).toISOString(),
        }),
      });
      return response({ ok: true });
    }

    if (action === "reject") {
      await api("session_rejections?on_conflict=session_id,title_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ session_id: payload.sessionId, title_id: payload.titleId }),
      });
      return response({ ok: true });
    }

    if (action === "unreject") {
      await api("session_rejections?session_id=eq." + payload.sessionId + "&title_id=eq." + payload.titleId, { method: "DELETE" });
      return response({ ok: true });
    }

    if (action === "checkViewing" || action === "stopViewing") {
      const valid=x=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x||"");
      if(!valid(payload.deviceId)||(action==="stopViewing"&&!valid(payload.selectionId)))return response({error:"Invalid viewing"},400);
      const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if(!key)return response({error:'Visione non disponibile'},503);
      return response(await api('rpc/gaia_viewing_state',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key},
        body:JSON.stringify({target_device:payload.deviceId,target_selection:payload.selectionId||null,stop_viewing:action==='stopViewing'})}));
    }

    if (action === "finalize") {
      const now = new Date().toISOString();
      await api("selections", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          session_id: payload.sessionId,
          device_id: payload.deviceId,
          title_id: payload.titleId,
          platform_id: payload.platformId,
          selection_mode: payload.mode,
          selected_at: now,
          expected_end_at: payload.expectedEndAt || null,
          viewing_status: "in_progress",
          status_updated_at: now,
        }),
      });
      await api("sessions?id=eq." + payload.sessionId, {
        method: "PATCH",
        body: JSON.stringify({ status: "completed", completed_at: now, last_interaction_at: now }),
      });
      return response({ ok: true });
    }

    if (action === "discoveryHistory") {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.deviceId || "")) return response({ error: "Invalid device" }, 400);
      const selections = await api("selections?select=title_id,selection_mode,viewing_status,selected_at&device_id=eq." + payload.deviceId + "&order=selected_at.desc&limit=500");
      return response({ selections });
    }

    if (action === "stats") {
      const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if(!key)return response({error:'Statistiche non disponibili'},503);
      const data=await api('rpc/gaia_ranking_stats',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key},body:'{}'});
      return response(data);
    }

    return response({ error: "Unknown action" }, 400);
  } catch (e) {
    return response({ error: e instanceof Error ? e.message : "Unknown error" }, e.status || 500);
  }
});

