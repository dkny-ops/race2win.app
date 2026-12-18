\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create role service_role;
create schema private;
create table private.flappy_sessions(version text not null constraint flappy_sessions_version_check check (version='flappy-v1'));
create function public.flappy_start(p_player uuid,p_seed bigint,p_version text,p_preflight uuid) returns text
language plpgsql security definer set search_path='' as $$
begin
 if p_version is distinct from 'flappy-v1' then raise exception 'Invalid rules'; end if;
 return p_version;
end $$;
create function public.flappy_review_run(p_actor uuid,p_session uuid,p_decision text,p_note text) returns void
language plpgsql security definer set search_path='' as $$
declare s record;
begin
 select p_decision as version into s;
 if s.version<>'flappy-v1' then raise exception 'Evidence unavailable'; end if;
end $$;
revoke all on function public.flappy_start(uuid,bigint,text,uuid),public.flappy_review_run(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.flappy_start(uuid,bigint,text,uuid),public.flappy_review_run(uuid,uuid,text,text) to service_role;
\ir ../../supabase/migrations/20261217172916_flappy_fixed_course_v2.sql
insert into private.flappy_sessions values ('flappy-v1'),('flappy-v2');
select public.flappy_start(null,1,'flappy-v1',null),public.flappy_start(null,1,'flappy-v2',null);
select public.flappy_review_run(null,null,'flappy-v1',null),public.flappy_review_run(null,null,'flappy-v2',null);
do $$ begin
 if has_function_privilege('anon','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') or
    has_function_privilege('authenticated','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') or
    not has_function_privilege('service_role','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') then
   raise exception 'Unexpected function privilege';
 end if;
 begin perform public.flappy_start(null,1,'unknown',null); raise exception 'Invalid version accepted';
 exception when raise_exception then if sqlerrm <> 'Invalid rules' then raise; end if; end;
 begin insert into private.flappy_sessions values ('unknown'); raise exception 'Invalid version inserted';
 exception when check_violation then null; end;
end $$;
\ir ../../supabase/migrations/20261218125723_flappy_course_v3.sql
insert into private.flappy_sessions values ('flappy-v3');
select public.flappy_start(null,1,'flappy-v3',null),public.flappy_review_run(null,null,'flappy-v3',null);
do $$ begin if has_function_privilege('anon','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') or has_function_privilege('authenticated','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') or not has_function_privilege('service_role','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') then raise exception 'Unexpected function privilege'; end if; end $$;
\ir ../../supabase/migrations/20261218131035_flappy_course_v4.sql
insert into private.flappy_sessions values ('flappy-v4');
select public.flappy_start(null,1,'flappy-v4',null),public.flappy_review_run(null,null,'flappy-v4',null);
do $$ begin if has_function_privilege('anon','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') or has_function_privilege('authenticated','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') or not has_function_privilege('service_role','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') then raise exception 'Unexpected function privilege'; end if; end $$;
\ir ../../supabase/migrations/20261218132004_flappy_course_v5.sql
insert into private.flappy_sessions values ('flappy-v5');
select public.flappy_start(null,1,'flappy-v5',null),public.flappy_review_run(null,null,'flappy-v5',null);
do $$ begin if has_function_privilege('anon','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') or has_function_privilege('authenticated','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') or not has_function_privilege('service_role','public.flappy_start(uuid,bigint,text,uuid)','EXECUTE') then raise exception 'Unexpected function privilege'; end if; end $$;
rollback;
