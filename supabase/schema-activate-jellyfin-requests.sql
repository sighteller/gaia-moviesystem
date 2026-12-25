create or replace function public.gaia_fulfill_jellyfin_request()
returns trigger language plpgsql security invoker set search_path='' as $function$
begin
 if new.active and exists(select 1 from public.platforms where id=new.platform_id and slug='jellyfin') then
  update public.titles set
   active=case when not active and request_status='pending' and jellyfin_request_status<>'rejected' then true else active end,
   jellyfin_request_resolved_at=case when jellyfin_request_status='pending' then clock_timestamp() else jellyfin_request_resolved_at end,
   updated_at=clock_timestamp()
  where id=new.title_id and (jellyfin_request_status='pending' or (not active and request_status='pending' and jellyfin_request_status<>'rejected'));
 end if;
 return new;
end;$function$;
-- One-off repair: only pending unavailable requests with an actually present Jellyfin item.
update public.titles t set active=true,updated_at=clock_timestamp()
where not t.active and t.request_status='pending' and t.jellyfin_request_status<>'rejected'
 and exists(select 1 from public.title_platforms l join public.platforms p on p.id=l.platform_id where l.title_id=t.id and l.active and p.slug='jellyfin')
 and exists(select 1 from public.jellyfin_items i where i.title_id=t.id and i.present)
returning t.name,t.request_status;