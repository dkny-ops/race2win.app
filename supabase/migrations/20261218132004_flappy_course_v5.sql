alter table private.flappy_sessions drop constraint flappy_sessions_version_check;
alter table private.flappy_sessions add constraint flappy_sessions_version_check check (version in ('flappy-v1','flappy-v2','flappy-v3','flappy-v4','flappy-v5'));
do $migration$
declare definition text; updated text;
begin
  select pg_get_functiondef('public.flappy_start(uuid,bigint,text,uuid)'::regprocedure) into definition;
  updated := replace(definition, $$p_version not in ('flappy-v1','flappy-v2','flappy-v3','flappy-v4')$$, $$p_version not in ('flappy-v1','flappy-v2','flappy-v3','flappy-v4','flappy-v5')$$);
  if updated = definition then raise exception 'Unexpected flappy_start definition'; end if;
  execute updated;
  select pg_get_functiondef('public.flappy_review_run(uuid,uuid,text,text)'::regprocedure) into definition;
  updated := replace(definition, $$s.version not in ('flappy-v1','flappy-v2','flappy-v3','flappy-v4')$$, $$s.version not in ('flappy-v1','flappy-v2','flappy-v3','flappy-v4','flappy-v5')$$);
  if updated = definition then raise exception 'Unexpected flappy_review_run definition'; end if;
  execute updated;
end $migration$;
