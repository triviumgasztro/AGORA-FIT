-- Önálló (MI-) étrendtervezés edző nélküli vendégnek (docs/4-szakasz-terv.md 3.4, 3.5, 4.1–4.4;
-- docs/ai-etrendtervezes.md). A tervező szabályalapú, a szerveren fut; külső MI-szolgáltató nincs.
--
-- Csak bővít: új enumérték, két új tábla, új függvények és szabályok. Meglévő adatot nem módosít és nem töröl.
-- A meglévő edzői szabályok (diets_trainer_*, diet_meals_trainer_write, …) változatlanok.
--
-- Megjegyzés: a 'rendeles' (customer_path) érték ebben a tranzakcióban még nem használható enumként,
-- ezért a függvényekben szövegként hasonlítjuk, illetve futásidőben alakítjuk át.

ALTER TYPE customer_path ADD VALUE IF NOT EXISTS 'rendeles';
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS ai_profiles (
  id serial PRIMARY KEY,
  customer_id integer NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
  sex text NOT NULL,
  age integer NOT NULL,
  height_cm integer NOT NULL,
  weight_kg numeric(5, 1) NOT NULL,
  target_weight_kg numeric(5, 1),
  goal text NOT NULL,
  pace text NOT NULL DEFAULT 'lassu',
  activity text NOT NULL,
  work_type text NOT NULL,
  training_per_week integer NOT NULL DEFAULT 0,
  training_type text NOT NULL DEFAULT 'nincs',
  meals_per_day integer NOT NULL DEFAULT 3,
  diet_style text NOT NULL DEFAULT 'mindenevo',
  liked_categories text[] NOT NULL DEFAULT '{}'::text[],
  risk_flag boolean NOT NULL DEFAULT false,
  risk_checked_at timestamptz,
  questionnaire_version text NOT NULL,
  formula_version text NOT NULL,
  bmr integer NOT NULL DEFAULT 0,
  tdee integer NOT NULL DEFAULT 0,
  target_kcal integer NOT NULL DEFAULT 0,
  target_protein integer NOT NULL DEFAULT 0,
  target_carbs integer NOT NULL DEFAULT 0,
  target_fat integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_profiles_sex CHECK (sex IN ('no', 'ferfi', 'nem_adom_meg')),
  CONSTRAINT ai_profiles_age CHECK (age BETWEEN 14 AND 100),
  CONSTRAINT ai_profiles_height CHECK (height_cm BETWEEN 120 AND 230),
  CONSTRAINT ai_profiles_weight CHECK (weight_kg BETWEEN 30 AND 300),
  CONSTRAINT ai_profiles_target_weight CHECK (target_weight_kg IS NULL OR target_weight_kg BETWEEN 30 AND 300),
  CONSTRAINT ai_profiles_goal CHECK (goal IN ('fogyas', 'tartas', 'izomepites')),
  CONSTRAINT ai_profiles_pace CHECK (pace IN ('lassu', 'kozepes')),
  CONSTRAINT ai_profiles_activity CHECK (activity IN ('ulo', 'enyhe', 'mersekelt', 'aktiv', 'nagyon_aktiv')),
  CONSTRAINT ai_profiles_work CHECK (work_type IN ('ulo', 'vegyes', 'fizikai')),
  CONSTRAINT ai_profiles_training CHECK (training_per_week BETWEEN 0 AND 14),
  CONSTRAINT ai_profiles_training_type CHECK (training_type IN ('nincs', 'ero', 'allokepesseg', 'vegyes')),
  CONSTRAINT ai_profiles_meals CHECK (meals_per_day BETWEEN 3 AND 5),
  CONSTRAINT ai_profiles_style CHECK (diet_style IN ('mindenevo', 'pescetarianus', 'vegetarianus'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ai_generations (
  id serial PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  diet_id integer REFERENCES diets(id) ON DELETE SET NULL,
  kind text NOT NULL,
  ok boolean NOT NULL,
  reason text NOT NULL DEFAULT '',
  formula_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_generations_kind CHECK (kind IN ('het', 'nap', 'etkezes'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_generations_customer_idx ON ai_generations (customer_id, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_generations_failed_idx ON ai_generations (created_at) WHERE NOT ok;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS diets_customer_source_idx ON diets (customer_id, source, status);
--> statement-breakpoint

-- Tervezhet-e most az aktuális vendég önálló (MI-) étrendet: nincs edzője, az önálló utat választotta,
-- érvényes az MI-tervezési hozzájárulása, kitöltötte a kérdőívet, és az egészségügyi szűrés nem jelzett kockázatot.
CREATE OR REPLACE FUNCTION app_ai_planning_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(app_role() = 'ugyfel', false) AND EXISTS (
    SELECT 1 FROM customers c JOIN ai_profiles p ON p.customer_id = c.id
    WHERE c.id = app_customer_id() AND c.trainer_id IS NULL AND c.path::text = 'onallo' AND NOT p.risk_flag
      AND EXISTS (SELECT 1 FROM consents k WHERE k.user_id = c.user_id AND k.kind = 'mi_tervezes' AND k.withdrawn_at IS NULL))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_ai_planning_allowed() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_ai_planning_allowed() TO agora_app, agora_staff;
--> statement-breakpoint

-- A vendég maga választhat az önálló (MI-) és a csak rendelés út között, ha nincs edzője.
-- Edzőhöz csak az edző kódjával lehet kapcsolódni (D6) – azt ez a függvény nem teszi lehetővé.
CREATE OR REPLACE FUNCTION app_set_my_path(p text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  tid integer;
BEGIN
  IF coalesce(app_role(), '') <> 'ugyfel' THEN
    RAISE EXCEPTION 'Az utat csak a vendég választhatja.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p NOT IN ('onallo', 'rendeles') THEN
    RAISE EXCEPTION 'Edzőhöz az edződ meghívó kódjával kapcsolódhatsz.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT trainer_id INTO tid FROM customers WHERE id = app_customer_id() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nincs ilyen vendég.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF tid IS NOT NULL THEN
    RAISE EXCEPTION 'Edzőhöz kapcsolt fiókban az étrendet az edződ készíti.' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE customers SET path = p::customer_path WHERE id = app_customer_id();
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_set_my_path(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_set_my_path(text) TO agora_app;
--> statement-breakpoint

-- Receptláthatóság: a vendég az étlap és a saját étrendje receptjein túl – ha önállóan tervezhet – az aktív
-- MI-kínálat jóváhagyott, aktív receptjeit is látja (ezekből választhat cserét), és a saját MI-piszkozatáét.
CREATE OR REPLACE FUNCTION app_recipe_visible(rid integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT app_role() IN ('ugyfel', 'edzo') AND (
    EXISTS (SELECT 1 FROM catalog_recipes cr JOIN catalogs c ON c.id = cr.catalog_id JOIN recipes r ON r.id = cr.recipe_id
            WHERE cr.recipe_id = rid AND c.kind = 'etlap' AND c.active AND r.status = 'jovahagyva' AND r.active)
    OR (app_role() = 'edzo' AND EXISTS (
            SELECT 1 FROM catalog_recipes cr JOIN catalogs c ON c.id = cr.catalog_id
            JOIN trainer_catalogs tc ON tc.catalog_id = c.id
            WHERE cr.recipe_id = rid AND c.active AND tc.trainer_id = app_trainer_id()))
    OR EXISTS (SELECT 1 FROM diet_meals m JOIN diets d ON d.id = m.diet_id JOIN customers cu ON cu.id = d.customer_id
            WHERE m.recipe_id = rid AND (
              (app_role() = 'ugyfel' AND d.customer_id = app_customer_id() AND (d.status::text <> 'piszkozat' OR d.source = 'ai'))
              OR (app_role() = 'edzo' AND cu.trainer_id = app_trainer_id())))
    OR (app_role() = 'ugyfel' AND app_ai_planning_allowed() AND EXISTS (
            SELECT 1 FROM catalog_recipes cr JOIN catalogs c ON c.id = cr.catalog_id JOIN recipes r ON r.id = cr.recipe_id
            WHERE cr.recipe_id = rid AND c.kind = 'mi' AND c.active AND r.status = 'jovahagyva' AND r.active)))
$$;
--> statement-breakpoint

-- Kínálatok: a tervezni jogosult vendég az MI-kínálatot is látja (árak nélkül: az MI-kínálat tételeinek nincs saját ára).
DROP POLICY IF EXISTS catalogs_visible ON catalogs;
--> statement-breakpoint
CREATE POLICY catalogs_visible ON catalogs FOR SELECT TO agora_app USING (
  app_role() IN ('ugyfel', 'edzo') AND active AND (kind = 'etlap'
    OR (app_role() = 'edzo' AND EXISTS (SELECT 1 FROM trainer_catalogs tc WHERE tc.catalog_id = catalogs.id AND tc.trainer_id = app_trainer_id()))
    OR (app_role() = 'ugyfel' AND kind = 'mi' AND app_ai_planning_allowed())));
--> statement-breakpoint

-- Étrendek: a vendég a saját MI-piszkozatát is látja (azt ő maga szerkeszti); az edzői piszkozatot továbbra sem.
DROP POLICY IF EXISTS diets_visible ON diets;
--> statement-breakpoint
CREATE POLICY diets_visible ON diets FOR SELECT TO agora_app USING (
  app_can_see_customer(customer_id) AND (app_role() = 'edzo' OR status::text <> 'piszkozat' OR source = 'ai'));
--> statement-breakpoint
-- A vendég csak a saját nevében, edző nélkül, MI-forrással írhat étrendet, és csak amíg önállóan tervezhet.
CREATE POLICY diets_ai_insert ON diets FOR INSERT TO agora_app WITH CHECK (
  app_role() = 'ugyfel' AND customer_id = app_customer_id() AND source = 'ai' AND trainer_id IS NULL
  AND status::text IN ('piszkozat', 'jovahagyva') AND app_ai_planning_allowed());
--> statement-breakpoint
-- Lezárni („lejart”) akkor is lehet, ha a vendég már nem tervezhet (pl. edzőhöz került vagy visszavonta a hozzájárulását).
CREATE POLICY diets_ai_update ON diets FOR UPDATE TO agora_app
  USING (app_role() = 'ugyfel' AND customer_id = app_customer_id() AND source = 'ai' AND trainer_id IS NULL)
  WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id() AND source = 'ai' AND trainer_id IS NULL
    AND (status::text = 'lejart' OR (status::text IN ('piszkozat', 'jovahagyva') AND app_ai_planning_allowed())));
--> statement-breakpoint
CREATE POLICY diet_meals_ai_write ON diet_meals FOR ALL TO agora_app
  USING (app_role() = 'ugyfel' AND app_ai_planning_allowed() AND EXISTS (
    SELECT 1 FROM diets d WHERE d.id = diet_id AND d.customer_id = app_customer_id() AND d.source = 'ai' AND d.trainer_id IS NULL))
  WITH CHECK (app_role() = 'ugyfel' AND app_ai_planning_allowed() AND EXISTS (
    SELECT 1 FROM diets d WHERE d.id = diet_id AND d.customer_id = app_customer_id() AND d.source = 'ai' AND d.trainer_id IS NULL));
--> statement-breakpoint
CREATE POLICY diet_meal_items_ai_write ON diet_meal_items FOR ALL TO agora_app
  USING (app_role() = 'ugyfel' AND app_ai_planning_allowed() AND EXISTS (
    SELECT 1 FROM diet_meals m JOIN diets d ON d.id = m.diet_id
    WHERE m.id = meal_id AND d.customer_id = app_customer_id() AND d.source = 'ai' AND d.trainer_id IS NULL))
  WITH CHECK (app_role() = 'ugyfel' AND app_ai_planning_allowed() AND EXISTS (
    SELECT 1 FROM diet_meals m JOIN diets d ON d.id = m.diet_id
    WHERE m.id = meal_id AND d.customer_id = app_customer_id() AND d.source = 'ai' AND d.trainer_id IS NULL));
--> statement-breakpoint

-- A saját MI-étrend aktiválása nem „edzői közzététel”: arról nem megy értesítés (a vendég maga tette).
CREATE OR REPLACE FUNCTION trg_notify_diet_published() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid integer;
  trainer text;
BEGIN
  IF coalesce(app_role(), '') = 'system' OR NEW.status::text <> 'jovahagyva' OR OLD.status::text = 'jovahagyva' OR NEW.source = 'ai' THEN
    RETURN NULL;
  END IF;
  SELECT c.user_id INTO uid FROM customers c WHERE c.id = NEW.customer_id;
  SELECT tr.display_name INTO trainer FROM trainers tr WHERE tr.id = NEW.trainer_id;
  PERFORM app_notify_user('etrend_kozzeteve', uid, jsonb_build_object(
    'dietTitle', NEW.title, 'validFrom', NEW.valid_from, 'validTo', NEW.valid_to, 'trainerName', coalesce(trainer, 'AGORA FIT')));
  RETURN NULL;
END
$$;
--> statement-breakpoint

-- Az MI-profil: csak a vendég maga (és a személyzet) látja és írja; edzőhöz kapcsolt vendég nem tölthet ki ilyet.
GRANT SELECT, INSERT, UPDATE ON ai_profiles, ai_generations TO agora_staff;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE ai_profiles_id_seq, ai_generations_id_seq TO agora_staff;
--> statement-breakpoint
GRANT SELECT ON ai_profiles TO agora_app;
--> statement-breakpoint
GRANT INSERT (customer_id, sex, age, height_cm, weight_kg, target_weight_kg, goal, pace, activity, work_type, training_per_week,
  training_type, meals_per_day, diet_style, liked_categories, risk_flag, risk_checked_at, questionnaire_version, formula_version,
  bmr, tdee, target_kcal, target_protein, target_carbs, target_fat) ON ai_profiles TO agora_app;
--> statement-breakpoint
GRANT UPDATE (sex, age, height_cm, weight_kg, target_weight_kg, goal, pace, activity, work_type, training_per_week,
  training_type, meals_per_day, diet_style, liked_categories, risk_flag, risk_checked_at, questionnaire_version, formula_version,
  bmr, tdee, target_kcal, target_protein, target_carbs, target_fat, updated_at) ON ai_profiles TO agora_app;
--> statement-breakpoint
GRANT SELECT ON ai_generations TO agora_app;
--> statement-breakpoint
GRANT INSERT (customer_id, diet_id, kind, ok, reason, formula_version) ON ai_generations TO agora_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE ai_profiles_id_seq, ai_generations_id_seq TO agora_app;
--> statement-breakpoint
ALTER TABLE ai_profiles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ai_profiles FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ai_profiles_staff ON ai_profiles TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY ai_profiles_own_select ON ai_profiles FOR SELECT TO agora_app USING (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
CREATE POLICY ai_profiles_own_insert ON ai_profiles FOR INSERT TO agora_app WITH CHECK (
  app_role() = 'ugyfel' AND customer_id = app_customer_id()
  AND EXISTS (SELECT 1 FROM customers c WHERE c.id = app_customer_id() AND c.trainer_id IS NULL));
--> statement-breakpoint
CREATE POLICY ai_profiles_own_update ON ai_profiles FOR UPDATE TO agora_app
  USING (app_role() = 'ugyfel' AND customer_id = app_customer_id())
  WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id()
    AND EXISTS (SELECT 1 FROM customers c WHERE c.id = app_customer_id() AND c.trainer_id IS NULL));
--> statement-breakpoint
ALTER TABLE ai_generations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ai_generations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ai_generations_staff ON ai_generations TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY ai_generations_own_select ON ai_generations FOR SELECT TO agora_app USING (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
CREATE POLICY ai_generations_own_insert ON ai_generations FOR INSERT TO agora_app WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id());
