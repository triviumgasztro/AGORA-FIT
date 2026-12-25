-- 0025 – MI-célértékek szakmai felülvizsgálata (2026-12-25).
--
-- Vizsgálat: a 6880 kcal-os napi cél a képlet helyes eredménye egy szélső bemenetre (férfi, 18 év, 230 cm, 211 kg –
-- BMI 39,9, épp a 40-es kockázati határ alatt –, „nagyon aktív” ×1,9, izomépítés +300 kcal). A képlet, a szorzók és a
-- mértékegységek helyesek; a hiba az, hogy a rendszer ezt automatikusan elfogadta.
--
-- Szabály (kitalált egészségügyi határérték NÉLKÜL):
--  * Az automatikusan elfogadható napi energiatartományt az admin rögzíti, a szakmai alátámasztással együtt
--    (pl. dietetikus véleménye). Amíg nincs rögzítve, MINDEN MI-célérték szakmai felülvizsgálatra vár.
--  * A tartományon kívüli cél felülvizsgálatra vár.
--  * Az aktivitási szint akkor sem fogadható el automatikusan, ha magasabb annál, amit a vendég saját válaszai
--    (munka jellege, heti edzésszám) alátámasztanak – ugyanaz a javaslat, amit a kérdőív is mutat
--    (src/lib/ai-planner/targets.ts suggestedActivity).
--  * Felülvizsgálatra váró vagy elutasított célértékkel nem készül és nem aktiválható MI-étrend
--    (app_ai_planning_allowed). A már aktív tervek megmaradnak (adat nem törlődik), az admin listája jelzi őket.
--  * A döntést (jóváhagyás/elutasítás) csak admin hozhatja, indoklással, naplózva. A vendég nem írhatja.
--  * Ha a célértéket befolyásoló adat megváltozik, a döntés elévül, és újra kiértékelődik.

CREATE TABLE IF NOT EXISTS ai_target_review_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  auto_kcal_min integer CHECK (auto_kcal_min IS NULL OR auto_kcal_min > 0),
  auto_kcal_max integer CHECK (auto_kcal_max IS NULL OR auto_kcal_max > 0),
  basis text NOT NULL DEFAULT '',
  updated_by integer REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (auto_kcal_min IS NULL OR auto_kcal_max IS NULL OR auto_kcal_min <= auto_kcal_max)
);
--> statement-breakpoint
INSERT INTO ai_target_review_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
REVOKE ALL ON ai_target_review_settings FROM agora_app, agora_staff, agora_kitchen, agora_trainer;
--> statement-breakpoint
GRANT SELECT ON ai_target_review_settings TO agora_staff;
--> statement-breakpoint
ALTER TABLE ai_target_review_settings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ai_target_review_settings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS ai_target_review_settings_staff ON ai_target_review_settings;
--> statement-breakpoint
CREATE POLICY ai_target_review_settings_staff ON ai_target_review_settings FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint

ALTER TABLE ai_profiles ADD COLUMN IF NOT EXISTS target_review text NOT NULL DEFAULT 'felulvizsgalatra_var';
--> statement-breakpoint
ALTER TABLE ai_profiles DROP CONSTRAINT IF EXISTS ai_profiles_target_review;
--> statement-breakpoint
ALTER TABLE ai_profiles ADD CONSTRAINT ai_profiles_target_review
  CHECK (target_review IN ('nem_kell', 'felulvizsgalatra_var', 'jovahagyva', 'elutasitva'));
--> statement-breakpoint
ALTER TABLE ai_profiles ADD COLUMN IF NOT EXISTS target_review_reasons text[] NOT NULL DEFAULT '{}'::text[];
--> statement-breakpoint
ALTER TABLE ai_profiles ADD COLUMN IF NOT EXISTS target_review_note text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ai_profiles ADD COLUMN IF NOT EXISTS target_reviewed_by integer REFERENCES users(id);
--> statement-breakpoint
ALTER TABLE ai_profiles ADD COLUMN IF NOT EXISTS target_reviewed_at timestamptz;
--> statement-breakpoint

-- The activity levels in order, and the level the guest's own answers support (= suggestedActivity in TypeScript;
-- a test compares the two for every answer).
CREATE OR REPLACE FUNCTION app_ai_activity_level(a text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT array_position(ARRAY['ulo', 'enyhe', 'mersekelt', 'aktiv', 'nagyon_aktiv'], a) - 1
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_ai_supported_level(work text, trainings integer) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT least(4, (CASE work WHEN 'ulo' THEN 0 WHEN 'fizikai' THEN 2 ELSE 1 END)
    + (CASE WHEN trainings = 0 THEN 0 WHEN trainings <= 2 THEN 1 WHEN trainings <= 5 THEN 2 ELSE 3 END))
$$;
--> statement-breakpoint
-- Why a computed target needs a human decision; empty: it may be used automatically. A risk profile has no target.
CREATE OR REPLACE FUNCTION app_ai_target_review_reasons(p_risk boolean, p_kcal integer, p_activity text, p_work text, p_trainings integer)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s ai_target_review_settings;
  r text[] := '{}'::text[];
BEGIN
  IF p_risk THEN
    RETURN r;
  END IF;
  SELECT * INTO s FROM ai_target_review_settings WHERE id = 1;
  IF s.auto_kcal_max IS NULL THEN
    r := array_append(r, 'tartomany_nincs_beallitva');
  ELSIF p_kcal > s.auto_kcal_max THEN
    r := array_append(r, 'energia_felso_hatar_felett');
  END IF;
  IF s.auto_kcal_min IS NOT NULL AND p_kcal < s.auto_kcal_min THEN
    r := array_append(r, 'energia_also_hatar_alatt');
  END IF;
  IF app_ai_activity_level(p_activity) > app_ai_supported_level(p_work, p_trainings) THEN
    r := array_append(r, 'aktivitas_nem_alatamasztott');
  END IF;
  RETURN r;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_ai_profiles_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  reasons text[];
BEGIN
  IF TG_OP = 'UPDATE' AND
     (NEW.risk_flag, NEW.target_kcal, NEW.target_protein, NEW.target_carbs, NEW.target_fat, NEW.bmr, NEW.tdee, NEW.activity,
      NEW.work_type, NEW.training_per_week, NEW.goal, NEW.pace, NEW.sex, NEW.age, NEW.height_cm, NEW.weight_kg, NEW.target_weight_kg)
     IS NOT DISTINCT FROM
     (OLD.risk_flag, OLD.target_kcal, OLD.target_protein, OLD.target_carbs, OLD.target_fat, OLD.bmr, OLD.tdee, OLD.activity,
      OLD.work_type, OLD.training_per_week, OLD.goal, OLD.pace, OLD.sex, OLD.age, OLD.height_cm, OLD.weight_kg, OLD.target_weight_kg) THEN
    -- Nothing behind the target changed: the decision stands. Only the admin's own functions may change it.
    IF coalesce(nullif(app_role(), ''), 'system') NOT IN ('admin', 'system') THEN
      NEW.target_review := OLD.target_review;
      NEW.target_review_reasons := OLD.target_review_reasons;
      NEW.target_review_note := OLD.target_review_note;
      NEW.target_reviewed_by := OLD.target_reviewed_by;
      NEW.target_reviewed_at := OLD.target_reviewed_at;
    END IF;
    RETURN NEW;
  END IF;
  -- A new profile, or a changed one: evaluated again, whoever writes it; an earlier decision lapses.
  reasons := app_ai_target_review_reasons(NEW.risk_flag, NEW.target_kcal, NEW.activity, NEW.work_type, NEW.training_per_week);
  NEW.target_review_reasons := reasons;
  NEW.target_review := CASE WHEN cardinality(reasons) = 0 THEN 'nem_kell' ELSE 'felulvizsgalatra_var' END;
  NEW.target_review_note := '';
  NEW.target_reviewed_by := NULL;
  NEW.target_reviewed_at := NULL;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS ai_profiles_review ON ai_profiles;
--> statement-breakpoint
CREATE TRIGGER ai_profiles_review BEFORE INSERT OR UPDATE ON ai_profiles FOR EACH ROW EXECUTE FUNCTION app_ai_profiles_review();
--> statement-breakpoint

-- The existing profiles are evaluated by the same rule (no range is set yet: every target waits for a decision).
UPDATE ai_profiles SET
  target_review_reasons = app_ai_target_review_reasons(risk_flag, target_kcal, activity, work_type, training_per_week),
  target_review = CASE WHEN cardinality(app_ai_target_review_reasons(risk_flag, target_kcal, activity, work_type, training_per_week)) = 0
                       THEN 'nem_kell' ELSE 'felulvizsgalatra_var' END;
--> statement-breakpoint

-- The admin's decision on one guest's targets.
CREATE OR REPLACE FUNCTION app_ai_target_review_decide(cid integer, approve boolean, why text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p ai_profiles;
  v_note text := nullif(btrim(coalesce(why, '')), '');
BEGIN
  IF coalesce(app_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'A célértékről csak admin dönthet.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'Írd le a döntés szakmai alapját (ki és mi alapján döntött).' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO p FROM ai_profiles WHERE customer_id = cid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ennek a vendégnek nincs kérdőíve.' USING ERRCODE = 'check_violation';
  END IF;
  IF p.target_review <> 'felulvizsgalatra_var' THEN
    RAISE EXCEPTION 'Ez a célérték nem vár felülvizsgálatra (a vendég azóta módosíthatta az adatait).' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE ai_profiles SET target_review = CASE WHEN approve THEN 'jovahagyva' ELSE 'elutasitva' END,
    target_review_note = v_note, target_reviewed_by = app_user_id(), target_reviewed_at = now()
  WHERE id = p.id;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', CASE WHEN approve THEN 'mi_celertek_jovahagyva' ELSE 'mi_celertek_elutasitva' END, 'ai_profiles', p.id,
          jsonb_build_object('customer', cid, 'kcal', p.target_kcal, 'protein', p.target_protein, 'carbs', p.target_carbs,
                             'fat', p.target_fat, 'reasons', p.target_review_reasons, 'note', v_note));
END
$$;
--> statement-breakpoint

-- The range of automatically accepted daily energy targets, with its professional basis. Profiles not yet decided
-- by a person are evaluated again by the new range (a narrower range sends accepted ones back for review).
CREATE OR REPLACE FUNCTION app_ai_review_settings_set(lo integer, hi integer, why text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  prev ai_target_review_settings;
  v_note text := nullif(btrim(coalesce(why, '')), '');
  n integer;
BEGIN
  IF coalesce(app_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'A tartományt csak admin rögzítheti.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'Add meg a tartomány szakmai alapját (pl. dietetikus véleménye).' USING ERRCODE = 'check_violation';
  END IF;
  IF (lo IS NOT NULL AND lo <= 0) OR (hi IS NOT NULL AND hi <= 0) OR (lo IS NOT NULL AND hi IS NOT NULL AND lo > hi) THEN
    RAISE EXCEPTION 'Az alsó érték nem lehet nagyobb a felsőnél, és mindkettő pozitív legyen.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO prev FROM ai_target_review_settings WHERE id = 1 FOR UPDATE;
  UPDATE ai_target_review_settings SET auto_kcal_min = lo, auto_kcal_max = hi, basis = v_note, updated_by = app_user_id(), updated_at = now()
  WHERE id = 1;
  WITH r AS (
    SELECT id, app_ai_target_review_reasons(risk_flag, target_kcal, activity, work_type, training_per_week) AS reasons
    FROM ai_profiles WHERE target_review IN ('nem_kell', 'felulvizsgalatra_var')
  )
  UPDATE ai_profiles p SET target_review_reasons = r.reasons,
    target_review = CASE WHEN cardinality(r.reasons) = 0 THEN 'nem_kell' ELSE 'felulvizsgalatra_var' END
  FROM r WHERE r.id = p.id;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'mi_celertek_tartomany', 'ai_target_review_settings', 1,
          jsonb_build_object('old', jsonb_build_array(prev.auto_kcal_min, prev.auto_kcal_max), 'new', jsonb_build_array(lo, hi),
                             'note', v_note, 'reevaluated', n));
  RETURN n;
END
$$;
--> statement-breakpoint

-- Planning (and activating a plan) needs a target accepted automatically or by a person.
CREATE OR REPLACE FUNCTION app_ai_planning_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(app_role() = 'ugyfel', false) AND EXISTS (
    SELECT 1 FROM customers c JOIN ai_profiles p ON p.customer_id = c.id
    WHERE c.id = app_customer_id() AND c.trainer_id IS NULL AND c.path::text = 'onallo' AND NOT p.risk_flag
      AND p.target_review IN ('nem_kell', 'jovahagyva')
      AND EXISTS (SELECT 1 FROM consents k WHERE k.user_id = c.user_id AND k.kind = 'mi_tervezes' AND k.withdrawn_at IS NULL))
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION app_ai_activity_level(text), app_ai_supported_level(text, integer),
  app_ai_target_review_reasons(boolean, integer, text, text, integer), app_ai_profiles_review(),
  app_ai_target_review_decide(integer, boolean, text), app_ai_review_settings_set(integer, integer, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_ai_activity_level(text), app_ai_supported_level(text, integer) TO agora_staff;
--> statement-breakpoint
-- The guest's own profile write runs the trigger, which asks for the reasons.
GRANT EXECUTE ON FUNCTION app_ai_target_review_reasons(boolean, integer, text, text, integer) TO agora_app, agora_staff;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_ai_target_review_decide(integer, boolean, text), app_ai_review_settings_set(integer, integer, text) TO agora_staff;
