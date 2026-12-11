
alter table public.titles add column if not exists jellyfin_requested_at timestamptz;
alter table public.titles add column if not exists jellyfin_request_resolved_at timestamptz;
alter table public.titles add column if not exists jellyfin_request_rejected_at timestamptz;
alter table public.titles add column if not exists jellyfin_request_status text generated always as
(case when jellyfin_requested_at is null then 'none' when jellyfin_request_rejected_at is not null then 'rejected' when jellyfin_request_resolved_at is not null then 'fulfilled' else 'pending' end) stored;

create or replace function public.request_jellyfin_curated_title(provider_id integer,provider_type text,candidate_id uuid default null,title_category text default 'film',platform_ids uuid[] default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare t public.titles;c public.cover_candidates;new_id uuid;mail_id uuid:=gen_random_uuid();pids uuid[];j uuid;created boolean:=false;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required';end if;
 if provider_id<=0 or provider_type not in('movie','series') or title_category not in('film','animation') then raise exception 'Identificazione non valida';end if;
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
end $$;
revoke all on function public.request_jellyfin_curated_title(integer,text,uuid,text,uuid[]) from public,anon,authenticated;
grant execute on function public.request_jellyfin_curated_title(integer,text,uuid,text,uuid[]) to service_role;

create or replace function public.gaia_fulfill_jellyfin_request()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.active and exists(select 1 from public.platforms where id=new.platform_id and slug='jellyfin') then
  update public.titles set jellyfin_request_resolved_at=clock_timestamp()
   where id=new.title_id and jellyfin_request_status='pending';
 end if;
 return new;
end $$;
revoke all on function public.gaia_fulfill_jellyfin_request() from public,anon,authenticated;
create trigger fulfill_jellyfin_request after insert or update of active on public.title_platforms
for each row execute function public.gaia_fulfill_jellyfin_request();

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

revoke all on function public.gaia_save_catalog(jsonb) from public,anon,authenticated;grant execute on function public.gaia_save_catalog(jsonb) to service_role;