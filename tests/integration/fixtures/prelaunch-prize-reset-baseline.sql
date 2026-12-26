-- Synthetic extension of the identity integration fixture: production column shapes used by the test reset.
ALTER TABLE private.admin_users ADD COLUMN can_authorize_final_payment boolean default false;
ALTER TABLE public.provisional_winners ADD COLUMN admin_note text,ADD COLUMN claim_deadline_at timestamptz,ADD COLUMN claim_started_at timestamptz,ADD COLUMN reviewed_at timestamptz,ADD COLUMN approved_at timestamptz,ADD COLUMN created_at timestamptz default now(),ADD COLUMN updated_at timestamptz default now();
ALTER TABLE public.prize_balances ADD COLUMN updated_at timestamptz DEFAULT now(), ADD CHECK(available_cents>=0);
ALTER TABLE public.prize_ledger_entries ADD COLUMN created_at timestamptz DEFAULT now(),ADD CHECK(amount_cents<>0);
ALTER TABLE public.payout_credit_allocations ADD COLUMN updated_at timestamptz default now();
ALTER TABLE public.payouts ADD COLUMN requested_at timestamptz DEFAULT now(),ADD COLUMN updated_at timestamptz default now();
ALTER TABLE public.weekly_tournament_totals ADD COLUMN id uuid default gen_random_uuid(),ADD COLUMN individual_scores integer[],ADD COLUMN calculated_at timestamptz;
ALTER TABLE private.flappy_prize_program ADD COLUMN activated_at timestamptz,ADD COLUMN updated_at timestamptz;
ALTER TABLE private.jumping_race_prize_program ADD COLUMN activated_at timestamptz,ADD COLUMN updated_at timestamptz;
ALTER TABLE private.flappy_prize_winner_cases ADD COLUMN review_actor uuid,ADD COLUMN reviewed_at timestamptz,ADD COLUMN review_note text,ADD COLUMN updated_at timestamptz;
ALTER TABLE private.jumping_race_prize_winner_cases ADD COLUMN review_actor uuid,ADD COLUMN reviewed_at timestamptz,ADD COLUMN review_note text,ADD COLUMN updated_at timestamptz;
CREATE TABLE private.flappy_winner_cases(LIKE private.flappy_prize_winner_cases);
CREATE TABLE private.flappy_week_results(LIKE private.flappy_prize_period_results);
CREATE TABLE private.flappy_prize_winner_case_events(week date,player_id uuid,actor uuid,decision text,note text);
CREATE TABLE private.flappy_winner_case_events(LIKE private.flappy_prize_winner_case_events);
CREATE TABLE private.jumping_race_prize_winner_case_events(LIKE private.flappy_prize_winner_case_events);
CREATE TABLE private.rtw_winner_case_events(game_id uuid,week date,player_id uuid,actor uuid,decision text,note text,unique(game_id,week,player_id,decision));
CREATE TABLE public.fraud_flags(player_id uuid,game_id uuid,subject_type text,subject_id uuid,severity text,status text,signal_summary text,created_by_user_id uuid);
CREATE TABLE public.profiles(user_id uuid primary key,username text);
CREATE TABLE private.flappy_runs(player_id uuid,tournament_day date,score integer,session_id uuid,game_id uuid,tournament_week_start date,eligibility text);
CREATE TABLE private.flappy_sessions(id uuid primary key,starts_at timestamptz);
CREATE TABLE private.jumping_race_results(player_id uuid,score integer,finalized_at timestamptz,session_id uuid,result_status text);
CREATE TABLE private.jumping_race_sessions(id uuid primary key,player_id uuid,started_at timestamptz);
CREATE TABLE public.game_sessions(id uuid primary key,user_id uuid,game_id uuid,started_at timestamptz);
CREATE TABLE public.validated_runs(id uuid primary key,game_session_id uuid,game_id uuid,player_id uuid,tournament_day date,tournament_week_start date,score integer,completed_at timestamptz,eligibility_status text);
CREATE TABLE public.daily_top_scores(game_id uuid,player_id uuid,tournament_day date,tournament_week_start date,daily_rank smallint,validated_run_id uuid,score integer);
CREATE TABLE public.weekly_share_results(game_id uuid,tournament_week_start date,player_id uuid,is_winner boolean);
CREATE FUNCTION private.refresh_weekly_share_results(uuid,date) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION private.reconcile_weekly_share_prize_pool(uuid,date,boolean,uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
CREATE OR REPLACE FUNCTION private.guard_prize_balance_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_setting('app.rtw_ledger_write', true) is distinct from 'on' then
    raise exception 'Prize balances are maintained only by the ledger.' using errcode = '42501';
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.apply_prize_ledger_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  perform set_config('app.rtw_ledger_write', 'on', true);

  -- Only a positive event can establish a previously absent balance. If it
  -- does, that initial value already includes the event and must not be added
  -- a second time below.
  insert into public.prize_balances (player_id, available_cents, updated_at)
  select new.player_id, new.amount_cents, now()
  where new.amount_cents > 0
  on conflict (player_id) do nothing;
  if found then
    return new;
  end if;

  -- UPDATE takes a row lock and rechecks the predicate after any concurrent
  -- ledger update. A debit can therefore never drive a balance below zero,
  -- while concurrent credits/debits serialize on the player's balance row.
  update public.prize_balances
  set available_cents = available_cents + new.amount_cents,
      updated_at = now()
  where player_id = new.player_id
    and available_cents + new.amount_cents >= 0;

  if not found then
    raise exception 'Ledger debit exceeds the available prize balance.' using errcode = '23514';
  end if;

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.prevent_prize_ledger_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  raise exception 'Prize ledger entries are append-only.' using errcode = '42501';
end;
$function$;
CREATE OR REPLACE FUNCTION private.protect_provisional_winner()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_owner_id uuid;
begin
  if new.id is distinct from old.id or new.game_id is distinct from old.game_id or new.player_id is distinct from old.player_id
    or new.tournament_week_start is distinct from old.tournament_week_start or new.award_type is distinct from old.award_type
    or new.rank_position is distinct from old.rank_position or new.amount_cents is distinct from old.amount_cents
    or new.allocation_status is distinct from old.allocation_status or new.claim_deadline_at is distinct from old.claim_deadline_at
    or new.created_at is distinct from old.created_at then
    raise exception 'Provisional winner award fields are immutable.' using errcode = '23514';
  end if;
  if new.status is distinct from old.status then
    if (old.status = 'provisional' and new.status not in ('claim_started', 'under_review', 'disqualified', 'expired'))
      or (old.status = 'claim_started' and new.status not in ('under_review', 'verified', 'disqualified', 'expired'))
      or (old.status = 'under_review' and new.status not in ('verified', 'disqualified'))
      or (old.status = 'verified' and new.status not in ('approved_for_payment', 'disqualified'))
      or (old.status = 'approved_for_payment' and new.status not in ('paid', 'disqualified'))
      or old.status in ('paid', 'expired', 'disqualified') then
      raise exception 'Invalid provisional winner state transition.' using errcode = '23514';
    end if;
  end if;
  if new.status = 'paid' and old.status is distinct from 'paid' then
    begin v_owner_id := nullif(current_setting('app.rtw_owner_final_payment', true), '')::uuid;
    exception when invalid_text_representation then v_owner_id := null; end;
    if not exists (select 1 from private.admin_users where user_id = v_owner_id and is_active and can_authorize_final_payment) then
      raise exception 'Owner payment authorization is required.' using errcode = '42501';
    end if;
  end if;
  if new.status = 'claim_started' and new.claim_started_at is null then new.claim_started_at := now(); end if;
  if new.status in ('verified', 'disqualified') and new.reviewed_at is null then new.reviewed_at := now(); end if;
  if new.status = 'approved_for_payment' and new.approved_at is null then new.approved_at := now(); end if;
  if new.status = 'paid' and new.paid_at is null then new.paid_at := now(); end if;
  new.updated_at := now(); return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.flag_paid_winner_for_review(p_winner provisional_winners, p_actor_user_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  insert into public.fraud_flags (
    player_id, game_id, subject_type, subject_id, severity, status, signal_summary, created_by_user_id
  )
  select
    p_winner.player_id,
    p_winner.game_id,
    'provisional_winner',
    p_winner.id,
    'high',
    'under_review',
    'A paid prize may be affected by a later competition correction.',
    p_actor_user_id
  where not exists (
    select 1 from public.fraud_flags as flag
    where flag.subject_type = 'provisional_winner'
      and flag.subject_id = p_winner.id
      and flag.status in ('open', 'under_review', 'confirmed')
  );
end;
$function$;
CREATE OR REPLACE FUNCTION private.release_unsettled_payout_holds(p_player_id uuid, p_credit_ledger_entry_id uuid, p_actor_user_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_payout public.payouts%rowtype;
begin
  for v_payout in
    select payout.*
    from public.payouts as payout
    where payout.player_id = p_player_id
      and payout.status <> 'paid'
      and exists (
        select 1 from public.prize_ledger_entries as hold
        where hold.payout_id = payout.id and hold.entry_type = 'payout_hold'
      )
      and exists (
        select 1 from public.payout_credit_allocations as allocation
        where allocation.payout_id = payout.id
          and allocation.credit_ledger_entry_id = p_credit_ledger_entry_id
          and allocation.status = 'held'
      )
      and not exists (
        select 1 from public.prize_ledger_entries as settled
        where settled.payout_id = payout.id
          and settled.entry_type in ('payout_release', 'payout_settlement')
      )
    order by payout.requested_at, payout.id
    for update
  loop
    if exists (
      select 1 from public.prize_ledger_entries as hold
      where hold.payout_id = v_payout.id and hold.entry_type = 'payout_hold'
    ) then
      update public.payout_credit_allocations
      set status = 'released', updated_at = now()
      where payout_id = v_payout.id and status = 'held';

      update public.payouts
      set status = case
            when status in ('requested', 'under_review', 'approved') then 'cancelled'
            else status
          end,
          updated_at = now()
      where id = v_payout.id;

      insert into public.prize_ledger_entries (
        player_id, game_id, payout_id, entry_type, amount_cents, reason, created_by_user_id
      )
      select
        p_player_id,
        hold.game_id,
        v_payout.id,
        'payout_release',
        -sum(hold.amount_cents)::integer,
        'Unpaid payout hold released for a competition correction',
        p_actor_user_id
      from public.prize_ledger_entries as hold
      where hold.payout_id = v_payout.id and hold.entry_type = 'payout_hold'
      group by hold.game_id;
    end if;
  end loop;
end;
$function$;
CREATE OR REPLACE FUNCTION private.reverse_provisional_winner_credit(p_winner_id uuid, p_actor_user_id uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_winner public.provisional_winners%rowtype;
  v_credit public.prize_ledger_entries%rowtype;
begin
  select * into v_winner
  from public.provisional_winners
  where id = p_winner_id
  for update;
  if not found then raise exception 'Winner record unavailable.' using errcode = 'P0002'; end if;

  -- Every ledger allocation or correction for a player obtains this lock
  -- before locking credit rows. It gives claims and reversals one lock order.
  perform pg_advisory_xact_lock(hashtextextended('rtw:player-finance:' || v_winner.player_id::text, 0));

  select * into v_credit
  from public.prize_ledger_entries
  where provisional_winner_id = p_winner_id and entry_type = 'credit'
  for update;
  if not found then return true; end if;

  if exists (
    select 1 from public.prize_ledger_entries
    where reverses_ledger_entry_id = v_credit.id
  ) then
    return true;
  end if;

  if exists (
    select 1
    from public.payout_credit_allocations as allocation
    join public.payouts as payout on payout.id = allocation.payout_id
    where allocation.credit_ledger_entry_id = v_credit.id
      and payout.status = 'paid'
  ) then
    perform private.flag_paid_winner_for_review(v_winner, p_actor_user_id);
    return false;
  end if;

  -- Lock order matches balance-claim creation: player balance first, then
  -- payout rows. This prevents a claim from racing a correction.
  perform 1
  from public.prize_balances
  where player_id = v_winner.player_id
  for update;
  perform private.release_unsettled_payout_holds(v_winner.player_id, v_credit.id, p_actor_user_id);

  insert into public.prize_ledger_entries (
    player_id, game_id, provisional_winner_id, reverses_ledger_entry_id,
    entry_type, amount_cents, reason, created_by_user_id
  )
  values (
    v_winner.player_id,
    v_winner.game_id,
    v_winner.id,
    v_credit.id,
    'credit_reversal',
    -v_credit.amount_cents,
    'Competition correction reversed an unpaid approved prize',
    p_actor_user_id
  );
  return true;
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
CREATE TRIGGER prize_balance_guard BEFORE INSERT OR UPDATE ON public.prize_balances FOR EACH ROW EXECUTE FUNCTION private.guard_prize_balance_write();
CREATE TRIGGER prize_ledger_apply_balance AFTER INSERT ON public.prize_ledger_entries FOR EACH ROW EXECUTE FUNCTION private.apply_prize_ledger_entry();
CREATE TRIGGER prize_ledger_prevent_mutation BEFORE UPDATE OR DELETE ON public.prize_ledger_entries FOR EACH ROW EXECUTE FUNCTION private.prevent_prize_ledger_mutation();
CREATE TRIGGER provisional_winners_protect_state BEFORE UPDATE ON public.provisional_winners FOR EACH ROW EXECUTE FUNCTION private.protect_provisional_winner();

