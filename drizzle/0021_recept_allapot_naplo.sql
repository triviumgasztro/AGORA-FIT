-- 0021 – a recept állapotváltásának naplózása (2026-12-18).
-- Hiány, amelyet pótol: a recept jóváhagyása, visszavonása (piszkozat/archivált) és ki-be kapcsolása csak akkor került
-- az audit_log-ba, ha épp rendelési tételt tartott vissza (0018 'recept_visszavonas'). A recept állapota élelmiszer-
-- biztonsági döntés (jóváhagyott receptből lehet étrend és rendelés), ezért minden változása naplózva: ki, mikor, mit.
-- Nem destruktív: csak függvény és trigger; meglévő adat nem változik.

CREATE OR REPLACE FUNCTION trg_recipes_status_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), coalesce(nullif(app_role(), ''), 'system'), 'recept_allapot', 'recipes', NEW.id,
          jsonb_build_object('name', NEW.name, 'old', jsonb_build_object('status', OLD.status, 'active', OLD.active),
                             'new', jsonb_build_object('status', NEW.status, 'active', NEW.active)));
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_recipes_status_log() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER recipes_status_log AFTER UPDATE OF status, active ON recipes FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.active IS DISTINCT FROM NEW.active) EXECUTE FUNCTION trg_recipes_status_log();
