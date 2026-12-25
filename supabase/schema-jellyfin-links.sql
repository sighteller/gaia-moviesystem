-- Apply once after schema-jellyfin-sync.sql. No Windows update required.
begin;
alter table public.jellyfin_sync_state add column if not exists web_base_url text not null default 'http://localhost:8096';
alter table public.jellyfin_sync_state add constraint jellyfin_web_base_url_valid check (web_base_url ~ '^https?://[^/?#[:space:]@]+(/[^?#[:space:]]*)?$');
-- Server-only link generation. The Windows connector already supplies item/server IDs.
create or replace function public.jellyfin_refresh_links() returns integer
language plpgsql security invoker set search_path='' as $$
declare s public.jellyfin_sync_state; pid uuid; changed integer;
begin
 select * into strict s from public.jellyfin_sync_state where id for update;
 if s.server_id is null or s.server_id !~ '^[A-Za-z0-9-]{16,64}$' then
  raise exception 'Missing or invalid Jellyfin server ID';
 end if;
 select id into strict pid from public.platforms where slug='jellyfin';
 with compatible as (
  select i.title_id,i.item_id,
   row_number() over(partition by i.title_id order by
    case when p.url ~ ('[?&]id='||i.item_id||'([&#]|$)') then 0 else 1 end,
    i.item_id) as preference
  from public.jellyfin_items i
  join public.titles t on t.id=i.title_id
  join public.title_platforms p on p.title_id=t.id and p.platform_id=pid
  where i.present and i.data->>'media_type'=t.media_type and i.item_id ~ '^[0-9a-f]{32}$'
 ), desired as (
  select p.title_id,
   case when c.item_id is not null then
    rtrim(s.web_base_url,'/')||'/web/index.html#/details?id='||c.item_id||'&serverId='||s.server_id
   -- A manually grouped series must never open one of its episode files as a movie.
   when exists(select 1 from public.jellyfin_items i where i.title_id=p.title_id
    and i.item_id ~ '^[0-9a-f]{32}$'
    and p.url ~ ('[?&]id='||i.item_id||'([&#]|$)')) then null
   else p.url end as url
  from public.title_platforms p
  left join compatible c on c.title_id=p.title_id and c.preference=1
  where p.platform_id=pid
   and exists(select 1 from public.jellyfin_items i where i.title_id=p.title_id)
 )
 update public.title_platforms p set url=d.url
 from desired d where p.title_id=d.title_id and p.platform_id=pid and p.url is distinct from d.url;
 get diagnostics changed=row_count;
 return changed;
end $$;
revoke all on function public.jellyfin_refresh_links() from public,anon,authenticated;
grant execute on function public.jellyfin_refresh_links() to service_role;

CREATE OR REPLACE FUNCTION public.jellyfin_finish_sync(run uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.jellyfin_sync_state; row record; d jsonb; tid uuid; old public.jellyfin_items;
 pid uuid; ids uuid[]; added integer:=0; linked integer:=0; review integer:=0; removed integer:=0; result jsonb;
begin
 select * into s from public.jellyfin_sync_state where id for update;
 if s.run_id is distinct from run then raise exception 'Expired run'; end if;
 if (select count(*) from public.jellyfin_sync_stage where run_id=run)<>s.expected_count then raise exception 'Incomplete snapshot'; end if;
 -- A major reduction requires an operator check; never silently remove most availability.
 if s.expected_count < (select count(*)*0.7 from public.jellyfin_items where present) then raise exception 'Catalog reduced by more than 30 percent: check libraries'; end if;
 select id into strict pid from public.platforms where slug='jellyfin';
 for row in select * from public.jellyfin_sync_stage where run_id=run loop
  d:=row.data; tid:=null; ids:=null;
  select * into old from public.jellyfin_items where item_id=row.item_id;
  tid:=old.title_id;
  if tid is null and d->>'tmdb_id' is not null then
   select array_agg(id) into ids from public.titles where tmdb_id=(d->>'tmdb_id')::integer and media_type=d->>'media_type';
  end if;
  -- A disk move changes the Jellyfin ID. Reuse an unambiguous historical mapping,
  -- including grouped series and archived titles, before considering a new title.
  if tid is null and coalesce(cardinality(ids),0)=0 then
   select array_agg(distinct i.title_id) into ids from public.jellyfin_items i
    where i.title_id is not null and lower(trim(i.data->>'name'))=lower(trim(d->>'name'))
     and i.data->>'media_type'=d->>'media_type'
     and i.data->>'year' is not distinct from d->>'year'
     and (i.data->>'tmdb_id' is null or d->>'tmdb_id' is null or i.data->>'tmdb_id'=d->>'tmdb_id');
  end if;
  if tid is null and coalesce(cardinality(ids),0)=0 then
   select array_agg(id) into ids from public.titles where media_type=d->>'media_type'
    and release_year=(d->>'year')::integer and lower(trim(name))=lower(trim(d->>'name'))
    and (tmdb_id is null or d->>'tmdb_id' is null or tmdb_id=(d->>'tmdb_id')::integer);
  end if;
  if tid is null and cardinality(ids)>1 then
   review:=review+1;
  else
   if tid is null and cardinality(ids)=1 then tid:=ids[1]; end if;
   if tid is null then
    insert into public.titles(name,canonical_title,category,media_type,release_year,runtime_minutes,external_source,external_id,
      tmdb_id,poster_url,overview,genres,metadata_status)
    values(d->>'name',d->>'original_title',d->>'category',d->>'media_type',(d->>'year')::integer,
      (d->>'runtime')::integer,'jellyfin',row.item_id,(d->>'tmdb_id')::integer,d->>'cover_url',
      d->>'overview',coalesce(d->'genres','[]'::jsonb),'needs_review') returning id into tid;
    added:=added+1;
   else
    -- Fill missing metadata; respect manual edits and selected artwork.
    update public.titles set overview=coalesce(nullif(overview,''),d->>'overview'),
     runtime_minutes=case when media_type=d->>'media_type' then coalesce(runtime_minutes,(d->>'runtime')::integer) else runtime_minutes end,
     poster_url=coalesce(poster_url,d->>'cover_url'),updated_at=now() where id=tid;
    linked:=linked+1;
   end if;
   insert into public.title_platforms(title_id,platform_id,active,last_verified_at)
    values(tid,pid,true,now()) on conflict(title_id,platform_id) do update set active=true,last_verified_at=now();
  end if;
  insert into public.jellyfin_items(item_id,title_id,data,present,last_seen_at) values(row.item_id,tid,d,true,now())
   on conflict(item_id) do update set title_id=excluded.title_id,data=excluded.data,present=true,last_seen_at=now();
 end loop;
 update public.jellyfin_items i set present=false where present and not exists(select 1 from public.jellyfin_sync_stage st where st.run_id=run and st.item_id=i.item_id);
 update public.title_platforms p set active=false,last_verified_at=now() where p.platform_id=pid and p.active
  and exists(select 1 from public.jellyfin_items i where i.title_id=p.title_id and not i.present)
  and not exists(select 1 from public.jellyfin_items i where i.title_id=p.title_id and i.present);
 get diagnostics removed=row_count;
 perform public.jellyfin_refresh_links();
 result:=jsonb_build_object('total',s.expected_count,'added',added,'linked',linked,'review',review,'removed',removed);
 update public.jellyfin_sync_state set run_id=null,last_success_at=now(),last_seen_at=now(),last_error=null,
  fulfilled_at=s.request_cutoff,summary=result where id;
 delete from public.jellyfin_sync_stage where run_id=run;
 return result;
end $function$;

commit;

