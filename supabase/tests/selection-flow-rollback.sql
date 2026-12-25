begin;
do $test$
declare dev uuid:=gen_random_uuid();epoch uuid:=gen_random_uuid();subject text:='gaia-verification-flow-'||dev;parent_id uuid:=gen_random_uuid();child_id uuid:=gen_random_uuid();other_id uuid:=gen_random_uuid();series2 uuid:=gen_random_uuid();pid uuid;sid uuid;lim integer;blocked jsonb;failed boolean:=false;result jsonb;rev text;model jsonb;
begin
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 if gaia_private.title_daily_limit('2026-12-22 12:00Z')<>2 or gaia_private.title_daily_limit('2026-12-26 12:00Z')<>3 or gaia_private.title_daily_limit('2026-12-27 12:00Z')<>3 or gaia_private.title_daily_limit('2026-12-25 23:30Z')<>3 then raise exception 'Weekday/weekend/Rome boundary';end if;
 insert into gaia_private.recommendation_epochs(id,subject,mode,model) values(epoch,subject,'test','{"choices":[],"exposures":[],"totalShown":0}');
 insert into gaia_private.recommendation_profiles values(subject,epoch);
 insert into gaia_private.recommendation_devices values(dev,subject);
 insert into public.titles(id,name,category,media_type,active) values(parent_id,'Fixture series','musical','series',true),(other_id,'Fixture movie','film','movie',true);
 insert into public.titles(id,name,category,media_type,active,series_id,season_number) values(child_id,'Fixture episode','musical','movie',true,parent_id,2);
 select id into pid from public.platforms where active limit 1;
 lim:=gaia_private.title_daily_limit(clock_timestamp());
 for i in 1..lim loop
  sid:=gen_random_uuid();
  insert into public.sessions(id,device_id,category,content_format,current_title_id,status) values(sid,dev,'musical','series',parent_id,'completed');
  insert into public.selections(session_id,device_id,title_id,platform_id,selection_mode) values(sid,dev,case when i%2=0 then child_id else parent_id end,pid,'unlimited');
 end loop;
 blocked:=public.gaia_daily_title_blocks(dev);
 if not(blocked ? parent_id::text) or blocked ? other_id::text then raise exception 'Root series blocking';end if;
 begin
  sid:=gen_random_uuid();
  insert into public.sessions(id,device_id,category,status) values(sid,dev,'musical','completed');
  insert into public.selections(session_id,device_id,title_id,platform_id,selection_mode) values(sid,dev,parent_id,pid,'unlimited');
 exception when sqlstate 'P0001' then failed:=true;end;
 if not failed then raise exception 'Over-limit selection accepted';end if;
 result:=public.gaia_series_options(parent_id);
 if result->0->>'number'<>'2' then raise exception 'Known season missing';end if;
 sid:=gen_random_uuid();
 insert into public.sessions(id,device_id,category,content_format,current_title_id,status) values(sid,dev,'film','movie',other_id,'completed');
 insert into public.selections(session_id,device_id,title_id,platform_id,selection_mode) values(sid,dev,other_id,pid,'limited');
 select revision into rev from jsonb_to_recordset(public.gaia_catalog_editor()->'titles') as x(id uuid,revision text) where id=other_id;
 perform public.gaia_save_catalog(jsonb_build_array(jsonb_build_object('id',other_id,'revision',rev,'name','Fixture movie','category','musical','active',true,'release_year',null,'dvd_cover_url',null,'quote_override',null,'links','[]'::jsonb)));
 if (select category from public.titles where id=other_id)<>'musical' then raise exception 'Manual musical save';end if;
 insert into public.titles(id,name,category,media_type,active,season_options) values(series2,'Fixture season choice','film','series',true,'[{"number":2,"name":"Stagione 2"}]');
 sid:=gen_random_uuid();
 model:=jsonb_build_object('current',jsonb_build_object('id',sid,'entries','[]'::jsonb),'choices','[]'::jsonb,'exposures','[]'::jsonb,'totalShown',0);
 result:=public.gaia_recommendation_commit(dev,sid,epoch,0,model,jsonb_build_object('category','film','format','series','platformIds',jsonb_build_array(pid)),jsonb_build_object('titleId',series2,'platformId',pid,'mode','unlimited','at',clock_timestamp(),'isNew',true,'seasonNumber',2));
 if (select selected_season from public.selections where session_id=sid)<>2 or (select content_format from public.sessions where id=sid)<>'series' then raise exception 'Season or format not persisted';end if;
 result:=public.gaia_viewing_state(dev,null,false);
 if result->'viewing'->>'seasonNumber'<>'2' then raise exception 'Viewing season missing';end if;
end;$test$;
rollback;
