-- 0034 – jogosultság-szigorítás (2026-12-26, H8). Csak jogot vesz el; adat, tábla, függvénytörzs nem változik.
-- 1. app_referral_code_ok: a PUBLIC (bárki) hívhatta. Kockázata alacsony volt – csak a bejelentkezett vendég saját
--    edzőjének kódjára felel igent –, de hívója csak a vendég rendelése: most csak az agora_app hívhatja.
-- 2. A SECURITY DEFINER trigger-függvényeken a PUBLIC végrehajtási jog maradt (a 0032-esek már nem kapták meg).
--    Trigger-függvényt közvetlenül hívni nem lehet, a triggerek működését a jog elvétele nem érinti; egységesen elvesszük.

REVOKE ALL ON FUNCTION app_referral_code_ok(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_referral_code_ok(text) TO agora_app;
--> statement-breakpoint
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef AND p.prorettype = 'trigger'::regtype
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f.sig);
  END LOOP;
END
$$;
