begin;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare subject_a text:='gaia-verification-daily-'||gen_random_uuid();subject_b text:=subject_a||'-other';epoch_id uuid;
 d1 uuid:=gen_random_uuid();d2 uuid:=gen_random_uuid();d3 uuid:=gen_random_uuid();s uuid;t uuid;daniel uuid;p uuid;sid uuid;blocked jsonb;third_blocked boolean:=false;
begin
 select active_epoch into strict epoch_id from gaia_private.recommendation_profiles where subject='gaia-verification-20261007';
 insert into gaia_private.recommendation_profiles(subject,active_epoch) values(subject_a,epoch_id),(subject_b,epoch_id);
 insert into gaia_private.recommendation_devices(device_id,subject) values(d1,subject_a),(d2,subject_a),(d3,subject_b);
 select id into strict t from public.titles where tmdb_id=12225 and media_type='series' and series_id is null;
 select id into strict daniel from public.titles where tmdb_id=40050 and media_type='series' and series_id is null;
 select platform_id into p from public.title_platforms where title_id=t and active limit 1;
 for i in 1..2 loop
  s:=gen_random_uuid();
  insert into public.sessions(id,device_id,category,enabled_platform_ids,status) values(s,case when i=1 then d1 else d2 end,'animation',array[p],'completed');
  insert into public.selections(session_id,device_id,title_id,platform_id,selection_mode) values(s,case when i=1 then d1 else d2 end,t,p,'unlimited');
  blocked:=public.gaia_daily_title_blocks(d1);
  if (blocked @> jsonb_build_array(t))<>(i=2) then raise exception 'Daily count failed %',i;end if;
 end loop;
 if not (public.gaia_daily_title_blocks(d2) @> jsonb_build_array(t)) then raise exception 'Cross-device limit failed';end if;
 if public.gaia_daily_title_blocks(d3) @> jsonb_build_array(t) then raise exception 'Verification subject leaked';end if;
 if public.gaia_daily_title_blocks(d1) @> jsonb_build_array(daniel) then raise exception 'Series limits combined';end if;
 s:=gen_random_uuid();
 insert into public.sessions(id,device_id,category,enabled_platform_ids,status) values(s,d1,'animation',array[p],'completed');
 begin
  insert into public.selections(session_id,device_id,title_id,platform_id,selection_mode) values(s,d1,t,p,'unlimited');
 exception when sqlstate 'P0001' then third_blocked:=position('Limite giornaliero' in sqlerrm)>0;
 end;
 if not third_blocked then raise exception 'Third selection accepted';end if;
 -- Only verification rows inside this rollback: prove yesterday does not consume today's slots.
 update public.selections set selected_at=((clock_timestamp() at time zone 'Europe/Rome')::date-1+time '12:00') at time zone 'Europe/Rome' where device_id in(d1,d2);
 if public.gaia_daily_title_blocks(d1) @> jsonb_build_array(t) then raise exception 'Yesterday not reset';end if;
 insert into public.selections(session_id,device_id,title_id,platform_id,selection_mode) values(s,d1,t,p,'unlimited');
 if has_function_privilege('anon','public.gaia_daily_title_blocks(uuid)','execute') then raise exception 'Anon may inspect private counts';end if;
end $$;
rollback;