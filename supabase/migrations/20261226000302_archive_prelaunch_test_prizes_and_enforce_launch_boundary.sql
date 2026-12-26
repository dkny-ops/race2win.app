-- Owner-authorized pre-launch test prize reset. No real payment or player sanction.
-- Preserve scores, evidence, ledger, and previously recorded payouts.
-- Official eligibility cannot begin before Jan 1 2027, midnight New York.
SET LOCAL lock_timeout = '8s';
CREATE FUNCTION private.weekly_prize_launch_at() RETURNS timestamptz
LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $$ SELECT '2027-01-01 00:00:00 America/New_York'::timestamptz $$;
CREATE FUNCTION private.weekly_prize_first_week() RETURNS date
LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $$ SELECT date_trunc('week',private.weekly_prize_launch_at() AT TIME ZONE 'America/New_York')::date $$;
REVOKE ALL ON FUNCTION private.weekly_prize_launch_at(),private.weekly_prize_first_week() FROM public,anon,authenticated,service_role;
LOCK TABLE public.provisional_winners,public.prize_ledger_entries,public.prize_balances,
  public.payout_credit_allocations,public.payouts,
  private.flappy_prize_winner_cases,private.flappy_winner_cases,private.jumping_race_prize_winner_cases
IN SHARE ROW EXCLUSIVE MODE;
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
CREATE OR REPLACE FUNCTION private.flappy_effective_candidates(p_week date)
 RETURNS TABLE(player_id uuid, username text, weekly_total bigint, scores integer[], effective_rank integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with eligible as (
    select r.player_id, r.username, r.weekly_total, r.scores
    from private.flappy_week_results r
    where r.week=p_week and p_week>=private.weekly_prize_first_week()
      and r.rank_position is not null
      and not r.review_required
      and not exists (
        select 1 from private.flappy_winner_cases c
        where c.week = p_week and c.player_id = r.player_id and c.state = 'rejected'
      )
  ), ranked as (
    select e.*, row_number() over (order by e.weekly_total desc, e.scores desc, e.player_id) as effective_rank
    from eligible e
  )
  select player_id, username, weekly_total, scores, effective_rank::integer from ranked;
$function$;
CREATE OR REPLACE FUNCTION private.flappy_prize_effective_candidates(p_week date)
 RETURNS TABLE(player_id uuid, username text, weekly_total bigint, scores integer[], opening_rank integer, state text, effective_rank integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with eligible as (
    select r.player_id,r.username,r.weekly_total,r.scores,r.rank_position,
      coalesce(c.state,'pending_review') as state
    from private.flappy_prize_period_results r
    left join private.flappy_prize_winner_cases c
      on c.week=r.week and c.player_id=r.player_id
    where r.week=p_week and p_week>=private.weekly_prize_first_week() and r.rank_position is not null and not r.review_required
      and coalesce(c.state,'pending_review')<>'rejected'
  ), ranked as (
    select e.*,row_number() over(order by e.rank_position,e.player_id) as effective_rank
    from eligible e
  )
  select player_id,username,weekly_total,scores,rank_position,state,effective_rank::integer
  from ranked;
$function$;
CREATE OR REPLACE FUNCTION private.jr_prize_effective_candidates(p_week date)
 RETURNS TABLE(player_id uuid, username text, weekly_total bigint, scores integer[], opening_rank integer, state text, effective_rank integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with eligible as (
    select r.player_id, r.username, r.weekly_total, r.scores, r.rank_position,
      coalesce(c.state, 'pending_review') as state
    from private.jumping_race_prize_period_results r
    left join private.jumping_race_prize_winner_cases c
      on c.week = r.week and c.player_id = r.player_id
    where r.week=p_week and p_week>=private.weekly_prize_first_week() and r.rank_position is not null and not r.review_required
      and coalesce(c.state, 'pending_review') <> 'rejected'
  ), ranked as (
    select e.*, row_number() over (order by e.rank_position, e.player_id) as effective_rank
    from eligible e
  )
  select player_id, username, weekly_total, scores, rank_position, state, effective_rank::integer
  from ranked
$function$;
CREATE OR REPLACE FUNCTION private.flappy_prize_standings(p_week date)
 RETURNS TABLE(player_id uuid, username text, weekly_total bigint, scores integer[], rank_position integer, review_required boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with program as (
    select activated_at
    from private.flappy_prize_program
    where singleton and enabled
  ), daily as (
    select r.player_id, r.tournament_day, r.score, r.session_id,
      row_number() over (
        partition by r.player_id, r.tournament_day
        order by r.score desc, r.session_id
      ) as daily_rank
    from private.flappy_runs r
    join private.flappy_sessions s on s.id=r.session_id
    join public.games g on g.id=r.game_id and g.slug='flappy-race'
    cross join program p
    where r.tournament_week_start=p_week
      and r.eligibility='valid'
      and s.starts_at >= greatest(p.activated_at,private.weekly_prize_launch_at())
      and p_week>=private.weekly_prize_first_week()
  ), vectors as (
    select d.player_id,
      sum(d.score) filter(where d.daily_rank<=7)::bigint as total,
      array_agg(d.score order by d.score desc, d.session_id)
        filter(where d.daily_rank<=7) as score_vector
    from daily d
    group by d.player_id
  ), ranked as (
    select v.*,
      rank() over(order by v.total desc, v.score_vector desc) as position,
      count(*) over(partition by v.total, v.score_vector)>1 as tied
    from vectors v
  )
  select r.player_id, p.username, r.total, r.score_vector,
    case when r.tied then null else r.position::integer end,
    r.tied
  from ranked r
  join public.profiles p on p.user_id=r.player_id
  where p.username is not null;
$function$;
CREATE OR REPLACE FUNCTION private.jr_prize_standings(p_week date)
 RETURNS TABLE(player_id uuid, username text, weekly_total bigint, scores integer[], rank_position integer, review_required boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with program as (
    select activated_at from private.jumping_race_prize_program
    where singleton and enabled
  ), daily as (
    select r.player_id, r.score, r.finalized_at, r.session_id,
      row_number() over (
        partition by r.player_id, (r.finalized_at at time zone 'America/New_York')::date
        order by r.score desc, r.finalized_at asc, r.session_id
      ) as daily_rank
    from private.jumping_race_results r
    join private.jumping_race_sessions s on s.id=r.session_id and s.player_id=r.player_id
    cross join program p
    where r.result_status = 'verified'
      and r.finalized_at >= greatest(p.activated_at,private.weekly_prize_launch_at())
      and s.started_at >= greatest(p.activated_at,private.weekly_prize_launch_at())
      and p_week>=private.weekly_prize_first_week()
      and (r.finalized_at at time zone 'America/New_York')::date between p_week and p_week + 6
  ), vectors as (
    select player_id,
      sum(score) filter (where daily_rank <= 7)::bigint as total,
      array_agg(score order by score desc, finalized_at asc, session_id)
        filter (where daily_rank <= 7) as score_vector
    from daily group by player_id
  ), ranked as (
    select v.*, rank() over (order by v.total desc, v.score_vector desc) as position,
      count(*) over (partition by v.total, v.score_vector) > 1 as tied
    from vectors v
  )
  select r.player_id, p.username, r.total, r.score_vector,
    case when r.tied then null else r.position::integer end, r.tied
  from ranked r
  join public.profiles p on p.user_id = r.player_id
  where p.username is not null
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
CREATE OR REPLACE FUNCTION public.rtw_generate_provisional_winners(p_actor_user_id uuid, p_game_slug text, p_week_start date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_game_id uuid;
begin
  if not exists (
    select 1 from private.admin_users
    where user_id = p_actor_user_id and is_active
  ) then
    raise exception 'Administrator authorization is required.' using errcode = '42501';
  end if;
  if p_week_start < private.weekly_prize_first_week() then return; end if;
  if now() < ((p_week_start + 7)::timestamp at time zone 'America/New_York') then
    raise exception 'Weekly winners cannot be generated before the week closes.' using errcode = '22023';
  end if;
  select id into v_game_id from public.games where slug = p_game_slug;
  if not found then raise exception 'Game is unavailable.' using errcode = '22023'; end if;

  perform private.refresh_competition_week(v_game_id, p_week_start);
  perform private.refresh_weekly_share_results(v_game_id, p_week_start);

  insert into public.provisional_winners (
    game_id, player_id, tournament_week_start, award_type, rank_position,
    amount_cents, allocation_status, claim_deadline_at
  )
  select
    total.game_id,
    total.player_id,
    total.tournament_week_start,
    'weekly_tournament',
    total.rank_position,
    private.weekly_tournament_prize_cents(total.rank_position),
    'allocated',
    ((p_week_start + 14)::timestamp at time zone 'America/New_York')
  from public.weekly_tournament_totals as total
  where total.game_id = v_game_id
    and total.tournament_week_start = p_week_start
    and total.rank_position between 1 and 3
    and total.tie_break_status = 'resolved'
    and not exists (
      select 1 from public.weekly_tournament_totals as earlier
      where earlier.game_id = total.game_id
        and earlier.tournament_week_start = total.tournament_week_start
        and earlier.rank_position < total.rank_position
        and earlier.tie_break_status = 'exact_tie'
    )
  on conflict do nothing;

  perform private.reconcile_weekly_share_prize_pool(v_game_id, p_week_start, true, p_actor_user_id);
end;
$function$;
CREATE OR REPLACE FUNCTION public.rtw_read_last_week_prizes(p_game_id uuid, p_week date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(jsonb_build_object(
 'rank', w.rank_position, 'username', p.username,
 'weeklyTotal', w.weekly_total_score,
 'amountCents', a.amount_cents,
 'awardStatus', a.status
 ) order by w.rank_position, w.player_id), '[]'::jsonb)
 from public.weekly_tournament_totals w
 join public.profiles p on p.user_id=w.player_id
 left join lateral (
 select pw.amount_cents, pw.status from public.provisional_winners pw
 where pw.game_id=w.game_id and pw.player_id=w.player_id
 and pw.tournament_week_start=w.tournament_week_start
 and pw.award_type='weekly_tournament'
 and pw.rank_position=w.rank_position
 and pw.status not in ('disqualified','void')
 order by pw.created_at desc limit 1
 ) a on true
 where w.game_id=p_game_id and w.tournament_week_start=p_week
 and p_week>=private.weekly_prize_first_week()
 and w.rank_position between 1 and 3 and p.username is not null
 and char_length(p.username) between 1 and 40
 and p_week < (timezone('America/New_York', now())::date - (extract(isodow from timezone('America/New_York', now()))::int - 1))
 and extract(isodow from p_week)=1
$function$;

-- Keep any disabled program disabled. Preserve all snapshots.
UPDATE private.flappy_prize_program
SET activated_at=greatest(activated_at,private.weekly_prize_launch_at()),
    inaugural_week_start=greatest(inaugural_week_start,private.weekly_prize_first_week()),updated_at=now()
WHERE singleton AND enabled;
UPDATE private.jumping_race_prize_program
SET activated_at=greatest(activated_at,private.weekly_prize_launch_at()),
    inaugural_week_start=greatest(inaugural_week_start,private.weekly_prize_first_week()),updated_at=now()
WHERE singleton AND enabled;

CREATE FUNCTION private.guard_prelaunch_prize_award() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
 IF (NEW.tournament_week_start < private.weekly_prize_first_week() OR now()<private.weekly_prize_launch_at())
 AND (TG_OP='INSERT' OR NEW.status IN ('provisional','claim_started','under_review','verified','approved_for_payment')) THEN
   RAISE EXCEPTION 'Pre-launch test prizes are not eligible' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_prelaunch_prize_award() FROM public,anon,authenticated,service_role;
CREATE TRIGGER rtw_guard_prelaunch_prize_award
BEFORE INSERT OR UPDATE OF status ON public.provisional_winners
FOR EACH ROW EXECUTE FUNCTION private.guard_prelaunch_prize_award();

CREATE FUNCTION private.guard_prelaunch_prize_credit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
 IF NEW.entry_type='credit' AND EXISTS (
   SELECT 1 FROM public.provisional_winners w
   WHERE w.id=NEW.provisional_winner_id AND (w.tournament_week_start<private.weekly_prize_first_week() OR now()<private.weekly_prize_launch_at())
 ) THEN RAISE EXCEPTION 'Pre-launch test credits are not eligible' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_prelaunch_prize_credit() FROM public,anon,authenticated,service_role;
CREATE TRIGGER rtw_guard_prelaunch_prize_credit BEFORE INSERT ON public.prize_ledger_entries
FOR EACH ROW EXECUTE FUNCTION private.guard_prelaunch_prize_credit();

-- Reverse unpaid credits through the existing immutable-ledger function.
-- A previously recorded settled allocation is not a new payment; reconcile
-- its award's status with the existing payout timestamp and retain the record.
DO $reset$
DECLARE owner_id uuid; w record; settled_amount bigint; settled_at timestamptz;
        reset_note constant text := 'Owner-authorized pre-launch test reset. No prize entitlement; not a player sanction.';
BEGIN
 SELECT user_id INTO STRICT owner_id FROM private.admin_users WHERE is_active AND can_authorize_final_payment;
 IF EXISTS(SELECT 1 FROM public.payouts WHERE status IN ('requested','under_review','approved')) THEN
   RAISE EXCEPTION 'Unexpected active payout; reset aborted';
 END IF;
 IF EXISTS(SELECT 1 FROM public.provisional_winners WHERE tournament_week_start>=private.weekly_prize_first_week()) THEN
   RAISE EXCEPTION 'Unexpected official award; reset aborted';
 END IF;
 IF EXISTS(
   SELECT 1 FROM public.prize_ledger_entries l
   LEFT JOIN public.provisional_winners award ON award.id=l.provisional_winner_id
   WHERE l.entry_type='credit' AND (award.id IS NULL OR award.status NOT IN ('approved_for_payment','paid','disqualified','expired'))
 ) THEN RAISE EXCEPTION 'Unreconciled credit; reset aborted'; END IF;
 FOR w IN SELECT * FROM public.provisional_winners
  WHERE tournament_week_start<private.weekly_prize_first_week()
    AND status IN ('provisional','claim_started','under_review','verified','approved_for_payment')
  ORDER BY player_id,id FOR UPDATE
 LOOP
  SELECT coalesce(sum(a.amount_cents),0),max(p.paid_at) INTO settled_amount,settled_at
  FROM public.prize_ledger_entries l
  JOIN public.payout_credit_allocations a ON a.credit_ledger_entry_id=l.id AND a.status='settled'
  JOIN public.payouts p ON p.id=a.payout_id AND p.status='paid'
  WHERE l.entry_type='credit' AND l.provisional_winner_id=w.id;
  IF settled_amount>0 THEN
   IF w.status<>'approved_for_payment' OR settled_amount<>w.amount_cents OR settled_at IS NULL THEN
    RAISE EXCEPTION 'Existing paid settlement is inconsistent; reset aborted';
   END IF;
   PERFORM set_config('app.rtw_owner_final_payment',owner_id::text,true);
   UPDATE public.provisional_winners SET status='paid',paid_at=settled_at,
    admin_note=concat_ws(E'\n',nullif(admin_note,''),'Historical settlement already recorded; no new payment performed.')
    WHERE id=w.id;
  ELSE
   IF NOT private.reverse_provisional_winner_credit(w.id,owner_id) THEN
     RAISE EXCEPTION 'Unexpected paid credit; reset aborted';
   END IF;
   UPDATE public.provisional_winners SET
    status=CASE WHEN w.status IN ('provisional','claim_started') THEN 'expired' ELSE 'disqualified' END,
    admin_note=concat_ws(E'\n',nullif(admin_note,''),reset_note)
   WHERE id=w.id;
   IF EXISTS(SELECT 1 FROM public.games g WHERE g.id=w.game_id AND g.slug='race-to-win') THEN
    INSERT INTO private.rtw_winner_case_events(game_id,week,player_id,actor,decision,note)
    VALUES(w.game_id,w.tournament_week_start,w.player_id,owner_id,
      CASE WHEN w.status IN ('provisional','claim_started') THEN 'expired' ELSE 'disqualified' END,reset_note)
    ON CONFLICT DO NOTHING;
   END IF;
  END IF;
 END LOOP;
 PERFORM set_config('app.rtw_owner_final_payment','',true);
 INSERT INTO private.flappy_prize_winner_case_events(week,player_id,actor,decision,note)
 SELECT week,player_id,owner_id,'rejected',reset_note FROM private.flappy_prize_winner_cases
 WHERE week<private.weekly_prize_first_week() AND state IN ('pending_review','needs_additional_review');
 UPDATE private.flappy_prize_winner_cases SET state='rejected',review_actor=owner_id,reviewed_at=clock_timestamp(),review_note=reset_note,updated_at=clock_timestamp()
 WHERE week<private.weekly_prize_first_week() AND state IN ('pending_review','needs_additional_review');
 INSERT INTO private.flappy_winner_case_events(week,player_id,actor,decision,note)
 SELECT week,player_id,owner_id,'rejected',reset_note FROM private.flappy_winner_cases
 WHERE week<private.weekly_prize_first_week() AND state IN ('pending_review','needs_additional_review');
 UPDATE private.flappy_winner_cases SET state='rejected',review_actor=owner_id,reviewed_at=clock_timestamp(),review_note=reset_note,updated_at=clock_timestamp()
 WHERE week<private.weekly_prize_first_week() AND state IN ('pending_review','needs_additional_review');
 INSERT INTO private.jumping_race_prize_winner_case_events(week,player_id,actor,decision,note)
 SELECT week,player_id,owner_id,'rejected',reset_note FROM private.jumping_race_prize_winner_cases
 WHERE week<private.weekly_prize_first_week() AND state IN ('pending_review','needs_additional_review');
 UPDATE private.jumping_race_prize_winner_cases SET state='rejected',review_actor=owner_id,reviewed_at=clock_timestamp(),review_note=reset_note,updated_at=clock_timestamp()
 WHERE week<private.weekly_prize_first_week() AND state IN ('pending_review','needs_additional_review');
 IF EXISTS(SELECT 1 FROM public.prize_balances WHERE available_cents<>0)
 OR EXISTS(SELECT 1 FROM public.provisional_winners WHERE status IN ('provisional','claim_started','under_review','verified','approved_for_payment'))
 OR EXISTS(SELECT 1 FROM private.flappy_prize_winner_cases WHERE state IN ('pending_review','needs_additional_review'))
 OR EXISTS(SELECT 1 FROM private.flappy_winner_cases WHERE state IN ('pending_review','needs_additional_review'))
 OR EXISTS(SELECT 1 FROM private.jumping_race_prize_winner_cases WHERE state IN ('pending_review','needs_additional_review'))
 THEN RAISE EXCEPTION 'Reset did not reconcile every balance and pending award'; END IF;
END $reset$;

