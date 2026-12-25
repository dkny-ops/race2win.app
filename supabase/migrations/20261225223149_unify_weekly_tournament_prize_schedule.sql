-- Single database schedule for new weekly tournament prizes ($5/$3/$2).
-- Historical awarded amounts and ledger entries are immutable; no backfill here.
CREATE OR REPLACE FUNCTION private.weekly_tournament_prize_cents(p_rank bigint)
RETURNS integer
LANGUAGE sql
IMMUTABLE STRICT
SET search_path TO ''
AS $schedule$
  SELECT CASE p_rank WHEN 1 THEN 500 WHEN 2 THEN 300 WHEN 3 THEN 200 ELSE NULL END;
$schedule$;
REVOKE ALL ON FUNCTION private.weekly_tournament_prize_cents(bigint) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.guard_weekly_tournament_prize_amount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $guard$
DECLARE expected integer;
BEGIN
  -- Old financial records remain readable and unchanged. Check new awards
  -- and new approvals; never rewrite or silently adjust a historical credit.
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status OR NEW.status <> 'approved_for_payment' THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.award_type = 'weekly_tournament' AND NEW.allocation_status = 'allocated'
    AND EXISTS (SELECT 1 FROM public.games g WHERE g.id = NEW.game_id
                AND g.slug IN ('race-to-win','flappy-race','jumping-race')) THEN
    expected := private.weekly_tournament_prize_cents(NEW.rank_position);
    IF expected IS NULL OR NEW.amount_cents IS DISTINCT FROM expected THEN
      RAISE EXCEPTION 'Weekly tournament prize does not match the official 5/3/2 schedule.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION private.guard_weekly_tournament_prize_amount() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.rtw_prepare_previous_week_candidates()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare week date:=date_trunc('week',now() at time zone 'America/New_York')::date-7; game uuid;
begin
 select id into game from public.games where slug='race-to-win';
 if game is null then return; end if;
 perform pg_advisory_xact_lock(hashtextextended('rtw-candidates:'||week::text,0));
 insert into public.provisional_winners(game_id,player_id,tournament_week_start,award_type,rank_position,amount_cents,allocation_status,claim_deadline_at)
 select game,c.player_id,week,'weekly_tournament',c.rank_position,
 private.weekly_tournament_prize_cents(c.rank_position),'allocated',((week+14)::timestamp at time zone 'America/New_York')
 from private.rtw_effective_winner_candidates(week) c on conflict do nothing;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rtw_admin_reject_winner_candidate(p_actor uuid, p_week date, p_player uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare candidate record; game uuid; winner uuid; state text;
begin
 if not exists(select 1 from private.admin_users where user_id=p_actor and is_active) then
   raise exception 'Administrator required' using errcode='42501'; end if;
 if p_note is null or char_length(btrim(p_note)) not between 1 and 500 then raise exception 'Reason required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('rtw-candidates:'||p_week::text,0));
 select id into game from public.games where slug='race-to-win';
 if exists(select 1 from private.rtw_winner_case_events where game_id=game and week=p_week and player_id=p_player and decision='disqualified') then return; end if;
 select * into candidate from private.rtw_effective_winner_candidates(p_week) where player_id=p_player;
 if not found then raise exception 'Not a current candidate'; end if;
 insert into public.provisional_winners(game_id,player_id,tournament_week_start,award_type,rank_position,amount_cents,allocation_status,claim_deadline_at)
 values(game,p_player,p_week,'weekly_tournament',candidate.rank_position,
 private.weekly_tournament_prize_cents(candidate.rank_position),'allocated',((p_week+14)::timestamp at time zone 'America/New_York'))
 on conflict do nothing;
 select id,status into winner,state from public.provisional_winners where game_id=game and player_id=p_player and tournament_week_start=p_week and award_type='weekly_tournament' for update;
 -- Financial commitments need the existing reversal workflow, never silently
 -- create a substitute award while an earlier credit or payment remains.
 if state in ('approved_for_payment','paid') then raise exception 'Financial review required'; end if;
 perform public.rtw_admin_transition_winner(p_actor,winner,'disqualified',p_note);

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

CREATE OR REPLACE FUNCTION public.flappy_admin_allocate_prize(p_actor uuid, p_week date, p_player uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p private.flappy_prize_program%rowtype; c record; v_game uuid; v_amount integer; v_winner public.provisional_winners%rowtype;
begin
 if not exists(select 1 from private.admin_users a join auth.users u on u.id=a.user_id where a.user_id=p_actor and a.is_active and lower(u.email)=lower('racetowinapp@gmail.com') and u.email_confirmed_at is not null)
 or p_week is null or extract(isodow from p_week)<>1 or p_player is null or p_note is null or length(btrim(p_note)) not between 1 and 500
 then raise exception 'Prize allocation unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended('flappy:prize:week:'||p_week::text,0));
 select * into p from private.flappy_prize_program where singleton and enabled for update;
 if not found or p_week<p.inaugural_week_start then raise exception 'Prize period unavailable'; end if;
 select * into c from private.flappy_prize_effective_candidates(p_week) where player_id=p_player and effective_rank between 1 and 3;
 if not found or c.state<>'approved' then raise exception 'Candidate approval unavailable'; end if;
 v_amount:=private.weekly_tournament_prize_cents(c.effective_rank);
 if v_amount is null then raise exception 'Prize allocation unavailable'; end if;
 select id into v_game from public.games where slug='flappy-race' and status='active';
 if v_game is null then raise exception 'Game unavailable'; end if;
 select * into v_winner from public.provisional_winners where game_id=v_game and tournament_week_start=p_week and award_type='weekly_tournament' and player_id=p_player for update;
 if not found then
  insert into public.provisional_winners(game_id,player_id,tournament_week_start,award_type,rank_position,amount_cents,allocation_status,status,claim_deadline_at,admin_note)
  values(v_game,p_player,p_week,'weekly_tournament',c.effective_rank,v_amount,'allocated','provisional',clock_timestamp()+interval '90 days','FlappyRace inaugural/weekly prize: '||left(btrim(p_note),420)) returning * into v_winner;
 elsif v_winner.rank_position is distinct from c.effective_rank or v_winner.amount_cents is distinct from v_amount or v_winner.allocation_status<>'allocated' then raise exception 'Existing allocation conflict';
 end if;
 if v_winner.status='approved_for_payment' then return jsonb_build_object('winnerId',v_winner.id,'amountCents',v_amount,'idempotent',true,'paymentsEnabled',false); end if;
 if v_winner.status not in ('provisional','verified') then raise exception 'Existing award state unavailable'; end if;
 if v_winner.status='provisional' then
  perform public.rtw_admin_transition_winner(p_actor,v_winner.id,'under_review','FlappyRace approved candidate entered financial review.');
  perform public.rtw_admin_transition_winner(p_actor,v_winner.id,'verified','FlappyRace candidate approved after manual review.');
 end if;
 perform public.rtw_admin_transition_winner(p_actor,v_winner.id,'approved_for_payment','FlappyRace financial credit approved by owner.');
 insert into private.flappy_prize_winner_case_events(week,player_id,actor,decision,note) values(p_week,p_player,p_actor,'financial_credit_approved',btrim(p_note));
 return jsonb_build_object('winnerId',v_winner.id,'amountCents',v_amount,'idempotent',false,'paymentsEnabled',false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.jr_admin_allocate_prize(p_actor uuid, p_week date, p_player uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p private.jumping_race_prize_program%rowtype;
declare c record;
declare v_game uuid;
declare v_amount integer;
declare v_winner public.provisional_winners%rowtype;
begin
  if not private.jr_is_confirmed_financial_owner(p_actor)
     or p_week is null or extract(isodow from p_week) <> 1 or p_player is null
     or p_note is null or length(btrim(p_note)) not between 1 and 500 then
    raise exception 'Prize allocation unavailable' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('jumping-race:prize:week:' || p_week::text, 0));
  select * into p from private.jumping_race_prize_program where singleton and enabled for update;
  if not found or p_week < p.inaugural_week_start then
    raise exception 'Prize period unavailable' using errcode = 'P0001';
  end if;
  select * into c from private.jr_prize_effective_candidates(p_week)
  where player_id = p_player and effective_rank between 1 and 3;
  if not found or c.state <> 'approved' then
    raise exception 'Candidate approval unavailable' using errcode = 'P0001';
  end if;
  v_amount := private.weekly_tournament_prize_cents(c.effective_rank);
  if v_amount is null then raise exception 'Prize allocation unavailable' using errcode = 'P0001'; end if;
  select id into v_game from public.games where slug = 'jumping-race' and status = 'active';
  if v_game is null then raise exception 'Game unavailable' using errcode = 'P0001'; end if;
  select * into v_winner from public.provisional_winners
  where game_id = v_game and tournament_week_start = p_week
    and award_type = 'weekly_tournament' and player_id = p_player for update;
  if not found then
    insert into public.provisional_winners
      (game_id, player_id, tournament_week_start, award_type, rank_position, amount_cents,
       allocation_status, status, claim_deadline_at, admin_note)
    values
      (v_game, p_player, p_week, 'weekly_tournament', c.effective_rank, v_amount,
       'allocated', 'provisional', clock_timestamp() + interval '90 days',
       'Jumping Race weekly prize: ' || left(btrim(p_note), 420))
    returning * into v_winner;
  elsif v_winner.rank_position is distinct from c.effective_rank
     or v_winner.amount_cents is distinct from v_amount
     or v_winner.allocation_status <> 'allocated' then
    raise exception 'Existing allocation conflict' using errcode = '23514';
  end if;
  if v_winner.status = 'approved_for_payment' then
    return jsonb_build_object('winnerId', v_winner.id, 'amountCents', v_amount,
      'idempotent', true, 'paymentsEnabled', false);
  end if;
  if v_winner.status not in ('provisional', 'verified') then
    raise exception 'Existing award state unavailable' using errcode = 'P0001';
  end if;
  if v_winner.status = 'provisional' then
    perform public.rtw_admin_transition_winner(p_actor, v_winner.id, 'under_review',
      'Jumping Race approved candidate entered financial review.');
    perform public.rtw_admin_transition_winner(p_actor, v_winner.id, 'verified',
      'Jumping Race candidate approved after manual review.');
  end if;
  perform public.rtw_admin_transition_winner(p_actor, v_winner.id, 'approved_for_payment',
    'Jumping Race financial credit approved by owner.');
  insert into private.jumping_race_prize_winner_case_events (week, player_id, actor, decision, note)
  values (p_week, p_player, p_actor, 'financial_credit_approved', btrim(p_note));
  return jsonb_build_object('winnerId', v_winner.id, 'amountCents', v_amount,
    'idempotent', false, 'paymentsEnabled', false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.flappy_player_winner_contact(p_player uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((
   select jsonb_build_object('week',c.week,'rankPosition',ec.effective_rank,
     'prizeCents',private.weekly_tournament_prize_cents(ec.effective_rank))
   from private.flappy_prize_winner_cases c
   join private.flappy_prize_effective_candidates(c.week) ec on ec.player_id=c.player_id
   join private.flappy_week_closures closure on closure.week=c.week
   join private.flappy_prize_program program on program.singleton and program.enabled
   where c.player_id=p_player and c.state in ('pending_review','needs_additional_review','approved')
     and ec.effective_rank between 1 and 3
     and not exists (
       select 1 from public.provisional_winners w join public.games g on g.id=w.game_id
       where w.player_id=p_player and w.tournament_week_start=c.week and g.slug='flappy-race'
         and w.award_type='weekly_tournament' and w.status in ('approved_for_payment','paid')
     )
   order by c.week desc limit 1
 ),'{}'::jsonb)
$function$;

-- Test the shared schedule and guard on a temporary table, not player data.
DO $verify$
DECLARE g record; rank_index integer; expected integer; rejected boolean;
BEGIN
  IF private.weekly_tournament_prize_cents(1) <> 500
     OR private.weekly_tournament_prize_cents(2) <> 300
     OR private.weekly_tournament_prize_cents(3) <> 200
     OR private.weekly_tournament_prize_cents(4) IS NOT NULL
     OR private.weekly_tournament_prize_cents(NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Weekly prize schedule regression';
  END IF;
  CREATE TEMP TABLE rtw_prize_schedule_fixture (
    game_id uuid NOT NULL, award_type text NOT NULL, allocation_status text NOT NULL,
    rank_position integer, amount_cents integer, status text NOT NULL
  ) ON COMMIT DROP;
  -- Simulate legacy rows before installing the guard on this scratch table.
  INSERT INTO pg_temp.rtw_prize_schedule_fixture
    SELECT id,'weekly_tournament','allocated',1,1500,'verified'
    FROM public.games WHERE slug IN ('race-to-win','flappy-race','jumping-race');
  CREATE TRIGGER rtw_prize_schedule_fixture_guard
    BEFORE INSERT OR UPDATE OF status ON pg_temp.rtw_prize_schedule_fixture
    FOR EACH ROW EXECUTE FUNCTION private.guard_weekly_tournament_prize_amount();
  IF (SELECT count(*) FROM public.games WHERE slug IN ('race-to-win','flappy-race','jumping-race')) <> 3 THEN
    RAISE EXCEPTION 'Official game configuration unavailable';
  END IF;
  FOR g IN SELECT id FROM public.games WHERE slug IN ('race-to-win','flappy-race','jumping-race') LOOP
    FOR rank_index IN 1..3 LOOP
      expected := CASE rank_index WHEN 1 THEN 500 WHEN 2 THEN 300 WHEN 3 THEN 200 END;
      INSERT INTO pg_temp.rtw_prize_schedule_fixture VALUES(g.id,'weekly_tournament','allocated',rank_index,expected,'provisional');
      rejected := false;
      BEGIN
        INSERT INTO pg_temp.rtw_prize_schedule_fixture VALUES(g.id,'weekly_tournament','allocated',rank_index,1500,'provisional');
      EXCEPTION WHEN check_violation THEN rejected := true;
      END;
      IF NOT rejected THEN RAISE EXCEPTION 'Incorrect prize amount was accepted'; END IF;
    END LOOP;
    rejected := false;
    BEGIN
      UPDATE pg_temp.rtw_prize_schedule_fixture SET status='approved_for_payment'
      WHERE game_id=g.id AND amount_cents=1500;
    EXCEPTION WHEN check_violation THEN rejected := true;
    END;
    IF NOT rejected THEN RAISE EXCEPTION 'Legacy incorrect amount could be newly approved'; END IF;
    UPDATE pg_temp.rtw_prize_schedule_fixture SET status='approved_for_payment'
      WHERE game_id=g.id AND amount_cents<>1500;
  END LOOP;
  IF (SELECT count(*) FROM pg_temp.rtw_prize_schedule_fixture WHERE status='approved_for_payment') <> 9 THEN
    RAISE EXCEPTION 'Correct prizes did not pass guard';
  END IF;
END;
$verify$;

CREATE TRIGGER rtw_guard_weekly_tournament_prize_amount
BEFORE INSERT OR UPDATE OF status ON public.provisional_winners
FOR EACH ROW EXECUTE FUNCTION private.guard_weekly_tournament_prize_amount();
