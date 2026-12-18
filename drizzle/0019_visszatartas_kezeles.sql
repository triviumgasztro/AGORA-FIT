-- 0019 – a visszatartott rendelési tételek admin-kezelése (2026-12-18).
-- Az admin a „Visszatartott tételek” listán dönt: feloldja (indoklással), vagy lemondja a tételt. A feloldást az
-- adatbázis ellenőrzi (0018 trg_order_items_guard): allergiaütközés nem oldható fel kattintással, csak ha az ütközés
-- megszűnt; visszavont recept tétele csak újra jóváhagyott recepttel; elmúlt nap tétele soha.
-- app_hold_release_problem: ugyanez előre, szövegesen – a lista ebből mutatja, miért nem oldható fel egy tétel.
-- A visszatartás és a döntés az audit_log-ba is bekerül (ki, mikor, melyik rendelés), egészségügyi adat nélkül.
-- Nem destruktív: csak függvények és triggerek; meglévő adat nem változik.

CREATE OR REPLACE FUNCTION app_hold_release_problem(item_id integer) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  oi order_items;
  ostatus text;
  bad text;
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') NOT IN ('admin', 'system') THEN
    RAISE EXCEPTION 'Ehhez nincs jogosultságod.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO oi FROM order_items WHERE id = item_id;
  IF NOT FOUND THEN
    RETURN 'Nincs ilyen tétel.';
  END IF;
  IF oi.status::text NOT IN ('allergia_utkozes', 'recept_visszavonva') THEN
    RETURN 'A tétel nincs visszatartva.';
  END IF;
  SELECT o.status::text INTO ostatus FROM orders o WHERE o.id = oi.order_id;
  IF ostatus IN ('lemondva', 'teljesitve') THEN
    RETURN 'A rendelés már lezárult.';
  END IF;
  IF oi.date < app_today() THEN
    RETURN 'A tétel napja elmúlt.';
  END IF;
  IF oi.recipe_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM recipes r WHERE r.id = oi.recipe_id AND r.status = 'jovahagyva' AND r.active) THEN
    RETURN 'A receptjét visszavonták: csak a recept újbóli jóváhagyása után oldható fel.';
  END IF;
  bad := app_order_item_conflict(oi);
  IF bad IS NOT NULL THEN
    RETURN 'Allergiaütközés: ' || bad || '. Csak akkor oldható fel, ha az ütközés megszűnt (pl. javított alapanyag- vagy vendégadat).';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_hold_release_problem(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_hold_release_problem(integer) TO agora_staff;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION trg_order_items_holds() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  note text := nullif(btrim(current_setting('app.status_note', true)), '');
  kind text;
  onum text;
BEGIN
  SELECT o.number INTO onum FROM orders o WHERE o.id = NEW.order_id;
  IF OLD.status::text = 'aktiv' AND NEW.status::text IN ('allergia_utkozes', 'recept_visszavonva') THEN
    kind := CASE WHEN NEW.status::text = 'allergia_utkozes' THEN 'allergia' ELSE 'recept' END;
    INSERT INTO order_item_holds (order_item_id, kind, reason, held_by, held_role)
    VALUES (NEW.id, kind,
            coalesce(CASE WHEN kind = 'allergia' THEN app_order_item_conflict(NEW) ELSE 'a receptet visszavonták' END,
                     note, 'kézi visszatartás'),
            app_user_id(), coalesce(nullif(app_role(), ''), 'system'));
    INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
    VALUES (app_user_id(), coalesce(nullif(app_role(), ''), 'system'), 'visszatartas', 'order_items', NEW.id,
            jsonb_build_object('order_id', NEW.order_id, 'order_number', onum, 'kind', kind,
                               'date', NEW.date, 'slot', NEW.slot, 'meal', NEW.meal_name));
  ELSIF OLD.status::text IN ('allergia_utkozes', 'recept_visszavonva') AND NEW.status::text IN ('aktiv', 'lemondva') THEN
    UPDATE order_item_holds
    SET resolution = CASE WHEN NEW.status::text = 'aktiv' THEN 'feloldva' ELSE 'lemondva' END,
        resolution_note = note, resolved_at = now(), resolved_by = app_user_id()
    WHERE order_item_id = NEW.id AND resolution IS NULL;
    INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
    VALUES (app_user_id(), coalesce(nullif(app_role(), ''), 'system'),
            CASE WHEN NEW.status::text = 'aktiv' THEN 'visszatartas_feloldva' ELSE 'visszatartas_lemondva' END,
            'order_items', NEW.id,
            jsonb_build_object('order_id', NEW.order_id, 'order_number', onum, 'note', note,
                               'date', NEW.date, 'slot', NEW.slot, 'meal', NEW.meal_name));
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_order_items_holds() FROM PUBLIC;
