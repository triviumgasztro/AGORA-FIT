-- 0015 – allergén-újraellenőrzés a már leadott rendeléseknél (audit, 2026-12-16).
-- Hibák, amelyeket javít:
--  1. A rendelési tétel ütközés-ellenőrzése receptes tételnél csak a recept JELENLEGI összetevőit nézte, a
--     rendeléskor rögzített adagot (amit a konyha ténylegesen elkészít) nem. Most mindkettőt (unió).
--  2. Ha egy ALAPANYAG allergénadata, egy RECEPT összetevői vagy egy súlyos allergiás KOCKÁZATÉRTÉKELÉS változott
--     (visszavonás, törlés, rendelhetőség megvonása), a már leadott jövőbeli tételeket semmi nem ellenőrizte újra:
--     csak a vendég saját allergiájának változása tette ezt. Most ezek a változások is újraellenőriznek, és az
--     ütköző tételt „allergia_utkozes” állapotba teszik (a konyha nem gyártja, az admin és a vendég látja). Naplózva.
--  3. Az újraellenőrzés a mai napot kihagyta (oi.date > current_date), és UTC szerinti dátumot használt. Most a mai
--     naptól (Budapest) ellenőriz. A súlyos allergiás értékelés érvényessége is a budapesti dátumhoz igazodik.
-- Nem destruktív: csak függvények és triggerek; meglévő adat nem változik (ütközés csak egy jövőbeli változáskor jelölődik).
-- A szabályok nem lazulnak: minden pont szigorítás.

CREATE OR REPLACE FUNCTION app_order_item_conflict(oi order_items) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cid integer;
  ids integer[];
  unknown boolean := false;
BEGIN
  SELECT customer_id INTO cid FROM orders WHERE id = oi.order_id;
  -- A rögzített adag alapanyagai (ezt készíti a konyha); fel nem ismert elem ismeretlen allergénadatnak számít.
  SELECT array_agg(i.id), bool_or(i.id IS NULL) INTO ids, unknown
  FROM jsonb_array_elements(oi.items_snapshot) e
  LEFT JOIN ingredients i ON i.id = CASE WHEN jsonb_typeof(e->'ingredientId') = 'number' THEN (e->>'ingredientId')::integer END
                          OR (e->'ingredientId' IS NULL AND i.slug = e->>'ingredient');
  ids := array_remove(coalesce(ids, '{}'), NULL);
  unknown := coalesce(unknown, false);
  -- Receptes tételnél a recept jelenlegi összetevői is (a konyha a recept elkészítési leírásával dolgozik).
  IF oi.recipe_id IS NOT NULL THEN
    ids := ids || ARRAY(SELECT ingredient_id FROM recipe_items WHERE recipe_id = oi.recipe_id);
  END IF;
  RETURN app_meal_conflict(cid, ids, unknown, oi.recipe_id);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_order_item_conflict(order_items) FROM PUBLIC;
--> statement-breakpoint

-- A megadott jövőbeli, aktív tételek közül az ütközőket megjelöli; visszaadja, hányat. Naplóz, ha volt ilyen.
CREATE OR REPLACE FUNCTION app_flag_conflicting_items(cand integer[], cause text, ent text, ent_id integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  flagged integer[];
BEGIN
  IF cand IS NULL OR cardinality(cand) = 0 THEN RETURN 0; END IF;
  WITH f AS (
    UPDATE order_items oi SET status = 'allergia_utkozes'
    FROM orders o
    WHERE oi.id = ANY (cand) AND o.id = oi.order_id AND o.status::text NOT IN ('teljesitve', 'lemondva')
      AND oi.status = 'aktiv' AND oi.date >= app_today() AND app_order_item_conflict(oi) IS NOT NULL
    RETURNING oi.id
  )
  SELECT array_agg(id ORDER BY id) INTO flagged FROM f;
  IF flagged IS NOT NULL THEN
    INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
    VALUES (app_user_id(), coalesce(app_role(), 'system'), 'allergia_ujraellenorzes', ent, ent_id,
            jsonb_build_object('reason', cause, 'order_items', to_jsonb(flagged)));
  END IF;
  RETURN coalesce(cardinality(flagged), 0);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_flag_conflicting_items(integer[], text, text, integer) FROM PUBLIC;
--> statement-breakpoint

-- Jövőbeli, aktív tételek, amelyekben az alapanyag szerepel (a rögzített adagban vagy a tétel receptjében).
CREATE OR REPLACE FUNCTION app_future_items_with_ingredient(ing integer) RETURNS integer[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(oi.id), '{}') FROM order_items oi
  WHERE oi.status = 'aktiv' AND oi.date >= app_today() AND (
    oi.recipe_id IN (SELECT recipe_id FROM recipe_items WHERE ingredient_id = ing)
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(oi.items_snapshot) e
               WHERE (jsonb_typeof(e->'ingredientId') = 'number' AND (e->>'ingredientId')::integer = ing)
                  OR (e->'ingredientId' IS NULL AND e->>'ingredient' = (SELECT slug FROM ingredients WHERE id = ing))))
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_future_items_with_recipe(rid integer) RETURNS integer[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(oi.id), '{}') FROM order_items oi
  WHERE oi.status = 'aktiv' AND oi.date >= app_today() AND oi.recipe_id = rid
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_future_items_with_ingredient(integer), app_future_items_with_recipe(integer) FROM PUBLIC;
--> statement-breakpoint

-- 1. Alapanyag allergénadata változott (a meglévő trigger mellé: az értékelések visszavonása ott marad).
CREATE OR REPLACE FUNCTION trg_ingredients_allergens_recheck() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_flag_conflicting_items(app_future_items_with_ingredient(NEW.id), 'Egy alapanyag allergénadata megváltozott', 'ingredients', NEW.id);
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER ingredients_allergens_recheck AFTER UPDATE OF allergens ON ingredients FOR EACH ROW
  WHEN (OLD.allergens IS DISTINCT FROM NEW.allergens) EXECUTE FUNCTION trg_ingredients_allergens_recheck();
--> statement-breakpoint

-- 2. Recept összetevője változott.
CREATE OR REPLACE FUNCTION trg_recipe_items_recheck() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  rid integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.recipe_id ELSE NEW.recipe_id END;
BEGIN
  PERFORM app_flag_conflicting_items(app_future_items_with_recipe(rid), 'A recept összetevői megváltoztak', 'recipes', rid);
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER recipe_items_recheck AFTER INSERT OR UPDATE OR DELETE ON recipe_items FOR EACH ROW EXECUTE FUNCTION trg_recipe_items_recheck();
--> statement-breakpoint

-- 3. Súlyos allergiás kockázatértékelés visszavonva, törölve vagy nem rendelhetővé téve.
CREATE OR REPLACE FUNCTION trg_assessments_recheck() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE'
     OR (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
     OR (OLD.orderable AND NOT NEW.orderable)
     OR NEW.valid_until < OLD.valid_until THEN
    PERFORM app_flag_conflicting_items(app_future_items_with_recipe(OLD.recipe_id), 'A súlyos allergiás kockázatértékelés már nem érvényes', 'recipes', OLD.recipe_id);
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER assessments_recheck AFTER UPDATE OR DELETE ON severe_allergy_assessments FOR EACH ROW EXECUTE FUNCTION trg_assessments_recheck();
--> statement-breakpoint

-- 4. A vendég allergiájának változása: a mai naptól (Budapest), ugyanazzal a függvénnyel.
CREATE OR REPLACE FUNCTION trg_customer_allergy_recheck() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cid integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.customer_id ELSE NEW.customer_id END;
BEGIN
  UPDATE order_items oi SET status = 'allergia_utkozes'
  FROM orders o
  WHERE o.id = oi.order_id AND o.customer_id = cid AND o.status::text NOT IN ('teljesitve', 'lemondva')
    AND oi.status = 'aktiv' AND oi.date >= app_today() AND app_order_item_conflict(oi) IS NOT NULL;
  IF TG_TABLE_NAME = 'customer_allergies' THEN
    INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
    VALUES (app_user_id(), app_role(), lower(TG_OP), 'customer_allergies', cid, '{}');
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint

-- 5. Az értékelés érvényessége a budapesti naptári nap szerint (az UTC-dátum éjfél után 1–2 órával később vált).
CREATE OR REPLACE FUNCTION app_recipe_severe_ok(rid integer, a allergen) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM severe_allergy_assessments s
    WHERE s.recipe_id = rid AND s.allergen = a AND s.orderable
      AND s.approved_by IS NOT NULL AND s.revoked_at IS NULL AND s.valid_until >= app_today())
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION kitchen_recipes(ids integer[])
RETURNS TABLE (
  id integer, name text, preparation text, storage_note text, shelf_life_days integer, traces text[], measures jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_kitchen_check();
  RETURN QUERY
  SELECT r.id, r.name, r.preparation, r.storage_note, r.shelf_life_days,
    ARRAY(SELECT x.allergen::text FROM recipe_cross_contact x WHERE x.recipe_id = r.id AND x.risk = 'nyomokban' ORDER BY 1),
    coalesce((SELECT jsonb_agg(jsonb_build_object('allergen', s.allergen, 'measures', s.measures) ORDER BY s.allergen)
              FROM severe_allergy_assessments s
              WHERE s.recipe_id = r.id AND s.orderable AND s.approved_by IS NOT NULL AND s.revoked_at IS NULL
                AND s.valid_until >= app_today()), '[]'::jsonb)
  FROM recipes r WHERE r.id = ANY(ids);
END
$$;
