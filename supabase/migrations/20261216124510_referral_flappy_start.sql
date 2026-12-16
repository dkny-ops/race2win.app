-- Preserve Flappy's preflight and per-minute technical quota. The five free
-- starts use UTC and bonuses are consumed in the same transaction as START.
create or replace function public.flappy_start(p_player uuid,p_seed bigint,p_version text,p_preflight uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 s private.flappy_sessions%rowtype; v_game uuid; v_now timestamptz; v_hour timestamptz;
 p private.flappy_preflight_checks%rowtype; v_free_used bigint;
begin
 if not exists(select 1 from private.flappy_control where enabled) then raise exception 'Disabled'; end if;
 if p_player is null or p_version is distinct from 'flappy-v1' or p_seed is null or p_seed<0 or p_seed>4294967295 or p_preflight is null then raise exception 'Invalid rules'; end if;
 perform pg_advisory_xact_lock(hashtextextended('flappy:player:'||p_player::text,0));
 v_now:=clock_timestamp(); v_hour:=private.referral_utc_hour(v_now);
 select * into p from private.flappy_preflight_checks where nonce=p_preflight and player_id=p_player for update;
 if not found then raise exception 'Preflight required'; end if;
 if p.consumed_at is not null then
   select * into s from private.flappy_sessions where id=p.session_id and player_id=p_player;
   if found then return jsonb_build_object('sessionId',s.id,'seed',s.seed,'version',s.version,'startsAt',s.starts_at,'expiresAt',s.expires_at); end if;
   raise exception 'Preflight required';
 end if;
 if p.expires_at<v_now then raise exception 'Preflight required'; end if;
 if not exists(select 1 from auth.users where id=p_player and email_confirmed_at is not null) or not exists(select 1 from public.profiles where user_id=p_player and username is not null) then raise exception 'Player unavailable'; end if;
 select id into v_game from public.games where slug='flappy-race' and status='active';
 if v_game is null then raise exception 'Game unavailable'; end if;
 update private.flappy_sessions set status='expired' where player_id=p_player and status='active' and (expires_at<v_now or lease_until<v_now);
 if exists(select 1 from private.flappy_sessions where player_id=p_player and status='active') then raise exception 'Concurrent session'; end if;
 select count(*) into v_free_used from private.flappy_sessions x where x.player_id=p_player and x.created_at>=v_hour and x.created_at<v_hour+interval '1 hour'
   and not exists(select 1 from private.referral_game_bonus_events e where e.player_id=p_player and e.game_slug='flappy-race' and e.session_id=x.id and e.event_type='consumed');
 insert into private.flappy_sessions(player_id,game_id,version,seed,starts_at,expires_at,lease_until)
 values(p_player,v_game,p_version,p_seed,v_now+interval '3 seconds',v_now+interval '603 seconds',v_now+interval '18 seconds') returning * into s;
 if v_free_used>=5 and private.referral_game_consume(p_player,'flappy-race',s.id) is distinct from true then raise exception 'Hourly limit' using errcode='P0001'; end if;
 update private.flappy_preflight_checks set verified_at=v_now,consumed_at=v_now,session_id=s.id where nonce=p.nonce;
 return jsonb_build_object('sessionId',s.id,'seed',s.seed,'version',s.version,'startsAt',s.starts_at,'expiresAt',s.expires_at);
end $$;
revoke all on function public.flappy_start(uuid,bigint,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.flappy_start(uuid,bigint,text,uuid) to service_role;

create or replace function public.flappy_read_availability(p_player uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_now timestamptz := clock_timestamp(); v_active timestamptz; v_chances jsonb; v_free integer;
begin
 if p_player is null or not exists(select 1 from private.flappy_control where enabled) then raise exception 'Availability unavailable'; end if;
 v_chances:=public.referral_game_chances(p_player,'flappy-race');
 v_free:=(v_chances->>'freeRemaining')::integer;
 select least(expires_at,lease_until) into v_active from private.flappy_sessions
  where player_id=p_player and status='active' and expires_at>=v_now and lease_until>=v_now;
 return jsonb_build_object('limit',5,'remaining',v_free,'bonusRemaining',(v_chances->>'bonusRemaining')::integer,
  'referralBonuses',(v_chances->>'referralBonuses')::integer,'serverNow',v_now,
  'nextAvailableAt',case when v_free<5 then v_chances->>'resetAt' else null end,'activeUntil',v_active);
end $$;
revoke all on function public.flappy_read_availability(uuid) from public,anon,authenticated,service_role;
grant execute on function public.flappy_read_availability(uuid) to service_role;
