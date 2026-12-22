-- 0022 (2026-12-22): az indulás előtti nyitott feladatok.
--   1. Értesítések: belső (alkalmazáson belüli) postafiók minden szerepkörnek, új események (visszatartás, feloldás,
--      tétel lemondása, ételcsere, edző-hozzárendelés, recept visszavonása, új rendelés, allergénprobléma,
--      visszatérítés). A szerepkör csak a saját értesítéseit látja; a konyha és az admin üzemi jelzései nem mennek
--      e-mailben („belso” állapot). Egészségügyi adat (allergén) és belső megjegyzés nem kerül az értesítésbe.
--   2. Admin ételcsere: a leadott tétel cseréje az aktív étlap jóváhagyott, azonos étkezésre szánt ételére. Az ár a
--      rendeléskor rögzített marad (leadott rendelés ára nem változik); a listaár szerinti különbözet rögzül, a
--      rendezéséről üzleti döntés kell. Az allergénellenőrzés az adatbázisban fut, nem kerülhető meg.
--   3. Részleges visszatérítés előkészítése: tételhez vagy rendeléshez rögzített, kézzel teljesített visszatérítés
--      (pénzmozgás nincs; összeget és módot az admin rögzít, a fizetett összeg felett nem lehet).
--   4. Konyha: a recept összetételének változása a rendelés után jelölhető; a már visszaigazolt rendelés lemondott
--      tételei külön, „ne készítsd el” jelzéssel listázhatók.
--   5. Naplómegőrzés: a megőrzési idő döntésének rögzítése és próbaszámítás. Törlés nincs.
--   6. Hibajavítás: visszatartott tétel feloldása nem hozhat létre kettős foglalást (a vendég közben rendelhetett
--      ugyanarra az étkezésre).
-- Az új enum-értékeket ebben a tranzakcióban csak plpgsql-törzsek használják (futáskor értelmeződnek).

ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'tetel_visszatartva';
--> statement-breakpoint
ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'tetel_feloldva';
--> statement-breakpoint
ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'tetel_lemondva';
--> statement-breakpoint
ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'etel_csere';
--> statement-breakpoint
ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'edzo_hozzarendelve';
--> statement-breakpoint
ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'recept_visszavonva';
--> statement-breakpoint
ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'uj_rendeles';
--> statement-breakpoint
ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'allergen_problema';
--> statement-breakpoint
ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'visszaterites';
--> statement-breakpoint
ALTER TYPE notification_status ADD VALUE IF NOT EXISTS 'belso';
--> statement-breakpoint
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS read_at timestamptz;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, id);
--> statement-breakpoint

-- Értesítés egy felhasználónak; by_email = false: csak az alkalmazásban (nem megy e-mailben). Letiltott fióknak nem.
CREATE OR REPLACE FUNCTION app_notify(ev notification_event, uid integer, data jsonb, by_email boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF uid IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO notifications (event, user_id, email, payload, created_by, status)
  SELECT ev, u.id, u.email, coalesce(data, '{}'::jsonb), app_user_id(),
         (CASE WHEN by_email THEN 'varakozik' ELSE 'belso' END)::notification_status
  FROM users u WHERE u.id = uid AND u.active;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_notify(notification_event, integer, jsonb, boolean) FROM PUBLIC;
--> statement-breakpoint

-- Üzemi jelzés egy szerepkör minden aktív felhasználójának (a műveletet végző kivételével).
CREATE OR REPLACE FUNCTION app_notify_role(ev notification_event, target_role text, data jsonb, by_email boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid integer;
BEGIN
  FOR uid IN SELECT u.id FROM users u WHERE u.role::text = target_role AND u.active AND u.id IS DISTINCT FROM app_user_id() ORDER BY u.id LOOP
    PERFORM app_notify(ev, uid, data, by_email);
  END LOOP;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_notify_role(notification_event, text, jsonb, boolean) FROM PUBLIC;
--> statement-breakpoint

-- A bejelentkezett felhasználó saját értesítései (a jelszó-visszaállító és a meghívó levél nem: egyszeri linket
-- tartalmaz, illetve nem fiókhoz szól).
CREATE OR REPLACE FUNCTION app_my_notifications(lim integer)
RETURNS TABLE (id integer, event text, payload jsonb, created_at timestamptz, read_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF app_user_id() IS NULL THEN
    RAISE EXCEPTION 'Nincs bejelentkezett felhasználó.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT n.id, n.event::text, n.payload, n.created_at, n.read_at FROM notifications n
  WHERE n.user_id = app_user_id() AND n.event::text NOT IN ('jelszo_visszaallitas', 'edzoi_meghivo')
  ORDER BY n.id DESC
  LIMIT least(greatest(coalesce(lim, 50), 1), 200);
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_my_unread_notifications() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF app_user_id() IS NULL THEN
    RETURN 0;
  END IF;
  RETURN (SELECT count(*)::integer FROM notifications n
          WHERE n.user_id = app_user_id() AND n.read_at IS NULL AND n.event::text NOT IN ('jelszo_visszaallitas', 'edzoi_meghivo'));
END
$$;
--> statement-breakpoint
-- Olvasottnak jelölés: csak a saját értesítés; ids = NULL: mind.
CREATE OR REPLACE FUNCTION app_mark_notifications_read(ids integer[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n integer;
BEGIN
  IF app_user_id() IS NULL THEN
    RAISE EXCEPTION 'Nincs bejelentkezett felhasználó.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE notifications SET read_at = now()
  WHERE user_id = app_user_id() AND read_at IS NULL AND (ids IS NULL OR id = ANY(ids));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_my_notifications(integer), app_my_unread_notifications(), app_mark_notifications_read(integer[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_my_notifications(integer), app_my_unread_notifications(), app_mark_notifications_read(integer[])
  TO agora_app, agora_kitchen, agora_staff;
--> statement-breakpoint

-- Rendelés: az adminok új rendelésről, a konyha a már visszaigazolt rendelés lemondásáról kap belső jelzést.
CREATE OR REPLACE FUNCTION trg_notify_order_staff() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o record;
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') = 'system' OR NEW.role = 'system' THEN
    RETURN NULL;
  END IF;
  SELECT ord.number, ord.first_date, ord.last_date, ord.total, ord.meal_count, ord.confirmed_at,
         u.last_name || ' ' || u.first_name AS guest, u.last_name || ' ' || left(u.first_name, 1) || '.' AS label
    INTO o
    FROM orders ord JOIN customers c ON c.id = ord.customer_id JOIN users u ON u.id = c.user_id
    WHERE ord.id = NEW.order_id;
  IF NEW.from_status IS NULL THEN
    PERFORM app_notify_role('uj_rendeles', 'admin', jsonb_build_object(
      'audience', 'admin', 'orderNumber', o.number, 'firstDate', o.first_date, 'lastDate', o.last_date,
      'total', o.total, 'mealCount', o.meal_count, 'guest', o.guest), false);
  ELSIF NEW.to_status::text = 'lemondva' AND NEW.from_status::text <> 'lemondva' AND o.confirmed_at IS NOT NULL
        AND o.last_date >= app_today() THEN
    PERFORM app_notify_role('rendeles_lemondva', 'konyha', jsonb_build_object(
      'audience', 'konyha', 'orderNumber', o.number, 'firstDate', greatest(o.first_date, app_today()), 'lastDate', o.last_date,
      'guestLabel', o.label), false);
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS order_status_history_notify_staff ON order_status_history;
--> statement-breakpoint
CREATE TRIGGER order_status_history_notify_staff AFTER INSERT ON order_status_history
  FOR EACH ROW EXECUTE FUNCTION trg_notify_order_staff();
--> statement-breakpoint

-- Visszatartás és döntés: a vendég e-mailt és belső értesítést kap (allergén nélkül), allergiaütközésnél az adminok
-- belső jelzést, a már visszaigazolt rendelésnél a konyha belső jelzést („ne készítsd el”, illetve „mehet”).
-- Ételcserénél (app.swap) a lemondásról nem megy külön értesítés: a csere értesítése szól róla.
CREATE OR REPLACE FUNCTION trg_notify_holds() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  oi record;
  data jsonb;
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') = 'system' THEN
    RETURN NULL;
  END IF;
  SELECT i.date, i.slot::text AS slot, i.meal_name, o.number, o.status::text AS ostatus, o.confirmed_at, c.user_id,
         u.last_name || ' ' || u.first_name AS guest, u.last_name || ' ' || left(u.first_name, 1) || '.' AS label
    INTO oi
    FROM order_items i JOIN orders o ON o.id = i.order_id JOIN customers c ON c.id = o.customer_id JOIN users u ON u.id = c.user_id
    WHERE i.id = NEW.order_item_id;
  data := jsonb_build_object('orderNumber', oi.number, 'date', oi.date, 'slot', oi.slot, 'meal', oi.meal_name, 'kind', NEW.kind);
  IF TG_OP = 'INSERT' THEN
    PERFORM app_notify('tetel_visszatartva', oi.user_id, data || jsonb_build_object('audience', 'vendeg'), true);
    IF NEW.kind = 'allergia' THEN
      PERFORM app_notify_role('allergen_problema', 'admin', data || jsonb_build_object('audience', 'admin', 'guest', oi.guest), false);
    END IF;
    IF oi.confirmed_at IS NOT NULL AND oi.ostatus <> 'lemondva' AND oi.date >= app_today() THEN
      PERFORM app_notify_role('tetel_visszatartva', 'konyha', data || jsonb_build_object('audience', 'konyha', 'guestLabel', oi.label), false);
    END IF;
  ELSIF OLD.resolution IS NULL AND NEW.resolution IS NOT NULL AND oi.ostatus <> 'lemondva'
        AND coalesce(current_setting('app.swap', true), '') = '' THEN
    PERFORM app_notify(CASE WHEN NEW.resolution = 'feloldva' THEN 'tetel_feloldva' ELSE 'tetel_lemondva' END::notification_event,
                       oi.user_id, data || jsonb_build_object('audience', 'vendeg'), true);
    IF NEW.resolution = 'feloldva' AND oi.confirmed_at IS NOT NULL AND oi.date >= app_today() THEN
      PERFORM app_notify_role('tetel_feloldva', 'konyha', data || jsonb_build_object('audience', 'konyha', 'guestLabel', oi.label), false);
    END IF;
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS order_item_holds_notify ON order_item_holds;
--> statement-breakpoint
CREATE TRIGGER order_item_holds_notify AFTER INSERT OR UPDATE OF resolution ON order_item_holds
  FOR EACH ROW EXECUTE FUNCTION trg_notify_holds();
--> statement-breakpoint

-- Recept visszavonása: az érintett (közzétett vagy piszkozat, még érvényes) étrendek edzője e-mailt kap, a közzétett
-- étrend vendége belső értesítést.
CREATE OR REPLACE FUNCTION trg_notify_recipe_withdrawn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record;
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') = 'system' THEN
    RETURN NULL;
  END IF;
  IF NOT (OLD.status::text = 'jovahagyva' AND OLD.active) OR (NEW.status::text = 'jovahagyva' AND NEW.active) THEN
    RETURN NULL;
  END IF;
  FOR r IN
    SELECT tr.user_id,
           jsonb_agg(DISTINCT jsonb_build_object('title', d.title, 'guest', gu.last_name || ' ' || gu.first_name)) AS diets
    FROM diets d
    JOIN diet_meals dm ON dm.diet_id = d.id
    JOIN trainers tr ON tr.id = d.trainer_id
    JOIN customers c ON c.id = d.customer_id
    JOIN users gu ON gu.id = c.user_id
    WHERE dm.recipe_id = NEW.id AND d.status::text IN ('jovahagyva', 'piszkozat') AND d.valid_to >= app_today()
    GROUP BY tr.user_id
  LOOP
    PERFORM app_notify('recept_visszavonva', r.user_id,
      jsonb_build_object('audience', 'edzo', 'recipeName', NEW.name, 'diets', r.diets), true);
  END LOOP;
  FOR r IN
    SELECT c.user_id, min(d.title) AS title
    FROM diets d JOIN diet_meals dm ON dm.diet_id = d.id JOIN customers c ON c.id = d.customer_id
    WHERE dm.recipe_id = NEW.id AND d.status::text = 'jovahagyva' AND d.valid_to >= app_today()
    GROUP BY c.user_id
  LOOP
    PERFORM app_notify('recept_visszavonva', r.user_id,
      jsonb_build_object('audience', 'vendeg', 'recipeName', NEW.name, 'dietTitle', r.title), false);
  END LOOP;
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS recipes_notify_withdrawn ON recipes;
--> statement-breakpoint
CREATE TRIGGER recipes_notify_withdrawn AFTER UPDATE OF status, active ON recipes
  FOR EACH ROW EXECUTE FUNCTION trg_notify_recipe_withdrawn();
--> statement-breakpoint

-- Admin általi edző-hozzárendelés: a vendég és az új edző is értesítést kap. (Az ajánlói kóddal regisztráló vendég
-- edzőjét a regisztráció értesíti, rendszerkörnyezetben.)
CREATE OR REPLACE FUNCTION trg_notify_trainer_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  tr record;
  g record;
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') = 'system' OR NEW.to_trainer_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT t.user_id, t.display_name INTO tr FROM trainers t WHERE t.id = NEW.to_trainer_id;
  SELECT c.user_id, u.last_name || ' ' || u.first_name AS guest INTO g
    FROM customers c JOIN users u ON u.id = c.user_id WHERE c.id = NEW.customer_id;
  PERFORM app_notify('edzo_hozzarendelve', g.user_id, jsonb_build_object('audience', 'vendeg', 'trainerName', tr.display_name), true);
  PERFORM app_notify('edzo_hozzarendelve', tr.user_id, jsonb_build_object('audience', 'edzo', 'guest', g.guest), true);
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS customer_trainer_history_notify ON customer_trainer_history;
--> statement-breakpoint
CREATE TRIGGER customer_trainer_history_notify AFTER INSERT ON customer_trainer_history
  FOR EACH ROW EXECUTE FUNCTION trg_notify_trainer_link();
--> statement-breakpoint

-- Hibajavítás: visszatartott tétel feloldása csak akkor, ha a vendégnek közben nincs másik aktív tétele ugyanarra az
-- étkezésre (a visszatartott tétel nem foglalja a helyet, így közben rendelhetett). Az adatbázis is ellenőrzi.
CREATE OR REPLACE FUNCTION app_item_slot_taken(oi order_items) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM order_items x JOIN orders y ON y.id = x.order_id
    WHERE y.customer_id = (SELECT o.customer_id FROM orders o WHERE o.id = oi.order_id)
      AND y.status::text <> 'lemondva' AND x.status::text = 'aktiv'
      AND x.date = oi.date AND x.slot = oi.slot AND x.id <> oi.id)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_item_slot_taken(order_items) FROM PUBLIC;
--> statement-breakpoint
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
  IF app_item_slot_taken(oi) THEN
    RETURN 'A vendég közben erre az étkezésre másik ételt rendelt: feloldva kettős rendelés lenne. Mondd le ezt a tételt.';
  END IF;
  bad := app_order_item_conflict(oi);
  IF bad IS NOT NULL THEN
    RETURN 'Allergiaütközés: ' || bad || '. Csak akkor oldható fel, ha az ütközés megszűnt (pl. javított alapanyag- vagy vendégadat).';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_order_items_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  bad text;
  note text := nullif(btrim(current_setting('app.status_note', true)), '');
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- A leadott tétel tartalma (étel, összetevők, ár, nap, étkezés) nem írható át, csak az állapota. Kivétel csak
    -- a rendszerkörnyezet (adatkarbantartás, tesztek időeltolása): admin, edző és vendég semmiképp.
    IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') AND app_role() <> 'system' THEN
      RAISE EXCEPTION 'A leadott rendelés tétele nem módosítható, csak az állapota.' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.status IS DISTINCT FROM NEW.status THEN
      IF OLD.status::text = 'lemondva' THEN
        RAISE EXCEPTION 'Lemondott tétel nem állítható vissza.' USING ERRCODE = 'check_violation';
      END IF;
      IF OLD.status::text IN ('allergia_utkozes', 'recept_visszavonva') THEN
        IF NEW.status::text = 'aktiv' THEN
          IF note IS NULL THEN
            RAISE EXCEPTION 'A visszatartott tétel feloldásához indoklás kell.' USING ERRCODE = 'check_violation';
          END IF;
          IF NEW.date < app_today() THEN
            RAISE EXCEPTION 'Elmúlt napra szóló tétel nem oldható fel.' USING ERRCODE = 'check_violation';
          END IF;
          IF NEW.recipe_id IS NOT NULL AND NOT EXISTS (
               SELECT 1 FROM recipes r WHERE r.id = NEW.recipe_id AND r.status = 'jovahagyva' AND r.active) THEN
            RAISE EXCEPTION 'A tétel nem oldható fel: a receptjét visszavonták.' USING ERRCODE = 'check_violation';
          END IF;
          IF app_item_slot_taken(NEW) THEN
            RAISE EXCEPTION 'A tétel nem oldható fel: a vendégnek erre az étkezésre már van másik aktív tétele.' USING ERRCODE = 'check_violation';
          END IF;
        ELSIF NEW.status::text = 'lemondva' AND note IS NULL
              AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = NEW.order_id AND o.status::text = 'lemondva') THEN
          RAISE EXCEPTION 'A visszatartott tétel lemondásához indoklás kell.' USING ERRCODE = 'check_violation';
        END IF;
      END IF;
    END IF;
  END IF;
  IF NEW.source = 'etlap' AND TG_OP = 'INSERT' AND NOT EXISTS (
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

-- Ételcsere: egy (dátum, étkezés) helyen egy nem lemondott tétel lehet egy rendelésben; a lemondott sor előzményként
-- megmarad, mellette állhat a csere új tétele.
DROP INDEX IF EXISTS order_items_uq;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS order_items_uq ON order_items (order_id, date, slot) WHERE status <> 'lemondva';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS order_item_swaps (
  id serial PRIMARY KEY,
  old_item_id integer NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  new_item_id integer NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  note text NOT NULL,
  kept_price integer NOT NULL,
  list_price integer,
  difference integer,
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS order_item_swaps_old_uq ON order_item_swaps (old_item_id);
--> statement-breakpoint
REVOKE ALL ON order_item_swaps FROM agora_app, agora_staff, agora_kitchen;
--> statement-breakpoint
GRANT SELECT ON order_item_swaps TO agora_staff;
--> statement-breakpoint
ALTER TABLE order_item_swaps ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE order_item_swaps FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY order_item_swaps_staff ON order_item_swaps FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint

-- Egy recept étlapi alapadagja rendelési pillanatképként (ugyanaz az alak, mint a vendég étlapos rendelésénél).
CREATE OR REPLACE FUNCTION app_recipe_base_snapshot(rid integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('ingredientId', i.id, 'ingredient', i.slug, 'amount', ri.amount, 'unit', i.unit)
                            ORDER BY ri.position, ri.id), '[]'::jsonb)
  FROM recipe_items ri JOIN ingredients i ON i.id = ri.ingredient_id WHERE ri.recipe_id = rid
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_recipe_base_snapshot(integer) FROM PUBLIC;
--> statement-breakpoint
-- A csere jelöltjei: az aktív étlap jóváhagyott, azonos étkezésre szánt ételei, listaárral és azzal az
-- allergénítélettel, amelyet az adatbázis a cserénél is alkalmaz (NULL = választható).
CREATE OR REPLACE FUNCTION app_swap_candidates(item_id integer)
RETURNS TABLE (recipe_id integer, name text, list_price integer, problem text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  oi order_items;
  v order_items;
  o orders;
  p record;
  r record;
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') NOT IN ('admin', 'system') THEN
    RAISE EXCEPTION 'Ehhez nincs jogosultságod.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO oi FROM order_items x WHERE x.id = item_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT * INTO o FROM orders x WHERE x.id = oi.order_id;
  SELECT * INTO p FROM pricing_settings x WHERE x.id = o.pricing_settings_id;
  FOR r IN
    SELECT DISTINCT ON (rc.id) rc.id AS rid, rc.name AS rname, cr.price AS rprice
    FROM recipes rc JOIN catalog_recipes cr ON cr.recipe_id = rc.id JOIN catalogs c ON c.id = cr.catalog_id
    WHERE c.kind = 'etlap' AND c.active AND rc.status = 'jovahagyva' AND rc.active AND rc.slot = oi.slot
      AND rc.id IS DISTINCT FROM oi.recipe_id
    ORDER BY rc.id, cr.price NULLS LAST
  LOOP
    v := oi;
    v.recipe_id := r.rid;
    v.meal_name := r.rname;
    v.status := 'aktiv';
    v.source := 'etlap';
    v.items_snapshot := app_recipe_base_snapshot(r.rid);
    recipe_id := r.rid;
    name := r.rname;
    list_price := coalesce(r.rprice, CASE WHEN p.mode = 'mintaar' THEN (p.sample_prices ->> oi.slot::text)::integer END);
    problem := app_order_item_conflict(v);
    RETURN NEXT;
  END LOOP;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_swap_candidates(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_swap_candidates(integer) TO agora_staff;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_admin_swap_item(item_id integer, new_recipe integer, why text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  oi order_items;
  o orders;
  rec record;
  p record;
  snap jsonb;
  list_price integer;
  new_id integer;
  v_note text := nullif(btrim(coalesce(why, '')), '');
BEGIN
  IF app_role() <> 'admin' THEN
    RAISE EXCEPTION 'Ételt csak admin cserélhet.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'A cseréhez indoklás kell.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO oi FROM order_items WHERE id = item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nincs ilyen tétel.' USING ERRCODE = 'check_violation';
  END IF;
  IF oi.status::text NOT IN ('aktiv', 'allergia_utkozes', 'recept_visszavonva') THEN
    RAISE EXCEPTION 'Lemondott tétel nem cserélhető.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO o FROM orders WHERE id = oi.order_id FOR UPDATE;
  IF o.status::text IN ('lemondva', 'teljesitve') THEN
    RAISE EXCEPTION 'A rendelés már lezárult.' USING ERRCODE = 'check_violation';
  END IF;
  -- Ugyanaz a határidő, mint a rendelésnél: a konyhának két nap kell a tervezéshez.
  IF oi.date < app_today() + 2 THEN
    RAISE EXCEPTION 'A(z) % napra már lejárt a határidő (2 nappal előtte): csere már nem lehetséges, csak lemondás.', oi.date
      USING ERRCODE = 'check_violation';
  END IF;
  IF new_recipe IS NOT DISTINCT FROM oi.recipe_id THEN
    RAISE EXCEPTION 'Ugyanarra az ételre nem cserélhető.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT r.id, r.name, r.slot::text AS slot, cr.price INTO rec
  FROM recipes r JOIN catalog_recipes cr ON cr.recipe_id = r.id JOIN catalogs c ON c.id = cr.catalog_id
  WHERE r.id = new_recipe AND c.kind = 'etlap' AND c.active AND r.status = 'jovahagyva' AND r.active
  ORDER BY cr.price NULLS LAST
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Csak az aktív étlap jóváhagyott étele választható.' USING ERRCODE = 'check_violation';
  END IF;
  IF rec.slot <> oi.slot::text THEN
    RAISE EXCEPTION 'Csak ugyanarra az étkezésre szánt étel választható.' USING ERRCODE = 'check_violation';
  END IF;
  IF app_item_slot_taken(oi) THEN
    RAISE EXCEPTION 'A vendégnek erre az étkezésre már van másik aktív tétele.' USING ERRCODE = 'check_violation';
  END IF;
  -- Az étlap alapadagja, ugyanúgy, ahogy a vendég rendelésekor rögzül.
  snap := app_recipe_base_snapshot(rec.id);
  SELECT * INTO p FROM pricing_settings WHERE id = o.pricing_settings_id;
  list_price := coalesce(rec.price, CASE WHEN p.mode = 'mintaar' THEN (p.sample_prices ->> oi.slot::text)::integer END);

  PERFORM set_config('app.status_note', 'Ételcsere: ' || v_note, true);
  PERFORM set_config('app.swap', '1', true);
  UPDATE order_items SET status = 'lemondva' WHERE id = oi.id;
  -- A guard az új tételen is lefut: étlap-ellenőrzés és allergénellenőrzés (súlyos allergiánál a négy szem elve).
  INSERT INTO order_items (order_id, date, slot, meal_name, items_snapshot, ingredient_cost, unit_price, quantity, source, recipe_id, diet_id, status)
  VALUES (oi.order_id, oi.date, oi.slot, rec.name, snap, NULL, oi.unit_price, oi.quantity, 'etlap', rec.id, NULL, 'aktiv')
  RETURNING id INTO new_id;
  INSERT INTO order_item_swaps (old_item_id, new_item_id, note, kept_price, list_price, difference, created_by)
  VALUES (oi.id, new_id, v_note, oi.unit_price, list_price, list_price - oi.unit_price, app_user_id());
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'etel_csere', 'order_items', new_id,
          jsonb_build_object('order_id', o.id, 'order_number', o.number, 'old_item_id', oi.id, 'old_meal', oi.meal_name,
                             'new_meal', rec.name, 'date', oi.date, 'slot', oi.slot, 'note', v_note,
                             'kept_price', oi.unit_price, 'list_price', list_price, 'difference', list_price - oi.unit_price));
  PERFORM app_notify('etel_csere', (SELECT c.user_id FROM customers c WHERE c.id = o.customer_id), jsonb_build_object(
    'audience', 'vendeg', 'orderNumber', o.number, 'date', oi.date, 'slot', oi.slot, 'oldMeal', oi.meal_name, 'newMeal', rec.name), true);
  PERFORM set_config('app.swap', '', true);
  RETURN new_id;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_admin_swap_item(integer, integer, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_admin_swap_item(integer, integer, text) TO agora_staff;
--> statement-breakpoint

-- Visszatérítés előkészítése (pénzmozgás nélkül): elokeszitve → teljesitve (kézzel, móddal) vagy elvetve.
CREATE TABLE IF NOT EXISTS refunds (
  id serial PRIMARY KEY,
  order_id integer NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id integer REFERENCES order_items(id) ON DELETE RESTRICT,
  amount integer NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  status text NOT NULL DEFAULT 'elokeszitve' CHECK (status IN ('elokeszitve', 'teljesitve', 'elvetve')),
  method text NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_by integer REFERENCES users(id) ON DELETE SET NULL,
  closed_at timestamptz,
  close_note text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS refunds_order_idx ON refunds (order_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS refunds_item_uq ON refunds (order_item_id) WHERE order_item_id IS NOT NULL AND status <> 'elvetve';
--> statement-breakpoint
REVOKE ALL ON refunds FROM agora_app, agora_staff, agora_kitchen;
--> statement-breakpoint
GRANT SELECT ON refunds TO agora_staff;
--> statement-breakpoint
ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE refunds FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY refunds_staff ON refunds FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_refund_prepare(p_order integer, item integer, amt integer, why text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
  oi order_items;
  already integer;
  new_id integer;
  v_note text := nullif(btrim(coalesce(why, '')), '');
BEGIN
  IF app_role() <> 'admin' THEN
    RAISE EXCEPTION 'Visszatérítést csak admin rögzíthet.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'A visszatérítéshez indoklás kell.' USING ERRCODE = 'check_violation';
  END IF;
  IF amt IS NULL OR amt <= 0 THEN
    RAISE EXCEPTION 'Az összeg legyen pozitív egész forint.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO o FROM orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nincs ilyen rendelés.' USING ERRCODE = 'check_violation';
  END IF;
  IF o.payment_status::text NOT IN ('fizetve', 'visszateritesre_var') THEN
    RAISE EXCEPTION 'Visszatérítés csak kifizetett rendeléshez rögzíthető.' USING ERRCODE = 'check_violation';
  END IF;
  IF item IS NOT NULL THEN
    SELECT * INTO oi FROM order_items WHERE id = item AND order_id = p_order;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A tétel nem ehhez a rendeléshez tartozik.' USING ERRCODE = 'check_violation';
    END IF;
    IF oi.status::text <> 'lemondva' AND o.status::text <> 'lemondva' THEN
      RAISE EXCEPTION 'Tételhez visszatérítés csak lemondott tételnél rögzíthető.' USING ERRCODE = 'check_violation';
    END IF;
    IF amt > oi.unit_price * oi.quantity THEN
      RAISE EXCEPTION 'Az összeg nem lehet több a tétel rendeléskori áránál (% Ft).', oi.unit_price * oi.quantity USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM refunds WHERE order_item_id = item AND status <> 'elvetve') THEN
      RAISE EXCEPTION 'Ehhez a tételhez már van visszatérítés.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT coalesce(sum(amount), 0) INTO already FROM refunds WHERE order_id = p_order AND status <> 'elvetve';
  IF already + amt > o.total THEN
    RAISE EXCEPTION 'A visszatérítések összege nem lehet több a rendelés végösszegénél (% Ft; már rögzítve: % Ft).', o.total, already
      USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO refunds (order_id, order_item_id, amount, reason, created_by)
  VALUES (p_order, item, amt, v_note, app_user_id()) RETURNING id INTO new_id;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'visszaterites_elokeszitve', 'orders', p_order,
          jsonb_build_object('order_number', o.number, 'refund_id', new_id, 'item_id', item, 'amount', amt, 'note', v_note));
  RETURN new_id;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_refund_close(rid integer, done boolean, how text, why text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r refunds;
  o orders;
  m text := nullif(btrim(coalesce(how, '')), '');
  v_note text := nullif(btrim(coalesce(why, '')), '');
BEGIN
  IF app_role() <> 'admin' THEN
    RAISE EXCEPTION 'Visszatérítést csak admin zárhat le.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO r FROM refunds WHERE id = rid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nincs ilyen visszatérítés.' USING ERRCODE = 'check_violation';
  END IF;
  IF r.status <> 'elokeszitve' THEN
    RAISE EXCEPTION 'Ez a visszatérítés már le van zárva.' USING ERRCODE = 'check_violation';
  END IF;
  IF done AND m IS NULL THEN
    RAISE EXCEPTION 'Add meg, hogyan történt a visszatérítés (pl. átutalás, készpénz).' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT done AND v_note IS NULL THEN
    RAISE EXCEPTION 'Az elvetéshez indoklás kell.' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE refunds SET status = CASE WHEN done THEN 'teljesitve' ELSE 'elvetve' END, method = coalesce(m, ''),
    closed_by = app_user_id(), closed_at = now(), close_note = v_note
  WHERE id = rid;
  SELECT * INTO o FROM orders WHERE id = r.order_id;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', CASE WHEN done THEN 'visszaterites_teljesitve' ELSE 'visszaterites_elvetve' END, 'orders', r.order_id,
          jsonb_build_object('order_number', o.number, 'refund_id', rid, 'amount', r.amount, 'method', m, 'note', v_note));
  IF done THEN
    PERFORM app_notify('visszaterites', (SELECT c.user_id FROM customers c WHERE c.id = o.customer_id),
      jsonb_build_object('audience', 'vendeg', 'orderNumber', o.number, 'amount', r.amount), true);
  END IF;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_refund_prepare(integer, integer, integer, text), app_refund_close(integer, boolean, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_refund_prepare(integer, integer, integer, text), app_refund_close(integer, boolean, text, text) TO agora_staff;
--> statement-breakpoint

-- Konyha: mikor változott utoljára a recept összetétele (admin vagy edzői felületről; a rendszerkörnyezet – betöltés,
-- migráció – nem jelöl).
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS content_changed_at timestamptz;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_recipe_items_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') = 'system' THEN
    RETURN NULL;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    UPDATE recipes SET content_changed_at = now() WHERE id = NEW.recipe_id;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    UPDATE recipes SET content_changed_at = now() WHERE id = OLD.recipe_id;
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS recipe_items_changed ON recipe_items;
--> statement-breakpoint
CREATE TRIGGER recipe_items_changed AFTER INSERT OR UPDATE OR DELETE ON recipe_items
  FOR EACH ROW EXECUTE FUNCTION trg_recipe_items_changed();
--> statement-breakpoint
-- A konyhai napi lista: a rendelés leadásának ideje, a recept összetételének utolsó változása, és a már visszaigazolt
-- rendelés lemondott tételei is (a konyha listája így jelzi, mit ne készítsen el).
DROP FUNCTION IF EXISTS kitchen_day_items(date);
--> statement-breakpoint
CREATE FUNCTION kitchen_day_items(d date)
RETURNS TABLE (
  item_id integer, order_id integer, order_number text, order_status text, fulfilment text, time_slot_label text,
  packaging text, guest_label text, slot text, meal_name text, recipe_id integer, items_snapshot jsonb,
  quantity integer, item_status text, severe_allergens text[], placed_at timestamptz, recipe_changed_at timestamptz,
  confirmed boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_kitchen_check();
  RETURN QUERY
  SELECT oi.id, o.id, o.number, o.status::text, o.mode::text, o.time_slot_label, o.packaging::text,
    (u.last_name || ' ' || left(u.first_name, 1) || '.')::text,
    oi.slot::text, oi.meal_name, oi.recipe_id, oi.items_snapshot, oi.quantity, oi.status::text,
    ARRAY(SELECT ca.allergen::text FROM customer_allergies ca
          WHERE ca.customer_id = o.customer_id AND ca.severity = 'sulyos' ORDER BY 1),
    o.created_at, r.content_changed_at, o.confirmed_at IS NOT NULL
  FROM order_items oi
  JOIN orders o ON o.id = oi.order_id
  JOIN customers c ON c.id = o.customer_id
  JOIN users u ON u.id = c.user_id
  LEFT JOIN recipes r ON r.id = oi.recipe_id
  WHERE oi.date = d
    AND ((o.status::text <> 'lemondva' AND oi.status::text <> 'lemondva') OR o.confirmed_at IS NOT NULL)
  ORDER BY o.number, oi.slot, oi.id;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION kitchen_day_items(date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION kitchen_day_items(date) TO agora_kitchen, agora_staff;
--> statement-breakpoint

-- Naplómegőrzés: a döntés helye (hónapokban; üres = nincs döntés, minden megmarad) és próbaszámítás. Törlés nincs.
CREATE TABLE IF NOT EXISTS retention_policies (
  kind text PRIMARY KEY CHECK (kind IN ('audit_log', 'order_status_history', 'notifications', 'sessions', 'password_resets', 'ai_generations')),
  months integer CHECK (months IS NULL OR months BETWEEN 1 AND 240),
  note text NOT NULL DEFAULT '',
  decided_by integer REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz
);
--> statement-breakpoint
INSERT INTO retention_policies (kind) VALUES
  ('audit_log'), ('order_status_history'), ('notifications'), ('sessions'), ('password_resets'), ('ai_generations')
ON CONFLICT (kind) DO NOTHING;
--> statement-breakpoint
REVOKE ALL ON retention_policies FROM agora_app, agora_staff, agora_kitchen;
--> statement-breakpoint
GRANT SELECT ON retention_policies TO agora_staff;
--> statement-breakpoint
ALTER TABLE retention_policies ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE retention_policies FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY retention_policies_staff ON retention_policies FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_retention_set(k text, m integer, why text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  prev integer;
  v_note text := nullif(btrim(coalesce(why, '')), '');
BEGIN
  IF app_role() <> 'admin' THEN
    RAISE EXCEPTION 'A megőrzési időt csak admin rögzítheti.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'Add meg a döntés alapját (pl. adatkezelési tájékoztató, jogi vélemény).' USING ERRCODE = 'check_violation';
  END IF;
  IF m IS NOT NULL AND (m < 1 OR m > 240) THEN
    RAISE EXCEPTION 'A megőrzési idő 1 és 240 hónap között lehet.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT months INTO prev FROM retention_policies WHERE kind = k FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ismeretlen adatkör.' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE retention_policies SET months = m, note = v_note, decided_by = app_user_id(), decided_at = now() WHERE kind = k;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'megorzes_beallitas', 'retention_policies', NULL,
          jsonb_build_object('kind', k, 'old', prev, 'new', m, 'note', v_note));
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_retention_report()
RETURNS TABLE (kind text, months integer, total bigint, older bigint, oldest timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p record;
  cut timestamptz;
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') NOT IN ('admin', 'system') THEN
    RAISE EXCEPTION 'Ehhez nincs jogosultságod.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  FOR p IN SELECT rp.kind, rp.months FROM retention_policies rp ORDER BY rp.kind LOOP
    cut := CASE WHEN p.months IS NULL THEN NULL ELSE now() - make_interval(months => p.months) END;
    kind := p.kind;
    months := p.months;
    CASE p.kind
      WHEN 'audit_log' THEN
        SELECT count(*), count(*) FILTER (WHERE a.created_at < cut), min(a.created_at) INTO total, older, oldest FROM audit_log a;
      WHEN 'order_status_history' THEN
        SELECT count(*), count(*) FILTER (WHERE h.changed_at < cut), min(h.changed_at) INTO total, older, oldest FROM order_status_history h;
      WHEN 'notifications' THEN
        SELECT count(*), count(*) FILTER (WHERE n.created_at < cut), min(n.created_at) INTO total, older, oldest FROM notifications n;
      WHEN 'sessions' THEN
        SELECT count(*), count(*) FILTER (WHERE s.created_at < cut), min(s.created_at) INTO total, older, oldest FROM sessions s;
      WHEN 'password_resets' THEN
        SELECT count(*), count(*) FILTER (WHERE r.created_at < cut), min(r.created_at) INTO total, older, oldest FROM password_resets r;
      WHEN 'ai_generations' THEN
        SELECT count(*), count(*) FILTER (WHERE g.created_at < cut), min(g.created_at) INTO total, older, oldest FROM ai_generations g;
    END CASE;
    IF cut IS NULL THEN
      older := NULL;
    END IF;
    RETURN NEXT;
  END LOOP;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_retention_set(text, integer, text), app_retention_report() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_retention_set(text, integer, text), app_retention_report() TO agora_staff;
