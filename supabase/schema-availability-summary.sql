CREATE OR REPLACE FUNCTION public.gaia_availability_tasks(operation text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare stamp timestamptz:=clock_timestamp();run gaia_private.availability_runs;c gaia_private.availability_checks;r jsonb;item jsonb;p record;l public.title_platforms;title_data public.titles;present boolean;changed_row boolean;count_changes int;count_errors int;mail_data jsonb;items jsonb;summary text;lease_id uuid:=gen_random_uuid();
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required';end if;
 if operation='claim' then
  update gaia_private.availability_checks set status='pending' where status='leased' and leased_until<stamp and attempts<3;
  update gaia_private.availability_checks set status='failed' where status='leased' and leased_until<stamp and attempts>=3;
  select * into run from gaia_private.availability_runs where completed_at is null order by started_at limit 1 for update skip locked;
  if found then
   with picked as(select x.run_id,x.title_id from gaia_private.availability_checks x where x.run_id=run.id and x.status='pending' and x.attempts<3 order by x.title_id limit 20 for update skip locked),
   leased as(update gaia_private.availability_checks x set status='leased',attempts=attempts+1,lease=lease_id,leased_until=stamp+interval '2 minutes' from picked p where x.run_id=p.run_id and x.title_id=p.title_id returning x.*)
   select coalesce(jsonb_agg(jsonb_build_object('titleId',t.id,'tmdbId',t.tmdb_id,'mediaType',t.media_type)),'[]'::jsonb) into items from leased x join public.titles t on t.id=x.title_id;
  end if;
  return jsonb_build_object('runId',run.id,'lease',lease_id,'items',coalesce(items,'[]'::jsonb));
 elsif operation='apply' then
  if jsonb_typeof(payload->'results') is distinct from 'array' or jsonb_array_length(payload->'results')>20 then raise exception 'Invalid check batch';end if;
  for r in select value from jsonb_array_elements(payload->'results') loop
   select * into c from gaia_private.availability_checks where run_id=(payload->>'runId')::uuid and title_id=(r->>'titleId')::uuid and lease=(payload->>'lease')::uuid and status='leased' for update;
   if not found then continue;end if;
   if r->>'state'='error' then
    update gaia_private.availability_checks set status=case when attempts<3 then 'pending' else 'failed' end,last_error=left(r->>'error',200),leased_until=null where run_id=c.run_id and title_id=c.title_id;continue;
   end if;
   if r->>'state'='unknown' then
    update gaia_private.availability_checks set status='skipped',last_error='Disponibilità italiana non determinabile' where run_id=c.run_id and title_id=c.title_id;continue;
   end if;
   if r->>'state'<>'checked' or r->>'sourceUrl' !~ '^https://www.themoviedb.org/' then raise exception 'Invalid provider data';end if;
   changed_row:=false;
   select * into title_data from public.titles where id=c.title_id;
   for p in select * from public.platforms where active and slug in ('netflix','disney-plus','prime-video','rai-play') loop
    present:=coalesce((r->'providers'->>p.slug)::boolean,false);
    select * into l from public.title_platforms where title_id=c.title_id and platform_id=p.id for update;
    if not found then
     if present then
      insert into public.title_platforms(title_id,platform_id,url,active,needs_review,review_reason,tmdb_available,tmdb_checked_at,tmdb_source_url)
       values(c.title_id,p.id,null,false,true,'Rilevato su TMDb Italia: inserire e verificare il link',true,stamp,r->>'sourceUrl');
      changed_row:=true;
     end if;
     continue;
    end if;
    if l.availability_status='removed' then continue;end if;
    if l.manual_override then
     if l.active and not present and l.tmdb_available is distinct from false and not l.needs_review then
      update public.title_platforms set needs_review=true,review_reason='Non risulta incluso su TMDb Italia: verifica la disponibilità' where title_id=c.title_id and platform_id=p.id;changed_row:=true;
     end if;
     if present and l.availability_status in('unavailable','hidden') and not l.needs_review and l.tmdb_available is distinct from true then
      update public.title_platforms set needs_review=true,review_reason='TMDb Italia segnala nuovamente disponibile: verifica prima di riattivare' where title_id=c.title_id and platform_id=p.id;
      changed_row:=true;
     end if;
    elsif l.active and not present then
     if not l.needs_review then changed_row:=true;end if;
     update public.title_platforms set needs_review=true,review_reason='Non risulta incluso su TMDb Italia: verifica la disponibilità' where title_id=c.title_id and platform_id=p.id;
    elsif present and not l.active and not l.needs_review then
     update public.title_platforms set needs_review=true,review_reason='Rilevato su TMDb Italia: verificare il link prima di mostrarlo' where title_id=c.title_id and platform_id=p.id;
     changed_row:=true;
    elsif present and l.active and l.url is not null then
     update public.title_platforms set needs_review=false,review_reason=null,availability_status='available' where title_id=c.title_id and platform_id=p.id;
    end if;
    update public.title_platforms set tmdb_available=present,tmdb_checked_at=stamp,tmdb_source_url=r->>'sourceUrl' where title_id=c.title_id and platform_id=p.id;
   end loop;
   update gaia_private.availability_checks set status='done',changed=changed_row,last_error=null where run_id=c.run_id and title_id=c.title_id;
  end loop;
  return jsonb_build_object('ok',true);
 elsif operation='finish' then
  for run in select * from gaia_private.availability_runs x where x.completed_at is null and not exists(select 1 from gaia_private.availability_checks c where c.run_id=x.id and c.status in('pending','leased')) for update loop
   select count(*) filter(where changed),count(*) filter(where status in('failed','skipped')) into count_changes,count_errors from gaia_private.availability_checks where availability_checks.run_id=run.id;
   select string_agg(t.name||' — '||coalesce(reviews.platforms,'Piattaforma streaming da verificare'),E'\n' order by t.name) into summary
    from (select title_id from gaia_private.availability_checks where availability_checks.run_id=run.id and changed limit 60)c
    join public.titles t on t.id=c.title_id
    left join lateral (select string_agg(p.name||': '||coalesce(l.review_reason,'Da verificare'),'; ' order by p.name) as platforms
     from public.title_platforms l join public.platforms p on p.id=l.platform_id
     where l.title_id=c.title_id and l.needs_review and p.slug in('netflix','disney-plus','prime-video','rai-play'))reviews on true;
   insert into gaia_private.availability_mail(id,subject,body,legacy_title) values(run.id,'Gaia: controllo settimanale disponibilità',
    format(E'Controllo TMDb / JustWatch per Italia completato.\nTitoli con nuove discrepanze: %s\nTitoli non verificabili: %s\n\n%s\n\nLe assenze non sono state considerate rimozioni certe. Nessun link nascosto manualmente è stato riattivato.\n\nCatalogo: https://sighteller.github.io/gaia-moviesystem/disponibilita.html?filter=availability-review',count_changes,count_errors,coalesce(summary,'Nessuna nuova discrepanza.')),
    format('CONTROLLO STREAMING: %s titoli con novità, %s non verificabili. Da verificare: %s. Jellyfin escluso. Apri il filtro Disponibilità da verificare nel catalogo.',count_changes,count_errors,(select coalesce(string_agg(x.name||' ('||x.n||')',', ' order by x.name),'nessuna piattaforma') from (select p.name,count(*) as n from public.title_platforms l join public.platforms p on p.id=l.platform_id where l.needs_review and p.slug in('netflix','disney-plus','prime-video','rai-play') group by p.name)x)))
    on conflict(id) do nothing;
   update gaia_private.availability_runs set completed_at=stamp where id=run.id;
  end loop;
  return jsonb_build_object('ok',true);
 elsif operation='claimMail' then
  update gaia_private.availability_mail set status='pending' where status='sending' and leased_until<stamp and attempts<5;
  with picked as(select id from gaia_private.availability_mail where status in('pending','failed') and attempts<5 and next_at<=stamp and (not(payload ? 'mailId') or id=(payload->>'mailId')::uuid) order by created_at limit 2 for update skip locked),
  leased as(update gaia_private.availability_mail m set status='sending',attempts=attempts+1,lease=lease_id,leased_until=stamp+interval '2 minutes' from picked p where m.id=p.id returning m.*)
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'subject',subject,'body',body,'legacyTitle',legacy_title,'lease',lease)),'[]'::jsonb) into mail_data from leased;
  return mail_data;
 elsif operation='mailResult' then
  update gaia_private.availability_mail set status=case when payload->>'sent'='true' then 'sent' else 'failed' end,
   sent_at=case when payload->>'sent'='true' then stamp else null end,last_error=case when payload->>'sent'='true' then null else left(payload->>'error',200) end,
   next_at=stamp+interval '10 minutes',leased_until=null where id=(payload->>'id')::uuid and lease=(payload->>'lease')::uuid and status='sending';
  return jsonb_build_object('ok',true);
 else raise exception 'Invalid operation';
 end if;
end $function$
