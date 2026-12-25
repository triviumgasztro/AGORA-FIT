-- Végső biztonsági kör (2026-12-25) – az edző saját adatbázis-szerepkört kap (agora_trainer).
-- Eddig az edző és a vendég ugyanazon a szerepkörön (agora_app) futott, ezért az oszlopjogok is közösek voltak: az
-- edző adatbázis-szinten technikailag olvashatta a hozzárendelt vendégek rendeléseinek fizetési állapotát
-- (orders.payment_status). A felület ezt nem mutatta, de a tiltásnak az adatbázisban is meg kell lennie.
--
-- Az agora_trainer az agora_app mostani jogainak másolata (táblák, oszlopok, szekvenciák, függvények, sorszintű
-- szabályok), KIVÉVE:
--   - orders.payment_status (fizetési állapot);
--   - a csak vendégnek szóló táblák: delivery_profiles (szállítási cím), ai_profiles és ai_generations (a vendég
--     MI-kérdőíve és generálásai), risk_acknowledgements (a vendég kockázati nyilatkozata) – ezeket a sorszintű
--     szabályok eddig is csak a vendégnek adták, most a jog sincs meg;
--   - a csak vendégnek szóló függvények: app_my_order_address (rendelés címe), app_set_my_path;
--   - az előre fizetett kedvezmény sora (order_discounts, rule_key = 'elore_fizetett'): fizetési mód.
-- Az agora_app (vendég) jogai nem változnak. Adatot nem módosít, nem töröl.
-- Új migrációnál, amely az agora_app-nak jogot ad: döntsd el, kell-e az edzőnek is (a permissions-trainer teszt
-- figyeli, hogy minden sorszintű szabály, amely az agora_app-ra vonatkozik, az agora_trainer-re is vonatkozzon).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agora_trainer') THEN
    CREATE ROLE agora_trainer NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
GRANT agora_trainer TO CURRENT_USER;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO agora_trainer;
--> statement-breakpoint
DO $$
DECLARE
  r record;
  guest_only_tables text[] := ARRAY['delivery_profiles', 'ai_profiles', 'ai_generations', 'risk_acknowledgements',
                                    'ai_profiles_id_seq', 'ai_generations_id_seq', 'risk_acknowledgements_id_seq'];
BEGIN
  -- Tábla- és szekvenciaszintű jogok.
  FOR r IN
    SELECT c.oid::regclass AS obj, c.relname, c.relkind, a.privilege_type
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
    WHERE a.grantee = 'agora_app'::regrole AND c.relnamespace = 'public'::regnamespace
  LOOP
    CONTINUE WHEN r.relname = ANY (guest_only_tables);
    IF r.relkind = 'S' THEN
      EXECUTE format('GRANT %s ON SEQUENCE %s TO agora_trainer', r.privilege_type, r.obj);
    ELSE
      EXECUTE format('GRANT %s ON %s TO agora_trainer', r.privilege_type, r.obj);
    END IF;
  END LOOP;
  -- Oszlopszintű jogok, a fizetési állapot nélkül.
  FOR r IN
    SELECT c.oid::regclass AS obj, c.relname, att.attname, a.privilege_type
    FROM pg_class c
    JOIN pg_attribute att ON att.attrelid = c.oid AND att.attnum > 0 AND NOT att.attisdropped
    CROSS JOIN LATERAL aclexplode(att.attacl) a
    WHERE a.grantee = 'agora_app'::regrole AND c.relnamespace = 'public'::regnamespace
  LOOP
    CONTINUE WHEN r.relname = ANY (guest_only_tables);
    CONTINUE WHEN r.relname = 'orders' AND r.attname = 'payment_status';
    EXECUTE format('GRANT %s (%I) ON %s TO agora_trainer', r.privilege_type, r.attname, r.obj);
  END LOOP;
  -- Függvények (amelyeket a PUBLIC-tól elvettek és az agora_app-nak külön megadtak).
  FOR r IN
    SELECT p.oid::regprocedure AS fn, p.proname
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
    WHERE a.grantee = 'agora_app'::regrole AND a.privilege_type = 'EXECUTE' AND p.pronamespace = 'public'::regnamespace
  LOOP
    CONTINUE WHEN r.proname IN ('app_my_order_address', 'app_set_my_path');
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO agora_trainer', r.fn);
  END LOOP;
  -- Sorszintű szabályok: ami az agora_app-ra vonatkozik, az az agora_trainer-re is (a szabályok maguk az
  -- app_role() alapján választják szét a vendéget és az edzőt, ez nem változik).
  FOR r IN
    SELECT schemaname, tablename, policyname, roles FROM pg_policies
    WHERE 'agora_app' = ANY (roles) AND NOT ('agora_trainer' = ANY (roles))
  LOOP
    EXECUTE format('ALTER POLICY %I ON %I.%I TO %s', r.policyname, r.schemaname, r.tablename,
      (SELECT string_agg(quote_ident(x), ', ') FROM unnest(r.roles || ARRAY['agora_trainer']::name[]) AS x));
  END LOOP;
END
$$;
--> statement-breakpoint
-- Az előre fizetett kedvezmény a fizetés módjáról árulkodik: az edző ezt a sort nem látja (a többi kedvezményt –
-- pl. a saját kuponját – igen). Korlátozó szabály: a megengedő szabályokkal ÉS kapcsolatban áll.
DROP POLICY IF EXISTS order_discounts_trainer_no_payment ON order_discounts;
--> statement-breakpoint
CREATE POLICY order_discounts_trainer_no_payment ON order_discounts AS RESTRICTIVE FOR SELECT TO agora_trainer
  USING (rule_key IS DISTINCT FROM 'elore_fizetett');
