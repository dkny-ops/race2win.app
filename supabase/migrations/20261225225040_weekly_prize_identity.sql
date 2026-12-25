-- One owner-attested email-code comparison per player, game and weekly award.
-- No historical data is migrated, credited, paid or deleted.
create table private.weekly_prize_identity_checks (
  game_id uuid not null references public.games(id) on delete restrict,
  week_start date not null check (extract(isodow from week_start)=1),
  player_id uuid not null,
  checked_by uuid not null,
  checked_at timestamptz not null default clock_timestamp(),
  primary key(game_id,week_start,player_id)
);
alter table private.weekly_prize_identity_checks enable row level security;
revoke all on private.weekly_prize_identity_checks from public,anon,authenticated,service_role;

-- Reuse existing frozen/effective candidate selectors, not browser scores.
create function private.weekly_prize_candidates_for_player(p_player uuid)
returns table(game_id uuid,game_slug text,week_start date,rank_position integer)
language sql stable security definer set search_path='' as $$
 with seeds as (
  select distinct g.id, g.slug,t.tournament_week_start as week
    from public.weekly_tournament_totals t join public.games g on g.id=t.game_id
   where g.slug='race-to-win' and g.status='active' and t.player_id=p_player
  union all
  select distinct g.id,g.slug,r.week from private.flappy_prize_period_results r
    cross join public.games g
    join private.flappy_prize_program p on p.singleton and p.enabled and r.week>=p.inaugural_week_start
    join private.flappy_week_closures k on k.week=r.week
   where g.slug='flappy-race' and g.status='active' and r.player_id=p_player
  union all
  select distinct g.id,g.slug,r.week from private.jumping_race_prize_period_results r
    cross join public.games g
    join private.jumping_race_prize_program p on p.singleton and p.enabled and r.week>=p.inaugural_week_start
   where g.slug='jumping-race' and g.status='active' and r.player_id=p_player
 ), candidates as (
  select s.id,s.slug,s.week,c.rank_position::integer as rank
    from seeds s cross join lateral private.rtw_effective_winner_candidates(s.week) c
   where s.slug='race-to-win' and c.player_id=p_player and c.tie_break_status='resolved'
  union all
  select s.id,s.slug,s.week,c.effective_rank from seeds s
    cross join lateral private.flappy_prize_effective_candidates(s.week) c
   where s.slug='flappy-race' and c.player_id=p_player
  union all
  select s.id,s.slug,s.week,c.effective_rank from seeds s
    cross join lateral private.jr_prize_effective_candidates(s.week) c
   where s.slug='jumping-race' and c.player_id=p_player
 )
 select c.id,c.slug,c.week,c.rank from candidates c
 where c.rank between 1 and 3
 and c.week<date_trunc('week',now() at time zone 'America/New_York')::date
 and not exists (
  select 1 from public.provisional_winners w where w.game_id=c.id and w.player_id=p_player
   and w.tournament_week_start=c.week and w.award_type='weekly_tournament'
   and (w.status in ('disqualified','expired','paid') or w.paid_at is not null
     or w.allocation_status<>'allocated' or w.rank_position is distinct from c.rank
     or w.amount_cents is distinct from private.weekly_tournament_prize_cents(c.rank)
     or exists(select 1 from public.prize_ledger_entries l join public.payout_credit_allocations a on a.credit_ledger_entry_id=l.id
        where l.provisional_winner_id=w.id and l.entry_type='credit' and a.status='settled'))
 );
$$;
revoke all on function private.weekly_prize_candidates_for_player(uuid) from public,anon,authenticated,service_role;

create function private.weekly_prize_identity_verified(p_game uuid,p_week date,p_player uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.weekly_prize_identity_checks v
   where v.game_id=p_game and v.week_start=p_week and v.player_id=p_player);
$$;
revoke all on function private.weekly_prize_identity_verified(uuid,date,uuid) from public,anon,authenticated,service_role;

-- Same owner identity used by existing prize administration. No client-provided actor.
create function public.rtw_weekly_prize_identity(p_actor uuid,p_game text,p_week date,p_player uuid,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
 declare v_game uuid; v_rank integer; v_checked timestamptz;
 begin
 if not exists (select 1 from private.admin_users a join auth.users u on u.id=a.user_id
     where a.user_id=p_actor and a.is_active and lower(u.email)='racetowinapp@gmail.com' and u.email_confirmed_at is not null)
 then raise exception 'Owner only' using errcode='42501'; end if;
 if p_game not in ('race-to-win','flappy-race','jumping-race') or p_week is null
    or extract(isodow from p_week)<>1 or p_player is null or p_confirm is null
 then raise exception 'Invalid prize case' using errcode='22023'; end if;
 select id into v_game from public.games where slug=p_game and status='active';
 if p_confirm then
   -- Serialize with the game's review/credit operations and the player's payment lock.
   if p_game='race-to-win' then perform pg_advisory_xact_lock(hashtextextended('rtw-candidates:'||p_week::text,0));
   elsif p_game='flappy-race' then perform pg_advisory_xact_lock(hashtextextended('flappy:prize:week:'||p_week::text,0));
   else perform pg_advisory_xact_lock(hashtextextended('jumping-race:prize:week:'||p_week::text,0)); end if;
   perform pg_advisory_xact_lock(hashtextextended('rtw:player-finance:'||p_player::text,0));
 end if;
 select c.rank_position into v_rank from private.weekly_prize_candidates_for_player(p_player) c
   where c.game_id=v_game and c.week_start=p_week;
 if p_confirm then
   if v_rank is null then raise exception 'Eligible weekly candidate required' using errcode='22023'; end if;
   if not exists(select 1 from auth.users where id=p_player and email_confirmed_at is not null)
     then raise exception 'Confirmed player email required' using errcode='22023'; end if;
   insert into private.weekly_prize_identity_checks(game_id,week_start,player_id,checked_by)
   values(v_game,p_week,p_player,p_actor) on conflict do nothing;
 end if;
 select checked_at into v_checked from private.weekly_prize_identity_checks
   where game_id=v_game and week_start=p_week and player_id=p_player;
 return jsonb_build_object('eligible',v_rank is not null,'verified',v_checked is not null,'checkedAt',v_checked);
 end;
$$;
revoke all on function public.rtw_weekly_prize_identity(uuid,text,date,uuid,boolean) from public,anon,authenticated;
grant execute on function public.rtw_weekly_prize_identity(uuid,text,date,uuid,boolean) to service_role;

-- All new credits must have their own persisted manual identity verification.
create function private.guard_weekly_prize_identity_credit()
returns trigger language plpgsql security definer set search_path='' as $$
 declare w public.provisional_winners%rowtype;
 begin
 if new.entry_type='credit' and new.provisional_winner_id is not null then
   select * into w from public.provisional_winners where id=new.provisional_winner_id;
   if w.award_type='weekly_tournament' and exists(select 1 from public.games g where g.id=w.game_id and g.slug in ('race-to-win','flappy-race','jumping-race'))
       and not private.weekly_prize_identity_verified(w.game_id,w.tournament_week_start,w.player_id)
   then raise exception 'Weekly prize identity verification required' using errcode='23514'; end if;
 end if;
 return new;
 end;
$$;
revoke all on function private.guard_weekly_prize_identity_credit() from public,anon,authenticated,service_role;
create trigger rtw_guard_weekly_prize_identity_credit before insert on public.prize_ledger_entries
for each row execute function private.guard_weekly_prize_identity_credit();

-- Independently safeguard every credit consumed in a payout, including old unpaid credits.
create function private.guard_weekly_prize_identity_settlement()
returns trigger language plpgsql security definer set search_path='' as $$
 declare w public.provisional_winners%rowtype;
 begin
 if new.status='settled' then
   select pw.* into w from public.prize_ledger_entries l join public.provisional_winners pw on pw.id=l.provisional_winner_id
   where l.id=new.credit_ledger_entry_id and l.entry_type='credit';
   if w.award_type='weekly_tournament' and exists(select 1 from public.games g where g.id=w.game_id and g.slug in ('race-to-win','flappy-race','jumping-race'))
      and (not private.weekly_prize_identity_verified(w.game_id,w.tournament_week_start,w.player_id)
        or w.amount_cents is distinct from private.weekly_tournament_prize_cents(w.rank_position))
   then raise exception 'Verified weekly prize required for payment' using errcode='23514'; end if;
 end if;
 return new;
 end;
$$;
revoke all on function private.guard_weekly_prize_identity_settlement() from public,anon,authenticated,service_role;
create trigger rtw_guard_weekly_prize_identity_settlement before insert or update of status on public.payout_credit_allocations
for each row execute function private.guard_weekly_prize_identity_settlement();

-- Readiness is a shared read-only calculation; no payout is initiated.
create function private.weekly_prize_payment_ready(p_player uuid)
returns boolean language sql stable security definer set search_path='' as $$
 with eligible as (
 select l.amount_cents,l.id,w.award_type,w.game_id,w.tournament_week_start,w.player_id,
   w.rank_position,w.amount_cents as award_cents
 from public.prize_ledger_entries l join public.provisional_winners w on w.id=l.provisional_winner_id
 where l.player_id=p_player and w.player_id=p_player and l.entry_type='credit'
  and w.status='approved_for_payment' and w.allocation_status='allocated'
  and not exists(select 1 from public.prize_ledger_entries r where r.reverses_ledger_entry_id=l.id)
  and not exists(select 1 from public.payout_credit_allocations a where a.credit_ledger_entry_id=l.id and a.status in ('held','settled'))
 )
 select coalesce((
   select b.available_cents between 2000 and 2147483647
    and b.available_cents=(select coalesce(sum(e.amount_cents),0) from eligible e)
    and exists(select 1 from eligible e where e.award_type='weekly_tournament')
    and not exists(select 1 from eligible e where e.award_type='weekly_tournament' and (
      not private.weekly_prize_identity_verified(e.game_id,e.tournament_week_start,e.player_id)
      or e.award_cents is distinct from private.weekly_tournament_prize_cents(e.rank_position)
      or e.amount_cents is distinct from e.award_cents))
    and not exists(select 1 from public.payouts p where p.player_id=p_player and p.status in ('requested','under_review','approved'))
    and not exists(select 1 from public.provisional_winners w where w.player_id=p_player and w.award_type='weekly_tournament'
       and w.status in ('provisional','claim_started','under_review','verified'))
   from public.prize_balances b where b.player_id=p_player),false);
$$;
revoke all on function private.weekly_prize_payment_ready(uuid) from public,anon,authenticated,service_role;

create function public.rtw_weekly_prize_contacts(p_player uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('claims',coalesce((
  select jsonb_agg(jsonb_build_object('game',c.game_slug,'week',c.week_start,'rankPosition',c.rank_position,
    'prizeCents',private.weekly_tournament_prize_cents(c.rank_position)) order by c.week_start desc,c.game_slug)
  from private.weekly_prize_candidates_for_player(p_player) c
  where not private.weekly_prize_identity_verified(c.game_id,c.week_start,p_player)
 ),'[]'::jsonb),'paymentReady',private.weekly_prize_payment_ready(p_player));
$$;
revoke all on function public.rtw_weekly_prize_contacts(uuid) from public,anon,authenticated;
grant execute on function public.rtw_weekly_prize_contacts(uuid) to service_role;

create function public.rtw_weekly_prize_payment_ready(p_actor uuid,p_player uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
 begin
 if not exists(select 1 from private.admin_users a join auth.users u on u.id=a.user_id
  where a.user_id=p_actor and a.is_active and lower(u.email)='racetowinapp@gmail.com' and u.email_confirmed_at is not null)
 then raise exception 'Owner only' using errcode='42501'; end if;
 return private.weekly_prize_payment_ready(p_player);
 end;
$$;
revoke all on function public.rtw_weekly_prize_payment_ready(uuid,uuid) from public,anon,authenticated;
grant execute on function public.rtw_weekly_prize_payment_ready(uuid,uuid) to service_role;

-- Guard the state transition itself as well as the ledger insertion.
create function private.guard_weekly_prize_identity_approval()
returns trigger language plpgsql security definer set search_path='' as $$
 begin
 if new.status='approved_for_payment' and new.award_type='weekly_tournament'
  and exists(select 1 from public.games g where g.id=new.game_id and g.slug in ('race-to-win','flappy-race','jumping-race'))
  and not private.weekly_prize_identity_verified(new.game_id,new.tournament_week_start,new.player_id)
 then raise exception 'Weekly prize identity verification required' using errcode='23514'; end if;
 return new;
 end;
$$;
revoke all on function private.guard_weekly_prize_identity_approval() from public,anon,authenticated,service_role;
create trigger rtw_guard_weekly_prize_identity_approval before insert or update of status on public.provisional_winners
for each row execute function private.guard_weekly_prize_identity_approval();

-- Preserve the existing manual full-balance settlement and owner check.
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
 if not private.weekly_prize_payment_ready(p_player) then raise exception 'Weekly prize identity or balance review required' using errcode='22023'; end if;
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
