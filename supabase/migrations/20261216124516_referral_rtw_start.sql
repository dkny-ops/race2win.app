-- A stable client request identifier prevents retries from spending two chances.
create table private.referral_rtw_start_requests (
 player_id uuid not null references auth.users(id), request_id uuid not null,
 session_id uuid not null unique references public.game_sessions(id),
 created_at timestamptz not null default clock_timestamp(), primary key(player_id,request_id)
);
alter table private.referral_rtw_start_requests enable row level security;
revoke all on private.referral_rtw_start_requests from public,anon,authenticated,service_role;

create function public.rtw_start_referral_session(p_player_id uuid,p_game_slug text,p_gameplay_version text,p_seed bigint,p_request_id uuid,p_delay_seconds integer,p_target integer)
returns table(id uuid,gameplay_version text,seed bigint,started_at timestamptz,expires_at timestamptz,checkpoint_interval_score integer,activity_lease_expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare v_game uuid; v_now timestamptz; v_hour timestamptz; v_free bigint; v_minute bigint; v_session public.game_sessions%rowtype; v_existing uuid;
begin
 if p_player_id is null or p_request_id is null or p_game_slug is distinct from 'race-to-win' or (p_gameplay_version is null or p_gameplay_version not in ('rtw-v7','rtw-v8','rtw-v9','rtw-v10','rtw-v11','rtw-v12','rtw-v13','rtw-v14','rtw-v15','rtw-v16','rtw-v17','rtw-v18','rtw-v19','rtw-v20')) or p_seed is null or p_delay_seconds is null or p_delay_seconds not between 60 and 100 or p_target is null or p_target not between 0 and 3 then raise exception 'Unsupported gameplay version.' using errcode='22023'; end if;
 select g.id into v_game from public.games g where g.slug=p_game_slug and g.status='active' for key share;
 if not found then raise exception 'Game is unavailable.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('rtw:session-start:'||p_player_id::text,0));
 select r.session_id into v_existing from private.referral_rtw_start_requests r where r.player_id=p_player_id and r.request_id=p_request_id;
 if found then
  return query select s.id,s.gameplay_version,s.seed,s.started_at,s.expires_at,s.checkpoint_interval_score,s.activity_lease_expires_at from public.game_sessions s where s.id=v_existing and s.user_id=p_player_id and s.game_id=v_game;
  return;
 end if;
 v_now:=clock_timestamp(); v_hour:=private.referral_utc_hour(v_now);
 select count(*) into v_minute from public.game_sessions s where s.user_id=p_player_id and s.created_at>=v_now-interval '1 minute';
 if v_minute>=8 then raise exception 'Official session start rate limit exceeded.' using errcode='P0001'; end if;
 select count(*) into v_free from public.game_sessions s where s.user_id=p_player_id and s.game_id=v_game and s.created_at>=v_hour and s.created_at<v_hour+interval '1 hour'
  and not exists(select 1 from private.referral_game_bonus_events e where e.player_id=p_player_id and e.game_slug='race-to-win' and e.session_id=s.id and e.event_type='consumed');
 insert into public.game_sessions(id,user_id,game_id,gameplay_version,seed,started_at,expires_at,checkpoint_interval_score,activity_lease_expires_at)
 values(gen_random_uuid(),p_player_id,v_game,p_gameplay_version,p_seed,v_now+interval '3 seconds',v_now+case when p_gameplay_version in ('rtw-v18','rtw-v19','rtw-v20') then interval '903 seconds' else interval '603 seconds' end,1000,v_now+interval '6 minutes 3 seconds') returning * into v_session;
 if public.rtw_create_human_check(v_session.id,p_player_id,p_delay_seconds,p_target) is distinct from true then raise exception 'Human check unavailable.' using errcode='P0001'; end if;
 if v_free>=5 and private.referral_game_consume(p_player_id,'race-to-win',v_session.id) is distinct from true then raise exception 'Hourly official opportunities exhausted.' using errcode='P0001'; end if;
 insert into private.referral_rtw_start_requests(player_id,request_id,session_id) values(p_player_id,p_request_id,v_session.id);
 return query select v_session.id,v_session.gameplay_version,v_session.seed,v_session.started_at,v_session.expires_at,v_session.checkpoint_interval_score,v_session.activity_lease_expires_at;
end $$;
revoke all on function public.rtw_start_referral_session(uuid,text,text,bigint,uuid,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.rtw_start_referral_session(uuid,text,text,bigint,uuid,integer,integer) to service_role;
