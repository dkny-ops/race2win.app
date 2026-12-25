-- Isolated, synthetic PostgreSQL fixture. Minimal columns for the production selectors and settlement functions; not a production migration.
create schema private; create schema auth;
create role anon; create role authenticated; create role service_role;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create table private.admin_users(user_id uuid primary key,is_active boolean);
create table public.games(id uuid primary key,slug text unique,status text default 'active');
create table public.weekly_tournament_totals(game_id uuid,player_id uuid,tournament_week_start date,rank_position integer,weekly_total_score bigint,tie_break_status text);
create table private.flappy_prize_period_results(week date,player_id uuid,username text,weekly_total bigint,scores integer[],rank_position integer,review_required boolean);
create table private.jumping_race_prize_period_results(like private.flappy_prize_period_results);
create table private.flappy_prize_program(singleton boolean,enabled boolean,inaugural_week_start date);
create table private.jumping_race_prize_program(like private.flappy_prize_program);
create table private.flappy_week_closures(week date);
create table private.flappy_prize_winner_cases(week date,player_id uuid,state text);
create table private.jumping_race_prize_winner_cases(like private.flappy_prize_winner_cases);
create table public.provisional_winners(id uuid primary key default gen_random_uuid(),game_id uuid,player_id uuid,tournament_week_start date,award_type text,rank_position integer,amount_cents integer,allocation_status text,status text,paid_at timestamptz);
create table public.prize_ledger_entries(id uuid primary key default gen_random_uuid(),player_id uuid,game_id uuid,provisional_winner_id uuid,entry_type text,amount_cents integer,reverses_ledger_entry_id uuid,payout_id uuid,reason text,created_by_user_id uuid);
create table public.payout_credit_allocations(payout_id uuid,credit_ledger_entry_id uuid,amount_cents integer,status text);
create table public.prize_balances(player_id uuid primary key,available_cents bigint);
create table public.payouts(id uuid primary key default gen_random_uuid(),player_id uuid,amount_cents integer,status text,paid_at timestamptz,approved_at timestamptz);
create table private.winner_contact_closures(winner_id uuid primary key,closed_by uuid);
create table private.winner_owner_verifications(winner_id uuid primary key,email_checked_at timestamptz,email_checked_by uuid,paid_checked_at timestamptz,paid_checked_by uuid);
create function private.weekly_tournament_prize_cents(p_rank bigint) returns integer language sql immutable strict as $$ select case p_rank when 1 then 500 when 2 then 300 when 3 then 200 else null end $$;
CREATE OR REPLACE FUNCTION private.rtw_effective_winner_candidates(p_week date)
 RETURNS TABLE(player_id uuid, rank_position bigint, weekly_total_score bigint, tie_break_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with eligible as (
   select t.* from public.weekly_tournament_totals t join public.games g on g.id=t.game_id
   where g.slug='race-to-win' and t.tournament_week_start=p_week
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
    where r.week=p_week and r.rank_position is not null and not r.review_required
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
    where r.week = p_week and r.rank_position is not null and not r.review_required
      and coalesce(c.state, 'pending_review') <> 'rejected'
  ), ranked as (
    select e.*, row_number() over (order by e.rank_position, e.player_id) as effective_rank
    from eligible e
  )
  select player_id, username, weekly_total, scores, rank_position, state, effective_rank::integer
  from ranked
$function$;

CREATE OR REPLACE FUNCTION public.rtw_owner_confirm_full_balance_paid(p_actor uuid, p_player uuid, p_winner uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_balance bigint; v_sum bigint; v_game uuid; v_payout uuid; v_count integer;
begin
 if not exists(
   select 1 from private.admin_users a join auth.users u on u.id=a.user_id
   where a.user_id=p_actor and a.is_active and lower(u.email)='racetowinapp@gmail.com' and u.email_confirmed_at is not null
 ) then raise exception 'Owner only' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('rtw:player-finance:'||p_player::text,0));
 if not exists(select 1 from public.provisional_winners where id=p_winner and player_id=p_player and award_type='weekly_tournament' and allocation_status='allocated' and status='approved_for_payment') then raise exception 'Validated winner required' using errcode='22023'; end if;
 select available_cents into v_balance from public.prize_balances where player_id=p_player for update;
 if v_balance is null or v_balance < 2000 or v_balance > 2147483647 then raise exception 'Full eligible balance must be at least $20' using errcode='22023'; end if;
 if exists(select 1 from public.payouts where player_id=p_player and status in ('requested','under_review','approved')) then raise exception 'Active payout request exists' using errcode='22023'; end if;
 select coalesce(sum(credit.amount_cents),0),count(*),(array_agg(credit.game_id))[1] into v_sum,v_count,v_game
 from public.prize_ledger_entries credit join public.provisional_winners w on w.id=credit.provisional_winner_id
 where credit.player_id=p_player and credit.entry_type='credit' and w.player_id=p_player
 and w.status='approved_for_payment' and w.allocation_status='allocated'
 and not exists(select 1 from public.prize_ledger_entries rev where rev.reverses_ledger_entry_id=credit.id)
 and not exists(select 1 from public.payout_credit_allocations a where a.credit_ledger_entry_id=credit.id and a.status in ('held','settled'));
 if v_count=0 or v_sum<>v_balance then raise exception 'Balance and approved credits differ' using errcode='22023'; end if;
 insert into public.payouts(player_id,amount_cents,status,paid_at,approved_at)
 values(p_player,v_balance::integer,'paid',now(),now()) returning id into v_payout;
 insert into public.payout_credit_allocations(payout_id,credit_ledger_entry_id,amount_cents,status)
 select v_payout,credit.id,credit.amount_cents,'settled'
 from public.prize_ledger_entries credit join public.provisional_winners w on w.id=credit.provisional_winner_id
 where credit.player_id=p_player and credit.entry_type='credit' and w.player_id=p_player
 and w.status='approved_for_payment' and w.allocation_status='allocated'
 and not exists(select 1 from public.prize_ledger_entries rev where rev.reverses_ledger_entry_id=credit.id)
 and not exists(select 1 from public.payout_credit_allocations a where a.credit_ledger_entry_id=credit.id and a.status in ('held','settled'));
 insert into public.prize_ledger_entries(player_id,game_id,payout_id,entry_type,amount_cents,reason,created_by_user_id)
 values(p_player,v_game,v_payout,'payout_settlement',-v_balance::integer,'Owner confirmed full balance paid externally',p_actor);
 perform public.rtw_owner_close_winner_contact(p_actor,p_winner);
 return v_balance;
end $function$;

CREATE OR REPLACE FUNCTION public.rtw_owner_confirm_global_paid(p_actor uuid, p_player uuid, p_expected integer)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ declare v_balance bigint; v_winner uuid; v_paid bigint; begin
if not exists(select 1 from private.admin_users a join auth.users u on u.id=a.user_id where a.user_id=p_actor and a.is_active and lower(u.email)='racetowinapp@gmail.com' and u.email_confirmed_at is not null) then raise exception 'Owner only' using errcode='42501'; end if;
perform pg_advisory_xact_lock(hashtextextended('rtw:player-finance:'||p_player::text,0));
select available_cents into v_balance from public.prize_balances where player_id=p_player for update;
if p_expected is null or p_expected<2000 or v_balance is distinct from p_expected then raise exception 'Balance changed or below minimum'; end if;
if exists(select 1 from public.provisional_winners where player_id=p_player and award_type='weekly_tournament' and status in ('provisional','claim_started','under_review','verified')) then raise exception 'Pending prize review'; end if;
select w.id into v_winner from public.provisional_winners w join public.prize_ledger_entries c on c.provisional_winner_id=w.id where w.player_id=p_player and c.player_id=p_player and w.award_type='weekly_tournament' and w.status='approved_for_payment' and w.allocation_status='allocated' and c.entry_type='credit' and not exists(select 1 from public.payout_credit_allocations a where a.credit_ledger_entry_id=c.id and a.status in ('held','settled')) and not exists(select 1 from public.prize_ledger_entries r where r.reverses_ledger_entry_id=c.id) order by w.id limit 1;
if v_winner is null then raise exception 'No approved credit'; end if;
v_paid:=public.rtw_owner_confirm_full_balance_paid(p_actor,p_player,v_winner);
if v_paid is distinct from p_expected::bigint then raise exception 'Settlement mismatch'; end if;
return v_paid; end $function$;

CREATE OR REPLACE FUNCTION public.rtw_owner_close_winner_contact(p_actor uuid, p_winner uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ begin if not exists(select 1 from private.admin_users where user_id=p_actor and is_active) then raise exception 'Unauthorized' using errcode='42501'; end if; if not exists(select 1 from public.provisional_winners where id=p_winner and award_type='weekly_tournament') then raise exception 'Winner unavailable'; end if; insert into private.winner_contact_closures(winner_id,closed_by) values(p_winner,p_actor) on conflict do nothing; insert into private.winner_owner_verifications(winner_id,paid_checked_at,paid_checked_by) values(p_winner,now(),p_actor) on conflict(winner_id) do update set paid_checked_at=coalesce(private.winner_owner_verifications.paid_checked_at,excluded.paid_checked_at),paid_checked_by=coalesce(private.winner_owner_verifications.paid_checked_by,excluded.paid_checked_by); return true; end $function$;
