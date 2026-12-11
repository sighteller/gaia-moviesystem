-- Two selections per Italian calendar day, separately for Daniel Tiger and Peppa Pig.
-- Catalog IDs and history are preserved; identify the series by their stable TMDb TV IDs.
create or replace function public.gaia_daily_title_blocks(target_device uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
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
  where root.media_type='series' and root.tmdb_id in (40050,12225)
   and coalesce(d.subject,'gaia')=subject_name and s.selected_at>=day_start and s.selected_at<day_end
  group by root.id having count(*)>=2
 ) x;
 return result;
end $$;
revoke all on function public.gaia_daily_title_blocks(uuid) from public,anon,authenticated;
grant execute on function public.gaia_daily_title_blocks(uuid) to service_role;

create or replace function gaia_private.enforce_daily_title_limit()
returns trigger language plpgsql security invoker set search_path='' as $$
declare root_id uuid; root_tmdb integer; subject_name text; stamp timestamptz:=clock_timestamp(); day_start timestamptz; day_end timestamptz; uses integer;
begin
 select root.id,root.tmdb_id into root_id,root_tmdb
 from public.titles t join public.titles root on root.id=coalesce(t.series_id,t.id)
 where t.id=new.title_id and root.media_type='series';
 if root_tmdb is null or root_tmdb not in (40050,12225) then return new;end if;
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
 if uses>=2 then raise exception 'Limite giornaliero raggiunto: questo titolo è già stato scelto due volte oggi.' using errcode='P0001';end if;
 return new;
end $$;
revoke all on function gaia_private.enforce_daily_title_limit() from public,anon,authenticated;
grant execute on function gaia_private.enforce_daily_title_limit() to service_role;
drop trigger if exists gaia_daily_title_limit on public.selections;
create trigger gaia_daily_title_limit before insert on public.selections for each row execute function gaia_private.enforce_daily_title_limit();
