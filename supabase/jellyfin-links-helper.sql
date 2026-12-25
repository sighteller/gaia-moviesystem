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
