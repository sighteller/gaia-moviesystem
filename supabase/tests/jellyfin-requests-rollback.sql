begin;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare t public.titles;j uuid;n uuid;r jsonb;r2 jsonb;before_links jsonb;before_title jsonb;rev text;item jsonb;c uuid:=gen_random_uuid();newid uuid;provider integer:=1999999999;
begin
 select id into strict j from public.platforms where slug='jellyfin';
 select id into strict n from public.platforms where slug='netflix';
 select x.* into strict t from public.titles x join public.title_platforms l on l.title_id=x.id where x.active and x.tmdb_id is not null and l.platform_id=n and l.active and not exists(select 1 from public.title_platforms f where f.title_id=x.id and f.platform_id=j and f.active) limit 1;
 select to_jsonb(x) into before_title from public.titles x where id=t.id;
 select jsonb_agg(l order by platform_id) into before_links from public.title_platforms l where title_id=t.id;
 r:=public.request_jellyfin_curated_title(t.tmdb_id,t.media_type);
 if r->>'titleId'<>t.id::text or r->>'created'<>'true' then raise exception 'Existing request failed';end if;
 if (select not active or dvd_cover_url is distinct from before_title->>'dvd_cover_url' from public.titles where id=t.id) then raise exception 'Active title or cover changed';end if;
 if (select jsonb_agg(l order by platform_id) from public.title_platforms l where title_id=t.id) is distinct from before_links then raise exception 'Platforms changed';end if;
 r2:=public.request_jellyfin_curated_title(t.tmdb_id,t.media_type);
 if r2->>'alreadyRequested'<>'true' or r2 ? 'mailId' then raise exception 'Duplicate request/mail';end if;
 if not exists(select 1 from gaia_private.availability_mail where id=(r->>'mailId')::uuid and legacy_title like 'RICHIESTA JELLYFIN:%') then raise exception 'Notification missing';end if;
 select md5(x::text||coalesce(string_agg(l::text,',' order by l.platform_id),'')) into rev from public.titles x left join public.title_platforms l on l.title_id=x.id where x.id=t.id group by x;
 item:=jsonb_build_object('id',t.id,'revision',rev,'name',t.name,'category',t.category,'active',t.active,'release_year',t.release_year,'dvd_cover_url',t.dvd_cover_url,'quote_override',t.quote_override,'links','[]'::jsonb,'jellyfin_request_action','reject');
 perform public.gaia_save_catalog(jsonb_build_array(item));
 if not exists(select 1 from public.titles where id=t.id and active and jellyfin_request_status='rejected') then raise exception 'Rejection affected active title';end if;
 perform public.request_jellyfin_curated_title(t.tmdb_id,t.media_type);
 insert into public.title_platforms(title_id,platform_id,active) values(t.id,j,true) on conflict(title_id,platform_id) do update set active=true;
 if not exists(select 1 from public.titles where id=t.id and jellyfin_request_status='fulfilled') then raise exception 'Fulfillment missing';end if;
 if public.request_jellyfin_curated_title(t.tmdb_id,t.media_type)->>'alreadyAvailable'<>'true' then raise exception 'Available guard missing';end if;
 insert into public.cover_candidates(id,tmdb_id,media_type,provider,url,preview_url,width,height,metadata,expires_at)
 values(c,provider,'movie','tmdb','https://image.tmdb.org/t/p/original/fixture.jpg','https://image.tmdb.org/t/p/w342/fixture.jpg',1000,1500,jsonb_build_object('name','Verifica richiesta Jellyfin','release_year',2026,'runtime_minutes',90),clock_timestamp()+interval '1 hour');
 r:=public.request_jellyfin_curated_title(provider,'movie',c,'film',array[n]);newid:=(r->>'titleId')::uuid;
 if not exists(select 1 from public.titles where id=newid and active and jellyfin_request_status='pending') or not exists(select 1 from public.title_platforms where title_id=newid and platform_id=n and active) then raise exception 'New Netflix title plus Jellyfin request failed';end if;
 if has_function_privilege('anon','public.request_jellyfin_curated_title(integer,text,uuid,text,uuid[])','execute') then raise exception 'Service operation exposed';end if;
end $$;
rollback;