-- 6. csomag: értesítések. Szolgáltatófüggetlen kimenő sor (outbox): minden üzenet, amelyet a platform küldene,
-- ide kerül – a rendelés és az étrend eseményei adatbázis-triggerrel, ugyanabban a tranzakcióban, mint maga az esemény.
-- A küldő réteg (alkalmazás) később kézbesíti; jóváhagyott e-mail-szolgáltató nélkül Preview módban „elfogja” az üzenetet
-- (nem megy ki semmi). Jelszó-visszaállítás egyszer használható, egyórás tokennel (csak a hash-e tárolva).
-- Csak új objektumokat hoz létre; meglévő adatot nem módosít.

CREATE TYPE notification_event AS ENUM ('regisztracio', 'rendeles_leadva', 'rendeles_allapot', 'rendeles_lemondva', 'edzoi_meghivo',
  'etrend_kozzeteve', 'jelszo_visszaallitas');
--> statement-breakpoint
CREATE TYPE notification_status AS ENUM ('varakozik', 'elfogva', 'elkuldve', 'hiba');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS notifications (
  id serial PRIMARY KEY,
  event notification_event NOT NULL,
  user_id integer REFERENCES users(id) ON DELETE SET NULL,
  email text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status notification_status NOT NULL DEFAULT 'varakozik',
  transport text NOT NULL DEFAULT '',
  attempts integer NOT NULL DEFAULT 0,
  error text NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS notifications_status_idx ON notifications (status, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS notifications_created_idx ON notifications (created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS password_resets (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS password_resets_token_uq ON password_resets (token_hash);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets (user_id, created_at);
--> statement-breakpoint

-- Jogok. Az értesítéseket csak az admin (megtekintés, kézbesítés indítása) és a rendszer (sorba állítás, kézbesítés)
-- éri el; törölni senki. A vendég és az edző szerepköre (agora_app) semmit; a konyha semmit.
-- A jelszó-visszaállító tokenekhez csak a rendszer fér hozzá.
REVOKE ALL ON notifications, password_resets FROM agora_staff;
--> statement-breakpoint
GRANT SELECT, INSERT ON notifications TO agora_staff;
--> statement-breakpoint
GRANT UPDATE (status, transport, attempts, error, processed_at, payload) ON notifications TO agora_staff;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON password_resets TO agora_staff;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE notifications_id_seq, password_resets_id_seq TO agora_staff;
--> statement-breakpoint
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY notifications_staff ON notifications TO agora_staff
  USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE password_resets ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE password_resets FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY password_resets_system ON password_resets TO agora_staff
  USING (app_role() = 'system') WITH CHECK (app_role() = 'system');
--> statement-breakpoint

-- Egy felhasználónak szóló értesítés a sorba (a címzett e-mail-címe a sorba állításkor rögzül).
-- Letiltott fióknak nem megy értesítés.
CREATE OR REPLACE FUNCTION app_notify_user(ev notification_event, uid integer, data jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO notifications (event, user_id, email, payload, created_by)
  SELECT ev, u.id, u.email, coalesce(data, '{}'::jsonb), app_user_id() FROM users u WHERE u.id = uid AND u.active
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_notify_user(notification_event, integer, jsonb) FROM PUBLIC;
--> statement-breakpoint

-- Rendelés: leadás (visszaigazolás a vendégnek), állapotváltás, lemondás. A napló új sora a forrás, így minden út
-- (vendég, admin) ugyanúgy értesít. A „system” környezet (demóadat, betöltés) nem küld értesítést. A csak fizetési
-- állapotot érintő változásról nem megy levél. Belső megjegyzés (állapotváltás, lemondás oka) nem kerül a levélbe.
CREATE OR REPLACE FUNCTION trg_notify_order_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ev notification_event;
  o record;
BEGIN
  IF coalesce(app_role(), '') = 'system' OR NEW.role = 'system' THEN
    RETURN NULL;
  END IF;
  IF NEW.from_status IS NULL THEN
    ev := 'rendeles_leadva';
  ELSIF NEW.to_status = 'lemondva' AND NEW.from_status <> 'lemondva' THEN
    ev := 'rendeles_lemondva';
  ELSIF NEW.to_status <> NEW.from_status THEN
    ev := 'rendeles_allapot';
  ELSE
    RETURN NULL;
  END IF;
  SELECT ord.number, ord.first_date, ord.last_date, ord.total, ord.meal_count, ord.mode::text AS mode, ord.payment_status::text AS payment,
         c.user_id
    INTO o
    FROM orders ord JOIN customers c ON c.id = ord.customer_id WHERE ord.id = NEW.order_id;
  PERFORM app_notify_user(ev, o.user_id, jsonb_build_object(
    'orderNumber', o.number, 'from', NEW.from_status, 'to', NEW.to_status, 'firstDate', o.first_date, 'lastDate', o.last_date,
    'total', o.total, 'mealCount', o.meal_count, 'mode', o.mode, 'payment', o.payment));
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER order_status_history_notify AFTER INSERT ON order_status_history
  FOR EACH ROW EXECUTE FUNCTION trg_notify_order_history();
--> statement-breakpoint

-- Étrend közzététele: a vendég értesítést kap, amikor egy étrendje közzétett (jóváhagyott) állapotba kerül.
CREATE OR REPLACE FUNCTION trg_notify_diet_published() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid integer;
  trainer text;
BEGIN
  IF coalesce(app_role(), '') = 'system' OR NEW.status::text <> 'jovahagyva' OR OLD.status::text = 'jovahagyva' THEN
    RETURN NULL;
  END IF;
  SELECT c.user_id INTO uid FROM customers c WHERE c.id = NEW.customer_id;
  SELECT tr.display_name INTO trainer FROM trainers tr WHERE tr.id = NEW.trainer_id;
  PERFORM app_notify_user('etrend_kozzeteve', uid, jsonb_build_object(
    'dietTitle', NEW.title, 'validFrom', NEW.valid_from, 'validTo', NEW.valid_to, 'trainerName', coalesce(trainer, 'AGORA FIT')));
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER diets_notify_published AFTER UPDATE OF status ON diets
  FOR EACH ROW EXECUTE FUNCTION trg_notify_diet_published();
--> statement-breakpoint

-- Edzői meghívó e-mailben: csak edző, csak a saját aktív kódjával, ésszerű korláttal (naponta 20 meghívó, ugyanarra a
-- címre naponta egy). A link a megadott oldalcímből és a kódból áll; a levél szövegét az edző nem írhatja.
CREATE OR REPLACE FUNCTION app_trainer_invite(target text, site text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  addr text := lower(trim(coalesce(target, '')));
  tr record;
  code text;
  new_id integer;
BEGIN
  IF app_role() <> 'edzo' THEN
    RAISE EXCEPTION 'Meghívót csak edző küldhet.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF addr !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' OR length(addr) > 254 THEN
    RAISE EXCEPTION 'Adj meg egy érvényes e-mail-címet.' USING ERRCODE = 'check_violation';
  END IF;
  IF coalesce(site, '') !~ '^https?://[A-Za-z0-9.-]+(:[0-9]+)?$' THEN
    RAISE EXCEPTION 'Érvénytelen oldalcím.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT t.id, t.display_name INTO tr FROM trainers t WHERE t.id = app_trainer_id() AND t.active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Meghívót csak aktív edző küldhet.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT tc.code INTO code FROM trainer_codes tc
    WHERE tc.trainer_id = tr.id AND tc.active
      AND (tc.valid_from IS NULL OR tc.valid_from <= app_today()) AND (tc.valid_to IS NULL OR tc.valid_to >= app_today())
    ORDER BY tc.id LIMIT 1;
  IF code IS NULL THEN
    RAISE EXCEPTION 'Nincs aktív ajánlói kódod, ezért most nem küldhető meghívó.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE email = addr) THEN
    RAISE EXCEPTION 'Ezzel az e-mail-címmel már van fiók: kérd az AGORA-t, hogy rendelje hozzád.' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(*) FROM notifications WHERE event = 'edzoi_meghivo' AND created_by = app_user_id()
        AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'Mára elérted a meghívók számának korlátját (20).' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM notifications WHERE event = 'edzoi_meghivo' AND created_by = app_user_id() AND email = addr
        AND created_at > now() - interval '1 day') THEN
    RAISE EXCEPTION 'Erre a címre ma már küldtél meghívót.' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO notifications (event, user_id, email, payload, created_by)
  VALUES ('edzoi_meghivo', NULL, addr, jsonb_build_object('trainerName', tr.display_name, 'code', code,
    'link', site || '/regisztracio?kod=' || code), app_user_id())
  RETURNING id INTO new_id;
  RETURN new_id;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_trainer_invite(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_trainer_invite(text, text) TO agora_app;
