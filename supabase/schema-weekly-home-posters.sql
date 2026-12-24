create table gaia_private.home_poster_snapshot (
 id boolean primary key default true check(id),
 generated_at timestamptz not null,
 source_period text not null check(source_period in ('week','month')),
 title_ids uuid[] not null default '{}',
 check(cardinality(title_ids)<=5)
);
alter table gaia_private.home_poster_snapshot enable row level security;
revoke all on gaia_private.home_poster_snapshot from public,anon,authenticated;
grant select on gaia_private.home_poster_snapshot to service_role;

create function gaia_private.choose_home_posters(weekly_ids uuid[],monthly_ids uuid[])
returns jsonb language sql immutable set search_path='' as $function$
 select jsonb_build_object('period',case when cardinality(coalesce(weekly_ids,'{}'))>=3 then 'week' else 'month' end,
 'titleIds',to_jsonb(case when cardinality(coalesce(weekly_ids,'{}'))>=3 then weekly_ids[1:5] else coalesce(monthly_ids[1:5],'{}'::uuid[]) end));
$function$;
revoke all on function gaia_private.choose_home_posters(uuid[],uuid[]) from public,anon,authenticated;

create function gaia_private.refresh_home_posters()
returns void language plpgsql security invoker set search_path='' as $function$
declare local_day date:=(now() at time zone 'Europe/Rome')::date; weekly_ids uuid[];monthly_ids uuid[];picked jsonb;
begin
 with eligible as materialized (
  select t.id from public.titles t
  where t.active and t.series_id is null and t.media_type='movie'
  and coalesce(nullif(t.dvd_cover_url,''),nullif(t.custom_image_url,''),nullif(t.poster_url,''),'') like 'https://%'
  and exists(select 1 from public.title_platforms l join public.platforms p on p.id=l.platform_id where l.title_id=t.id and l.active and p.active and p.slug in ('jellyfin','netflix','disney-plus','prime-video','rai-play'))
 ), choices as materialized (
  select coalesce(t.series_id,t.id) title_id,(s.selected_at at time zone 'Europe/Rome')::date as day
  from public.selections s join public.sessions sess on sess.id=s.session_id join public.titles t on t.id=s.title_id
  where sess.status='completed' and s.selected_at>=(local_day-29)::timestamp at time zone 'Europe/Rome'
  and s.selected_at<=now()
  and not exists(select 1 from gaia_private.recommendation_devices d where d.device_id=s.device_id and d.subject<>'gaia')
 ), events as (
  select title_id,day from choices
  union all
  select i.title_id,i.day from gaia_private.ranking_imported_days() i
  where i.day between local_day-29 and local_day
  and not exists(select 1 from choices c where c.title_id=i.title_id and c.day=i.day)
 ), counts as (
  select e.title_id,count(*) filter(where e.day>=local_day-6) week_count,count(*) month_count
  from events e join eligible t on t.id=e.title_id group by e.title_id
 )
 select (select array_agg(title_id order by week_count desc,title_id) from counts where week_count>0),
        (select array_agg(title_id order by month_count desc,title_id) from counts where month_count>0)
 into weekly_ids,monthly_ids;
 picked:=gaia_private.choose_home_posters(weekly_ids,monthly_ids);
 insert into gaia_private.home_poster_snapshot(id,generated_at,source_period,title_ids)
 values(true,now(),picked->>'period',array(select jsonb_array_elements_text(picked->'titleIds'))::uuid[])
 on conflict(id) do update set generated_at=excluded.generated_at,source_period=excluded.source_period,title_ids=excluded.title_ids;
end;$function$;
revoke all on function gaia_private.refresh_home_posters() from public,anon,authenticated,service_role;

create function public.gaia_home_posters()
returns jsonb language plpgsql stable security invoker set search_path='' as $function$
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception 'Service only' using errcode='42501';end if;
 return coalesce((select jsonb_build_object('generatedAt',generated_at,'period',source_period,'titleIds',title_ids) from gaia_private.home_poster_snapshot where id),'{"titleIds":[]}'::jsonb);
end;$function$;
revoke all on function public.gaia_home_posters() from public,anon,authenticated;
grant execute on function public.gaia_home_posters() to service_role;
select gaia_private.refresh_home_posters();
select cron.schedule('gaia-weekly-home-posters','0 4 * * 1','select gaia_private.refresh_home_posters();');
