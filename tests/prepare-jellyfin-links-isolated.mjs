// Generates a PostgreSQL test using ONLY pg_temp objects and fabricated data.
// It does not connect to any database. Run the generated SQL through a permitted tool.
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const source=fs.readFileSync(path.join(root,'supabase/schema-jellyfin-links.sql'),'utf8');
const start=source.indexOf('CREATE OR REPLACE FUNCTION public.jellyfin_finish_sync');
if(start<0)throw new Error('Expected finish function not found');
const end=source.indexOf('end $function$',start);
if(end<0)throw new Error('Function boundary not found');
const finish=source.slice(start,end+'end $function$'.length)+';';
const helper=fs.readFileSync(path.join(root,'supabase/jellyfin-links-helper.sql'),'utf8')
 .replace(/^(revoke|grant)\b[^\n]*\n?/gmi,'');
const temp=s=>s.replace(/\bpublic\./g,'pg_temp.');
const tables=`
create temporary table pg_temp.titles (
 id uuid primary key default gen_random_uuid(),name text not null,canonical_title text,
 category text not null,media_type text not null,release_year integer,runtime_minutes integer,
 external_source text,external_id text,tmdb_id integer,poster_url text,overview text,
 genres jsonb not null default '[]',metadata_status text,dvd_cover_url text,
 active boolean not null default true,updated_at timestamptz not null default now(),
 unique(tmdb_id,media_type)
);
create temporary table pg_temp.platforms(id uuid primary key,slug text not null unique);
create temporary table pg_temp.title_platforms (
 title_id uuid not null,platform_id uuid not null,active boolean not null default true,
 url text,last_verified_at timestamptz,primary key(title_id,platform_id)
);
create temporary table pg_temp.jellyfin_sync_state (
 id boolean primary key,server_id text,web_base_url text not null,
 run_id uuid,expected_count integer,request_cutoff timestamptz,
 last_success_at timestamptz,last_seen_at timestamptz,last_error text,
 fulfilled_at timestamptz,summary jsonb,
 check(web_base_url ~ '^https?://[^/?#[:space:]@]+(/[^?#[:space:]]*)?$')
);
create temporary table pg_temp.jellyfin_items (
 item_id text primary key,title_id uuid,data jsonb not null,
 present boolean not null default true,last_seen_at timestamptz not null default now()
);
create temporary table pg_temp.jellyfin_sync_stage (
 run_id uuid not null,item_id text not null,data jsonb not null,primary key(run_id,item_id)
);
`;
const cases=`
do $$
declare
 movie uuid:='00000000-0000-0000-0000-000000000001';
 series uuid:='00000000-0000-0000-0000-000000000002';
 edition uuid:='00000000-0000-0000-0000-000000000003';
 jelly uuid:='00000000-0000-0000-0000-000000000011';
 netflix uuid:='00000000-0000-0000-0000-000000000012';
 r uuid:='00000000-0000-0000-0000-000000000021';
 server text:=repeat('b',32);
 old_movie text:=repeat('1',32); old_episode text:=repeat('2',32);
 version_a text:=repeat('3',32); version_b text:=repeat('4',32);
 new_movie text:=repeat('a',32); new_episode text:=repeat('c',32);
 base text:='http://gaia-pc:8096/jellyfin/';
 expected text; outcome jsonb; blocked boolean;
begin
 insert into pg_temp.platforms values(jelly,'jellyfin'),(netflix,'netflix');
 insert into pg_temp.titles(id,name,category,media_type,active,dvd_cover_url,runtime_minutes)
 values(movie,'Film fittizio archiviato','film','movie',false,'https://example.invalid/chosen-cover.jpg',90),
       (series,'Serie fittizia raggruppata','film','series',true,'https://example.invalid/series-cover.jpg',44),
       (edition,'Film fittizio con due versioni','film','movie',true,null,100);
 insert into pg_temp.jellyfin_sync_state(id,server_id,web_base_url,run_id,expected_count,request_cutoff)
 values(true,server,base,r,4,now());
 insert into pg_temp.jellyfin_items(item_id,title_id,data)
 select i,t,jsonb_build_object('id',i,'name',n,'media_type','movie','category','film',
  'year',null,'tmdb_id',null,'runtime',runtime,'genres','[]'::jsonb,'overview','Trama di prova')
 from (values(old_movie,movie,'Film fittizio archiviato',90),
  (old_episode,series,'1x01 Episodio fittizio',40),
  (version_a,edition,'Film fittizio con due versioni',100),
  (version_b,edition,'Film fittizio con due versioni',100)) as samples(i,t,n,runtime);
 insert into pg_temp.title_platforms(title_id,platform_id,url)
 values(movie,jelly,'http://localhost:8096/web/index.html#/details?id='||old_movie||'&serverId='||server),
 (series,jelly,'http://localhost:8096/web/index.html#/details?id='||old_episode||'&serverId='||server),
 (edition,jelly,'http://localhost:8096/web/index.html#/details?id='||version_b||'&serverId='||server),
 (movie,netflix,'https://example.invalid/keep-other-platform');
 insert into pg_temp.jellyfin_sync_stage(run_id,item_id,data)
 select r,case item_id when old_movie then new_movie when old_episode then new_episode else item_id end,
  jsonb_set(data,'{id}',to_jsonb(case item_id when old_movie then new_movie when old_episode then new_episode else item_id end))
 from pg_temp.jellyfin_items;
 outcome:=pg_temp.jellyfin_finish_sync(r);
 if outcome->>'added'<>'0' then raise exception 'Moved files duplicated titles'; end if;
 if (select title_id from pg_temp.jellyfin_items where item_id=new_movie)<>movie then raise exception 'Film mapping lost'; end if;
 if (select title_id from pg_temp.jellyfin_items where item_id=new_episode)<>series then raise exception 'Series grouping lost'; end if;
 if (select active from pg_temp.titles where id=movie) then raise exception 'Archived title reactivated'; end if;
 if (select dvd_cover_url from pg_temp.titles where id=movie)<>'https://example.invalid/chosen-cover.jpg' then raise exception 'Selected cover overwritten'; end if;
 if (select runtime_minutes from pg_temp.titles where id=series)<>44 then raise exception 'Episode runtime overwrote series'; end if;
 expected:=base||'web/index.html#/details?id='||new_movie||'&serverId='||server;
 if (select url from pg_temp.title_platforms where title_id=movie and platform_id=jelly) is distinct from expected then raise exception 'Moved film URL not refreshed'; end if;
 if (select url from pg_temp.title_platforms where title_id=series and platform_id=jelly) is not null then raise exception 'Grouped series links to a movie episode'; end if;
 expected:=base||'web/index.html#/details?id='||version_b||'&serverId='||server;
 if (select url from pg_temp.title_platforms where title_id=edition and platform_id=jelly) is distinct from expected then raise exception 'Valid version not preserved'; end if;
 if (select url from pg_temp.title_platforms where title_id=movie and platform_id=netflix)<>'https://example.invalid/keep-other-platform' then raise exception 'Other platform changed'; end if;
 if pg_temp.jellyfin_refresh_links()<>0 then raise exception 'Non-deterministic links'; end if;
 -- A second complete snapshot must not reintroduce archived or duplicate titles.
 update pg_temp.jellyfin_sync_state set run_id=r,request_cutoff=now() where id;
 insert into pg_temp.jellyfin_sync_stage(run_id,item_id,data)
 select r,item_id,data from pg_temp.jellyfin_items where present;
 outcome:=pg_temp.jellyfin_finish_sync(r);
 if outcome->>'added'<>'0' or pg_temp.jellyfin_refresh_links()<>0 then raise exception 'Repeat sync not stable'; end if;
 -- Incomplete snapshots must fail before touching URLs.
 update pg_temp.jellyfin_sync_state set run_id=r where id;
 insert into pg_temp.jellyfin_sync_stage(run_id,item_id,data)
 select r,item_id,data from pg_temp.jellyfin_items where item_id=new_movie;
 blocked:=false;
 begin perform pg_temp.jellyfin_finish_sync(r); exception when others then
  if sqlerrm='Incomplete snapshot' then blocked:=true; else raise; end if;
 end;
 if not blocked then raise exception 'Incomplete snapshot accepted'; end if;
 -- A drastic catalog reduction must also fail without removing links.
 update pg_temp.jellyfin_sync_state set expected_count=1 where id;
 blocked:=false;
 begin perform pg_temp.jellyfin_finish_sync(r); exception when others then
  if sqlerrm='Catalog reduced by more than 30 percent: check libraries' then blocked:=true; else raise; end if;
 end;
 if not blocked then raise exception 'Large reduction accepted'; end if;
 if (select count(*) from pg_temp.titles)<>3 then raise exception 'Unexpected title created'; end if;
end $$;
select 'PASS: fabricated data only; moved IDs; grouped series; archived title; chosen covers; server prefix; valid alternate version; other platforms; deterministic/repeated sync; incomplete/reduced snapshots' as verification;
`;
const sql='-- ONLY fabricated data in session-local temporary objects. No production table is referenced.\nbegin;\n'+tables+temp(helper)+'\n'+temp(finish)+'\n'+cases+'\nrollback;\n';
if(/\bpublic\./i.test(sql))throw new Error('Production schema reference found: refusing to generate');
const output=process.argv[2];
if(!output)throw new Error('Pass a local output SQL path');
fs.writeFileSync(output,sql);
console.log('Prepared isolated SQL: only pg_temp objects, synthetic records, final ROLLBACK.');
