-- Native PostgreSQL 17 synthetic fixture extending prelaunch-prize-reset-baseline.
-- No production credentials or rows. Exact existing trigger/function bodies below.
ALTER TABLE public.game_sessions ADD COLUMN gameplay_version text NOT NULL DEFAULT 'rtw-v6';
ALTER TABLE public.validated_runs ADD COLUMN distance_millimeters bigint DEFAULT 0,
 ADD COLUMN elapsed_ms integer DEFAULT 0,ADD COLUMN collision_at_ms integer DEFAULT 0,
 ADD COLUMN score_multiplier smallint DEFAULT 1,ADD COLUMN extra_life_used boolean DEFAULT false,
 ADD COLUMN referral_eligible boolean DEFAULT false,ADD COLUMN created_at timestamptz DEFAULT now(),
 ADD COLUMN updated_at timestamptz DEFAULT now(),ADD COLUMN status_updated_at timestamptz DEFAULT now();
ALTER TABLE public.validated_runs ADD CONSTRAINT fixture_run_session_unique UNIQUE(game_session_id);
ALTER TABLE public.validated_runs ADD CONSTRAINT fixture_run_session_fk FOREIGN KEY(game_session_id) REFERENCES public.game_sessions(id) ON DELETE RESTRICT;
ALTER TABLE public.validated_runs ADD CHECK(eligibility_status IN ('valid','flagged','under_review','disqualified','fraud_confirmed'));
ALTER TABLE public.daily_top_scores ADD COLUMN id uuid DEFAULT gen_random_uuid() PRIMARY KEY;
ALTER TABLE public.daily_top_scores ADD UNIQUE(game_id,player_id,tournament_day,daily_rank),ADD UNIQUE(validated_run_id);
ALTER TABLE public.daily_top_scores ADD FOREIGN KEY(validated_run_id) REFERENCES public.validated_runs(id) ON DELETE RESTRICT;
ALTER TABLE public.daily_top_scores ADD CHECK(daily_rank BETWEEN 1 AND 7);
ALTER TABLE public.weekly_tournament_totals ADD UNIQUE(game_id,player_id,tournament_week_start);
ALTER TABLE public.weekly_tournament_totals ADD PRIMARY KEY(id);
ALTER TABLE public.weekly_tournament_totals ALTER COLUMN calculated_at SET DEFAULT now();
ALTER TABLE public.weekly_tournament_totals ADD CHECK(rank_position>0),ADD CHECK(tie_break_status IN ('resolved','exact_tie'));
CREATE INDEX validated_runs_game_day_score_idx ON public.validated_runs(game_id,tournament_day,player_id,score DESC,completed_at);
CREATE INDEX validated_runs_game_week_score_idx ON public.validated_runs(game_id,tournament_week_start,player_id,score DESC,completed_at);
CREATE INDEX daily_top_scores_week_player_idx ON public.daily_top_scores(game_id,tournament_week_start,player_id,tournament_day,daily_rank);
CREATE INDEX weekly_tournament_totals_ranking_idx ON public.weekly_tournament_totals(game_id,tournament_week_start,weekly_total_score DESC,rank_position);
CREATE TABLE private.game_session_antifraud_observations(game_session_id uuid PRIMARY KEY,assessment_status text,signal_codes text[]);
ALTER TABLE public.fraud_flags ADD COLUMN signal_data jsonb,ADD UNIQUE(subject_type,subject_id);
CREATE TABLE public.fraud_reviews(subject_type text,subject_id uuid,status text,decision_note text,UNIQUE(subject_type,subject_id));
CREATE TABLE private.weekly_leadership_state(game_id uuid,tournament_week_start date,leader_player_id uuid,updated_at timestamptz DEFAULT now(),PRIMARY KEY(game_id,tournament_week_start));
CREATE TABLE private.weekly_leader_human_verifications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),validated_run_id uuid UNIQUE,game_session_id uuid UNIQUE,
 player_id uuid,game_id uuid,tournament_week_start date,reason text,status text DEFAULT 'pending',expires_at timestamptz,
 verified_at timestamptz,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now()
);
ALTER TABLE public.validated_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_top_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_tournament_totals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.validated_runs,public.daily_top_scores,public.weekly_tournament_totals FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION private.weekly_prize_launch_at()
 RETURNS timestamp with time zone
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ SELECT '2027-01-01 00:00:00 America/New_York'::timestamptz $function$;
CREATE OR REPLACE FUNCTION private.weekly_prize_first_week()
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ SELECT date_trunc('week',private.weekly_prize_launch_at() AT TIME ZONE 'America/New_York')::date $function$;
CREATE OR REPLACE FUNCTION private.week_start_for_date(p_day date)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select date_trunc('week', p_day::timestamp)::date;
$function$;
CREATE OR REPLACE FUNCTION private.rtw_effective_winner_candidates(p_week date)
 RETURNS TABLE(player_id uuid, rank_position bigint, weekly_total_score bigint, tie_break_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with eligible as (
   select t.* from public.weekly_tournament_totals t join public.games g on g.id=t.game_id
   where g.slug='race-to-win' and t.tournament_week_start=p_week
   and p_week>=private.weekly_prize_first_week()
   and now()>=((p_week+7)::timestamp at time zone 'America/New_York')
   and not exists(select 1 from public.provisional_winners w where w.game_id=t.game_id
     and w.tournament_week_start=p_week and w.player_id=t.player_id
     and w.award_type='weekly_tournament' and w.status='disqualified')
 ), resolved as (
 select e.* from eligible e where e.tie_break_status='resolved'
 and e.rank_position<coalesce((select min(x.rank_position) from eligible x where x.tie_break_status='exact_tie'),2147483647)
 ), fixed as (
 select e.player_id,e.rank_position::bigint position,e.weekly_total_score::bigint score,e.tie_break_status
 from resolved e where e.rank_position<=3
 ), vacancies as (
 select slot,row_number() over(order by slot) ordinal from generate_series(1,3) slot
 where not exists(select 1 from fixed f where f.position=slot)
 ), replacements as (
 select e.*,row_number() over(order by e.rank_position) ordinal from resolved e where e.rank_position>3
 ) select player_id,position,score,tie_break_status from fixed
 union all
 select r.player_id,v.slot::bigint,r.weekly_total_score::bigint,r.tie_break_status
 from replacements r join vacancies v on v.ordinal=r.ordinal;
$function$;
CREATE OR REPLACE FUNCTION private.after_validated_run_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_game_id uuid; v_week_start date; v_observation private.game_session_antifraud_observations%rowtype;
begin
  if tg_op = 'DELETE' then
    v_game_id := old.game_id; v_week_start := old.tournament_week_start;
  else
    v_game_id := new.game_id; v_week_start := new.tournament_week_start;
    if tg_op = 'INSERT' and new.eligibility_status = 'under_review' then
      select * into v_observation from private.game_session_antifraud_observations where game_session_id = new.game_session_id;
      insert into public.fraud_flags (player_id, game_id, subject_type, subject_id, severity, status, signal_summary, signal_data)
      values (new.player_id, new.game_id, 'validated_run', new.id, 'medium', 'under_review', 'Server-observed anti-automation signals require review.', jsonb_build_object('signal_codes', coalesce(to_jsonb(v_observation.signal_codes), '[]'::jsonb))) on conflict do nothing;
      insert into public.fraud_reviews (subject_type, subject_id, status, decision_note)
      values ('validated_run', new.id, 'under_review', 'Server-observed anti-automation signals require review.') on conflict (subject_type, subject_id) do nothing;
    end if;
  end if;
  perform private.refresh_competition_week(v_game_id, v_week_start);
  return null;
end;
$function$;
CREATE OR REPLACE FUNCTION private.protect_validated_run_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.id is distinct from old.id
    or new.game_session_id is distinct from old.game_session_id
    or new.player_id is distinct from old.player_id
    or new.game_id is distinct from old.game_id
    or new.score is distinct from old.score
    or new.distance_millimeters is distinct from old.distance_millimeters
    or new.elapsed_ms is distinct from old.elapsed_ms
    or new.collision_at_ms is distinct from old.collision_at_ms
    or new.score_multiplier is distinct from old.score_multiplier
    or new.extra_life_used is distinct from old.extra_life_used
    or new.completed_at is distinct from old.completed_at
    or new.tournament_day is distinct from old.tournament_day
    or new.tournament_week_start is distinct from old.tournament_week_start
    or new.referral_eligible is distinct from old.referral_eligible
    or new.created_at is distinct from old.created_at then
    raise exception 'Authoritative run fields are immutable.' using errcode = '23514';
  end if;
  if new.eligibility_status is distinct from old.eligibility_status
    and exists (select 1 from private.game_session_antifraud_observations where game_session_id = old.game_session_id and assessment_status = 'under_review')
    and current_setting('app.rtw_antifraud_resolution', true) is distinct from 'on' then
    raise exception 'Pending anti-fraud review must use the audited resolver.' using errcode = '42501';
  end if;
  if new.eligibility_status is distinct from old.eligibility_status
    and exists (select 1 from private.weekly_leader_human_verifications where validated_run_id = old.id and status = 'pending' and reason = 'weekly_leadership')
    and current_setting('app.rtw_weekly_leader_human_verification', true) is distinct from 'on' then
    raise exception 'Pending human verification must use the scoped verifier.' using errcode = '42501';
  end if;
  if new.eligibility_status is distinct from old.eligibility_status then new.status_updated_at := now(); end if;
  new.updated_at := now();
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.reconcile_stale_competition_winners(p_game_id uuid, p_week_start date, p_award_type text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_winner public.provisional_winners%rowtype;
  v_still_eligible boolean;
begin
  if p_award_type not in ('weekly_tournament', 'weekly_shares') then
    raise exception 'Unsupported award type.' using errcode = '22023';
  end if;

  for v_winner in
    select *
    from public.provisional_winners
    where game_id = p_game_id
      and tournament_week_start = p_week_start
      and award_type = p_award_type
      and status not in ('disqualified', 'expired')
    for update
  loop
    if p_award_type = 'weekly_tournament' then
      select exists (
        select 1 from public.weekly_tournament_totals as total
        where total.game_id = v_winner.game_id
          and total.tournament_week_start = v_winner.tournament_week_start
          and total.player_id = v_winner.player_id
          and total.rank_position = v_winner.rank_position
          and total.rank_position between 1 and 3
          and total.tie_break_status = 'resolved'
      ) into v_still_eligible;
    else
      select exists (
        select 1 from public.weekly_share_results as share
        where share.game_id = v_winner.game_id
          and share.tournament_week_start = v_winner.tournament_week_start
          and share.player_id = v_winner.player_id
          and share.is_winner
      ) into v_still_eligible;
    end if;

    if not v_still_eligible then
      if v_winner.status = 'paid' then
        perform private.flag_paid_winner_for_review(v_winner);
      elsif v_winner.status = 'approved_for_payment' then
        if private.reverse_provisional_winner_credit(v_winner.id) then
          update public.provisional_winners
          set status = 'disqualified',
              admin_note = coalesce(admin_note, 'Competition correction invalidated this approved award.')
          where id = v_winner.id;
        end if;
      elsif v_winner.status = 'verified' then
        update public.provisional_winners
        set status = 'disqualified',
            admin_note = coalesce(admin_note, 'Competition correction invalidated this verified award.')
        where id = v_winner.id;
      elsif v_winner.status in ('provisional', 'claim_started') then
        update public.provisional_winners
        set status = 'under_review',
            admin_note = coalesce(admin_note, 'Competition correction requires award review.')
        where id = v_winner.id;
      end if;
    end if;
  end loop;
end;
$function$;
CREATE OR REPLACE FUNCTION private.record_weekly_leadership_state()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  perform private.refresh_weekly_leadership_state(
    coalesce(new.game_id, old.game_id), coalesce(new.tournament_week_start, old.tournament_week_start)
  );
  return null;
end;
$function$;
CREATE OR REPLACE FUNCTION private.refresh_competition_week(p_game_id uuid, p_week_start date)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- Serialize recalculation of a single game/week. Concurrent finalized runs
  -- must not interleave delete/rebuild cycles and leave a partial Top 7.
  perform pg_advisory_xact_lock(
    hashtextextended('rtw:competition:week:' || p_game_id::text || ':' || p_week_start::text, 0)
  );
  delete from public.daily_top_scores
  where game_id = p_game_id and tournament_week_start = p_week_start;

  insert into public.daily_top_scores (
    game_id, player_id, tournament_day, tournament_week_start, daily_rank, validated_run_id, score
  )
  select
    ranked.game_id,
    ranked.player_id,
    ranked.tournament_day,
    ranked.tournament_week_start,
    ranked.daily_rank,
    ranked.id,
    ranked.score
  from (
    select
      run.id,
      run.game_id,
      run.player_id,
      run.tournament_day,
      run.tournament_week_start,
      run.score,
      row_number() over (
        partition by run.game_id, run.player_id, run.tournament_day
        order by run.score desc, run.completed_at asc, run.id asc
      )::smallint as daily_rank
    from public.validated_runs as run
    where run.game_id = p_game_id
      and run.tournament_week_start = p_week_start
      and run.eligibility_status = 'valid'
      and (p_week_start < private.weekly_prize_first_week() OR EXISTS (
        SELECT 1 FROM public.game_sessions session
        WHERE session.id=run.game_session_id AND session.game_id=run.game_id
          AND session.user_id=run.player_id AND session.started_at>=private.weekly_prize_launch_at()
      ))
  ) as ranked
  where ranked.daily_rank <= 7;

  delete from public.weekly_tournament_totals
  where game_id = p_game_id and tournament_week_start = p_week_start;

  insert into public.weekly_tournament_totals (
    game_id, player_id, tournament_week_start, weekly_total_score, individual_scores, rank_position, tie_break_status
  )
  select
    daily.game_id,
    daily.player_id,
    p_week_start,
    sum(daily.score)::bigint,
    scores.individual_scores,
    1,
    'resolved'
  from public.daily_top_scores as daily
  join (
    select
      run.game_id,
      run.player_id,
      array_agg(run.score order by run.score desc, run.completed_at asc, run.id asc) as individual_scores
    from public.validated_runs as run
    where run.game_id = p_game_id
      and run.tournament_week_start = p_week_start
      and run.eligibility_status = 'valid'
      and (p_week_start < private.weekly_prize_first_week() OR EXISTS (
        SELECT 1 FROM public.game_sessions session
        WHERE session.id=run.game_session_id AND session.game_id=run.game_id
          AND session.user_id=run.player_id AND session.started_at>=private.weekly_prize_launch_at()
      ))
    group by run.game_id, run.player_id
  ) as scores
    on scores.game_id = daily.game_id and scores.player_id = daily.player_id
  where daily.game_id = p_game_id
    and daily.tournament_week_start = p_week_start
  group by daily.game_id, daily.player_id, scores.individual_scores;

  with ordered as (
    select
      total.id,
      row_number() over (
        order by total.weekly_total_score desc, total.individual_scores desc, total.player_id asc
      ) as computed_rank,
      count(*) over (
        partition by total.weekly_total_score, total.individual_scores
      ) as exact_tie_count
    from public.weekly_tournament_totals as total
    where total.game_id = p_game_id
      and total.tournament_week_start = p_week_start
  )
  update public.weekly_tournament_totals as total
  set
    rank_position = ordered.computed_rank,
    tie_break_status = case when ordered.exact_tie_count > 1 then 'exact_tie' else 'resolved' end,
    calculated_at = now()
  from ordered
  where total.id = ordered.id;

  perform private.reconcile_stale_competition_winners(p_game_id, p_week_start, 'weekly_tournament');
end;
$function$;
CREATE OR REPLACE FUNCTION private.refresh_weekly_leadership_state(p_game_id uuid, p_week_start date)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_leader uuid;
begin
  select player_id into v_leader
  from public.weekly_tournament_totals
  where game_id = p_game_id and tournament_week_start = p_week_start
    and rank_position = 1 and tie_break_status = 'resolved'
  limit 1;
  insert into private.weekly_leadership_state (game_id, tournament_week_start, leader_player_id, updated_at)
  values (p_game_id, p_week_start, v_leader, now())
  on conflict (game_id, tournament_week_start) do update
    set leader_player_id = excluded.leader_player_id, updated_at = excluded.updated_at;
end;
$function$;
CREATE OR REPLACE FUNCTION private.require_weekly_leader_human_verification()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_previous_leader uuid;
  v_current_leader uuid;
  v_tied boolean;
  v_existing_verified boolean;
  v_observation_status text;
  v_reason text;
begin
  if new.eligibility_status <> 'valid' then return null; end if;
  -- Historical rtw-v6 results retain their original semantics. New official
  -- rtw-v7 sessions are the only sessions capable of entering this step-up.
  if not exists (
    select 1 from public.game_sessions
    where id = new.game_session_id and gameplay_version = 'rtw-v7'
  ) then return null; end if;

  select leader_player_id into v_previous_leader
  from private.weekly_leadership_state
  where game_id = new.game_id and tournament_week_start = new.tournament_week_start
  for update;

  select player_id, tie_break_status = 'exact_tie' into v_current_leader, v_tied
  from public.weekly_tournament_totals
  where game_id = new.game_id and tournament_week_start = new.tournament_week_start and rank_position = 1
  limit 1;

  -- A strictly-resolved first place is the only automatic leadership event.
  if v_current_leader = new.player_id and coalesce(v_tied, false) = false then
    select exists(
      select 1 from private.weekly_leader_human_verifications
      where player_id = new.player_id and game_id = new.game_id
        and tournament_week_start = new.tournament_week_start
        and status = 'verified' and reason = 'weekly_leadership'
    ) into v_existing_verified;
    if v_previous_leader is distinct from new.player_id or not v_existing_verified then
      v_reason := 'weekly_leadership';
    end if;
  end if;

  -- Corroborated server-observed signals do not prove a bot and do not clear
  -- the existing human review. They may request an additional step-up only.
  select assessment_status into v_observation_status
  from private.game_session_antifraud_observations where game_session_id = new.game_session_id;
  if v_reason is null and v_observation_status = 'under_review' then
    v_reason := 'corroborated_automation_signals';
  end if;

  if v_reason is not null then
    insert into private.weekly_leader_human_verifications
      (validated_run_id, game_session_id, player_id, game_id, tournament_week_start, reason, expires_at)
    values (new.id, new.game_session_id, new.player_id, new.game_id, new.tournament_week_start, v_reason, now() + interval '15 minutes')
    on conflict (validated_run_id) do nothing;
    if v_reason = 'weekly_leadership' then
      perform set_config('app.rtw_weekly_leader_human_verification', 'on', true);
      update public.validated_runs set eligibility_status = 'under_review' where id = new.id;
    end if;
  end if;
  return null;
end;
$function$;
ALTER TABLE public.validated_runs ADD CHECK(tournament_week_start=private.week_start_for_date(tournament_day));
ALTER TABLE public.daily_top_scores ADD CHECK(tournament_week_start=private.week_start_for_date(tournament_day));
REVOKE ALL ON FUNCTION private.after_validated_run_change() FROM PUBLIC,anon,authenticated,service_role;

