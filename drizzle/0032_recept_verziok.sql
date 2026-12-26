-- 0032 – receptverziók (2026-12-26, H3).
-- Hiány, amelyet pótol: a jóváhagyott recept összetevőinek változása eddig csak az audit_log-ba került (0017),
-- soronként; a recept egy korábbi állapota egészében nem volt visszakereshető, és az admin nem látta, mi
-- változott két jóváhagyott állapot között. Most minden jóváhagyáskor és a jóváhagyott recept minden
-- tartalmi változásakor (összetevő, mennyiség, tartomány, elkészítés, tárolás, keresztszennyeződés) új,
-- sorszámozott verzió készül, a recept teljes pillanatképével. Csak bővíthető: módosítani, törölni senki nem tud.
-- A rendelések továbbra is a saját tárolt adagjukat őrzik (items_snapshot); ez a recept története.
-- Nem destruktív: új tábla, függvények, triggerek; a meglévő jóváhagyott receptek 1. verziót kapnak
-- („kiinduló állapot”), meglévő adat nem változik.

CREATE TABLE IF NOT EXISTS recipe_versions (
  id serial PRIMARY KEY,
  recipe_id integer NOT NULL REFERENCES recipes(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  reason text NOT NULL,
  snapshot jsonb NOT NULL,
  by_user integer REFERENCES users(id) ON DELETE SET NULL,
  by_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipe_id, version)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS recipe_versions_recipe_idx ON recipe_versions (recipe_id, version DESC);
--> statement-breakpoint
REVOKE ALL ON recipe_versions FROM agora_app, agora_trainer, agora_kitchen, agora_staff;
--> statement-breakpoint
REVOKE ALL ON SEQUENCE recipe_versions_id_seq FROM agora_app, agora_trainer, agora_kitchen, agora_staff;
--> statement-breakpoint
GRANT SELECT ON recipe_versions TO agora_staff;
--> statement-breakpoint
ALTER TABLE recipe_versions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE recipe_versions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS recipe_versions_staff ON recipe_versions;
--> statement-breakpoint
CREATE POLICY recipe_versions_staff ON recipe_versions FOR SELECT TO agora_staff
  USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint

-- A recept teljes állapota: adatok, összetevők sorrendben (névvel, egységgel, allergénnel), keresztszennyeződés.
CREATE OR REPLACE FUNCTION app_recipe_snapshot(rid integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'name', r.name, 'slot', r.slot, 'status', r.status, 'active', r.active,
    'description', r.description, 'preparation', r.preparation,
    'shelfLifeDays', r.shelf_life_days, 'storageNote', r.storage_note, 'dietTags', to_jsonb(r.diet_tags),
    'items', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'ingredientId', i.id, 'ingredient', i.name, 'unit', i.unit, 'amount', ri.amount,
               'min', ri.min_amount, 'max', ri.max_amount, 'allergens', to_jsonb(i.allergens))
             ORDER BY ri.position, ri.id)
      FROM recipe_items ri JOIN ingredients i ON i.id = ri.ingredient_id WHERE ri.recipe_id = r.id), '[]'::jsonb),
    'crossContact', coalesce((
      SELECT jsonb_agg(jsonb_build_object('allergen', c.allergen, 'risk', c.risk, 'source', c.source) ORDER BY c.allergen)
      FROM recipe_cross_contact c WHERE c.recipe_id = r.id), '[]'::jsonb))
  FROM recipes r WHERE r.id = rid
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_recipe_snapshot(integer) FROM PUBLIC;
--> statement-breakpoint

-- Új verzió, ha a recept jóváhagyott, és az állapota tényleg eltér az utolsó verziótól.
CREATE OR REPLACE FUNCTION app_recipe_version_add(rid integer, why text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  snap jsonb;
  last record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM recipes WHERE id = rid AND status = 'jovahagyva') THEN
    RETURN;
  END IF;
  -- One writer at a time per recipe (two edits in parallel would take the same number).
  PERFORM pg_advisory_xact_lock(32, rid);
  snap := app_recipe_snapshot(rid);
  SELECT version, snapshot INTO last FROM recipe_versions WHERE recipe_id = rid ORDER BY version DESC LIMIT 1;
  -- The status and the active flag alone do not make a version (recipes_status_log, 0021, records those).
  IF last.snapshot IS NOT NULL AND (last.snapshot - 'status' - 'active') = (snap - 'status' - 'active') THEN
    RETURN;
  END IF;
  INSERT INTO recipe_versions (recipe_id, version, reason, snapshot, by_user, by_role)
  VALUES (rid, coalesce(last.version, 0) + 1, why, snap, app_user_id(), coalesce(nullif(app_role(), ''), 'system'));
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_recipe_version_add(integer, text) FROM PUBLIC;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION trg_recipes_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status <> 'jovahagyva' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN
    PERFORM app_recipe_version_add(NEW.id, 'Jóváhagyva');
  -- Only the recipe's own data: the bookkeeping columns (updated_at, content_changed_at – set by the
  -- recipe_items triggers) make no version; the ingredient's own trigger names the change.
  ELSIF (OLD.name, OLD.slot, OLD.description, OLD.preparation, OLD.shelf_life_days, OLD.storage_note, OLD.diet_tags)
        IS DISTINCT FROM (NEW.name, NEW.slot, NEW.description, NEW.preparation, NEW.shelf_life_days, NEW.storage_note, NEW.diet_tags) THEN
    PERFORM app_recipe_version_add(NEW.id, 'A recept adatai módosultak');
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_recipes_version() FROM PUBLIC;
--> statement-breakpoint
DROP TRIGGER IF EXISTS recipes_version ON recipes;
--> statement-breakpoint
CREATE TRIGGER recipes_version AFTER INSERT OR UPDATE ON recipes FOR EACH ROW EXECUTE FUNCTION trg_recipes_version();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION trg_recipe_items_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  rid integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.recipe_id ELSE NEW.recipe_id END;
  ing integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.ingredient_id ELSE NEW.ingredient_id END;
  nm text;
BEGIN
  SELECT name INTO nm FROM ingredients WHERE id = ing;
  PERFORM app_recipe_version_add(rid, CASE TG_OP
    WHEN 'INSERT' THEN 'Új összetevő: ' || coalesce(nm, '?')
    WHEN 'DELETE' THEN 'Összetevő törölve: ' || coalesce(nm, '?')
    ELSE 'Összetevő módosítva: ' || coalesce(nm, '?') END);
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_recipe_items_version() FROM PUBLIC;
--> statement-breakpoint
DROP TRIGGER IF EXISTS recipe_items_version ON recipe_items;
--> statement-breakpoint
CREATE TRIGGER recipe_items_version AFTER INSERT OR UPDATE OR DELETE ON recipe_items FOR EACH ROW EXECUTE FUNCTION trg_recipe_items_version();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION trg_recipe_cross_contact_version() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_recipe_version_add(CASE WHEN TG_OP = 'DELETE' THEN OLD.recipe_id ELSE NEW.recipe_id END,
    'Keresztszennyeződés: ' || (CASE WHEN TG_OP = 'DELETE' THEN OLD.allergen ELSE NEW.allergen END)::text);
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_recipe_cross_contact_version() FROM PUBLIC;
--> statement-breakpoint
DROP TRIGGER IF EXISTS recipe_cross_contact_version ON recipe_cross_contact;
--> statement-breakpoint
CREATE TRIGGER recipe_cross_contact_version AFTER INSERT OR UPDATE OR DELETE ON recipe_cross_contact
  FOR EACH ROW EXECUTE FUNCTION trg_recipe_cross_contact_version();
--> statement-breakpoint

-- Kiinduló állapot: minden már jóváhagyott recept 1. verziója (a mostani tartalommal).
INSERT INTO recipe_versions (recipe_id, version, reason, snapshot, by_user, by_role)
SELECT r.id, 1, 'Kiinduló állapot (a verziókövetés bevezetésekor)', app_recipe_snapshot(r.id), NULL, 'system'
FROM recipes r
WHERE r.status = 'jovahagyva' AND NOT EXISTS (SELECT 1 FROM recipe_versions v WHERE v.recipe_id = r.id);
