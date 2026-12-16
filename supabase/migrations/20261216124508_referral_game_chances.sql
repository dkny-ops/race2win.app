-- Local preparation only: isolated, non-financial storage. This migration does
-- not activate referrals, change existing sessions, or grant browser access.
create schema if not exists private;

create table private.referral_game_codes (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references auth.users(id),
  game_slug text not null check (game_slug in ('race-to-win', 'flappy-race', 'jumping-race')),
  code_hash bytea not null unique check (octet_length(code_hash) = 32),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index referral_game_codes_inviter_idx on private.referral_game_codes(inviter_id, game_slug);

create table private.referral_game_attributions (
  invitee_id uuid primary key references auth.users(id),
  code_id uuid not null references private.referral_game_codes(id),
  status text not null default 'pending' check (status in ('pending', 'rewarded', 'rejected', 'review', 'hourly_limit')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table private.referral_game_bonus_balances (
  player_id uuid not null references auth.users(id),
  game_slug text not null check (game_slug in ('race-to-win', 'flappy-race', 'jumping-race')),
  balance integer not null default 0 check (balance >= 0),
  primary key (player_id, game_slug)
);

create table private.referral_game_bonus_events (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references auth.users(id),
  game_slug text not null check (game_slug in ('race-to-win', 'flappy-race', 'jumping-race')),
  invitee_id uuid unique references auth.users(id),
  session_id uuid,
  event_type text not null check (event_type in ('earned', 'consumed')),
  amount integer not null,
  created_at timestamptz not null default now(),
  check ((event_type = 'earned' and amount = 2 and invitee_id is not null and session_id is null)
      or (event_type = 'consumed' and amount = -1 and invitee_id is null and session_id is not null)),
  unique (game_slug, session_id)
);
create index referral_game_bonus_events_player_hour_idx on private.referral_game_bonus_events(player_id, game_slug, created_at) where event_type = 'earned';

alter table private.referral_game_codes enable row level security;
alter table private.referral_game_attributions enable row level security;
alter table private.referral_game_bonus_balances enable row level security;
alter table private.referral_game_bonus_events enable row level security;
revoke all on private.referral_game_codes, private.referral_game_attributions, private.referral_game_bonus_balances, private.referral_game_bonus_events from public, anon, authenticated, service_role;

-- Explicit UTC boundary helper for future server-owned quotas. Tournament
-- dates and existing limits are intentionally unchanged by this preparation.
create function private.referral_utc_hour(p_instant timestamptz)
returns timestamptz language sql immutable strict set search_path = ''
as $$ select pg_catalog.date_trunc('hour', p_instant at time zone 'UTC') at time zone 'UTC' $$;
revoke all on function private.referral_utc_hour(timestamptz) from public, anon, authenticated, service_role;

-- Called only by a future trusted finalization path. Never trusts a client score
-- or a caller-supplied qualification timestamp; application code does not call
-- this routine until the complete registration and rollout path is verified.
create function private.referral_game_award(p_invitee uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_attribution private.referral_game_attributions%rowtype;
  v_code private.referral_game_codes%rowtype;
  v_now timestamptz := clock_timestamp();
  v_hour timestamptz;
  v_count integer;
  v_qualified boolean;
begin
  if p_invitee is null then raise exception 'Invalid invitee' using errcode='22023'; end if;
  select * into v_attribution from private.referral_game_attributions where invitee_id=p_invitee for update;
  if not found then return 'missing'; end if;
  if v_attribution.status <> 'pending' then return v_attribution.status; end if;
  select * into v_code from private.referral_game_codes where id=v_attribution.code_id;
  if not found or v_code.revoked_at is not null or v_code.inviter_id=p_invitee then
    update private.referral_game_attributions set status='rejected', resolved_at=v_now where invitee_id=p_invitee;
    return 'rejected';
  end if;
  if not exists (select 1 from auth.users where id=p_invitee and email_confirmed_at is not null) then return 'pending'; end if;
  if public.rtw_is_game_access_held(p_invitee) or public.rtw_is_game_access_held(v_code.inviter_id) then
    update private.referral_game_attributions set status='review', resolved_at=v_now where invitee_id=p_invitee;
    return 'review';
  end if;
  select exists (
    select 1 from public.validated_runs r where r.player_id=p_invitee and r.eligibility_status='valid' and r.completed_at>=v_attribution.created_at
    union all
    select 1 from private.flappy_runs r
      join private.flappy_preflight_checks p on p.session_id=r.session_id and p.player_id=r.player_id and p.verified_at is not null and p.consumed_at is not null
      join private.flappy_final_checks f on f.session_id=r.session_id and f.player_id=r.player_id and f.verified_at is not null
      where r.player_id=p_invitee and r.eligibility='valid' and r.completed_at>=v_attribution.created_at
    union all
    select 1 from private.jumping_race_results r
      join private.jumping_race_sessions s on s.id=r.session_id and s.player_id=r.player_id
      where r.player_id=p_invitee and r.result_status='verified' and s.verification_status='verified' and s.final_verification_status='verified' and r.finalized_at>=v_attribution.created_at
  ) into v_qualified;
  if not v_qualified then return 'pending'; end if;
  perform pg_advisory_xact_lock(hashtextextended('referral-award:' || v_code.inviter_id::text || ':' || v_code.game_slug,0));
  v_now := clock_timestamp();
  v_hour := private.referral_utc_hour(v_now);
  select count(*) into v_count from private.referral_game_bonus_events
    where player_id=v_code.inviter_id and game_slug=v_code.game_slug and event_type='earned'
      and created_at>=v_hour and created_at<v_hour+interval '1 hour';
  if v_count >= 5 then
    update private.referral_game_attributions set status='hourly_limit', resolved_at=v_now where invitee_id=p_invitee;
    return 'hourly_limit';
  end if;
  insert into private.referral_game_bonus_events(player_id,game_slug,invitee_id,event_type,amount,created_at)
    values(v_code.inviter_id,v_code.game_slug,p_invitee,'earned',2,v_now);
  insert into private.referral_game_bonus_balances(player_id,game_slug,balance)
    values(v_code.inviter_id,v_code.game_slug,2)
    on conflict(player_id,game_slug) do update set balance=private.referral_game_bonus_balances.balance+2;
  update private.referral_game_attributions set status='rewarded', resolved_at=v_now where invitee_id=p_invitee;
  return 'rewarded';
end $$;
revoke all on function private.referral_game_award(uuid) from public, anon, authenticated, service_role;

-- Future session creators must invoke this in the same database transaction as
-- the successful session insert and only after consuming the five free starts.
-- It is not exposed to clients or wired to the existing game protocols yet.
create function private.referral_game_consume(p_player uuid, p_game text, p_session uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_previous private.referral_game_bonus_events%rowtype;
begin
  if p_player is null or p_session is null or p_game not in ('race-to-win','flappy-race','jumping-race') then
    raise exception 'Invalid consumption' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('referral-consume:' || p_player::text || ':' || p_game,0));
  select * into v_previous from private.referral_game_bonus_events where game_slug=p_game and session_id=p_session;
  if found then
    if v_previous.player_id<>p_player or v_previous.event_type<>'consumed' then raise exception 'Session conflict' using errcode='23505'; end if;
    return true;
  end if;
  update private.referral_game_bonus_balances set balance=balance-1
    where player_id=p_player and game_slug=p_game and balance>0;
  if not found then return false; end if;
  insert into private.referral_game_bonus_events(player_id,game_slug,session_id,event_type,amount)
    values(p_player,p_game,p_session,'consumed',-1);
  return true;
end $$;
revoke all on function private.referral_game_consume(uuid,text,uuid) from public, anon, authenticated, service_role;

-- Only the server may associate the SHA-256 of a freshly generated random
-- token with the authenticated inviter and a fixed game identifier.
create function public.referral_issue_game_code(p_inviter uuid, p_game text, p_hash text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_recent integer;
begin
  if p_inviter is null or p_game is null or p_game not in ('race-to-win','flappy-race','jumping-race')
    or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid request' using errcode='22023'; end if;
  if not exists (select 1 from auth.users u where u.id=p_inviter and u.email_confirmed_at is not null) then
    raise exception 'Account unavailable' using errcode='P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('referral-issue:' || p_inviter::text, 0));
  select count(*) into v_recent from private.referral_game_codes where inviter_id=p_inviter and created_at>clock_timestamp()-interval '1 hour';
  if v_recent>=30 then raise exception 'Rate limit' using errcode='P0001'; end if;
  insert into private.referral_game_codes(inviter_id,game_slug,code_hash)
    values(p_inviter,p_game,decode(p_hash,'hex'));
end $$;
revoke all on function public.referral_issue_game_code(uuid,text,text) from public, anon, authenticated, service_role;
grant execute on function public.referral_issue_game_code(uuid,text,text) to service_role;

-- Attribution proof is created on the protected origin before registration.
-- Only token hashes are stored; neither browser role can read or write it.
create table private.referral_game_captures (
 id uuid primary key default gen_random_uuid(),
 code_id uuid not null references private.referral_game_codes(id),
 capture_hash bytea not null unique check (octet_length(capture_hash)=32),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 claimed_by uuid unique references auth.users(id),
 claimed_at timestamptz,
 check (expires_at>created_at),
 check ((claimed_by is null)=(claimed_at is null))
);
create index referral_game_captures_code_time_idx on private.referral_game_captures(code_id,created_at);
alter table private.referral_game_captures enable row level security;
revoke all on private.referral_game_captures from public, anon, authenticated, service_role;

create function public.referral_capture_game_code(p_code_hash text, p_capture_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_code private.referral_game_codes%rowtype;
begin
 if p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' or p_capture_hash is null or p_capture_hash !~ '^[0-9a-f]{64}$' then return false; end if;
 select * into v_code from private.referral_game_codes where code_hash=decode(p_code_hash,'hex') and revoked_at is null;
 if not found then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('referral-capture:'||v_code.id::text,0));
 if (select count(*) from private.referral_game_captures where code_id=v_code.id and created_at>clock_timestamp()-interval '1 hour')>=100 then return false; end if;
 insert into private.referral_game_captures(code_id,capture_hash,expires_at)
 values(v_code.id,decode(p_capture_hash,'hex'),clock_timestamp()+interval '7 days');
 return true;
end $$;

create function public.referral_claim_game_capture(p_player uuid,p_capture_hash text)
returns text language plpgsql security definer set search_path='' as $$
declare v_capture private.referral_game_captures%rowtype; v_code private.referral_game_codes%rowtype; v_created timestamptz;
begin
 if p_player is null or p_capture_hash is null or p_capture_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
 select * into v_capture from private.referral_game_captures where capture_hash=decode(p_capture_hash,'hex') for update;
 if not found then return 'invalid'; end if;
 if v_capture.claimed_by=p_player then return 'attached'; end if;
 if v_capture.claimed_by is not null or v_capture.expires_at<=clock_timestamp() then return 'invalid'; end if;
 select * into v_code from private.referral_game_codes where id=v_capture.code_id and revoked_at is null;
 if not found or v_code.inviter_id=p_player then return 'invalid'; end if;
 select u.created_at into v_created from auth.users u where u.id=p_player and u.email_confirmed_at is not null;
 if not found or v_created < v_capture.created_at then return 'invalid'; end if;
 perform pg_advisory_xact_lock(hashtextextended('referral-invitee:'||p_player::text,0));
 if exists(select 1 from private.referral_game_attributions where invitee_id=p_player) then return 'invalid'; end if;
 insert into private.referral_game_attributions(invitee_id,code_id) values(p_player,v_code.id);
 update private.referral_game_captures set claimed_by=p_player,claimed_at=clock_timestamp() where id=v_capture.id;
 return 'attached';
end $$;
revoke all on function public.referral_capture_game_code(text,text),public.referral_claim_game_capture(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.referral_capture_game_code(text,text),public.referral_claim_game_capture(uuid,text) to service_role;

-- A failure to process a referral must not roll back a verified game score.
-- A separate bounded audit record keeps the attribution pending for recovery.
create table private.referral_game_processing_errors (
 id bigint generated always as identity primary key,
 invitee_id uuid not null references auth.users(id),
 game_slug text not null check (game_slug in ('race-to-win','flappy-race','jumping-race')),
 created_at timestamptz not null default clock_timestamp()
);
alter table private.referral_game_processing_errors enable row level security;
revoke all on private.referral_game_processing_errors from public,anon,authenticated,service_role;

create function private.referral_game_after_verified_run()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_game text;
begin
 v_game := case tg_table_name when 'validated_runs' then 'race-to-win' when 'flappy_runs' then 'flappy-race' when 'flappy_final_checks' then 'flappy-race' else 'jumping-race' end;
 begin
   perform private.referral_game_award(new.player_id);
 exception when others then
   begin
     insert into private.referral_game_processing_errors(invitee_id,game_slug) values(new.player_id,v_game);
   exception when others then null;
   end;
 end;
 return new;
end $$;
revoke all on function private.referral_game_after_verified_run() from public,anon,authenticated,service_role;
create trigger referral_game_after_rtw_run after insert or update of eligibility_status on public.validated_runs
for each row when (new.eligibility_status='valid') execute function private.referral_game_after_verified_run();
create trigger referral_game_after_flappy_run after insert or update of eligibility on private.flappy_runs
for each row when (new.eligibility='valid') execute function private.referral_game_after_verified_run();
-- Flappy promotes the run before it timestamps the final proof. Re-evaluate
-- only after that proof is recorded, within the same database transaction.
create trigger referral_game_after_flappy_proof after update of verified_at on private.flappy_final_checks
for each row when (new.verified_at is not null) execute function private.referral_game_after_verified_run();
create trigger referral_game_after_jumping_run after insert or update of result_status on private.jumping_race_results
for each row when (new.result_status='verified') execute function private.referral_game_after_verified_run();

-- The authenticated server will use this reader once all three START paths
-- have been migrated. It does not grant opportunities or change sessions.
create function public.referral_game_chances(p_player uuid,p_game text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_start timestamptz:=private.referral_utc_hour(clock_timestamp()); v_free_used bigint; v_bonus integer; v_awards bigint;
begin
 if p_player is null or p_game is null or p_game not in ('race-to-win','flappy-race','jumping-race') then raise exception 'Invalid request' using errcode='22023'; end if;
 if p_game='race-to-win' then
  select count(*) into v_free_used from public.game_sessions s join public.games g on g.id=s.game_id
   where s.user_id=p_player and g.slug=p_game and s.created_at>=v_start and s.created_at<v_start+interval '1 hour'
   and not exists(select 1 from private.referral_game_bonus_events e where e.game_slug=p_game and e.session_id=s.id and e.player_id=p_player and e.event_type='consumed');
 elsif p_game='flappy-race' then
  select count(*) into v_free_used from private.flappy_sessions s
   where s.player_id=p_player and s.created_at>=v_start and s.created_at<v_start+interval '1 hour'
   and not exists(select 1 from private.referral_game_bonus_events e where e.game_slug=p_game and e.session_id=s.id and e.player_id=p_player and e.event_type='consumed');
 else
  select count(*) into v_free_used from private.jumping_race_sessions s
   where s.player_id=p_player and (s.verification_status='verified' or not s.verification_required) and coalesce(s.verification_verified_at,s.started_at)>=v_start and coalesce(s.verification_verified_at,s.started_at)<v_start+interval '1 hour'
   and not exists(select 1 from private.referral_game_bonus_events e where e.game_slug=p_game and e.session_id=s.id and e.player_id=p_player and e.event_type='consumed');
 end if;
 select coalesce((select balance from private.referral_game_bonus_balances where player_id=p_player and game_slug=p_game),0) into v_bonus;
 select count(*) into v_awards from private.referral_game_bonus_events where player_id=p_player and game_slug=p_game and event_type='earned' and created_at>=v_start and created_at<v_start+interval '1 hour';
 return jsonb_build_object('freeRemaining',greatest(0,5-v_free_used),'bonusRemaining',v_bonus,'referralBonuses',v_awards,'resetAt',v_start+interval '1 hour');
end $$;
revoke all on function public.referral_game_chances(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.referral_game_chances(uuid,text) to service_role;
