-- Applied incrementally through Supabase migrations. Replay on the pre-flow schema.
alter table public.titles drop constraint if exists titles_category_check;
alter table public.titles add constraint titles_category_check check(category in ('animation','film','musical'));
alter table public.sessions drop constraint if exists sessions_category_check;
alter table public.sessions add constraint sessions_category_check check(category in ('animation','film','musical'));
alter table public.sessions add column if not exists content_format text check(content_format in ('movie','series'));
alter table public.titles add column if not exists season_options jsonb not null default '[]'::jsonb check(jsonb_typeof(season_options)='array');
alter table public.titles add column if not exists seasons_checked_at timestamptz;
alter table public.selections add column if not exists selected_season integer check(selected_season between 0 and 999);
CREATE OR REPLACE FUNCTION public.add_public_curated_title(candidate_id uuid, title_category text, platform_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.cover_candidates; new_id uuid;
begin
  if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception 'Service only' using errcode='42501'; end if;
  if title_category is null or title_category not in ('animation','film','musical') then raise exception 'Invalid category'; end if;
  if coalesce(cardinality(platform_ids),0)=0 or cardinality(platform_ids)>5 then raise exception 'Choose platforms'; end if;
  if exists(select 1 from unnest(platform_ids) p where not exists(
    select 1 from public.platforms where id=p and active and slug in ('jellyfin','netflix','disney-plus','prime-video','rai-play')
  )) then raise exception 'Invalid platform'; end if;
  select * into c from public.cover_candidates where id=candidate_id and title_id is null and expires_at>now();
  if not found then raise exception 'Cover expired'; end if;
  insert into public.titles(name,canonical_title,category,media_type,release_year,runtime_minutes,
    external_source,external_id,tmdb_id,poster_url,dvd_cover_url,backdrop_url,image_mode,metadata_status,overview,genres,original_language,production_companies,production_companies_checked_at)
  values(c.metadata->>'name',c.metadata->>'original_title',title_category,c.media_type,
    (c.metadata->>'release_year')::integer,(c.metadata->>'runtime_minutes')::integer,
    'tmdb',c.tmdb_id::text,c.tmdb_id,c.metadata->>'poster_url',c.url,c.metadata->>'backdrop_url',
    'dvd','reviewed',c.metadata->>'overview',coalesce(c.metadata->'genres','[]'),c.metadata->>'original_language',coalesce(c.metadata->'production_companies','[]'::jsonb),case when c.metadata ? 'production_companies' then now() else null end)
  returning id into new_id;
  insert into public.title_platforms(title_id,platform_id,active)
    select new_id,p,true from (select distinct unnest(platform_ids) p) x;
  update public.cover_candidates set title_id=new_id,expires_at=now()+interval '365 days'
    where tmdb_id=c.tmdb_id and media_type=c.media_type and title_id is null and expires_at>now();
  return new_id;
end $function$;
CREATE OR REPLACE FUNCTION gaia_private.enforce_daily_title_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare root_id uuid; root_tmdb integer; daily_limit integer; subject_name text; stamp timestamptz:=clock_timestamp(); day_start timestamptz; day_end timestamptz; uses integer;
begin
 select root.id,root.tmdb_id into root_id,root_tmdb
 from public.titles t join public.titles root on root.id=coalesce(t.series_id,t.id)
 where t.id=new.title_id;
 if root_id is null then return new;end if;
 daily_limit:=gaia_private.title_daily_limit(stamp);
 subject_name:=coalesce((select subject from gaia_private.recommendation_devices where device_id=new.device_id),'gaia');
 perform pg_advisory_xact_lock(hashtextextended('gaia-daily-title:'||subject_name||':'||root_id::text,0));
 -- Use the server day. Old records are never rewritten and retries of a saved session do not spend a slot.
 if exists(select 1 from public.selections where session_id=new.session_id) then return new;end if;
 day_start:=date_trunc('day',stamp at time zone 'Europe/Rome') at time zone 'Europe/Rome';
 day_end:=(date_trunc('day',stamp at time zone 'Europe/Rome')+interval '1 day') at time zone 'Europe/Rome';
 select count(*) into uses from public.selections s
 join public.titles t on t.id=s.title_id
 left join gaia_private.recommendation_devices d on d.device_id=s.device_id
 where coalesce(t.series_id,t.id)=root_id and coalesce(d.subject,'gaia')=subject_name
  and s.selected_at>=day_start and s.selected_at<day_end;
 if uses>=daily_limit then raise exception 'Limite giornaliero raggiunto: questo titolo è già stato scelto % volte oggi.',daily_limit using errcode='P0001';end if;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION public.gaia_daily_title_blocks(target_device uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare subject_name text; stamp timestamptz:=clock_timestamp(); day_start timestamptz; day_end timestamptz; result jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required';end if;
 subject_name:=coalesce((select subject from gaia_private.recommendation_devices where device_id=target_device),'gaia');
 day_start:=date_trunc('day',stamp at time zone 'Europe/Rome') at time zone 'Europe/Rome';
 day_end:=(date_trunc('day',stamp at time zone 'Europe/Rome')+interval '1 day') at time zone 'Europe/Rome';
 select coalesce(jsonb_agg(x.id),'[]'::jsonb) into result from (
  select root.id from public.selections s
  join public.titles t on t.id=s.title_id
  join public.titles root on root.id=coalesce(t.series_id,t.id)
  left join gaia_private.recommendation_devices d on d.device_id=s.device_id
  where coalesce(d.subject,'gaia')=subject_name and s.selected_at>=day_start and s.selected_at<day_end
  group by root.id having count(*)>=gaia_private.title_daily_limit(stamp)
 ) x;
 return result;
end $function$;
CREATE OR REPLACE FUNCTION public.gaia_recommendation_commit(target_device uuid, target_session uuid, expected_epoch uuid, expected_revision bigint, updated_model jsonb, new_session jsonb DEFAULT NULL::jsonb, choice jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare e gaia_private.recommendation_epochs;subject_name text;cur jsonb:=updated_model->'current';item jsonb;stamp timestamptz:=clock_timestamp();
begin
 select coalesce((select subject from gaia_private.recommendation_devices where device_id=target_device),'gaia') into subject_name;
 select x.* into strict e from gaia_private.recommendation_epochs x join gaia_private.recommendation_profiles p on p.active_epoch=x.id where p.subject=subject_name for update of x;
 if e.id<>expected_epoch or e.revision<>expected_revision then return jsonb_build_object('conflict',true);end if;
 if (cur->>'id')::uuid<>target_session then raise exception 'Session mismatch';end if;
 if new_session is not null then
  insert into gaia_private.recommendation_devices values(target_device,subject_name) on conflict do nothing;
  insert into public.sessions(id,device_id,category,enabled_platform_ids,current_title_id,navigation_history,status,started_at,last_interaction_at,expires_at,content_format)
  values(target_session,target_device,new_session->>'category',array(select jsonb_array_elements_text(new_session->'platformIds')::uuid),null,'{}','active',stamp,stamp,stamp+interval '20 minutes',new_session->>'format');
  insert into gaia_private.recommendation_sessions values(target_session,e.id,target_device,cur,stamp);
 else
  if not exists(select 1 from gaia_private.recommendation_sessions where session_id=target_session and device_id=target_device and epoch=e.id) then raise exception 'Unknown session';end if;
  update gaia_private.recommendation_sessions set model=cur where session_id=target_session;
 end if;
 update gaia_private.recommendation_epochs set revision=revision+1,model=updated_model-'current'-'_shownTitleId'-'_navigationHistory',last_session_id=case when updated_model->>'_shownTitleId' is not null then target_session else last_session_id end where id=e.id;
 for item in select value from jsonb_array_elements(updated_model->'exposures') where value->>'sessionId'=target_session::text loop
  insert into gaia_private.recommendation_exposures(epoch,session_id,title_id,kind,sequence,shown_at,cost,recent,rejected,chosen)
  values(e.id,target_session,(item->>'titleId')::uuid,item->>'kind',(item->>'sequence')::bigint,(item->>'at')::timestamptz,(item->>'cost')::numeric,(item->>'recent')::boolean,(item->>'rejected')::boolean,(item->>'chosen')::boolean)
  on conflict(epoch,session_id,title_id) do update set rejected=excluded.rejected,chosen=excluded.chosen;
 end loop;
 if updated_model->>'_shownTitleId' is not null then
  update public.sessions set current_title_id=(updated_model->>'_shownTitleId')::uuid,navigation_history=coalesce(array(select jsonb_array_elements_text(updated_model->'_navigationHistory')::uuid),'{}'::uuid[]),last_interaction_at=stamp,expires_at=stamp+interval '20 minutes' where id=target_session;
 end if;
 for item in select value from jsonb_array_elements(updated_model->'exposures') where value->>'sessionId'=target_session::text loop
  if (item->>'rejected')::boolean then
   insert into public.session_rejections(session_id,title_id) values(target_session,(item->>'titleId')::uuid) on conflict(session_id,title_id) do nothing;
  else
   delete from public.session_rejections where session_id=target_session and title_id=(item->>'titleId')::uuid;
  end if;
 end loop;
 for item in select value from jsonb_array_elements(updated_model->'choices') loop
  insert into gaia_private.recommendation_choices values(e.id,(item->>'sessionId')::uuid,(item->>'titleId')::uuid,(item->>'at')::timestamptz,(item->>'expectedEndAt')::timestamptz,coalesce((item->>'changed')::boolean,false))
  on conflict(epoch,session_id) do update set changed=excluded.changed;
 end loop;
 if choice is not null then
  if choice ? 'seasonNumber' and choice->>'seasonNumber' is not null then
   if (choice->>'seasonNumber')::integer not between 0 and 999 or not exists(select 1 from public.titles where id=(choice->>'titleId')::uuid and media_type='series' and series_id is null) then raise exception 'Stagione non valida';end if;
  end if;
  if coalesce((choice->>'isNew')::boolean,false) and not exists(select 1 from public.selections where session_id=target_session) then
   insert into public.selections(session_id,device_id,title_id,platform_id,selection_mode,selected_at,viewing_status,status_updated_at,selected_season)
   values(target_session,target_device,(choice->>'titleId')::uuid,(choice->>'platformId')::uuid,choice->>'mode',(choice->>'at')::timestamptz,'in_progress',stamp,(choice->>'seasonNumber')::integer);
  end if;
  update public.sessions set status='completed',completed_at=stamp,last_interaction_at=stamp where id=target_session;
 end if;
 return jsonb_build_object('ok',true);
end $function$;
CREATE OR REPLACE FUNCTION public.gaia_save_catalog(changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c jsonb; t public.titles%rowtype; l jsonb; rev text; n integer:=0; pid uuid; u text; old_link public.title_platforms; act text;
begin
 if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes)>500 then raise exception 'Elenco modifiche non valido'; end if;
 if (select count(*) from jsonb_array_elements(changes))<>(select count(distinct x->>'id') from jsonb_array_elements(changes) x) then raise exception 'Titoli duplicati'; end if;
 for c in select value from jsonb_array_elements(changes) order by value->>'id' loop
  select * into t from public.titles where id=(c->>'id')::uuid for update;
  if not found then raise exception 'Titolo non trovato'; end if;
  perform 1 from public.title_platforms where title_id=t.id for update;
  select md5(t::text||coalesce(string_agg(tp::text,',' order by tp.platform_id),'')) into rev from public.title_platforms tp where tp.title_id=t.id;
  if rev is distinct from c->>'revision' then raise exception 'Il catalogo è cambiato per %. Le tue bozze sono conservate.',t.name; end if;
  if coalesce(length(trim(c->>'name')),0) not between 1 and 300 or coalesce(c->>'category','') not in ('film','animation','musical') or jsonb_typeof(c->'active') is distinct from 'boolean' then raise exception 'Titolo o categoria non validi'; end if;
  if c->>'release_year' is not null and (c->>'release_year')::integer not between 1800 and 2200 then raise exception 'Anno non valido'; end if;
  u=nullif(c->>'dvd_cover_url','');
  if u is not null and (u !~ '^https://' or length(u)>2000) then raise exception 'Copertina: usa un indirizzo HTTPS'; end if;
  if c->'quote_override' is distinct from 'null'::jsonb and c ? 'quote_override' then
   if jsonb_typeof(c->'quote_override')<>'object' or length(c->'quote_override'->>'text')>500 or length(c->'quote_override'->>'speaker')>100 then raise exception 'Citazione non valida'; end if;
   u=nullif(c->'quote_override'->>'source','');
   if u is not null and (u !~ '^https://' or length(u)>2000) then raise exception 'Fonte: usa un indirizzo HTTPS'; end if;
  end if;
  if jsonb_typeof(c->'links') is distinct from 'array' or jsonb_array_length(c->'links')>5 then raise exception 'Piattaforme non valide'; end if;
  if (select count(*) from jsonb_array_elements(c->'links'))<>(select count(distinct x->>'platform_id') from jsonb_array_elements(c->'links') x) then raise exception 'Piattaforme duplicate'; end if;
  if t.request_status in ('pending','rejected') and (c->>'active')::boolean and not exists(select 1 from jsonb_array_elements(c->'links') x where x->>'active'='true') then raise exception 'Scegli almeno una piattaforma per rendere disponibile il titolo'; end if;
  if c ? 'request_rejected' then
   if jsonb_typeof(c->'request_rejected') is distinct from 'boolean' then raise exception 'Stato richiesta non valido'; end if;
   if (c->>'request_rejected')::boolean is distinct from (t.request_rejected_at is not null) then
    if t.request_status not in ('pending','rejected') or (c->>'active')::boolean then raise exception 'Solo le richieste non disponibili possono essere rifiutate o ripristinate'; end if;
   end if;
  end if;
  if c ? 'jellyfin_request_action' and c->>'jellyfin_request_action' is not null then
   if c->>'jellyfin_request_action' not in('reject','restore') then raise exception 'Azione richiesta Jellyfin non valida';end if;
   if c->>'jellyfin_request_action'='reject' and t.jellyfin_request_status<>'pending' or c->>'jellyfin_request_action'='restore' and t.jellyfin_request_status<>'rejected' then raise exception 'La richiesta Jellyfin è cambiata';end if;
   update public.titles set jellyfin_request_rejected_at=case when c->>'jellyfin_request_action'='reject' then clock_timestamp() else null end where id=t.id;
  end if;
  update public.titles set request_rejected_at=case when not(c ? 'request_rejected') then t.request_rejected_at when (c->>'request_rejected')::boolean then coalesce(t.request_rejected_at,clock_timestamp()) else null end,name=trim(c->>'name'),category=c->>'category',release_year=(c->>'release_year')::integer,dvd_cover_url=nullif(c->>'dvd_cover_url',''),active=(c->>'active')::boolean,quote_override=nullif(c->'quote_override','null'::jsonb),updated_at=clock_timestamp() where id=t.id;
  for l in select value from jsonb_array_elements(c->'links') loop
   pid=(l->>'platform_id')::uuid;
   if not exists(select 1 from public.platforms where id=pid and active and slug in ('jellyfin','netflix','disney-plus','prime-video','rai-play')) or jsonb_typeof(l->'active') is distinct from 'boolean' then raise exception 'Piattaforma non valida'; end if;
   u=nullif(l->>'url','');
   if u is not null and (u !~ '^https?://' or length(u)>2000) then raise exception 'Link della piattaforma non valido'; end if;
   select * into old_link from public.title_platforms where title_id=t.id and platform_id=pid;
   act:=coalesce(l->>'link_action','');
   if act not in('','hide','restore','verify','remove','edit','unavailable') then raise exception 'Azione del collegamento non valida';end if;
   if act='remove' then u:=null;end if;
   if act='restore' and u is null then raise exception 'Inserisci un link prima di riattivare la piattaforma';end if;
   insert into public.title_platforms(title_id,platform_id,url,active,last_verified_at) values(t.id,pid,u,(l->>'active')::boolean,case when (l->>'active')::boolean then clock_timestamp() else null end) on conflict(title_id,platform_id) do update set url=excluded.url,active=excluded.active,last_verified_at=case when public.title_platforms.url is distinct from excluded.url or public.title_platforms.active is distinct from excluded.active then excluded.last_verified_at else public.title_platforms.last_verified_at end;
   if act<>'' or old_link.url is distinct from u or old_link.active is distinct from (l->>'active')::boolean then
    update public.title_platforms set
     url=case when act='remove' then null else u end,
     active=case when act in('hide','remove','unavailable') then false else (l->>'active')::boolean end,
     availability_status=case when act='remove' then 'removed' when act='unavailable' then 'unavailable' when act='hide' then 'hidden' when (l->>'active')::boolean then 'available' else 'hidden' end,
     manual_override=true,needs_review=false,review_reason=null,
     last_verified_at=case when act in('restore','verify','edit') and (l->>'active')::boolean then clock_timestamp() else last_verified_at end
     where title_id=t.id and platform_id=pid;
    update gaia_private.link_reports set resolved_at=clock_timestamp() where title_id=t.id and platform_id=pid and resolved_at is null;
   end if;
  end loop;
  n=n+1;
 end loop;
 return jsonb_build_object('saved',n);
end;
$function$;
CREATE OR REPLACE FUNCTION public.gaia_save_identified_catalog(changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c jsonb; t public.titles; matched gaia_private.tmdb_identifications; result jsonb;
begin
if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception 'Service only' using errcode='42501';end if;
if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes)>500 then raise exception 'Elenco modifiche non valido';end if;
perform pg_advisory_xact_lock(hashtextextended('gaia-catalog-identification',0));
-- Existing editor validation, optimistic concurrency and batch transaction are preserved.
result:=public.gaia_save_catalog(changes);
for c in select value from jsonb_array_elements(changes) order by value->>'id' loop
 if c->'identification' is null or c->'identification'='null'::jsonb then continue;end if;
 select * into strict t from public.titles where id=(c->>'id')::uuid for update;
 if c->'identification' = '{"manual":true}'::jsonb then
  if t.tmdb_id is not null then raise exception 'Questo titolo ha già un collegamento TMDb';end if;
  update public.titles set manually_identified=true where id=t.id;
 elsif jsonb_typeof(c->'identification')='object' and c->'identification' ? 'match_id' and (select count(*) from jsonb_object_keys(c->'identification'))=1 then
  select * into matched from gaia_private.tmdb_identifications where id=(c->'identification'->>'match_id')::uuid and expires_at>now();
  if not found then raise exception 'La ricerca TMDb è scaduta. Ripeti la ricerca: le altre modifiche restano in bozza.';end if;
  if exists(select 1 from public.titles where tmdb_id=matched.tmdb_id and media_type=matched.media_type and id<>t.id) then raise exception 'Il risultato TMDb è già associato a un altro titolo del catalogo';end if;
  if t.series_id is not null and matched.media_type='series' then raise exception 'Un episodio non può diventare una serie: seleziona il titolo corretto';end if;
  if matched.media_type<>'series' and exists(select 1 from public.titles where series_id=t.id) then raise exception 'Questa serie contiene episodi e non può diventare un film';end if;
  update public.titles set tmdb_id=matched.tmdb_id,media_type=matched.media_type,
   season_options=case when t.tmdb_id is distinct from matched.tmdb_id then '[]'::jsonb else t.season_options end,
   seasons_checked_at=case when t.tmdb_id is distinct from matched.tmdb_id then null else t.seasons_checked_at end,
   canonical_title=matched.metadata->>'original_title',
   release_year=(matched.metadata->>'release_year')::integer,
   runtime_minutes=(matched.metadata->>'runtime_minutes')::integer,
   overview=matched.metadata->>'overview',genres=coalesce(matched.metadata->'genres','[]'::jsonb),
   original_language=matched.metadata->>'original_language',
   production_companies=coalesce(matched.metadata->'production_companies','[]'::jsonb),
   production_companies_checked_at=case when matched.metadata ? 'production_companies' then now() else null end,
   poster_url=case when t.dvd_cover_url is null and t.custom_image_url is null and t.poster_url is not null then t.poster_url else matched.metadata->>'poster_url' end,backdrop_url=matched.metadata->>'backdrop_url',
   metadata_status='reviewed',manually_identified=false
  where id=t.id;
 else raise exception 'Identificazione non valida';end if;
end loop;
return result;
end;$function$;
CREATE OR REPLACE FUNCTION public.gaia_series_options(target_title uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if auth.jwt()->>'role' is distinct from 'service_role' then raise exception 'Service only' using errcode='42501';end if;
 with options as (
 select (v->>'number')::integer as number,coalesce(nullif(v->>'name',''),'Stagione '||(v->>'number')) name
 from public.titles t cross join lateral jsonb_array_elements(t.season_options) v where t.id=target_title and jsonb_typeof(v->'number')='number'
 union all
 select distinct season_number,case when season_number=0 then 'Speciali' else 'Stagione '||season_number end from public.titles where series_id=target_title and active and season_number is not null
 union all
 select (v->>'season_number')::integer,case when (v->>'season_number')::integer=0 then 'Speciali' else 'Stagione '||(v->>'season_number') end
 from public.titles t cross join lateral jsonb_array_elements(t.season_collections) v where t.id=target_title and v->>'season_number' ~ '^[0-9]+$'
 ), unique_options as(select number,min(name) name from options where number between 0 and 999 group by number)
 select coalesce(jsonb_agg(jsonb_build_object('number',number,'name',name) order by number),'[]') into result from unique_options;
 return result;
end;$function$;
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
  jsonb_build_object('id',r.id,'sessionId',r.session_id,'titleId',r.title_id,'platformId',r.platform_id,'seasonNumber',r.selected_season,'startedAt',coalesce(r.playback_started_at,r.selected_at),
  'expectedEndAt',r.expected_end_at,'runtimeSeconds',r.runtime_seconds,'status',r.viewing_status,'title',title_data) end,
  'result',case when stop_viewing then jsonb_build_object('status',r.viewing_status,'wrongChoice',r.wrong_choice,'watchedSeconds',r.watched_seconds,'watchedFraction',r.watched_fraction) else null end);
end $function$;
CREATE OR REPLACE FUNCTION public.request_jellyfin_curated_title(provider_id integer, provider_type text, candidate_id uuid DEFAULT NULL::uuid, title_category text DEFAULT 'film'::text, platform_ids uuid[] DEFAULT '{}'::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare t public.titles;c public.cover_candidates;new_id uuid;mail_id uuid:=gen_random_uuid();pids uuid[];j uuid;created boolean:=false;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required';end if;
 if provider_id<=0 or provider_type not in('movie','series') or title_category not in('film','animation','musical') then raise exception 'Identificazione non valida';end if;
 select id into strict j from public.platforms where slug='jellyfin' and active;
 if cardinality(platform_ids)>5 or exists(select 1 from unnest(platform_ids) p where not exists(select 1 from public.platforms where id=p and active and slug in('netflix','disney-plus','prime-video','rai-play'))) then raise exception 'Piattaforme non valide per una richiesta Jellyfin';end if;
 perform pg_advisory_xact_lock(hashtext('gaia-jellyfin-request'),provider_id);
 select * into t from public.titles where tmdb_id=provider_id and media_type=provider_type for update;
 if not found then
  select * into c from public.cover_candidates where id=candidate_id and tmdb_id=provider_id and media_type=provider_type and expires_at>clock_timestamp() and title_id is null;
  if not found then raise exception 'Copertina automatica non disponibile';end if;
  if coalesce(cardinality(platform_ids),0)>0 then
   new_id:=public.add_public_curated_title(candidate_id,title_category,platform_ids);
  else
   new_id:=(public.request_public_curated_title(candidate_id,title_category)->>'titleId')::uuid;
  end if;
  select * into t from public.titles where id=new_id for update;
  created:=true;
 end if;
 if exists(select 1 from public.title_platforms where title_id=t.id and platform_id=j and active) then
  return jsonb_build_object('titleId',t.id,'created',false,'alreadyAvailable',true);
 end if;
 if t.jellyfin_request_status='pending' then return jsonb_build_object('titleId',t.id,'created',false,'alreadyRequested',true);end if;
 update public.titles set jellyfin_requested_at=clock_timestamp(),jellyfin_request_resolved_at=null,jellyfin_request_rejected_at=null where id=t.id;
 insert into gaia_private.availability_mail(id,subject,body,legacy_title) values(mail_id,
 'Gaia: richiesta Jellyfin — '||left(t.name,120),
 'È stato richiesto di aggiungere a Jellyfin: '||t.name||E'\n\nLe disponibilità sulle altre piattaforme restano invariate.\nCatalogo: https://sighteller.github.io/gaia-moviesystem/disponibilita.html?filter=requested',
 left('RICHIESTA JELLYFIN: '||t.name||'. Aggiungere alla libreria locale; le altre piattaforme restano disponibili.',300));
 return jsonb_build_object('titleId',t.id,'created',true,'newTitle',created,'mailId',mail_id);
end $function$;
CREATE OR REPLACE FUNCTION public.request_public_curated_title(candidate_id uuid, title_category text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.cover_candidates; new_id uuid;
begin
  if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception 'Service only' using errcode='42501'; end if;
  if title_category is null or title_category not in ('animation','film','musical') then raise exception 'Invalid category'; end if;
  select * into c from public.cover_candidates where id=candidate_id and expires_at>now();
  if not found then raise exception 'Cover expired'; end if;
  select id into new_id from public.titles where tmdb_id=c.tmdb_id and media_type=c.media_type;
  if found then
   if exists(select 1 from public.titles where id=new_id and request_status='pending') then
    return jsonb_build_object('titleId',new_id,'created',false,'notification','not_configured');
   end if;
   raise exception 'Titolo già nel catalogo';
  end if;
  insert into public.titles(name,canonical_title,category,media_type,release_year,runtime_minutes,
    external_source,external_id,tmdb_id,poster_url,dvd_cover_url,backdrop_url,image_mode,metadata_status,overview,genres,original_language,production_companies,production_companies_checked_at,active,requested_at)
  values(c.metadata->>'name',c.metadata->>'original_title',title_category,c.media_type,
    (c.metadata->>'release_year')::integer,(c.metadata->>'runtime_minutes')::integer,
    'tmdb',c.tmdb_id::text,c.tmdb_id,c.metadata->>'poster_url',c.url,c.metadata->>'backdrop_url',
    'dvd','reviewed',c.metadata->>'overview',coalesce(c.metadata->'genres','[]'),c.metadata->>'original_language',coalesce(c.metadata->'production_companies','[]'::jsonb),case when c.metadata ? 'production_companies' then now() else null end,false,now())
  returning id into new_id;
  update public.cover_candidates set title_id=new_id,expires_at=now()+interval '365 days'
    where id in (select distinct on (url) id from public.cover_candidates where tmdb_id=c.tmdb_id and media_type=c.media_type and title_id is null and expires_at>now() order by url,(id=c.id) desc,created_at desc);
  insert into public.film_request_notifications(title_id) values(new_id);
  return jsonb_build_object('titleId',new_id,'created',true,'notification','not_configured');
end $function$;
CREATE OR REPLACE FUNCTION gaia_private.title_daily_limit(at_time timestamp with time zone)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select case when extract(isodow from at_time at time zone 'Europe/Rome') in (6,7) then 3 else 2 end;
$function$;
revoke all on function gaia_private.title_daily_limit(timestamptz) from public,anon,authenticated;
grant execute on function gaia_private.title_daily_limit(timestamptz) to service_role;
revoke all on function public.gaia_series_options(uuid) from public,anon,authenticated;
grant execute on function public.gaia_series_options(uuid) to service_role;
