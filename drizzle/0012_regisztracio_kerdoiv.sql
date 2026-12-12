-- Új vendég regisztrációja és a személyre szabott étrend indítása (docs/regisztracio-kerdoiv.md).
--
-- Csak bővít: új, üresen induló oszlopok, egy bővített ellenőrzés és két oszlopszintű írási jog.
-- Meglévő adatot nem módosít és nem töröl; a meglévő szabályok (RLS, edzői hozzáférés) változatlanok.

-- A regisztrációkor megadott edzőnév (edzői út): csak feljegyzés az AGORA-nak. Edzőhöz kód, meghívó vagy
-- admin kapcsol – név alapján soha. A regisztrációkor választott cél (saját étrend): a kérdőív ebből indul.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS requested_trainer_name text;
--> statement-breakpoint
ALTER TABLE customers ADD COLUMN IF NOT EXISTS ai_goal text;
--> statement-breakpoint
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_requested_trainer_name;
--> statement-breakpoint
ALTER TABLE customers ADD CONSTRAINT customers_requested_trainer_name
  CHECK (requested_trainer_name IS NULL OR length(requested_trainer_name) BETWEEN 2 AND 80);
--> statement-breakpoint
ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_ai_goal;
--> statement-breakpoint
ALTER TABLE customers ADD CONSTRAINT customers_ai_goal
  CHECK (ai_goal IS NULL OR ai_goal IN ('fogyas', 'tartas', 'izomepites'));
--> statement-breakpoint

-- A kérdőív új kérdései: álló munka, milyen sportot végez, milyen ételeket nem szeret (az MI-kínálat receptjei).
ALTER TABLE ai_profiles DROP CONSTRAINT IF EXISTS ai_profiles_work;
--> statement-breakpoint
ALTER TABLE ai_profiles ADD CONSTRAINT ai_profiles_work CHECK (work_type IN ('ulo', 'allo', 'vegyes', 'fizikai'));
--> statement-breakpoint
ALTER TABLE ai_profiles ADD COLUMN IF NOT EXISTS sports text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ai_profiles ADD COLUMN IF NOT EXISTS disliked_recipes integer[] NOT NULL DEFAULT '{}'::integer[];
--> statement-breakpoint
ALTER TABLE ai_profiles DROP CONSTRAINT IF EXISTS ai_profiles_sports;
--> statement-breakpoint
ALTER TABLE ai_profiles ADD CONSTRAINT ai_profiles_sports CHECK (length(sports) <= 200);
--> statement-breakpoint
ALTER TABLE ai_profiles DROP CONSTRAINT IF EXISTS ai_profiles_disliked;
--> statement-breakpoint
ALTER TABLE ai_profiles ADD CONSTRAINT ai_profiles_disliked CHECK (cardinality(disliked_recipes) <= 50);
--> statement-breakpoint

-- A vendég a saját profiljában az új mezőket is írhatja (a sorát továbbra is csak ő és a személyzet látja).
GRANT INSERT (sports, disliked_recipes) ON ai_profiles TO agora_app;
--> statement-breakpoint
GRANT UPDATE (sports, disliked_recipes) ON ai_profiles TO agora_app;
--> statement-breakpoint

-- A „milyen ételeket nem szeretsz” kérdéshez: az MI-kínálat jóváhagyott ételeinek azonosítója, neve és étkezése –
-- már az első kitöltéskor (a kínálat maga csak kitöltött profillal látható, az a szabály változatlan). Csak a saját
-- étrendet választó, edző nélküli, hozzájárult vendég kapja meg; receptet, mennyiséget, árat nem ad ki.
CREATE OR REPLACE FUNCTION app_planner_dishes() RETURNS TABLE (id integer, name text, slot text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT x.id, x.name, x.slot FROM (
    SELECT DISTINCT ON (r.id) r.id, r.name, r.slot::text AS slot, cr.position
    FROM catalog_recipes cr JOIN catalogs c ON c.id = cr.catalog_id JOIN recipes r ON r.id = cr.recipe_id
    WHERE c.kind = 'mi' AND c.active AND r.status = 'jovahagyva' AND r.active
      AND coalesce(app_role() = 'ugyfel', false)
      AND EXISTS (SELECT 1 FROM customers cu WHERE cu.id = app_customer_id() AND cu.trainer_id IS NULL AND cu.path::text = 'onallo'
        AND EXISTS (SELECT 1 FROM consents k WHERE k.user_id = cu.user_id AND k.kind = 'mi_tervezes' AND k.withdrawn_at IS NULL))
    ORDER BY r.id, cr.position) x
  ORDER BY x.position, x.id
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_planner_dishes() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_planner_dishes() TO agora_app;
