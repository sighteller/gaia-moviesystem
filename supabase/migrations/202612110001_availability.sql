
alter table public.title_platforms add column if not exists availability_status text not null default 'unknown' check (availability_status in ('unknown','available','unavailable','broken','hidden','removed'));
alter table public.title_platforms add column if not exists needs_review boolean not null default false;
alter table public.title_platforms add column if not exists review_reason text;
alter table public.title_platforms add column if not exists manual_override boolean not null default false;
alter table public.title_platforms add column if not exists tmdb_available boolean;
alter table public.title_platforms add column if not exists tmdb_checked_at timestamptz;
alter table public.title_platforms add column if not exists tmdb_source_url text;
alter table public.selections add column if not exists technical_issue boolean not null default false;
alter table public.selections add column if not exists awaiting_platform boolean not null default false;
alter table public.selections add column if not exists playback_started_at timestamptz;

create table if not exists gaia_private.link_reports(
 id uuid primary key default gen_random_uuid(),title_id uuid not null references public.titles(id),
 platform_id uuid not null references public.platforms(id),device_id uuid not null,session_id uuid,
 selection_id uuid references public.selections(id),reason text not null check(reason in ('unavailable','broken')),
 reported_url text not null,created_at timestamptz not null default clock_timestamp(),resolved_at timestamptz
);
create unique index if not exists link_report_open on gaia_private.link_reports(title_id,platform_id) where resolved_at is null;
create table if not exists gaia_private.availability_runs(
 id uuid primary key default gen_random_uuid(),week_key date not null unique,started_at timestamptz not null default clock_timestamp(),completed_at timestamptz
);
create table if not exists gaia_private.availability_checks(
 run_id uuid references gaia_private.availability_runs(id),title_id uuid references public.titles(id),
 status text not null default 'pending',attempts int not null default 0,lease uuid,leased_until timestamptz,changed boolean not null default false,last_error text,
 primary key(run_id,title_id)
);
create table if not exists gaia_private.availability_mail(
 id uuid primary key default gen_random_uuid(),subject text not null,body text not null,legacy_title text not null,
 status text not null default 'pending',attempts int not null default 0,lease uuid,leased_until timestamptz,next_at timestamptz not null default clock_timestamp(),
 sent_at timestamptz,last_error text,created_at timestamptz not null default clock_timestamp()
);
create table if not exists gaia_private.availability_worker_auth(singleton boolean primary key default true check(singleton),token_hash text not null);
alter table gaia_private.link_reports enable row level security;
alter table gaia_private.availability_runs enable row level security;
alter table gaia_private.availability_checks enable row level security;
alter table gaia_private.availability_mail enable row level security;
alter table gaia_private.availability_worker_auth enable row level security;
revoke all on gaia_private.link_reports,gaia_private.availability_runs,gaia_private.availability_checks,gaia_private.availability_mail,gaia_private.availability_worker_auth from public,anon,authenticated;
grant all on gaia_private.link_reports,gaia_private.availability_runs,gaia_private.availability_checks,gaia_private.availability_mail,gaia_private.availability_worker_auth to service_role;

create or replace function public.gaia_report_link(target_device uuid,target_title uuid,target_platform uuid,problem text,expected_url text,request_id uuid,target_selection uuid default null,target_session uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare l public.title_platforms; r gaia_private.link_reports; sel public.selections; title_name text; platform_name text; alternatives jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required';end if;
 if target_device is null or request_id is null or problem not in('unavailable','broken') then raise exception 'Segnalazione non valida';end if;
 if target_selection is not null then
  select * into sel from public.selections where id=target_selection and device_id=target_device and title_id=target_title for update;
  if not found then raise exception 'Visione non valida';end if;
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
 if not found or not s.awaiting_platform then raise exception 'Cambio piattaforma non disponibile';end if;
 if new_platform is null then
  update public.selections set awaiting_platform=false,viewing_status='interrupted',wrong_choice=false,watched_seconds=0,watched_fraction=0,viewing_ended_at=stamp,viewing_dismissed_at=stamp,status_updated_at=stamp where id=s.id;
 else
  if not exists(select 1 from public.title_platforms tp join public.platforms p on p.id=tp.platform_id where tp.title_id=s.title_id and tp.platform_id=new_platform and tp.active and tp.url is not null and p.active and p.slug in('jellyfin','netflix','disney-plus','prime-video','rai-play')) then raise exception 'Piattaforma non disponibile';end if;
  ends:=case when s.runtime_seconds>0 then stamp+s.runtime_seconds*interval '1 second' else null end;
  update public.selections set platform_id=new_platform,awaiting_platform=false,playback_started_at=stamp,
   expected_end_at=ends,completion_threshold_at=case when s.runtime_seconds>0 then stamp+s.runtime_seconds*0.8*interval '1 second' else null end,
   watched_seconds=0,watched_fraction=0,viewing_status='in_progress',wrong_choice=false,viewing_ended_at=null,viewing_dismissed_at=null,status_updated_at=stamp where id=s.id;
  select epoch into epoch_id from gaia_private.recommendation_sessions where session_id=s.session_id;
  if epoch_id is not null then
   perform 1 from gaia_private.recommendation_epochs where id=epoch_id for update;
   update gaia_private.recommendation_choices set expected_end_at=ends where epoch=epoch_id and session_id=s.session_id;
   update gaia_private.recommendation_epochs e set revision=revision+1,model=jsonb_set(e.model,'{choices}',
    coalesce((select jsonb_agg(case when x->>'sessionId'=s.session_id::text then x||jsonb_build_object('expectedEndAt',ends) else x end) from jsonb_array_elements(e.model->'choices') x),'[]'::jsonb)) where id=epoch_id;
  end if;
 end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.gaia_retry_platform(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.gaia_retry_platform(uuid,uuid,uuid) to service_role;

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
  if coalesce(length(trim(c->>'name')),0) not between 1 and 300 or coalesce(c->>'category','') not in ('film','animation') or jsonb_typeof(c->'active') is distinct from 'boolean' then raise exception 'Titolo o categoria non validi'; end if;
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

revoke all on function public.gaia_save_catalog(jsonb) from public,anon,authenticated;
grant execute on function public.gaia_save_catalog(jsonb) to service_role;


create or replace function public.gaia_availability_authorize(provided_token text)
returns boolean language sql security invoker set search_path='' as $$
 select coalesce(auth.jwt()->>'role','')='service_role' and length(provided_token)=64 and exists(
 select 1 from gaia_private.availability_worker_auth where token_hash=encode(sha256(convert_to(provided_token,'UTF8')),'hex'));
$$;
revoke all on function public.gaia_availability_authorize(text) from public,anon,authenticated;
grant execute on function public.gaia_availability_authorize(text) to service_role;

create or replace function public.gaia_availability_tasks(operation text,payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
#variable_conflict use_column
declare stamp timestamptz:=clock_timestamp();run gaia_private.availability_runs;c gaia_private.availability_checks;r jsonb;item jsonb;p record;l public.title_platforms;title_data public.titles;present boolean;changed_row boolean;count_changes int;count_errors int;mail_data jsonb;items jsonb;summary text;lease_id uuid:=gen_random_uuid();
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required';end if;
 if operation='claim' then
  update gaia_private.availability_checks set status='pending' where status='leased' and leased_until<stamp and attempts<3;
  update gaia_private.availability_checks set status='failed' where status='leased' and leased_until<stamp and attempts>=3;
  select * into run from gaia_private.availability_runs where completed_at is null order by started_at limit 1 for update skip locked;
  if found then
   with picked as(select x.run_id,x.title_id from gaia_private.availability_checks x where x.run_id=run.id and x.status='pending' and x.attempts<3 order by x.title_id limit 20 for update skip locked),
   leased as(update gaia_private.availability_checks x set status='leased',attempts=attempts+1,lease=lease_id,leased_until=stamp+interval '2 minutes' from picked p where x.run_id=p.run_id and x.title_id=p.title_id returning x.*)
   select coalesce(jsonb_agg(jsonb_build_object('titleId',t.id,'tmdbId',t.tmdb_id,'mediaType',t.media_type)),'[]'::jsonb) into items from leased x join public.titles t on t.id=x.title_id;
  end if;
  return jsonb_build_object('runId',run.id,'lease',lease_id,'items',coalesce(items,'[]'::jsonb));
 elsif operation='apply' then
  if jsonb_typeof(payload->'results') is distinct from 'array' or jsonb_array_length(payload->'results')>20 then raise exception 'Invalid check batch';end if;
  for r in select value from jsonb_array_elements(payload->'results') loop
   select * into c from gaia_private.availability_checks where run_id=(payload->>'runId')::uuid and title_id=(r->>'titleId')::uuid and lease=(payload->>'lease')::uuid and status='leased' for update;
   if not found then continue;end if;
   if r->>'state'='error' then
    update gaia_private.availability_checks set status=case when attempts<3 then 'pending' else 'failed' end,last_error=left(r->>'error',200),leased_until=null where run_id=c.run_id and title_id=c.title_id;continue;
   end if;
   if r->>'state'='unknown' then
    update gaia_private.availability_checks set status='skipped',last_error='Disponibilità italiana non determinabile' where run_id=c.run_id and title_id=c.title_id;continue;
   end if;
   if r->>'state'<>'checked' or r->>'sourceUrl' !~ '^https://www.themoviedb.org/' then raise exception 'Invalid provider data';end if;
   changed_row:=false;
   select * into title_data from public.titles where id=c.title_id;
   for p in select * from public.platforms where active and slug in ('netflix','disney-plus','prime-video','rai-play') loop
    present:=coalesce((r->'providers'->>p.slug)::boolean,false);
    select * into l from public.title_platforms where title_id=c.title_id and platform_id=p.id for update;
    if not found then
     if present then
      insert into public.title_platforms(title_id,platform_id,url,active,needs_review,review_reason,tmdb_available,tmdb_checked_at,tmdb_source_url)
       values(c.title_id,p.id,null,false,true,'Rilevato su TMDb Italia: inserire e verificare il link',true,stamp,r->>'sourceUrl');
      changed_row:=true;
     end if;
     continue;
    end if;
    if l.availability_status='removed' then continue;end if;
    if l.manual_override then
     if l.active and not present and l.tmdb_available is distinct from false and not l.needs_review then
      update public.title_platforms set needs_review=true,review_reason='Non risulta incluso su TMDb Italia: verifica la disponibilità' where title_id=c.title_id and platform_id=p.id;changed_row:=true;
     end if;
     if present and l.availability_status in('unavailable','hidden') and not l.needs_review and l.tmdb_available is distinct from true then
      update public.title_platforms set needs_review=true,review_reason='TMDb Italia segnala nuovamente disponibile: verifica prima di riattivare' where title_id=c.title_id and platform_id=p.id;
      changed_row:=true;
     end if;
    elsif l.active and not present then
     if not l.needs_review then changed_row:=true;end if;
     update public.title_platforms set needs_review=true,review_reason='Non risulta incluso su TMDb Italia: verifica la disponibilità' where title_id=c.title_id and platform_id=p.id;
    elsif present and not l.active and not l.needs_review then
     update public.title_platforms set needs_review=true,review_reason='Rilevato su TMDb Italia: verificare il link prima di mostrarlo' where title_id=c.title_id and platform_id=p.id;
     changed_row:=true;
    elsif present and l.active and l.url is not null then
     update public.title_platforms set needs_review=false,review_reason=null,availability_status='available' where title_id=c.title_id and platform_id=p.id;
    end if;
    update public.title_platforms set tmdb_available=present,tmdb_checked_at=stamp,tmdb_source_url=r->>'sourceUrl' where title_id=c.title_id and platform_id=p.id;
   end loop;
   update gaia_private.availability_checks set status='done',changed=changed_row,last_error=null where run_id=c.run_id and title_id=c.title_id;
  end loop;
  return jsonb_build_object('ok',true);
 elsif operation='finish' then
  for run in select * from gaia_private.availability_runs x where x.completed_at is null and not exists(select 1 from gaia_private.availability_checks c where c.run_id=x.id and c.status in('pending','leased')) for update loop
   select count(*) filter(where changed),count(*) filter(where status in('failed','skipped')) into count_changes,count_errors from gaia_private.availability_checks where availability_checks.run_id=run.id;
   select string_agg(t.name,E'\n' order by t.name) into summary from(select title_id from gaia_private.availability_checks where availability_checks.run_id=run.id and changed limit 60)c join public.titles t on t.id=c.title_id;
   insert into gaia_private.availability_mail(id,subject,body,legacy_title) values(run.id,'Gaia: controllo settimanale disponibilità',
    format(E'Controllo TMDb / JustWatch per Italia completato.\nTitoli con nuove discrepanze: %s\nTitoli non verificabili: %s\n\n%s\n\nLe assenze non sono state considerate rimozioni certe. Nessun link nascosto manualmente è stato riattivato.\n\nCatalogo: https://sighteller.github.io/gaia-moviesystem/disponibilita.html?filter=availability-review',count_changes,count_errors,coalesce(summary,'Nessuna nuova discrepanza.')),
    format('CONTROLLO SETTIMANALE DISPONIBILITÀ: %s titoli da verificare, %s non verificabili. Apri il catalogo con il filtro Disponibilità da verificare.',count_changes,count_errors))
    on conflict(id) do nothing;
   update gaia_private.availability_runs set completed_at=stamp where id=run.id;
  end loop;
  return jsonb_build_object('ok',true);
 elsif operation='claimMail' then
  update gaia_private.availability_mail set status='pending' where status='sending' and leased_until<stamp and attempts<5;
  with picked as(select id from gaia_private.availability_mail where status in('pending','failed') and attempts<5 and next_at<=stamp and (not(payload ? 'mailId') or id=(payload->>'mailId')::uuid) order by created_at limit 2 for update skip locked),
  leased as(update gaia_private.availability_mail m set status='sending',attempts=attempts+1,lease=lease_id,leased_until=stamp+interval '2 minutes' from picked p where m.id=p.id returning m.*)
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'subject',subject,'body',body,'legacyTitle',legacy_title,'lease',lease)),'[]'::jsonb) into mail_data from leased;
  return mail_data;
 elsif operation='mailResult' then
  update gaia_private.availability_mail set status=case when payload->>'sent'='true' then 'sent' else 'failed' end,
   sent_at=case when payload->>'sent'='true' then stamp else null end,last_error=case when payload->>'sent'='true' then null else left(payload->>'error',200) end,
   next_at=stamp+interval '10 minutes',leased_until=null where id=(payload->>'id')::uuid and lease=(payload->>'lease')::uuid and status='sending';
  return jsonb_build_object('ok',true);
 else raise exception 'Invalid operation';
 end if;
end $$;
revoke all on function public.gaia_availability_tasks(text,jsonb) from public,anon,authenticated;
grant execute on function public.gaia_availability_tasks(text,jsonb) to service_role;


create extension if not exists pg_net with schema extensions;
do $$
declare token text;
begin
 if not exists(select 1 from gaia_private.availability_worker_auth) then
  token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  perform vault.create_secret(token,'gaia_availability_worker_token','Narrow token for the Gaia weekly availability worker');
  insert into gaia_private.availability_worker_auth(token_hash) values(encode(sha256(convert_to(token,'UTF8')),'hex'));
 end if;
end $$;
create or replace function gaia_private.enqueue_availability_run(force_now boolean default false)
returns uuid language plpgsql security invoker set search_path='' as $$
declare stamp timestamp:=clock_timestamp() at time zone 'Europe/Rome';rid uuid;
begin
 if not force_now and (extract(isodow from stamp)<>1 or extract(hour from stamp)<>10) then return null;end if;
 insert into gaia_private.availability_runs(week_key) values(date_trunc('week',stamp)::date) on conflict(week_key) do nothing returning id into rid;
 if rid is not null then
  insert into gaia_private.availability_checks(run_id,title_id)
   select rid,id from public.titles where active and tmdb_id>0 and media_type in('movie','series') and series_id is null;
 end if;
 return rid;
end $$;
revoke all on function gaia_private.enqueue_availability_run(boolean) from public,anon,authenticated,service_role;

create or replace function gaia_private.dispatch_availability_worker()
returns bigint language plpgsql security invoker set search_path='' as $$
declare request_id bigint;
begin
 if exists(select 1 from gaia_private.availability_runs where completed_at is null)
 or exists(select 1 from gaia_private.availability_mail where status in('pending','failed','sending') and attempts<5 and next_at<=clock_timestamp()) then
  select net.http_post(
   url:='https://mahjewznwqvdgtdjtekc.supabase.co/functions/v1/gaia-availability-worker',
   headers:=jsonb_build_object('Content-Type','application/json','x-gaia-worker',(select decrypted_secret from vault.decrypted_secrets where name='gaia_availability_worker_token')),
   body:='{}'::jsonb,timeout_milliseconds:=150000) into request_id;
 end if;
 return request_id;
end $$;
revoke all on function gaia_private.dispatch_availability_worker() from public,anon,authenticated,service_role;
select cron.schedule('gaia-weekly-streaming-availability','0 8,9 * * 1','select gaia_private.enqueue_availability_run();');
select cron.schedule('gaia-availability-worker','* * * * *','select gaia_private.dispatch_availability_worker();');
-- Initial verification now; subsequent runs begin every Monday at 10:00 Europe/Rome.
select gaia_private.enqueue_availability_run(true);
