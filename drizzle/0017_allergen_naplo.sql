-- 0017 – az allergénadat változásainak naplózása (audit, 2026-12-16).
-- Hiány, amelyet pótol: egy ALAPANYAG allergénadatának módosítása és egy JÓVÁHAGYOTT RECEPT összetevőinek változása
-- nem került az audit_log-ba (csak akkor, ha épp visszatartott egy rendelési tételt – 0015). A keresztszennyeződés
-- (0003, 0014), a súlyos allergiás kockázatértékelés (0003) és a vendég allergiája (0003) már naplózva volt.
-- Most ki, mikor, mit és mire változtatott – minden felületről és nyers SQL-ből is. A napló csak bővíthető (0003).
-- Nem destruktív: csak függvények és triggerek; meglévő adat nem változik.

CREATE OR REPLACE FUNCTION trg_ingredients_allergens_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), app_role(), 'update', 'ingredient_allergens', NEW.id,
          jsonb_build_object('name', NEW.name, 'old', to_jsonb(OLD.allergens), 'new', to_jsonb(NEW.allergens)));
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_ingredients_allergens_log() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER ingredients_allergens_log AFTER UPDATE OF allergens ON ingredients FOR EACH ROW
  WHEN (OLD.allergens IS DISTINCT FROM NEW.allergens) EXECUTE FUNCTION trg_ingredients_allergens_log();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_recipe_items_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  rid integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.recipe_id ELSE NEW.recipe_id END;
BEGIN
  -- Only an approved recipe: a draft is being written, and approving it checks it whole (0003).
  IF EXISTS (SELECT 1 FROM recipes WHERE id = rid AND status = 'jovahagyva') THEN
    INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
    VALUES (app_user_id(), app_role(), lower(TG_OP), 'recipe_items', rid,
            jsonb_build_object('old', CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
                               'new', CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END));
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_recipe_items_log() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER recipe_items_log AFTER INSERT OR UPDATE OR DELETE ON recipe_items FOR EACH ROW EXECUTE FUNCTION trg_recipe_items_log();
