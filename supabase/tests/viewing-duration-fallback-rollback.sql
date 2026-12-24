begin;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare t uuid;p uuid;d uuid:=gen_random_uuid();ss uuid:=gen_random_uuid();v uuid;r jsonb;
begin
 select id into strict t from public.titles where media_type='series' and name='I Simpson' limit 1;
 select id into strict p from public.platforms where slug='jellyfin';
 insert into public.sessions(id,device_id,category,enabled_platform_ids,current_title_id,status) values(ss,d,'animation',array[p],t,'completed');
 insert into public.selections(session_id,device_id,title_id,platform_id,selection_mode) values(ss,d,t,p,'unlimited') returning id into v;
 if (select runtime_seconds<>3600 or expected_end_at is null from public.selections where id=v) then raise exception 'Missing series fallback';end if;
 -- Simulate a legacy duration-less viewing already open for over an hour.
 update public.selections set runtime_seconds=null,expected_end_at=null,completion_threshold_at=null,selected_at=clock_timestamp()-interval '61 minutes' where id=v;
 r:=public.gaia_viewing_state(d);
 if r->'viewing'<>'null'::jsonb then raise exception 'Expired legacy viewing retained';end if;
 if not exists(select 1 from public.selections where id=v and viewing_dismissed_at is not null and runtime_seconds=3600 and not wrong_choice) then raise exception 'Expired viewing not persisted';end if;
 r:=public.gaia_viewing_state(d);
 if r->'viewing'<>'null'::jsonb then raise exception 'Viewing reopened';end if;
 select id into strict t from public.titles where media_type='movie' and runtime_minutes>60 and active limit 1;
 ss:=gen_random_uuid();
 insert into public.sessions(id,device_id,category,enabled_platform_ids,current_title_id,status) values(ss,d,'film',array[p],t,'completed');
 insert into public.selections(session_id,device_id,title_id,platform_id,selection_mode) values(ss,d,t,p,'unlimited') returning id into v;
 if (select s.runtime_seconds<>x.runtime_minutes*60 from public.selections s join public.titles x on x.id=s.title_id where s.id=v) then raise exception 'Known movie duration changed';end if;
end $$;
rollback;