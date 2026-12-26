-- Public-facing previous-week winners are official frozen/effective candidates,
-- never raw practice rankings. Only the server role may call this selector.
CREATE FUNCTION public.rtw_read_official_last_week_winners(p_game_slug text,p_week date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 WITH target AS (
  SELECT id,slug FROM public.games
  WHERE slug=p_game_slug AND status='active'
    AND slug IN ('race-to-win','flappy-race','jumping-race')
    AND p_week= date_trunc('week',now() AT TIME ZONE 'America/New_York')::date-7
    AND p_week>=private.weekly_prize_first_week()
    AND now()>=private.weekly_prize_launch_at()
 ), candidates AS (
   SELECT g.id,c.player_id,c.rank_position::integer AS rank,c.weekly_total_score AS total
   FROM target g CROSS JOIN LATERAL private.rtw_effective_winner_candidates(p_week) c
   WHERE g.slug='race-to-win' AND c.tie_break_status='resolved'
   UNION ALL
   SELECT g.id,c.player_id,c.effective_rank,c.weekly_total
   FROM target g CROSS JOIN LATERAL private.flappy_prize_effective_candidates(p_week) c
   WHERE g.slug='flappy-race'
    AND EXISTS(SELECT 1 FROM private.flappy_prize_program p WHERE p.singleton AND p.enabled AND p_week>=p.inaugural_week_start)
    AND EXISTS(SELECT 1 FROM private.flappy_week_closures cl WHERE cl.week=p_week)
   UNION ALL
   SELECT g.id,c.player_id,c.effective_rank,c.weekly_total
   FROM target g CROSS JOIN LATERAL private.jr_prize_effective_candidates(p_week) c
   WHERE g.slug='jumping-race'
    AND EXISTS(SELECT 1 FROM private.jumping_race_prize_program p WHERE p.singleton AND p.enabled AND p_week>=p.inaugural_week_start)
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'rank',c.rank,'username',p.username,'weeklyTotal',c.total,
  'amountCents',private.weekly_tournament_prize_cents(c.rank),
  'awardStatus',w.status) ORDER BY c.rank),'[]'::jsonb)
 FROM candidates c
 JOIN public.profiles p ON p.user_id=c.player_id
 LEFT JOIN public.provisional_winners w ON w.game_id=c.id AND w.player_id=c.player_id
   AND w.tournament_week_start=p_week AND w.award_type='weekly_tournament'
   AND w.rank_position=c.rank AND w.allocation_status='allocated'
   AND w.status NOT IN ('expired','disqualified')
 WHERE c.rank BETWEEN 1 AND 3 AND p.username IS NOT NULL AND char_length(p.username) BETWEEN 1 AND 40;
$$;
REVOKE ALL ON FUNCTION public.rtw_read_official_last_week_winners(text,date) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rtw_read_official_last_week_winners(text,date) TO service_role;

