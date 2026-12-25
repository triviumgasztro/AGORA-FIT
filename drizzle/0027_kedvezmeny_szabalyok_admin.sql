-- 0027 – Kedvezményszabályok kezelése az adminban: napló és védelem (2026-12-25).
--
--  * Minden kedvezményszabály-változás naplózódik (audit_log, entity 'discount_rules'): ki, mikor, mi változott
--    (régi és új érték), és az admin indoklása (app.change_note). Az edzői kupon létrehozása és kikapcsolása is.
--  * A szabály azonosító mezői (key, type, scope, trainer_id) nem módosíthatók; a kuponkód sem, ha a kupont már
--    használták. Szabály nem törölhető (a rendelésekben hivatkozás van rá): kikapcsolni lehet.
--  * D8 (jóváhagyott üzleti döntés): az indulásnál nincs halmozás. A halmozás bekapcsolását az adatbázis is
--    elutasítja (csak migrációval, külön üzleti döntés után változtatható). A szabályonként rögzíthető
--    kombinálhatóság addig nem lép életbe.
--  * A már leadott rendelések kedvezménysorai és árai a 0023 óta nem módosíthatók: a szabály változása csak az
--    új rendelésekre hat.

CREATE OR REPLACE FUNCTION trg_discount_rules_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') = 'system' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Kedvezményszabály nem törölhető (a rendelések hivatkoznak rá); kapcsold ki.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.key IS DISTINCT FROM OLD.key OR NEW.type IS DISTINCT FROM OLD.type OR NEW.scope IS DISTINCT FROM OLD.scope
     OR NEW.trainer_id IS DISTINCT FROM OLD.trainer_id OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'A kedvezmény azonosító adatai (kulcs, típus, hatókör, edző) nem módosíthatók; hozz létre új szabályt.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.code IS DISTINCT FROM OLD.code AND (
       EXISTS (SELECT 1 FROM discount_redemptions d WHERE d.rule_id = OLD.id)
       OR EXISTS (SELECT 1 FROM order_discounts d WHERE d.rule_id = OLD.id)) THEN
    RAISE EXCEPTION 'A már felhasznált kupon kódja nem módosítható.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS discount_rules_guard ON discount_rules;
--> statement-breakpoint
CREATE TRIGGER discount_rules_guard BEFORE UPDATE OR DELETE ON discount_rules
  FOR EACH ROW EXECUTE FUNCTION trg_discount_rules_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION trg_discount_rules_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o jsonb := CASE WHEN TG_OP = 'INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
  n jsonb := to_jsonb(NEW);
  changed jsonb := '{}'::jsonb;
  k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['label', 'kind', 'value', 'active', 'valid_from', 'valid_to', 'conditions', 'code', 'combinable_with',
                           'priority', 'max_uses', 'max_uses_per_customer'] LOOP
    -- A JSON null counts as empty, so a new rule logs only the values it has.
    IF nullif(o -> k, 'null'::jsonb) IS DISTINCT FROM nullif(n -> k, 'null'::jsonb) THEN
      changed := changed || jsonb_build_object(k, jsonb_build_object('old', o -> k, 'new', n -> k));
    END IF;
  END LOOP;
  IF TG_OP = 'UPDATE' AND changed = '{}'::jsonb THEN
    RETURN NULL;
  END IF;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), coalesce(nullif(app_role(), ''), 'system'), CASE WHEN TG_OP = 'INSERT' THEN 'kedvezmeny_letrehozas' ELSE 'kedvezmeny_modositas' END,
          'discount_rules', NEW.id,
          jsonb_build_object('key', NEW.key, 'label', NEW.label, 'kind', NEW.kind, 'changes', changed,
                             'note', left(coalesce(current_setting('app.change_note', true), ''), 500)));
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS discount_rules_log ON discount_rules;
--> statement-breakpoint
CREATE TRIGGER discount_rules_log AFTER INSERT OR UPDATE ON discount_rules
  FOR EACH ROW EXECUTE FUNCTION trg_discount_rules_log();
--> statement-breakpoint

-- D8: no stacking at launch. Only a migration (system) can change it, after a separate business decision.
CREATE OR REPLACE FUNCTION trg_discount_settings_d8() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') <> 'system' AND NEW.stacking_enabled AND NOT OLD.stacking_enabled THEN
    RAISE EXCEPTION 'A kedvezmények halmozása az indulásnál nem engedélyezett (D8 döntés). Módosítása külön üzleti döntés.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS discount_settings_d8 ON discount_settings;
--> statement-breakpoint
CREATE TRIGGER discount_settings_d8 BEFORE UPDATE ON discount_settings
  FOR EACH ROW EXECUTE FUNCTION trg_discount_settings_d8();
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_discount_rules_guard(), trg_discount_rules_log(), trg_discount_settings_d8() FROM PUBLIC;
