create or replace function public.gaia_report_link(target_device uuid,target_title uuid,target_platform uuid,problem text,expected_url text,request_id uuid,target_selection uuid default null,target_session uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare l public.title_platforms; r gaia_private.link_reports; sel public.selections; title_name text; platform_name text; alternatives jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required';end if;
 if target_device is null or request_id is null or problem not in('unavailable','broken') then raise exception 'Segnalazione non valida';end if;
 if target_selection is not null then
  select * into sel from public.selections where id=target_selection and device_id=target_device and title_id=target_title for update;
  if not found or sel.id is distinct from (select id from public.selections where device_id=target_device order by selected_at desc,id desc limit 1) then raise exception 'La visione è cambiata. Aggiorna la pagina.';end if;
  target_session:=sel.session_id;
 elsif not exists(select 1 from public.sessions where id=target_session and device_id=target_device and status='active' and (current_title_id=target_title or target_title=any(consulted_title_ids))) then raise exception 'Scelta non valida';end if;
 select * into l from public.title_platforms where title_id=target_title and platform_id=target_platform for update;
 if not found or l.url is null or l.url is distinct from expected_url then raise exception 'Il collegamento è cambiato. Aggiorna la pagina e riprova.';end if;
 if target_selection is not null and sel.platform_id<>target_platform then raise exception 'La piattaforma della visione è cambiata';end if;
 select * into r from gaia_private.link_reports where title_id=target_title and platform_id=target_platform and resolved_at is null;
 if r.id is null then
  if (select count(*) from gaia_private.link_reports where device_id=target_device and created_at>clock_timestamp()-interval '10 minutes')>=5 then raise exception 'Troppe segnalazioni. Riprova tra qualche minuto.';end if;
  insert into gaia_private.link_reports(id,title_id,platform_id,device_id,session_id,selection_id,reason,reported_url)
   values(request_id,target_title,target_platform,target_device,target_session,target_selection,problem,l.url) returning * into r;
  select name into title_name from public.titles where id=target_title;
  select name into platform_name from public.platforms where id=target_platform;
  insert into gaia_private.availability_mail(id,subject,body,legacy_title) values(r.id,
   'Gaia: problema su '||platform_name||' — '||left(title_name,120),
   format(E'Titolo: %s\nPiattaforma: %s\nMotivo: %s\nLink conservato: %s\n\nIl link è stato nascosto dalla selezione.\nCatalogo: https://sighteller.github.io/gaia-moviesystem/disponibilita.html?filter=availability-review',title_name,platform_name,case problem when 'unavailable' then 'Film non più disponibile' else 'Link sbagliato o non funzionante' end,l.url),
   left('SEGNALAZIONE LINK · '||title_name||' · '||platform_name||' · '||case problem when 'unavailable' then 'Non disponibile' else 'Link da verificare' end||'. Apri il catalogo, filtro Disponibilità da verificare.',300))
   on conflict(id) do nothing;
 end if;
 update public.title_platforms set active=false,availability_status=r.reason,manual_override=true,
  needs_review=true,review_reason=case r.reason when 'unavailable' then 'Segnalato: film non più disponibile' else 'Segnalato: link sbagliato o non funzionante' end
  where title_id=target_title and platform_id=target_platform;
 if target_selection is not null then
  update public.selections set technical_issue=true,awaiting_platform=true,wrong_choice=false where id=target_selection;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('platformId',p.id,'name',p.name,'url',tp.url) order by p.name),'[]'::jsonb) into alternatives
  from public.title_platforms tp join public.platforms p on p.id=tp.platform_id
  where tp.title_id=target_title and tp.active and p.active and tp.url is not null and p.slug in('jellyfin','netflix','disney-plus','prime-video','rai-play');
 return jsonb_build_object('reportId',r.id,'titleId',target_title,'selectionId',target_selection,'alternatives',alternatives);
end $$;
revoke all on function public.gaia_report_link(uuid,uuid,uuid,text,text,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.gaia_report_link(uuid,uuid,uuid,text,text,uuid,uuid,uuid) to service_role;

create or replace function public.gaia_retry_platform(target_device uuid,target_selection uuid,new_platform uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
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
  ends:=case when s.runtime_seconds>0 then stamp+s.runtime_seconds*interval '1 second' else null end;
  update public.selections set platform_id=new_platform,awaiting_platform=false,playback_started_at=stamp,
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
end $$;
revoke all on function public.gaia_retry_platform(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.gaia_retry_platform(uuid,uuid,uuid) to service_role;
