-- Replace only the hot RTW row-trigger materialization path. Preserve the
-- canonical full-week function for manual rebuild, other games and rollback.
-- No existing runs, score rows, balances, prizes or review history are changed
-- by this migration. All updates occur in the caller's existing transaction.
CREATE FUNCTION private.refresh_rtw_competition_player_day(
  p_game_id uuid,p_player_id uuid,p_day date,p_week_start date
) RETURNS void LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF p_player_id IS NULL OR p_day IS NULL OR p_week_start IS NULL
    OR private.week_start_for_date(p_day) IS DISTINCT FROM p_week_start
    OR NOT EXISTS(SELECT 1 FROM public.games g WHERE g.id=p_game_id AND g.slug='race-to-win') THEN
    RAISE EXCEPTION 'Invalid Race To Win competition scope' USING ERRCODE='22023';
  END IF;

  -- Same game/week lock as the canonical rebuild. Never expose a partially
  -- updated rank to the leadership trigger, prize reconciliation, or readers.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('rtw:competition:week:' || p_game_id::text || ':' || p_week_start::text, 0)
  );

  -- Only this player's changed day can have a different Top 7. The existing
  -- unique run/rank constraints permit replacement after this scoped delete.
  DELETE FROM public.daily_top_scores
  WHERE game_id=p_game_id AND player_id=p_player_id AND tournament_day=p_day
    AND tournament_week_start=p_week_start;

  INSERT INTO public.daily_top_scores
    (game_id,player_id,tournament_day,tournament_week_start,daily_rank,validated_run_id,score)
  SELECT ranked.game_id,ranked.player_id,ranked.tournament_day,ranked.tournament_week_start,
    ranked.daily_rank,ranked.id,ranked.score
  FROM (
    SELECT run.id,run.game_id,run.player_id,run.tournament_day,run.tournament_week_start,run.score,
      row_number() OVER (ORDER BY run.score DESC,run.completed_at ASC,run.id ASC)::smallint AS daily_rank
    FROM public.validated_runs run
    WHERE run.game_id=p_game_id AND run.player_id=p_player_id
      AND run.tournament_day=p_day AND run.tournament_week_start=p_week_start
      AND run.eligibility_status='valid'
      AND (p_week_start < private.weekly_prize_first_week() OR EXISTS (
        SELECT 1 FROM public.game_sessions session
        WHERE session.id=run.game_session_id AND session.game_id=run.game_id
          AND session.user_id=run.player_id AND session.started_at>=private.weekly_prize_launch_at()
      ))
    ORDER BY run.score DESC,run.completed_at ASC,run.id ASC
    LIMIT 7
  ) ranked;

  -- If the last eligible run was removed, remove only that player's total.
  -- Preserve the full score vector (including scores outside each daily Top 7)
  -- because it is the existing canonical tie-break criterion.
  IF NOT EXISTS(SELECT 1 FROM public.daily_top_scores daily
    WHERE daily.game_id=p_game_id AND daily.player_id=p_player_id
      AND daily.tournament_week_start=p_week_start) THEN
    DELETE FROM public.weekly_tournament_totals
    WHERE game_id=p_game_id AND player_id=p_player_id AND tournament_week_start=p_week_start;
  ELSE
    INSERT INTO public.weekly_tournament_totals
      (game_id,player_id,tournament_week_start,weekly_total_score,individual_scores,rank_position,tie_break_status)
    SELECT p_game_id,p_player_id,p_week_start,sum(daily.score)::bigint,
      (SELECT array_agg(run.score ORDER BY run.score DESC,run.completed_at ASC,run.id ASC)
       FROM public.validated_runs run
       WHERE run.game_id=p_game_id AND run.player_id=p_player_id
         AND run.tournament_week_start=p_week_start AND run.eligibility_status='valid'
         AND (p_week_start < private.weekly_prize_first_week() OR EXISTS (
           SELECT 1 FROM public.game_sessions session
           WHERE session.id=run.game_session_id AND session.game_id=run.game_id
             AND session.user_id=run.player_id AND session.started_at>=private.weekly_prize_launch_at()
         ))),
      1,'resolved'
    FROM public.daily_top_scores daily
    WHERE daily.game_id=p_game_id AND daily.player_id=p_player_id AND daily.tournament_week_start=p_week_start
    ON CONFLICT (game_id,player_id,tournament_week_start) DO UPDATE
      SET weekly_total_score=excluded.weekly_total_score,
          individual_scores=excluded.individual_scores,calculated_at=now();
  END IF;

  -- Exact same ordering and tie grouping as the full-week implementation.
  -- Sort already-materialized player totals; write only ranks/tie states that
  -- actually change rather than deleting/reinserting every player's rows.
  WITH ordered AS (
    SELECT total.id,
      row_number() OVER (
        ORDER BY total.weekly_total_score DESC,total.individual_scores DESC,total.player_id ASC
      ) AS computed_rank,
      count(*) OVER (PARTITION BY total.weekly_total_score,total.individual_scores) AS exact_tie_count
    FROM public.weekly_tournament_totals total
    WHERE total.game_id=p_game_id AND total.tournament_week_start=p_week_start
  )
  UPDATE public.weekly_tournament_totals total
  SET rank_position=ordered.computed_rank,
      tie_break_status=CASE WHEN ordered.exact_tie_count>1 THEN 'exact_tie' ELSE 'resolved' END,
      calculated_at=now()
  FROM ordered
  WHERE total.id=ordered.id AND (
    total.rank_position IS DISTINCT FROM ordered.computed_rank OR
    total.tie_break_status IS DISTINCT FROM CASE WHEN ordered.exact_tie_count>1 THEN 'exact_tie' ELSE 'resolved' END
  );

  -- A moved rank can affect somebody else's award; retain the same global
  -- reconciliation and all existing ledger, fraud and leadership triggers.
  PERFORM private.reconcile_stale_competition_winners(p_game_id,p_week_start,'weekly_tournament');
END;
$function$;
REVOKE ALL ON FUNCTION private.refresh_rtw_competition_player_day(uuid,uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.refresh_rtw_competition_player_day(uuid,uuid,date,date) TO service_role;

CREATE OR REPLACE FUNCTION private.after_validated_run_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_game_id uuid; v_week_start date; v_player_id uuid; v_day date; v_observation private.game_session_antifraud_observations%rowtype;
begin
  if tg_op = 'DELETE' then
    v_game_id := old.game_id; v_week_start := old.tournament_week_start;
    v_player_id := old.player_id; v_day := old.tournament_day;
  else
    v_game_id := new.game_id; v_week_start := new.tournament_week_start;
    v_player_id := new.player_id; v_day := new.tournament_day;
    if tg_op = 'INSERT' and new.eligibility_status = 'under_review' then
      select * into v_observation from private.game_session_antifraud_observations where game_session_id = new.game_session_id;
      insert into public.fraud_flags (player_id, game_id, subject_type, subject_id, severity, status, signal_summary, signal_data)
      values (new.player_id, new.game_id, 'validated_run', new.id, 'medium', 'under_review', 'Server-observed anti-automation signals require review.', jsonb_build_object('signal_codes', coalesce(to_jsonb(v_observation.signal_codes), '[]'::jsonb))) on conflict do nothing;
      insert into public.fraud_reviews (subject_type, subject_id, status, decision_note)
      values ('validated_run', new.id, 'under_review', 'Server-observed anti-automation signals require review.') on conflict (subject_type, subject_id) do nothing;
    end if;
  end if;
  if exists(select 1 from public.games g where g.id=v_game_id and g.slug='race-to-win') then
    perform private.refresh_rtw_competition_player_day(v_game_id,v_player_id,v_day,v_week_start);
  else
    perform private.refresh_competition_week(v_game_id,v_week_start);
  end if;
  return null;
end;
$function$;
REVOKE ALL ON FUNCTION private.after_validated_run_change() FROM PUBLIC,anon,authenticated,service_role;

