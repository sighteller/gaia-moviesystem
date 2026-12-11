begin;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare t uuid;p uuid;campaign_id uuid;claim jsonb;mails jsonb;mail jsonb;source text;
begin
 select id into strict t from public.titles where active and media_type='movie' and series_id is null and tmdb_id>0 limit 1;
 select id into strict p from public.platforms where slug='netflix';
 source:='https://www.themoviedb.org/movie/123/watch?locale=IT';
 insert into public.title_platforms(title_id,platform_id,url,active,manual_override,needs_review,availability_status)
 values(t,p,'https://www.netflix.com/title/99999999',true,false,false,'unknown')
 on conflict(title_id,platform_id) do update set active=true,manual_override=false,needs_review=false,availability_status='unknown',tmdb_available=null;
 insert into gaia_private.availability_runs(week_key,started_at) values('1900-01-01','1900-01-01'::timestamptz) returning id into campaign_id;
 insert into gaia_private.availability_checks(run_id,title_id) values(campaign_id,t);
 claim:=public.gaia_availability_tasks('claim');
 if jsonb_array_length(claim->'items')<>1 then raise exception 'Worker claim failed';end if;
 perform public.gaia_availability_tasks('apply',jsonb_build_object('runId',campaign_id,'lease',claim->>'lease','results',jsonb_build_array(jsonb_build_object('titleId',t,'state','checked','sourceUrl',source,'providers',jsonb_build_object('netflix',false)))));
 if (select not active or not needs_review or tmdb_available from public.title_platforms where title_id=t and platform_id=p) then raise exception 'TMDb absence hid active link or failed review';end if;
 update public.title_platforms set active=false,manual_override=true,availability_status='unavailable',needs_review=false,tmdb_available=false where title_id=t and platform_id=p;
 update gaia_private.availability_checks set status='pending',attempts=0 where availability_checks.run_id=campaign_id and title_id=t;
 claim:=public.gaia_availability_tasks('claim');
 perform public.gaia_availability_tasks('apply',jsonb_build_object('runId',campaign_id,'lease',claim->>'lease','results',jsonb_build_array(jsonb_build_object('titleId',t,'state','checked','sourceUrl',source,'providers',jsonb_build_object('netflix',true)))));
 if (select active or not needs_review or tmdb_available is distinct from true from public.title_platforms where title_id=t and platform_id=p) then raise exception 'Manual hidden link reactivated or not flagged';end if;
 perform public.gaia_availability_tasks('finish');
 perform public.gaia_availability_tasks('finish');
 if (select count(*) from gaia_private.availability_mail where id=campaign_id)<>1 then raise exception 'Weekly mail duplicated';end if;
 mails:=public.gaia_availability_tasks('claimMail',jsonb_build_object('mailId',campaign_id));
 if jsonb_array_length(mails)<>1 then raise exception 'Mail not claimed';end if;
 mail:=mails->0;
 perform public.gaia_availability_tasks('mailResult',jsonb_build_object('id',campaign_id,'lease',mail->>'lease','sent',true));
 if (select status from gaia_private.availability_mail where id=campaign_id)<>'sent' then raise exception 'Mail result not recorded';end if;
end $$;
rollback;