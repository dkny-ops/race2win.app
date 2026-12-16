-- Keep the Jumping replay, nonce and human checks intact. A bonus is charged
-- only after the server verifies Turnstile, in the same transaction as the
-- verification state transition. Failed verification never spends a bonus.
create function private.referral_jumping_free_used(p_player uuid,p_now timestamptz)
returns bigint language sql stable security definer set search_path='' as $$
 select count(*) from private.jumping_race_sessions s
 where s.player_id=p_player and (s.verification_status='verified' or not s.verification_required)
   and coalesce(s.verification_verified_at,s.started_at)>=private.referral_utc_hour(p_now)
   and coalesce(s.verification_verified_at,s.started_at)<private.referral_utc_hour(p_now)+interval '1 hour'
   and not exists(select 1 from private.referral_game_bonus_events e where e.game_slug='jumping-race' and e.player_id=p_player and e.session_id=s.id and e.event_type='consumed')
$$;
revoke all on function private.referral_jumping_free_used(uuid,timestamptz) from public,anon,authenticated,service_role;

create or replace function public.jr_start_session(p_player_id uuid,p_request_id uuid)
returns table(id uuid,session_nonce uuid,started_at timestamptz,expires_at timestamptz,plays_remaining integer)
language plpgsql security definer set search_path='' as $$
declare v_session private.jumping_race_sessions%rowtype; v_now timestamptz; v_free bigint; v_bonus integer; v_seed_bytes bytea; v_seed bigint;
begin
 if p_player_id is null or p_request_id is null then raise exception 'Invalid session request.' using errcode='22023'; end if;
 if not (select enabled from private.jumping_race_control where singleton) then raise exception 'Jumping Race competition is disabled.' using errcode='P0001'; end if;
 perform pg_advisory_xact_lock(hashtextextended('jumping-race:rolling:' || p_player_id::text,0));
 v_now:=clock_timestamp();
 select * into v_session from private.jumping_race_sessions s where s.player_id=p_player_id and s.start_request_id=p_request_id for update;
 if found then
  v_free:=private.referral_jumping_free_used(p_player_id,v_now);
  return query select v_session.id,v_session.session_nonce,v_session.started_at,v_session.expires_at,greatest(0,5-v_free)::integer; return;
 end if;
 v_free:=private.referral_jumping_free_used(p_player_id,v_now);
 if (select count(*) from private.jumping_race_sessions s where s.player_id=p_player_id and s.started_at>v_now-interval '1 minute')>=6 then raise exception 'Start rate limit exceeded.' using errcode='P0001'; end if;
 if exists(select 1 from private.jumping_race_sessions s where s.player_id=p_player_id and s.status='active' and s.expires_at>v_now) then raise exception 'An official session is already active.' using errcode='P0001'; end if;
 select coalesce((select balance from private.referral_game_bonus_balances b where b.player_id=p_player_id and b.game_slug='jumping-race'),0) into v_bonus;
 if v_free>=5 and v_bonus<=0 then raise exception 'Hourly official opportunities exhausted.' using errcode='P0001'; end if;
 v_seed_bytes:=extensions.gen_random_bytes(4);
 v_seed:=(get_byte(v_seed_bytes,0)::bigint<<24)+(get_byte(v_seed_bytes,1)::bigint<<16)+(get_byte(v_seed_bytes,2)::bigint<<8)+get_byte(v_seed_bytes,3)::bigint;
 insert into private.jumping_race_sessions(player_id,start_request_id,gameplay_version,hour_started_at,expires_at,course_seed,verification_required,verification_nonce,verification_status,final_verification_required,final_verification_status)
 values(p_player_id,p_request_id,'jumping-race-v1',private.jumping_race_hour_start(v_now),v_now+interval '12 minutes',v_seed,true,gen_random_uuid(),'pending',true,'pending') returning * into v_session;
 insert into private.jumping_race_audit_events(session_id,player_id,event_type) values(v_session.id,p_player_id,'started');
 return query select v_session.id,v_session.session_nonce,v_session.started_at,v_session.expires_at,greatest(0,5-v_free)::integer;
end $$;

create or replace function public.jr_verify_session_human(p_session_id uuid,p_player_id uuid,p_nonce uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_session private.jumping_race_sessions%rowtype; v_now timestamptz;
begin
 if p_session_id is null or p_player_id is null or p_nonce is null then raise exception 'Invalid verification.' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('jumping-race:rolling:' || p_player_id::text,0));
 v_now:=clock_timestamp();
 select * into v_session from private.jumping_race_sessions where id=p_session_id and player_id=p_player_id for update;
 if not found or v_session.status<>'active' or v_now>=v_session.expires_at or not v_session.verification_required or v_session.verification_status<>'pending' or v_session.verification_nonce is distinct from p_nonce then raise exception 'Verification unavailable.' using errcode='P0001'; end if;
 if private.referral_jumping_free_used(p_player_id,v_now)>=5 and private.referral_game_consume(p_player_id,'jumping-race',v_session.id) is distinct from true then raise exception 'Hourly official opportunities exhausted.' using errcode='P0001'; end if;
 update private.jumping_race_sessions set verification_status='verified',verification_verified_at=v_now where id=v_session.id;
 return true;
end $$;
revoke all on function public.jr_start_session(uuid,uuid),public.jr_verify_session_human(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.jr_start_session(uuid,uuid),public.jr_verify_session_human(uuid,uuid,uuid) to service_role;
