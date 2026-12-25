begin;
do $test$
declare pending_id uuid:=gen_random_uuid();archived_id uuid:=gen_random_uuid();rejected_id uuid:=gen_random_uuid();active_id uuid:=gen_random_uuid();pid uuid;
begin
 select id into pid from public.platforms where slug='jellyfin';
 insert into public.titles(id,name,category,media_type,active,requested_at) values(pending_id,'Fixture pending','film','movie',false,now());
 insert into public.titles(id,name,category,media_type,active) values(archived_id,'Fixture archived','film','movie',false),(active_id,'Fixture active','film','movie',true);
 insert into public.titles(id,name,category,media_type,active,requested_at,request_rejected_at) values(rejected_id,'Fixture rejected','film','movie',false,now(),now());
 insert into public.title_platforms(title_id,platform_id,active) values(pending_id,pid,true),(archived_id,pid,true),(rejected_id,pid,true),(active_id,pid,true);
 if not(select active and request_status='fulfilled' from public.titles where id=pending_id) then raise exception 'Pending request not activated';end if;
 if (select active from public.titles where id=archived_id) or (select active from public.titles where id=rejected_id) then raise exception 'Archived/rejected title reactivated';end if;
 if not(select active from public.titles where id=active_id) then raise exception 'Active title changed';end if;
end;$test$;
rollback;