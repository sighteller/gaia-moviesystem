begin;
do $test$
declare a uuid[]:=array['00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000006']::uuid[]; x jsonb; before_at timestamptz;
begin
 for i in 0..2 loop
 x:=gaia_private.choose_home_posters(a[1:i],a);
 if x->>'period'<>'month' or jsonb_array_length(x->'titleIds')<>5 then raise exception 'monthly fallback %',i;end if;
 end loop;
 x:=gaia_private.choose_home_posters(a[1:3],a);
 if x->>'period'<>'week' or jsonb_array_length(x->'titleIds')<>3 then raise exception 'weekly threshold';end if;
 x:=gaia_private.choose_home_posters(a,a);
 if jsonb_array_length(x->'titleIds')<>5 then raise exception 'limit';end if;
 x:=gaia_private.choose_home_posters(null,null);
 if x->'titleIds'<>'[]'::jsonb then raise exception 'empty';end if;
 if has_table_privilege('anon','gaia_private.home_poster_snapshot','select') or has_function_privilege('anon','public.gaia_home_posters()','execute') then raise exception 'public access';end if;
 select generated_at into before_at from gaia_private.home_poster_snapshot;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 x:=public.gaia_home_posters();
 if jsonb_array_length(x->'titleIds')>5 or before_at<>(select generated_at from gaia_private.home_poster_snapshot) then raise exception 'read mutated snapshot';end if;
end;$test$;
set local role service_role;
select public.gaia_home_posters() is not null as service_read_ok;
rollback;