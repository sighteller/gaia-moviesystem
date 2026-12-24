CREATE OR REPLACE FUNCTION public.gaia_viewing_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare duration integer;
begin
 select runtime_minutes*60 into duration from public.titles where id=new.title_id and media_type='movie';
 duration:=case when duration>0 then duration else 3600 end;
 new.runtime_seconds:=duration;
 new.expected_end_at:=case when duration is not null then new.selected_at+duration*interval '1 second' else null end;
 new.completion_threshold_at:=case when duration is not null then new.selected_at+duration*0.8*interval '1 second' else null end;
 new.watched_seconds:=null;new.watched_fraction:=null;new.viewing_ended_at:=null;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION public.gaia_viewing_state(target_device uuid, target_selection uuid DEFAULT NULL::uuid, stop_viewing boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.selections%rowtype; stamp timestamptz:=clock_timestamp(); elapsed integer; progress numeric; title_data jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required';end if;
 if target_device is null then raise exception 'Dispositivo non valido';end if;
 select * into r from public.selections where device_id=target_device order by selected_at desc,id desc limit 1 for update;
 if not found then return jsonb_build_object('viewing',null,'serverNow',stamp);end if;
 if target_selection is not null and target_selection<>r.id then raise exception 'La visione è cambiata. Ricarica la pagina.';end if;
 if r.awaiting_platform then
  return jsonb_build_object('viewing',null,'platformRetry',jsonb_build_object('id',r.id,'sessionId',r.session_id,'titleId',r.title_id,'platformId',r.platform_id,'title',(select to_jsonb(t) from public.titles t where t.id=r.title_id)),'serverNow',stamp);
 end if;
 if r.viewing_dismissed_at is not null or r.viewing_status not in ('in_progress','presumed_completed') then
  return jsonb_build_object('viewing',null,'lastViewing',jsonb_build_object('sessionId',r.session_id,'endedAt',r.viewing_ended_at,'dismissed',r.viewing_dismissed_at is not null),'serverNow',stamp);
 end if;
 if r.runtime_seconds is null or r.runtime_seconds<=0 then
  update public.selections set runtime_seconds=3600,
   expected_end_at=coalesce(r.playback_started_at,r.selected_at)+interval '60 minutes',
   completion_threshold_at=coalesce(r.playback_started_at,r.selected_at)+interval '48 minutes'
   where id=r.id returning * into r;
 end if;
 elapsed:=greatest(0,floor(extract(epoch from stamp-coalesce(r.playback_started_at,r.selected_at))))::integer;
 if r.runtime_seconds is not null then
  elapsed:=least(elapsed,r.runtime_seconds);progress:=elapsed::numeric/r.runtime_seconds;
 end if;
 -- At full duration, dismiss persistently; 80 percent still marks completion without closing early.
 stop_viewing:=stop_viewing or coalesce(progress>=1,false);
 if stop_viewing then
  update public.selections set watched_seconds=elapsed,watched_fraction=progress,
   viewing_status=case when progress>=0.8 then 'presumed_completed' else 'interrupted' end,
   wrong_choice=coalesce(progress<0.5,false),viewing_ended_at=stamp,viewing_dismissed_at=stamp,status_updated_at=stamp
   where id=r.id returning * into r;
 elsif progress>=0.8 and r.viewing_status='in_progress' then
  update public.selections set watched_seconds=elapsed,watched_fraction=progress,viewing_status='presumed_completed',
   viewing_ended_at=completion_threshold_at,status_updated_at=stamp where id=r.id returning * into r;
 end if;
 select to_jsonb(t) into title_data from public.titles t where t.id=r.title_id;
 return jsonb_build_object('serverNow',stamp,'viewing',case when stop_viewing then null else
  jsonb_build_object('id',r.id,'sessionId',r.session_id,'titleId',r.title_id,'platformId',r.platform_id,'startedAt',coalesce(r.playback_started_at,r.selected_at),
  'expectedEndAt',r.expected_end_at,'runtimeSeconds',r.runtime_seconds,'status',r.viewing_status,'title',title_data) end,
  'result',case when stop_viewing then jsonb_build_object('status',r.viewing_status,'wrongChoice',r.wrong_choice,'watchedSeconds',r.watched_seconds,'watchedFraction',r.watched_fraction) else null end);
end $function$;
CREATE OR REPLACE FUNCTION public.gaia_retry_platform(target_device uuid, target_selection uuid, new_platform uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.selections; stamp timestamptz:=clock_timestamp(); ends timestamptz; epoch_id uuid;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required';end if;
 select * into s from public.selections where id=target_selection and device_id=target_device for update;
 if not found or not s.awaiting_platform or s.id is distinct from (select id from public.selections where device_id=target_device order by selected_at desc,id desc limit 1) then raise exception 'Cambio piattaforma non disponibile';end if;
 if new_platform is null then
  ends:=stamp;
  update public.selections set awaiting_platform=false,viewing_status='interrupted',wrong_choice=false,watched_seconds=0,watched_fraction=0,viewing_ended_at=stamp,viewing_dismissed_at=stamp,status_updated_at=stamp where id=s.id;
 else
  if not exists(select 1 from public.title_platforms tp join public.platforms p on p.id=tp.platform_id where tp.title_id=s.title_id and tp.platform_id=new_platform and tp.active and tp.url is not null and p.active and p.slug in('jellyfin','netflix','disney-plus','prime-video','rai-play')) then raise exception 'Piattaforma non disponibile';end if;
  if s.runtime_seconds is null or s.runtime_seconds<=0 then s.runtime_seconds:=3600;end if;
  ends:=case when s.runtime_seconds>0 then stamp+s.runtime_seconds*interval '1 second' else null end;
  update public.selections set runtime_seconds=s.runtime_seconds,platform_id=new_platform,awaiting_platform=false,playback_started_at=stamp,
   expected_end_at=ends,completion_threshold_at=case when s.runtime_seconds>0 then stamp+s.runtime_seconds*0.8*interval '1 second' else null end,
   watched_seconds=0,watched_fraction=0,viewing_status='in_progress',wrong_choice=false,viewing_ended_at=null,viewing_dismissed_at=null,status_updated_at=stamp where id=s.id;
 end if;
 select epoch into epoch_id from gaia_private.recommendation_sessions where session_id=s.session_id;
  if epoch_id is not null then
   perform 1 from gaia_private.recommendation_epochs where id=epoch_id for update;
   update gaia_private.recommendation_choices set expected_end_at=ends where epoch=epoch_id and session_id=s.session_id;
   update gaia_private.recommendation_epochs e set revision=revision+1,model=jsonb_set(e.model,'{choices}',
    coalesce((select jsonb_agg(case when x->>'sessionId'=s.session_id::text then x||jsonb_build_object('expectedEndAt',ends) else x end) from jsonb_array_elements(e.model->'choices') x),'[]'::jsonb)) where id=epoch_id;
  end if;
 return jsonb_build_object('ok',true);
end $function$;