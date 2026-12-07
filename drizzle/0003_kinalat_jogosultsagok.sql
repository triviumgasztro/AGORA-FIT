-- 4a: jogosultságok és adatbázis-szintű szabályok a kínálathoz, az allergénekhez, a hozzájárulásokhoz,
-- a kuponokhoz és az étrend-naplóhoz (docs/4-szakasz-terv.md, 3.6, 6. és 10. pont).
--
-- A szabályokat a szerver is ellenőrzi; itt az adatbázis másodszor, függetlenül kikényszeríti őket.
-- Az ellenőrző és naplózó függvények SECURITY DEFINER-ek: a tulajdonos (a migrációt futtató szerepkör)
-- jogával futnak, hogy a vendég számára nem látható adatot (pl. a súlyos allergiás kockázatértékelést)
-- is ellenőrizhessék. Ehhez a tulajdonosnak meg kell kerülnie a sorszintű szabályokat (superuser vagy
-- BYPASSRLS) – ha nem így van, a migráció itt hibával megáll, ahelyett hogy a szabályok csendben
-- rosszul működnének.
--
-- Megjegyzés: a 'piszkozat' (diet_status) és a 'konyha' (role) érték az előző migrációban került az
-- enumba, egy tranzakción belül még nem használható enumként – ezért itt szövegként (::text) hasonlítjuk.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'A migrációt futtató szerepkörnek (%) superuser vagy BYPASSRLS jog kell az ellenőrző függvényekhez.', current_user;
  END IF;
END
$$;
--> statement-breakpoint
INSERT INTO catalogs (restaurant_id, kind, name, description) VALUES
  (1, 'altalanos', 'AGORA alapkínálat', 'Az edzőknek kiosztható alapkínálat.'),
  (1, 'mi', 'MI-kínálat', 'Az önálló (MI-) étrendek ebből állnak össze.'),
  (1, 'etlap', 'Étlap', 'Bárki rendelhet belőle, alapadagokkal.');
--> statement-breakpoint

-- ===================================================================== segédfüggvények

CREATE OR REPLACE FUNCTION app_customer_allergens(cid integer) RETURNS allergen[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(allergen), '{}') FROM customer_allergies WHERE customer_id = cid
$$;
--> statement-breakpoint
-- Érvényes, négy szem elvével jóváhagyott, „rendelhető” kockázatértékelés az adott receptre és allergénre.
CREATE OR REPLACE FUNCTION app_recipe_severe_ok(rid integer, a allergen) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM severe_allergy_assessments s
    WHERE s.recipe_id = rid AND s.allergen = a AND s.orderable
      AND s.approved_by IS NOT NULL AND s.revoked_at IS NULL AND s.valid_until >= current_date)
$$;
--> statement-breakpoint
-- Ütközik-e egy étel (alapanyagok + opcionálisan recept) a vendég adataival? NULL = rendben, különben az ok.
-- Szabályok (3.6): összetevőként tartalmazott allergén vagy kerülendő alapanyag mindig tiltó; ismeretlen
-- allergénadat tiltó, ha a vendégnek van allergiája; súlyos allergiánál csak érvényes értékeléssel bíró
-- recept engedett (összeállított étel soha).
CREATE OR REPLACE FUNCTION app_meal_conflict(cid integer, ingredient_ids integer[], unknown_items boolean, rid integer)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  mine allergen[] := app_customer_allergens(cid);
  hit allergen;
  sev record;
BEGIN
  SELECT a INTO hit FROM ingredients i, unnest(i.allergens) a
  WHERE i.id = ANY (ingredient_ids) AND a = ANY (mine) LIMIT 1;
  IF hit IS NOT NULL THEN
    RETURN 'Az étel összetevőként tartalmazza: ' || hit;
  END IF;
  IF EXISTS (SELECT 1 FROM customer_dislikes d WHERE d.customer_id = cid AND d.ingredient_id = ANY (ingredient_ids)) THEN
    RETURN 'Az étel a vendég kerülendő alapanyagát tartalmazza';
  END IF;
  IF cardinality(mine) > 0 OR EXISTS (SELECT 1 FROM customer_dislikes d WHERE d.customer_id = cid) THEN
    IF unknown_items OR EXISTS (SELECT 1 FROM ingredients i WHERE i.id = ANY (ingredient_ids) AND i.allergens IS NULL) THEN
      RETURN 'Az étel egy összetevőjének allergénadata hiányzik';
    END IF;
  END IF;
  FOR sev IN SELECT allergen FROM customer_allergies WHERE customer_id = cid AND severity = 'sulyos' LOOP
    IF rid IS NULL OR NOT app_recipe_severe_ok(rid, sev.allergen) THEN
      RETURN 'Súlyos allergia (' || sev.allergen || '): az ételre nincs érvényes, jóváhagyott kockázatértékelés';
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
--> statement-breakpoint
-- Láthatja-e az aktuális vendég vagy edző a receptet: étlapon van, az edző kínálatában van, vagy a látható
-- étrendjében szerepel. (SECURITY DEFINER: a feltételeket itt kifejezetten ellenőrizzük.)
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
              (app_role() = 'ugyfel' AND d.customer_id = app_customer_id() AND d.status::text <> 'piszkozat')
              OR (app_role() = 'edzo' AND cu.trainer_id = app_trainer_id()))))
$$;
--> statement-breakpoint
-- Az edző saját kuponjainak kódjai (a kód oszlop az agora_app számára egyébként nem olvasható).
CREATE OR REPLACE FUNCTION app_my_coupon_codes() RETURNS TABLE (rule_id integer, code text, label text, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id, code, label, active FROM discount_rules
  WHERE app_role() = 'edzo' AND trainer_id = app_trainer_id() AND code IS NOT NULL
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_customer_allergens(integer), app_meal_conflict(integer, integer[], boolean, integer) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_recipe_severe_ok(integer, allergen), app_recipe_visible(integer), app_my_coupon_codes() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_recipe_severe_ok(integer, allergen), app_recipe_visible(integer), app_my_coupon_codes() TO agora_app, agora_staff;
--> statement-breakpoint

-- ===================================================================== receptek és allergénadatok

-- Recept csak akkor hagyható jóvá, ha van összetevője, és minden összetevőjének ki van töltve az allergénadata.
CREATE OR REPLACE FUNCTION trg_recipes_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'jovahagyva' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    IF NOT EXISTS (SELECT 1 FROM recipe_items WHERE recipe_id = NEW.id) THEN
      RAISE EXCEPTION 'A recept nem hagyható jóvá összetevők nélkül.' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM recipe_items ri JOIN ingredients i ON i.id = ri.ingredient_id
               WHERE ri.recipe_id = NEW.id AND i.allergens IS NULL) THEN
      RAISE EXCEPTION 'A recept nem hagyható jóvá: egy összetevőjének hiányzik az allergénadata.' USING ERRCODE = 'check_violation';
    END IF;
    NEW.approved_at := now();
    NEW.approved_by := app_user_id();
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := now();
    IF OLD.preparation IS DISTINCT FROM NEW.preparation THEN
      UPDATE severe_allergy_assessments SET revoked_at = now(), revoke_reason = 'A recept elkészítése megváltozott'
      WHERE recipe_id = NEW.id AND revoked_at IS NULL;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER recipes_guard BEFORE INSERT OR UPDATE ON recipes FOR EACH ROW EXECUTE FUNCTION trg_recipes_guard();
--> statement-breakpoint
-- Összetevő-változás: jóváhagyott receptbe nem kerülhet allergénadat nélküli alapanyag, és a recept
-- súlyos allergiás értékelései automatikusan visszavonódnak.
CREATE OR REPLACE FUNCTION trg_recipe_items_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  rid integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.recipe_id ELSE NEW.recipe_id END;
BEGIN
  IF TG_OP <> 'DELETE' AND EXISTS (SELECT 1 FROM recipes r WHERE r.id = NEW.recipe_id AND r.status = 'jovahagyva')
     AND EXISTS (SELECT 1 FROM ingredients i WHERE i.id = NEW.ingredient_id AND i.allergens IS NULL) THEN
    RAISE EXCEPTION 'Jóváhagyott receptbe csak kitöltött allergénadatú alapanyag kerülhet.' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE severe_allergy_assessments SET revoked_at = now(), revoke_reason = 'A recept összetevői megváltoztak'
  WHERE recipe_id = rid AND revoked_at IS NULL;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER recipe_items_guard AFTER INSERT OR UPDATE OR DELETE ON recipe_items FOR EACH ROW EXECUTE FUNCTION trg_recipe_items_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_ingredients_allergens() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.allergens IS NULL AND EXISTS (
       SELECT 1 FROM recipe_items ri JOIN recipes r ON r.id = ri.recipe_id
       WHERE ri.ingredient_id = NEW.id AND r.status = 'jovahagyva') THEN
    RAISE EXCEPTION 'Jóváhagyott receptben használt alapanyag allergénadata nem törölhető.' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE severe_allergy_assessments s SET revoked_at = now(), revoke_reason = 'Egy összetevő allergénadata megváltozott'
  WHERE s.revoked_at IS NULL AND s.recipe_id IN (SELECT recipe_id FROM recipe_items WHERE ingredient_id = NEW.id);
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER ingredients_allergens AFTER UPDATE OF allergens ON ingredients FOR EACH ROW
  WHEN (OLD.allergens IS DISTINCT FROM NEW.allergens) EXECUTE FUNCTION trg_ingredients_allergens();
--> statement-breakpoint
-- Keresztszennyeződési bejegyzés változása: az adott allergénre szóló értékelés visszavonódik; naplózva.
CREATE OR REPLACE FUNCTION trg_cross_contact_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r recipe_cross_contact := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  UPDATE severe_allergy_assessments SET revoked_at = now(), revoke_reason = 'A keresztszennyeződési adat megváltozott'
  WHERE recipe_id = r.recipe_id AND allergen = r.allergen AND revoked_at IS NULL;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), app_role(), lower(TG_OP), 'recipe_cross_contact', r.recipe_id,
          jsonb_build_object('old', CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
                             'new', CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END));
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER cross_contact_changed AFTER INSERT OR UPDATE OR DELETE ON recipe_cross_contact FOR EACH ROW EXECUTE FUNCTION trg_cross_contact_changed();
--> statement-breakpoint
-- Kockázatértékelés: a jóváhagyó admin, nem azonos a készítővel (CHECK), és minden művelet naplózott.
-- A visszavont értékelés nem éleszthető újra: új értékelést kell felvenni.
CREATE OR REPLACE FUNCTION trg_assessments_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL THEN
    RAISE EXCEPTION 'Visszavont kockázatértékelés nem állítható vissza; új értékelést kell készíteni.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.approved_by IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.approved_by IS DISTINCT FROM NEW.approved_by)
     AND NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.approved_by AND role = 'admin' AND active) THEN
    RAISE EXCEPTION 'A kockázatértékelést csak aktív admin hagyhatja jóvá.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER assessments_guard BEFORE INSERT OR UPDATE ON severe_allergy_assessments FOR EACH ROW EXECUTE FUNCTION trg_assessments_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_assessments_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), app_role(), lower(TG_OP), 'severe_allergy_assessment',
          CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END,
          jsonb_build_object('old', CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
                             'new', CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END));
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER assessments_log AFTER INSERT OR UPDATE OR DELETE ON severe_allergy_assessments FOR EACH ROW EXECUTE FUNCTION trg_assessments_log();
--> statement-breakpoint

-- ===================================================================== étrendek

-- Szerkesztői adatok: ki és mikor; a forrást és az edzőt a jogosultsági szabályok ellenőrzik.
CREATE OR REPLACE FUNCTION trg_diets_stamp() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(NEW.created_by, app_user_id());
  END IF;
  NEW.updated_by := app_user_id();
  NEW.updated_at := now();
  IF NEW.status::text = 'jovahagyva' AND NEW.published_at IS NULL AND NEW.source <> 'feltoltes' THEN
    NEW.published_at := now();
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER diets_stamp BEFORE INSERT OR UPDATE ON diets FOR EACH ROW EXECUTE FUNCTION trg_diets_stamp();
--> statement-breakpoint
-- Egy étkezés ellenőrzése. Minden forrásnál: allergén- és kerülendőalapanyag-ütközés (3.6).
-- Edzői, MI- és admin-étrendnél ezen felül: csak jóváhagyott, a megengedett kínálatban lévő recept, a recept
-- saját összetevői a megengedett gramm-tartományban (× adagszorzó); összeállított ételben csak önállóan
-- használható, kínálatban lévő alapanyag a tartományán belül.
CREATE OR REPLACE FUNCTION app_check_diet_meal(mid integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m record;
  d record;
  bad text;
  allowed integer[];
BEGIN
  SELECT * INTO m FROM diet_meals WHERE id = mid;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO d FROM diets WHERE id = m.diet_id;

  bad := app_meal_conflict(d.customer_id,
           ARRAY(SELECT ingredient_id FROM diet_meal_items WHERE meal_id = mid), false, m.recipe_id);
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Az étkezés nem kerülhet az étrendbe: %.', bad USING ERRCODE = 'check_violation';
  END IF;

  IF d.source = 'feltoltes' THEN RETURN; END IF;

  -- A forrás szerint megengedett kínálatok.
  allowed := ARRAY(
    SELECT c.id FROM catalogs c WHERE c.active AND (
      (d.source = 'edzo' AND EXISTS (SELECT 1 FROM trainer_catalogs tc WHERE tc.catalog_id = c.id AND tc.trainer_id = d.trainer_id))
      OR (d.source = 'ai' AND c.kind = 'mi')
      OR d.source = 'admin'));

  IF m.kind = 'recept' THEN
    IF m.recipe_id IS NULL OR NOT EXISTS (
         SELECT 1 FROM recipes r WHERE r.id = m.recipe_id AND r.status = 'jovahagyva' AND r.active
           AND EXISTS (SELECT 1 FROM catalog_recipes cr WHERE cr.recipe_id = r.id AND cr.catalog_id = ANY (allowed))) THEN
      RAISE EXCEPTION 'Az étrendbe csak a megengedett kínálat jóváhagyott receptje kerülhet.' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
         SELECT 1 FROM diet_meal_items x LEFT JOIN recipe_items ri ON ri.id = x.recipe_item_id
         WHERE x.meal_id = mid AND (
           ri.id IS NULL OR ri.recipe_id <> m.recipe_id OR ri.ingredient_id <> x.ingredient_id
           OR x.amount < coalesce(ri.min_amount, ri.amount) * m.portion_factor
           OR x.amount > coalesce(ri.max_amount, ri.amount) * m.portion_factor)) THEN
      RAISE EXCEPTION 'A recept összetevője vagy mennyisége a megengedett tartományon kívül esik.' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF m.recipe_id IS NOT NULL THEN
      RAISE EXCEPTION 'Összeállított ételhez nem tartozhat recept.' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (
         SELECT 1 FROM diet_meal_items x JOIN ingredients i ON i.id = x.ingredient_id
         WHERE x.meal_id = mid AND (
           NOT i.standalone OR NOT i.active OR i.allergens IS NULL OR x.recipe_item_id IS NOT NULL
           OR NOT EXISTS (SELECT 1 FROM catalog_ingredients ci WHERE ci.ingredient_id = i.id AND ci.catalog_id = ANY (allowed)
                            AND x.amount BETWEEN ci.min_amount AND ci.max_amount))) THEN
      RAISE EXCEPTION 'Összeállított ételbe csak a kínálat önállóan használható alapanyaga kerülhet, a megengedett mennyiségben.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_check_diet_meal(integer) FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_diet_meals_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_check_diet_meal(NEW.id);
  RETURN NULL;
END
$$;
--> statement-breakpoint
-- DEFERRABLE: egy étkezés és a tételei egy tranzakcióban kerülnek be; az ellenőrzés a végén fut.
CREATE CONSTRAINT TRIGGER diet_meals_check AFTER INSERT OR UPDATE ON diet_meals DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_diet_meals_check();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_diet_meal_items_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_check_diet_meal(NEW.meal_id);
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER diet_meal_items_check AFTER INSERT OR UPDATE ON diet_meal_items DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_diet_meal_items_check();
--> statement-breakpoint
-- Étrend-módosítási napló (a feltöltött, 1–3. szakaszbeli étrendeken kívül mindenre).
CREATE OR REPLACE FUNCTION trg_diet_changes_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  rec record := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  did integer;
BEGIN
  IF TG_TABLE_NAME = 'diets' THEN did := rec.id;
  ELSIF TG_TABLE_NAME = 'diet_meals' THEN did := rec.diet_id;
  ELSE SELECT diet_id INTO did FROM diet_meals WHERE id = rec.meal_id;
  END IF;
  IF did IS NULL OR EXISTS (SELECT 1 FROM diets WHERE id = did AND source = 'feltoltes') THEN
    RETURN NULL;
  END IF;
  INSERT INTO diet_changes (diet_id, table_name, row_id, operation, old_data, new_data, changed_by, changed_role)
  VALUES (did, TG_TABLE_NAME, rec.id, lower(TG_OP),
          CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
          CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END,
          app_user_id(), app_role());
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER diets_log AFTER INSERT OR UPDATE ON diets FOR EACH ROW EXECUTE FUNCTION trg_diet_changes_log();
--> statement-breakpoint
CREATE TRIGGER diet_meals_log AFTER INSERT OR UPDATE OR DELETE ON diet_meals FOR EACH ROW EXECUTE FUNCTION trg_diet_changes_log();
--> statement-breakpoint
CREATE TRIGGER diet_meal_items_log AFTER INSERT OR UPDATE OR DELETE ON diet_meal_items FOR EACH ROW EXECUTE FUNCTION trg_diet_changes_log();
--> statement-breakpoint

-- ===================================================================== rendelések, kuponok

-- Minden rendeléshez friss kockázati tájékoztató-elfogadás kell (D14 a); egy elfogadás egy rendeléshez.
CREATE UNIQUE INDEX orders_risk_ack_uq ON orders (risk_acknowledgement_id) WHERE risk_acknowledgement_id IS NOT NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_orders_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ack record;
  rule record;
BEGIN
  -- A „system” környezet a kezdőadatoké és a régi, 3. szakaszbeli mintarendeléseké; minden más rendeléshez kell.
  IF TG_OP = 'INSERT' AND app_role() <> 'system' THEN
    SELECT a.*, n.active AS notice_active INTO ack
    FROM risk_acknowledgements a JOIN risk_notices n ON n.id = a.notice_id WHERE a.id = NEW.risk_acknowledgement_id;
    IF NOT FOUND OR ack.customer_id <> NEW.customer_id OR NOT ack.notice_active THEN
      RAISE EXCEPTION 'A rendeléshez el kell fogadni az érvényes kockázati tájékoztatót.' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT ack.severe AND EXISTS (SELECT 1 FROM customer_allergies WHERE customer_id = NEW.customer_id AND severity = 'sulyos') THEN
      RAISE EXCEPTION 'Súlyos allergia esetén a külön megerősítés is szükséges.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.coupon_rule_id IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.coupon_rule_id IS DISTINCT FROM NEW.coupon_rule_id) THEN
    SELECT * INTO rule FROM discount_rules WHERE id = NEW.coupon_rule_id;
    IF NOT rule.active OR rule.scope <> 'etel' OR (rule.trainer_id IS NOT NULL AND rule.trainer_id IS DISTINCT FROM
         (SELECT trainer_id FROM customers WHERE id = NEW.customer_id)) THEN
      RAISE EXCEPTION 'Ez a kupon ennél a rendelésnél nem használható.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER orders_guard BEFORE INSERT OR UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION trg_orders_guard();
--> statement-breakpoint
-- Edzői kupont csak az adott edző vendége válthat be (a kedvezmény-felhasználásnál is).
CREATE OR REPLACE FUNCTION trg_redemptions_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM discount_rules r WHERE r.id = NEW.rule_id AND r.trainer_id IS NOT NULL
             AND r.trainer_id IS DISTINCT FROM (SELECT trainer_id FROM customers WHERE id = NEW.customer_id)) THEN
    RAISE EXCEPTION 'Edzői kupont csak az edző saját vendége használhat.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER redemptions_guard BEFORE INSERT OR UPDATE ON discount_redemptions FOR EACH ROW EXECUTE FUNCTION trg_redemptions_guard();
--> statement-breakpoint
-- Rendelési tétel: az étlapos tétel az aktív étlap jóváhagyott receptje; minden aktív tétel átmegy az
-- allergénellenőrzésen. A tétel alapanyagai: a recepté, vagy a pillanatkép ingredientId / slug alapján;
-- fel nem ismert tétel ismeretlen allergénadatnak számít.
CREATE OR REPLACE FUNCTION app_order_item_conflict(oi order_items) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cid integer;
  ids integer[];
  unknown boolean := false;
BEGIN
  SELECT customer_id INTO cid FROM orders WHERE id = oi.order_id;
  IF oi.recipe_id IS NOT NULL THEN
    ids := ARRAY(SELECT ingredient_id FROM recipe_items WHERE recipe_id = oi.recipe_id);
  ELSE
    SELECT array_agg(i.id), bool_or(i.id IS NULL) INTO ids, unknown
    FROM jsonb_array_elements(oi.items_snapshot) e
    LEFT JOIN ingredients i ON i.id = CASE WHEN jsonb_typeof(e->'ingredientId') = 'number' THEN (e->>'ingredientId')::integer END
                            OR (e->'ingredientId' IS NULL AND i.slug = e->>'ingredient');
    ids := array_remove(coalesce(ids, '{}'), NULL);
    unknown := coalesce(unknown, false);
  END IF;
  RETURN app_meal_conflict(cid, ids, unknown, oi.recipe_id);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_order_item_conflict(order_items) FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_order_items_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  bad text;
BEGIN
  IF NEW.source = 'etlap' AND (TG_OP = 'INSERT' OR OLD.recipe_id IS DISTINCT FROM NEW.recipe_id) AND NOT EXISTS (
       SELECT 1 FROM catalog_recipes cr JOIN catalogs c ON c.id = cr.catalog_id JOIN recipes r ON r.id = cr.recipe_id
       WHERE cr.recipe_id = NEW.recipe_id AND c.kind = 'etlap' AND c.active AND r.status = 'jovahagyva' AND r.active) THEN
    RAISE EXCEPTION 'Étlapról csak az aktív étlap jóváhagyott étele rendelhető.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'aktiv' THEN
    bad := app_order_item_conflict(NEW);
    IF bad IS NOT NULL THEN
      RAISE EXCEPTION 'Az étel nem rendelhető: %.', bad USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER order_items_guard BEFORE INSERT OR UPDATE ON order_items FOR EACH ROW EXECUTE FUNCTION trg_order_items_guard();
--> statement-breakpoint
-- Ha a vendég allergiája vagy kerülendő alapanyaga változik, a még nem teljesített jövőbeli tételeit a
-- rendszer újraellenőrzi, és az ütközőket megjelöli (3.6, 2. pont) – az admin és a vendég ezt látja.
CREATE OR REPLACE FUNCTION trg_customer_allergy_recheck() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cid integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.customer_id ELSE NEW.customer_id END;
BEGIN
  UPDATE order_items oi SET status = 'allergia_utkozes'
  FROM orders o
  WHERE o.id = oi.order_id AND o.customer_id = cid AND o.status IN ('leadva', 'visszaigazolva')
    AND oi.status = 'aktiv' AND oi.date > current_date AND app_order_item_conflict(oi) IS NOT NULL;
  IF TG_TABLE_NAME = 'customer_allergies' THEN
    INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
    VALUES (app_user_id(), app_role(), lower(TG_OP), 'customer_allergies', cid, '{}');
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER customer_allergies_recheck AFTER INSERT OR UPDATE OR DELETE ON customer_allergies FOR EACH ROW EXECUTE FUNCTION trg_customer_allergy_recheck();
--> statement-breakpoint
CREATE TRIGGER customer_dislikes_recheck AFTER INSERT OR UPDATE OR DELETE ON customer_dislikes FOR EACH ROW EXECUTE FUNCTION trg_customer_allergy_recheck();
--> statement-breakpoint
-- Kockázati tájékoztató elfogadása csak az aktív verzióra.
CREATE OR REPLACE FUNCTION trg_risk_ack_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM risk_notices WHERE id = NEW.notice_id AND active) THEN
    RAISE EXCEPTION 'Csak az érvényes kockázati tájékoztató fogadható el.' USING ERRCODE = 'check_violation';
  END IF;
  NEW.accepted_at := now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER risk_ack_guard BEFORE INSERT ON risk_acknowledgements FOR EACH ROW EXECUTE FUNCTION trg_risk_ack_guard();
--> statement-breakpoint
-- Hozzájárulás: csak visszavonni lehet (egyszer); a megadás ideje és verziója nem írható át.
CREATE OR REPLACE FUNCTION trg_consents_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.withdrawn_at IS NOT NULL OR NEW.withdrawn_at IS NULL
     OR (OLD.user_id, OLD.kind, OLD.version, OLD.given_at) IS DISTINCT FROM (NEW.user_id, NEW.kind, NEW.version, NEW.given_at) THEN
    RAISE EXCEPTION 'A hozzájárulás csak visszavonható; az új hozzájárulás új sor.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER consents_guard BEFORE UPDATE ON consents FOR EACH ROW EXECUTE FUNCTION trg_consents_guard();
--> statement-breakpoint

-- ===================================================================== oszlopjogok (agora_app)

GRANT SELECT (id, name, active) ON restaurants TO agora_app;
--> statement-breakpoint
GRANT SELECT (category, allergens, amount_basis, standalone, diet_tags) ON ingredients TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, restaurant_id, name, slot, description, preparation, active, status, shelf_life_days, storage_note, diet_tags, updated_at) ON recipes TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, recipe_id, ingredient_id, amount, position, min_amount, max_amount) ON recipe_items TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, recipe_id, allergen, risk, source) ON recipe_cross_contact TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, restaurant_id, kind, name, description, active) ON catalogs TO agora_app;
--> statement-breakpoint
GRANT SELECT ON catalog_recipes, catalog_ingredients TO agora_app;
--> statement-breakpoint
GRANT SELECT (trainer_id, catalog_id) ON trainer_catalogs TO agora_app;
--> statement-breakpoint
GRANT SELECT, DELETE ON customer_allergies, customer_dislikes TO agora_app;
--> statement-breakpoint
GRANT INSERT (customer_id, allergen, severity) ON customer_allergies TO agora_app;
--> statement-breakpoint
GRANT UPDATE (severity, updated_at) ON customer_allergies TO agora_app;
--> statement-breakpoint
GRANT INSERT (customer_id, ingredient_id) ON customer_dislikes TO agora_app;
--> statement-breakpoint
GRANT SELECT ON consents TO agora_app;
--> statement-breakpoint
GRANT INSERT (user_id, kind, version) ON consents TO agora_app;
--> statement-breakpoint
GRANT UPDATE (withdrawn_at) ON consents TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, version, text, severe_text, active, published_at) ON risk_notices TO agora_app;
--> statement-breakpoint
GRANT SELECT ON risk_acknowledgements TO agora_app;
--> statement-breakpoint
GRANT INSERT (customer_id, notice_id, severe) ON risk_acknowledgements TO agora_app;
--> statement-breakpoint
GRANT SELECT (trainer_id, scope) ON discount_rules TO agora_app;
--> statement-breakpoint
GRANT SELECT (restaurant_id, confirmed_at, coupon_rule_id, risk_acknowledgement_id) ON orders TO agora_app;
--> statement-breakpoint
GRANT SELECT (source, recipe_id, status) ON order_items TO agora_app;
--> statement-breakpoint
GRANT SELECT ON diet_changes TO agora_app;
--> statement-breakpoint
-- Az edző étrendet állít össze a hozzárendelt vendégeinek (a sorszintű szabályok szűkítik).
GRANT INSERT (customer_id, trainer_id, title, valid_from, valid_to, target_kcal, target_protein, target_carbs, target_fat, status, source, version, supersedes_id) ON diets TO agora_app;
--> statement-breakpoint
GRANT UPDATE (title, valid_from, valid_to, target_kcal, target_protein, target_carbs, target_fat, status) ON diets TO agora_app;
--> statement-breakpoint
GRANT INSERT (diet_id, day, slot, name, recipe_id, kind, portion_factor), DELETE ON diet_meals TO agora_app;
--> statement-breakpoint
GRANT UPDATE (name, recipe_id, kind, portion_factor) ON diet_meals TO agora_app;
--> statement-breakpoint
GRANT INSERT (meal_id, ingredient_id, amount, pieces, preparation, position, recipe_item_id), DELETE ON diet_meal_items TO agora_app;
--> statement-breakpoint
GRANT UPDATE (amount, pieces, preparation, position) ON diet_meal_items TO agora_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE diets_id_seq, diet_meals_id_seq, diet_meal_items_id_seq, customer_allergies_id_seq, customer_dislikes_id_seq, consents_id_seq, risk_acknowledgements_id_seq TO agora_app;
--> statement-breakpoint
-- A naplók csak bővíthetők: az admin sem írhatja át és nem törölheti őket.
REVOKE UPDATE, DELETE ON audit_log, diet_changes FROM agora_staff;
--> statement-breakpoint

-- ===================================================================== sorszintű szabályok (RLS)

ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE recipes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY recipes_staff ON recipes TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY recipes_visible ON recipes FOR SELECT TO agora_app USING (app_recipe_visible(id));
--> statement-breakpoint
ALTER TABLE recipe_items ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE recipe_items FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY recipe_items_staff ON recipe_items TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY recipe_items_visible ON recipe_items FOR SELECT TO agora_app USING (app_recipe_visible(recipe_id));
--> statement-breakpoint
ALTER TABLE recipe_cross_contact ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE recipe_cross_contact FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY recipe_cross_contact_staff ON recipe_cross_contact TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY recipe_cross_contact_visible ON recipe_cross_contact FOR SELECT TO agora_app USING (app_recipe_visible(recipe_id));
--> statement-breakpoint
ALTER TABLE severe_allergy_assessments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE severe_allergy_assessments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY severe_allergy_assessments_staff ON severe_allergy_assessments TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE catalogs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE catalogs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY catalogs_staff ON catalogs TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY catalogs_visible ON catalogs FOR SELECT TO agora_app USING (
  app_role() IN ('ugyfel', 'edzo') AND active AND (kind = 'etlap'
    OR (app_role() = 'edzo' AND EXISTS (SELECT 1 FROM trainer_catalogs tc WHERE tc.catalog_id = catalogs.id AND tc.trainer_id = app_trainer_id()))));
--> statement-breakpoint
ALTER TABLE catalog_recipes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE catalog_recipes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY catalog_recipes_staff ON catalog_recipes TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY catalog_recipes_visible ON catalog_recipes FOR SELECT TO agora_app USING (EXISTS (SELECT 1 FROM catalogs c WHERE c.id = catalog_id));
--> statement-breakpoint
ALTER TABLE catalog_ingredients ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE catalog_ingredients FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY catalog_ingredients_staff ON catalog_ingredients TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY catalog_ingredients_visible ON catalog_ingredients FOR SELECT TO agora_app USING (EXISTS (SELECT 1 FROM catalogs c WHERE c.id = catalog_id));
--> statement-breakpoint
ALTER TABLE trainer_catalogs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE trainer_catalogs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY trainer_catalogs_staff ON trainer_catalogs TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY trainer_catalogs_own ON trainer_catalogs FOR SELECT TO agora_app USING (app_role() = 'edzo' AND trainer_id = app_trainer_id());
--> statement-breakpoint
ALTER TABLE customer_allergies ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE customer_allergies FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY customer_allergies_staff ON customer_allergies TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY customer_allergies_visible ON customer_allergies FOR SELECT TO agora_app USING (app_can_see_customer(customer_id));
--> statement-breakpoint
CREATE POLICY customer_allergies_own_insert ON customer_allergies FOR INSERT TO agora_app WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
CREATE POLICY customer_allergies_own_update ON customer_allergies FOR UPDATE TO agora_app USING (app_role() = 'ugyfel' AND customer_id = app_customer_id()) WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
CREATE POLICY customer_allergies_own_delete ON customer_allergies FOR DELETE TO agora_app USING (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
ALTER TABLE customer_dislikes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE customer_dislikes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY customer_dislikes_staff ON customer_dislikes TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY customer_dislikes_visible ON customer_dislikes FOR SELECT TO agora_app USING (app_can_see_customer(customer_id));
--> statement-breakpoint
CREATE POLICY customer_dislikes_own_insert ON customer_dislikes FOR INSERT TO agora_app WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
CREATE POLICY customer_dislikes_own_delete ON customer_dislikes FOR DELETE TO agora_app USING (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
ALTER TABLE consents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE consents FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY consents_staff ON consents TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY consents_own_select ON consents FOR SELECT TO agora_app USING (user_id = app_user_id());
--> statement-breakpoint
CREATE POLICY consents_own_insert ON consents FOR INSERT TO agora_app WITH CHECK (user_id = app_user_id());
--> statement-breakpoint
CREATE POLICY consents_own_update ON consents FOR UPDATE TO agora_app USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id());
--> statement-breakpoint
ALTER TABLE risk_acknowledgements ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE risk_acknowledgements FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY risk_acknowledgements_staff ON risk_acknowledgements TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY risk_acknowledgements_own_select ON risk_acknowledgements FOR SELECT TO agora_app USING (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
CREATE POLICY risk_acknowledgements_own_insert ON risk_acknowledgements FOR INSERT TO agora_app WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
ALTER TABLE discount_rules ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE discount_rules FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY discount_rules_staff ON discount_rules TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
-- Edzői kupont csak az edző maga és a saját vendégei látnak; másik edző soha.
CREATE POLICY discount_rules_visible ON discount_rules FOR SELECT TO agora_app USING (
  app_role() IN ('ugyfel', 'edzo') AND (trainer_id IS NULL
    OR (app_role() = 'edzo' AND trainer_id = app_trainer_id())
    OR (app_role() = 'ugyfel' AND trainer_id = (SELECT c.trainer_id FROM customers c WHERE c.id = app_customer_id()))));
--> statement-breakpoint
ALTER TABLE diet_changes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE diet_changes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY diet_changes_staff ON diet_changes FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY diet_changes_visible ON diet_changes FOR SELECT TO agora_app USING (EXISTS (SELECT 1 FROM diets d WHERE d.id = diet_id));
--> statement-breakpoint
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY audit_log_staff_select ON audit_log FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY audit_log_staff_insert ON audit_log FOR INSERT TO agora_staff WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
-- A vendég a piszkozatot nem látja: az az edző félkész munkája, közzétételkor válik láthatóvá.
DROP POLICY diets_visible ON diets;
--> statement-breakpoint
CREATE POLICY diets_visible ON diets FOR SELECT TO agora_app USING (
  app_can_see_customer(customer_id) AND (app_role() = 'edzo' OR status::text <> 'piszkozat'));
--> statement-breakpoint
-- Az edző csak a saját, hozzárendelt vendégének, saját nevében („edzo” forrással) írhat étrendet.
CREATE POLICY diets_trainer_insert ON diets FOR INSERT TO agora_app WITH CHECK (
  app_role() = 'edzo' AND source = 'edzo' AND trainer_id = app_trainer_id() AND app_can_see_customer(customer_id)
  AND status::text IN ('piszkozat', 'jovahagyva'));
--> statement-breakpoint
CREATE POLICY diets_trainer_update ON diets FOR UPDATE TO agora_app
  USING (app_role() = 'edzo' AND source = 'edzo' AND trainer_id = app_trainer_id() AND app_can_see_customer(customer_id))
  WITH CHECK (app_role() = 'edzo' AND source = 'edzo' AND trainer_id = app_trainer_id() AND app_can_see_customer(customer_id)
    AND status::text IN ('piszkozat', 'jovahagyva', 'lejart'));
--> statement-breakpoint
CREATE POLICY diet_meals_trainer_write ON diet_meals FOR ALL TO agora_app
  USING (app_role() = 'edzo' AND EXISTS (SELECT 1 FROM diets d WHERE d.id = diet_id AND d.source = 'edzo' AND d.trainer_id = app_trainer_id()))
  WITH CHECK (app_role() = 'edzo' AND EXISTS (SELECT 1 FROM diets d WHERE d.id = diet_id AND d.source = 'edzo' AND d.trainer_id = app_trainer_id()));
--> statement-breakpoint
CREATE POLICY diet_meal_items_trainer_write ON diet_meal_items FOR ALL TO agora_app
  USING (app_role() = 'edzo' AND EXISTS (SELECT 1 FROM diet_meals m JOIN diets d ON d.id = m.diet_id
         WHERE m.id = meal_id AND d.source = 'edzo' AND d.trainer_id = app_trainer_id()))
  WITH CHECK (app_role() = 'edzo' AND EXISTS (SELECT 1 FROM diet_meals m JOIN diets d ON d.id = m.diet_id
         WHERE m.id = meal_id AND d.source = 'edzo' AND d.trainer_id = app_trainer_id()));
