-- 0007 – konyhai gyártási modul (7. pont): a konyha saját, szűk adatbázis-szerepköre.
-- A konyha (agora_kitchen) egyetlen táblához sem kap közvetlen jogot: csak az alábbi függvényeken át olvas,
-- és ezek csak a gyártáshoz szükséges oszlopokat adják vissza (árak, elérhetőségek, címek, egyéb
-- egészségügyi adatok nélkül). Nem destruktív: új szerepkör, új függvények és jogok; adatot nem módosít.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agora_kitchen') THEN
    CREATE ROLE agora_kitchen NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
GRANT agora_kitchen TO CURRENT_USER;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO agora_kitchen;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_role(), app_user_id() TO agora_kitchen;
--> statement-breakpoint

-- Csak a konyha és az admin hívhatja (az admin a konyhai nézetet ellenőrzésre látja).
CREATE OR REPLACE FUNCTION app_kitchen_check() RETURNS void
LANGUAGE plpgsql STABLE SET search_path = public AS $$
BEGIN
  IF app_role() IS DISTINCT FROM 'konyha' AND app_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Ehhez nincs jogosultságod.' USING ERRCODE = 'insufficient_privilege';
  END IF;
END
$$;
--> statement-breakpoint

-- Egy nap tételei a nem lemondott rendelésekből. A vendégből csak a rövid név (vezetéknév + kezdőbetű) és
-- – az adag biztonságos elkészítéséhez – a súlyos allergiái látszanak; más egészségügyi adat, cím, telefon nem.
CREATE OR REPLACE FUNCTION kitchen_day_items(d date)
RETURNS TABLE (
  item_id integer, order_id integer, order_number text, order_status text, fulfilment text, time_slot_label text,
  packaging text, guest_label text, slot text, meal_name text, recipe_id integer, items_snapshot jsonb,
  quantity integer, item_status text, severe_allergens text[]
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_kitchen_check();
  RETURN QUERY
  SELECT oi.id, o.id, o.number, o.status::text, o.mode::text, o.time_slot_label, o.packaging::text,
    (u.last_name || ' ' || left(u.first_name, 1) || '.')::text,
    oi.slot::text, oi.meal_name, oi.recipe_id, oi.items_snapshot, oi.quantity, oi.status::text,
    ARRAY(SELECT ca.allergen::text FROM customer_allergies ca
          WHERE ca.customer_id = o.customer_id AND ca.severity = 'sulyos' ORDER BY 1)
  FROM order_items oi
  JOIN orders o ON o.id = oi.order_id
  JOIN customers c ON c.id = o.customer_id
  JOIN users u ON u.id = c.user_id
  WHERE oi.date = d AND o.status::text <> 'lemondva' AND oi.status::text <> 'lemondva'
  ORDER BY o.number, oi.slot, oi.id;
END
$$;
--> statement-breakpoint

-- Alapanyagadatok a mennyiségekhez és a címkékhez (beszerzési ár nélkül).
CREATE OR REPLACE FUNCTION kitchen_ingredients(ids integer[])
RETURNS TABLE (
  id integer, name text, unit text, allergens text[], amount_basis text, yield_factor numeric, piece_weight numeric, category text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_kitchen_check();
  RETURN QUERY
  SELECT i.id, i.name, i.unit::text, i.allergens::text[], i.amount_basis::text, i.yield_factor, i.piece_weight, i.category
  FROM ingredients i WHERE i.id = ANY(ids);
END
$$;
--> statement-breakpoint

-- Receptadatok: elkészítés, tárolás (ahogy az admin rögzítette), a rögzített „nyomokban” kockázatok és az
-- érvényes, jóváhagyott súlyos-allergia kockázatértékelések konyhai intézkedései.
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
                AND s.valid_until >= current_date), '[]'::jsonb)
  FROM recipes r WHERE r.id = ANY(ids);
END
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION app_kitchen_check(), kitchen_day_items(date), kitchen_ingredients(integer[]), kitchen_recipes(integer[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_kitchen_check(), kitchen_day_items(date), kitchen_ingredients(integer[]), kitchen_recipes(integer[])
  TO agora_kitchen, agora_staff;
