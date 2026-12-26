-- Owner-authorized postponement: official tournaments begin Monday January 4,
-- 2027 at midnight America/New_York (05:00 UTC). No prize or score data changes.
SET LOCAL lock_timeout = '8s';
LOCK TABLE public.provisional_winners,private.flappy_prize_program,private.jumping_race_prize_program IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
BEGIN
  IF private.weekly_prize_launch_at() <> '2027-01-01 00:00:00 America/New_York'::timestamptz THEN
    RAISE EXCEPTION 'Unexpected previous tournament activation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.provisional_winners WHERE tournament_week_start >= private.weekly_prize_first_week()) THEN
    RAISE EXCEPTION 'Unexpected official award; date change aborted';
  END IF;
END $guard$;
CREATE OR REPLACE FUNCTION private.weekly_prize_launch_at() RETURNS timestamptz
LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $$ SELECT '2027-01-04 00:00:00 America/New_York'::timestamptz $$;
-- Preserve execution privileges and leave disabled prize programs disabled.
REVOKE ALL ON FUNCTION private.weekly_prize_launch_at() FROM public,anon,authenticated,service_role;
UPDATE private.flappy_prize_program
SET activated_at=greatest(activated_at,private.weekly_prize_launch_at()),
    inaugural_week_start=greatest(inaugural_week_start,private.weekly_prize_first_week()),updated_at=now()
WHERE singleton AND enabled;
UPDATE private.jumping_race_prize_program
SET activated_at=greatest(activated_at,private.weekly_prize_launch_at()),
    inaugural_week_start=greatest(inaugural_week_start,private.weekly_prize_first_week()),updated_at=now()
WHERE singleton AND enabled;
