begin;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare t public.titles; p uuid; old_url text; rev text; item jsonb; action text;
begin
 select x.* into strict t from public.titles x join public.title_platforms l on l.title_id=x.id where x.active and x.request_status not in('pending','rejected') and l.url is not null and l.active limit 1;
 select platform_id,url into p,old_url from public.title_platforms where title_id=t.id and active and url is not null limit 1;
 foreach action in array array['hide','restore','remove'] loop
  select md5(x::text||coalesce(string_agg(l::text,',' order by l.platform_id),'')) into rev from public.titles x left join public.title_platforms l on l.title_id=x.id where x.id=t.id group by x;
  item:=jsonb_build_object('id',t.id,'revision',rev,'name',t.name,'category',t.category,'active',t.active,'release_year',t.release_year,'dvd_cover_url',t.dvd_cover_url,'quote_override',t.quote_override,'links',jsonb_build_array(jsonb_build_object('platform_id',p,'url',case when action='remove' then null else old_url end,'active',action='restore','link_action',action)));
  perform public.gaia_save_catalog(jsonb_build_array(item));
  if action='hide' and not exists(select 1 from public.title_platforms where title_id=t.id and platform_id=p and not active and url=old_url and not needs_review) then raise exception 'Hide failed';end if;
  if action='restore' and not exists(select 1 from public.title_platforms where title_id=t.id and platform_id=p and active and url=old_url and not needs_review) then raise exception 'Restore failed';end if;
  if action='remove' and not exists(select 1 from public.title_platforms where title_id=t.id and platform_id=p and not active and url is null) then raise exception 'Remove failed';end if;
 end loop;
end $$;
rollback;