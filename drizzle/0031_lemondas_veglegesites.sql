-- 0031 – A lemondási rendszer véglegesítése a jóváhagyott szabály szerint (2026-12-26).
--
-- A jóváhagyott szabály (AGORA, 2026-12-26):
--  * a vendég a rendelését a rendelési napot megelőző nap 12:00 óráig mondhatja le;
--  * ezután csak adminisztrátor módosíthat;
--  * minden lemondás naplózódik;
--  * a visszatérítés egyelőre kézi ügyintézés (pénz a rendszerből nem mozdul).
--
-- Változások:
--  * A határidő időpontja is beállítható (cutoff_time). Üres = a határidőnap vége (a 0026-os működés).
--  * A határidő a helyi (Europe/Budapest) idő szerint számít: a(z) „d” napra szóló étkezés lemondható, amíg
--    a helyi idő korábbi, mint (d − min_days_before) napján cutoff_time.
--  * Naponkénti lemondás (allow_partial): a vendég egy-egy napot is lemondhat, napi határidővel. Alapból KI: a
--    részleges lemondás a minimális rendelési értéket, a kiszállítási díjat és a kedvezményeket érinti, ezért
--    bekapcsolása üzleti döntés. Az árak ekkor sem változnak; a visszatérítés kézi.
--  * Az admin bármikor lemondhat egy napot (indoklással; elmúlt nap nem), a teljes rendelést pedig a meglévő úton.
--  * Minden lemondás egy külön naplótáblába is bekerül (order_cancellations), kiből, mikor, mekkora értékben, és
--    hogy kifizetett rendelést érintett-e – ebből készül az admin „Lemondások” listája és a kézi visszatérítés teendője.
--  * A jóváhagyott szabályt a migráció beállítja, de csak ha a szabályt admin még nem módosította (updated_by IS NULL).
--    Naplózva, „system” szerepkörrel. Az admin a felületen bármikor módosíthatja.

ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'nap_lemondva';
--> statement-breakpoint
ALTER TABLE guest_cancellation_settings ADD COLUMN IF NOT EXISTS cutoff_time time;
--> statement-breakpoint
ALTER TABLE guest_cancellation_settings ADD COLUMN IF NOT EXISTS allow_partial boolean NOT NULL DEFAULT false;
--> statement-breakpoint

-- Local wall-clock time. The date part follows app_today(), so a test database pinned to a day (TEST_TODAY) stays
-- consistent; in production it is simply the current time in Budapest.
CREATE OR REPLACE FUNCTION app_local_now() RETURNS timestamp LANGUAGE sql STABLE AS $$
  SELECT app_today() + (now() AT TIME ZONE 'Europe/Budapest')::time
$$;
--> statement-breakpoint

-- The last moment (local time, exclusive) a guest may cancel the meals of day d under the current rule; NULL when
-- no deadline is set.
CREATE OR REPLACE FUNCTION app_cancel_deadline(d date) RETURNS timestamp
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN s.min_days_before IS NULL OR d IS NULL THEN NULL
              ELSE (d - s.min_days_before) + coalesce(s.cutoff_time, time '24:00') END
  FROM guest_cancellation_settings s WHERE s.id = 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_cancel_deadline(date) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_cancel_deadline(date) TO agora_app, agora_staff;
--> statement-breakpoint

-- Every cancellation, whoever made it: the whole order or one day.
CREATE TABLE IF NOT EXISTS order_cancellations (
  id serial PRIMARY KEY,
  order_id integer NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  scope text NOT NULL CHECK (scope IN ('rendeles', 'nap')),
  day date,
  by_role text NOT NULL,
  by_user integer REFERENCES users(id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT '',
  item_count integer NOT NULL,
  item_value integer NOT NULL,
  payment_status text NOT NULL,
  guest_deadline timestamp,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_cancellations_day_check CHECK ((scope = 'nap') = (day IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_cancellations_order_idx ON order_cancellations (order_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_cancellations_created_idx ON order_cancellations (created_at DESC);
--> statement-breakpoint
REVOKE ALL ON order_cancellations FROM agora_app, agora_staff, agora_kitchen, agora_trainer;
--> statement-breakpoint
GRANT SELECT ON order_cancellations TO agora_staff;
--> statement-breakpoint
ALTER TABLE order_cancellations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE order_cancellations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS order_cancellations_staff ON order_cancellations;
--> statement-breakpoint
CREATE POLICY order_cancellations_staff ON order_cancellations FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint

-- A whole order cancelled (by the guest's function or by an admin): logged before its lines are cancelled
-- (trigger order: "orders_cancellation_log" fires before "orders_status_log"). A day cancellation that leaves
-- nothing live cancels the order too; that one is already logged as a day (app.cancel_scope = 'nap').
CREATE OR REPLACE FUNCTION trg_orders_cancellation_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n integer;
  v integer;
  first_live date;
BEGIN
  IF NEW.status::text = 'lemondva' AND OLD.status::text <> 'lemondva'
     AND coalesce(current_setting('app.cancel_scope', true), '') <> 'nap' THEN
    SELECT count(*), coalesce(sum(unit_price * quantity), 0), min(date) INTO n, v, first_live
    FROM order_items WHERE order_id = NEW.id AND status::text <> 'lemondva';
    INSERT INTO order_cancellations (order_id, scope, by_role, by_user, reason, item_count, item_value, payment_status, guest_deadline)
    VALUES (NEW.id, 'rendeles', coalesce(nullif(app_role(), ''), 'system'), app_user_id(),
            left(coalesce(nullif(current_setting('app.cancel_reason', true), ''), nullif(current_setting('app.status_note', true), ''), ''), 500),
            n, v, OLD.payment_status::text, app_cancel_deadline(first_live));
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_orders_cancellation_log() FROM PUBLIC;
--> statement-breakpoint
DROP TRIGGER IF EXISTS orders_cancellation_log ON orders;
--> statement-breakpoint
CREATE TRIGGER orders_cancellation_log AFTER UPDATE OF status ON orders
  FOR EACH ROW EXECUTE FUNCTION trg_orders_cancellation_log();
--> statement-breakpoint

-- Hold notices: a held line cancelled as part of a day cancellation is covered by that cancellation's notice.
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
        AND coalesce(current_setting('app.swap', true), '') = ''
        AND coalesce(current_setting('app.cancel_scope', true), '') = '' THEN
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

-- Whether the signed-in guest may cancel this order (whole) and each of its live days now, and why not.
-- Result: {allowed, code, minDays, cutoff, lastDay, deadline, partial, days: [{date, deadline, allowed, code}]}
-- code: null | kikapcsolva | nincs | allapot | visszaigazolt | fizetett | hatarido; a day's code may also be
-- reszleges_ki (day cancellation not switched on). deadline: local 'YYYY-MM-DDTHH:MI', exclusive.
CREATE OR REPLACE FUNCTION app_my_order_cancel_check(oid integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s guest_cancellation_settings%ROWTYPE;
  o record;
  first_live date;
  dl timestamp;
  now_local timestamp := app_local_now();
  ocode text;
  pcode text;
  code text;
  days jsonb;
BEGIN
  SELECT * INTO s FROM guest_cancellation_settings WHERE id = 1;
  IF coalesce(app_role(), '') <> 'ugyfel' OR app_customer_id() IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'nincs');
  END IF;
  SELECT ord.id, ord.status::text AS status, ord.payment_status::text AS payment INTO o
  FROM orders ord WHERE ord.id = oid AND ord.customer_id = app_customer_id();
  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'nincs');
  END IF;
  IF NOT coalesce(s.enabled, false) OR s.min_days_before IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'kikapcsolva');
  END IF;
  SELECT min(i.date) INTO first_live FROM order_items i WHERE i.order_id = o.id AND i.status::text <> 'lemondva';
  dl := app_cancel_deadline(first_live);
  -- Payment and confirmation, common to the whole order and its days.
  pcode := CASE
    WHEN o.status <> 'leadva' AND NOT s.allow_confirmed THEN 'visszaigazolt'
    WHEN o.payment <> 'fizetesre_var' AND NOT s.allow_paid THEN 'fizetett'
    WHEN o.payment NOT IN ('fizetesre_var', 'fizetve') THEN 'allapot'
  END;
  ocode := CASE
    WHEN o.status NOT IN ('leadva', 'visszaigazolva') OR first_live IS NULL THEN 'allapot'
    ELSE pcode
  END;
  code := coalesce(ocode, CASE WHEN now_local >= dl THEN 'hatarido' END);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'date', x.d, 'deadline', to_char(x.dl, 'YYYY-MM-DD"T"HH24:MI'),
           'allowed', x.c IS NULL, 'code', x.c) ORDER BY x.d), '[]'::jsonb)
    INTO days
    FROM (
      SELECT dd.d, app_cancel_deadline(dd.d) AS dl,
             CASE
               WHEN o.status NOT IN ('leadva', 'visszaigazolva', 'elokeszites') THEN 'allapot'
               WHEN pcode IS NOT NULL THEN pcode
               WHEN now_local >= app_cancel_deadline(dd.d) THEN 'hatarido'
               WHEN NOT s.allow_partial THEN 'reszleges_ki'
             END AS c
      FROM (SELECT DISTINCT i.date AS d FROM order_items i WHERE i.order_id = o.id AND i.status::text <> 'lemondva') dd
    ) x;
  RETURN jsonb_build_object('allowed', code IS NULL, 'code', code, 'minDays', s.min_days_before,
    'cutoff', to_char(s.cutoff_time, 'HH24:MI'), 'lastDay', first_live - s.min_days_before,
    'deadline', to_char(dl, 'YYYY-MM-DD"T"HH24:MI'), 'partial', s.allow_partial, 'days', days);
END
$$;
--> statement-breakpoint

-- The guest cancels their whole order (unchanged path; the reason also goes to the cancellation log).
CREATE OR REPLACE FUNCTION app_my_order_cancel(oid integer, why text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  chk jsonb;
  o record;
  v_why text := left(btrim(coalesce(why, '')), 300);
  pay text;
BEGIN
  IF coalesce(app_role(), '') <> 'ugyfel' THEN
    RAISE EXCEPTION 'A rendelést itt csak a vendég mondhatja le.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM orders WHERE id = oid AND customer_id = app_customer_id() FOR UPDATE;
  chk := app_my_order_cancel_check(oid);
  IF NOT (chk ->> 'allowed')::boolean THEN
    RAISE EXCEPTION '%', CASE chk ->> 'code'
      WHEN 'nincs' THEN 'Nincs ilyen rendelésed.'
      WHEN 'kikapcsolva' THEN 'A rendelés lemondása jelenleg csak ügyfélszolgálatunkon keresztül lehetséges.'
      WHEN 'visszaigazolt' THEN 'A már visszaigazolt rendelés lemondásához keresd ügyfélszolgálatunkat.'
      WHEN 'fizetett' THEN 'A már kifizetett rendelés lemondásához keresd ügyfélszolgálatunkat.'
      WHEN 'hatarido' THEN 'A lemondási határidő lejárt.'
      ELSE 'Ez a rendelés már nem mondható le.' END
      USING ERRCODE = 'check_violation';
  END IF;
  PERFORM set_config('app.status_note', left('Vendég lemondta' || CASE WHEN v_why <> '' THEN ': ' || v_why ELSE '' END, 500), true);
  PERFORM set_config('app.cancel_reason', v_why, true);
  UPDATE orders SET status = 'lemondva' WHERE id = oid RETURNING payment_status::text INTO pay;
  PERFORM set_config('app.cancel_reason', '', true);
  SELECT ord.number, ord.first_date, ord.last_date, ord.total, u.last_name || ' ' || u.first_name AS guest INTO o
  FROM orders ord JOIN customers c ON c.id = ord.customer_id JOIN users u ON u.id = c.user_id WHERE ord.id = oid;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'ugyfel', 'rendeles_lemondva_vendeg', 'orders', oid,
          jsonb_build_object('number', o.number, 'reason', v_why, 'payment', pay, 'rule', chk - 'days'));
  PERFORM app_notify_role('rendeles_lemondva', 'admin', jsonb_build_object(
    'audience', 'admin', 'orderNumber', o.number, 'firstDate', o.first_date, 'lastDate', o.last_date,
    'total', o.total, 'guest', o.guest, 'payment', pay), false);
  RETURN pay;
END
$$;
--> statement-breakpoint

-- One day of an order cancelled: by the guest (within the rule) or by an admin. Not callable directly.
-- Its live lines (also held ones) are cancelled; prices stay; logged twice (cancellation log, audit_log); the guest,
-- (for a guest's cancellation) the admins and (for a confirmed order, today or later) the kitchen are notified.
-- If nothing live is left, the order is cancelled too (a paid one then waits for a refund, 0006).
CREATE OR REPLACE FUNCTION app_cancel_order_day(oid integer, d date, why text, who text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o record;
  n integer;
  v integer;
  pay text;
  whole boolean := false;
  v_why text := left(btrim(coalesce(why, '')), 500);
BEGIN
  SELECT ord.id, ord.number, ord.status::text AS status, ord.payment_status::text AS payment, ord.confirmed_at, c.user_id,
         u.first_name, u.last_name || ' ' || u.first_name AS guest, u.last_name || ' ' || left(u.first_name, 1) || '.' AS label
    INTO o
    FROM orders ord JOIN customers c ON c.id = ord.customer_id JOIN users u ON u.id = c.user_id
    WHERE ord.id = oid;
  SELECT count(*), coalesce(sum(unit_price * quantity), 0) INTO n, v
  FROM order_items WHERE order_id = oid AND date = d AND status::text <> 'lemondva';
  IF n = 0 THEN
    RAISE EXCEPTION 'Ezen a napon nincs lemondható étkezés.' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM set_config('app.cancel_scope', 'nap', true);
  PERFORM set_config('app.status_note', left(CASE WHEN who = 'ugyfel' THEN 'Vendég lemondta a napot' ELSE 'Admin lemondta a napot' END
    || ' (' || to_char(d, 'YYYY-MM-DD') || ')' || CASE WHEN v_why <> '' THEN ': ' || v_why ELSE '' END, 500), true);
  UPDATE order_items SET status = 'lemondva' WHERE order_id = oid AND date = d AND status::text <> 'lemondva';
  INSERT INTO order_cancellations (order_id, scope, day, by_role, by_user, reason, item_count, item_value, payment_status, guest_deadline)
  VALUES (oid, 'nap', d, who, app_user_id(), v_why, n, v, o.payment, app_cancel_deadline(d));
  IF NOT EXISTS (SELECT 1 FROM order_items WHERE order_id = oid AND status::text <> 'lemondva') THEN
    whole := true;
    UPDATE orders SET status = 'lemondva' WHERE id = oid;
  END IF;
  SELECT payment_status::text INTO pay FROM orders WHERE id = oid;
  PERFORM set_config('app.cancel_scope', '', true);
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), who, 'rendeles_nap_lemondva', 'orders', oid, jsonb_build_object(
    'number', o.number, 'date', d, 'items', n, 'value', v, 'reason', v_why, 'by', who, 'payment', o.payment, 'orderCancelled', whole));
  PERFORM app_notify('nap_lemondva', o.user_id, jsonb_build_object('audience', 'vendeg', 'orderNumber', o.number, 'date', d,
    'mealCount', n, 'by', who, 'firstName', o.first_name, 'payment', o.payment, 'orderCancelled', whole), true);
  IF who = 'ugyfel' THEN
    PERFORM app_notify_role('nap_lemondva', 'admin', jsonb_build_object('audience', 'admin', 'orderNumber', o.number, 'date', d,
      'mealCount', n, 'value', v, 'guest', o.guest, 'payment', o.payment, 'orderCancelled', whole), false);
  END IF;
  IF o.confirmed_at IS NOT NULL AND d >= app_today() THEN
    PERFORM app_notify_role('nap_lemondva', 'konyha', jsonb_build_object('audience', 'konyha', 'orderNumber', o.number, 'date', d,
      'mealCount', n, 'guestLabel', o.label), false);
  END IF;
  RETURN jsonb_build_object('items', n, 'value', v, 'orderCancelled', whole, 'payment', pay);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_cancel_order_day(integer, date, text, text) FROM PUBLIC;
--> statement-breakpoint

-- The guest cancels one day of their order, if day cancellation is switched on and the day's deadline has not passed.
CREATE OR REPLACE FUNCTION app_my_order_cancel_day(oid integer, d date, why text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  chk jsonb;
  dc jsonb;
BEGIN
  IF coalesce(app_role(), '') <> 'ugyfel' THEN
    RAISE EXCEPTION 'A rendelést itt csak a vendég mondhatja le.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM orders WHERE id = oid AND customer_id = app_customer_id() FOR UPDATE;
  chk := app_my_order_cancel_check(oid);
  IF chk ->> 'code' IN ('nincs', 'kikapcsolva') THEN
    RAISE EXCEPTION '%', CASE chk ->> 'code' WHEN 'nincs' THEN 'Nincs ilyen rendelésed.'
      ELSE 'A rendelés lemondása jelenleg csak ügyfélszolgálatunkon keresztül lehetséges.' END USING ERRCODE = 'check_violation';
  END IF;
  SELECT e INTO dc FROM jsonb_array_elements(chk -> 'days') e WHERE (e ->> 'date')::date = d;
  IF dc IS NULL THEN
    RAISE EXCEPTION 'Ezen a napon nincs lemondható étkezésed.' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (dc ->> 'allowed')::boolean THEN
    RAISE EXCEPTION '%', CASE dc ->> 'code'
      WHEN 'reszleges_ki' THEN 'Egy-egy nap lemondása jelenleg csak ügyfélszolgálatunkon keresztül lehetséges.'
      WHEN 'visszaigazolt' THEN 'A már visszaigazolt rendelés lemondásához keresd ügyfélszolgálatunkat.'
      WHEN 'fizetett' THEN 'A már kifizetett rendelés lemondásához keresd ügyfélszolgálatunkat.'
      WHEN 'hatarido' THEN 'Erre a napra a lemondási határidő lejárt.'
      ELSE 'Ez a nap már nem mondható le.' END
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN app_cancel_order_day(oid, d, why, 'ugyfel');
END
$$;
--> statement-breakpoint

-- An admin cancels one day of an order, at any time before or on that day (after the guest's deadline too), with a
-- reason. A day in the past is not cancelled here (it was delivered); a finished or cancelled order neither.
CREATE OR REPLACE FUNCTION app_admin_cancel_day(oid integer, d date, why text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  st text;
BEGIN
  IF coalesce(app_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'Egy nap lemondását itt csak admin végezheti.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF nullif(btrim(coalesce(why, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Add meg a lemondás okát.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT status::text INTO st FROM orders WHERE id = oid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nincs ilyen rendelés.' USING ERRCODE = 'check_violation';
  END IF;
  IF st IN ('teljesitve', 'lemondva') THEN
    RAISE EXCEPTION 'Teljesített vagy lemondott rendelés napja nem mondható le.' USING ERRCODE = 'check_violation';
  END IF;
  IF d < app_today() THEN
    RAISE EXCEPTION 'Elmúlt nap nem mondható le.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN app_cancel_order_day(oid, d, why, 'admin');
END
$$;
--> statement-breakpoint

-- The admin's rule, with the deadline's time of day and day cancellation. Every change needs a basis and is logged.
CREATE OR REPLACE FUNCTION app_guest_cancel_rule_set(en boolean, days integer, cut time, confirmed boolean, paid boolean,
                                                     partial boolean, why text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  prev guest_cancellation_settings%ROWTYPE;
  v_note text := nullif(btrim(coalesce(why, '')), '');
BEGIN
  IF coalesce(app_role(), '') <> 'admin' THEN
    RAISE EXCEPTION 'A lemondási szabályt csak admin állíthatja be.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'Add meg a szabály alapját (pl. az ÁSZF vonatkozó pontja).' USING ERRCODE = 'check_violation';
  END IF;
  IF en AND days IS NULL THEN
    RAISE EXCEPTION 'A bekapcsoláshoz add meg a lemondási határidőt.' USING ERRCODE = 'check_violation';
  END IF;
  IF days IS NOT NULL AND (days < 0 OR days > 60) THEN
    RAISE EXCEPTION 'A határidő 0 és 60 nap között lehet.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO prev FROM guest_cancellation_settings WHERE id = 1 FOR UPDATE;
  UPDATE guest_cancellation_settings
  SET enabled = coalesce(en, false), min_days_before = days, cutoff_time = cut, allow_confirmed = coalesce(confirmed, false),
      allow_paid = coalesce(paid, false), allow_partial = coalesce(partial, false), basis = v_note,
      updated_by = app_user_id(), updated_at = now()
  WHERE id = 1;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'lemondasi_szabaly', 'guest_cancellation_settings', 1, jsonb_build_object(
    'old', jsonb_build_object('enabled', prev.enabled, 'minDays', prev.min_days_before, 'cutoff', to_char(prev.cutoff_time, 'HH24:MI'),
                              'confirmed', prev.allow_confirmed, 'paid', prev.allow_paid, 'partial', prev.allow_partial),
    'new', jsonb_build_object('enabled', coalesce(en, false), 'minDays', days, 'cutoff', to_char(cut, 'HH24:MI'),
                              'confirmed', coalesce(confirmed, false), 'paid', coalesce(paid, false), 'partial', coalesce(partial, false)),
    'note', v_note));
END
$$;
--> statement-breakpoint
-- The 0026 setter keeps working: it leaves the time of day and day cancellation as they are.
CREATE OR REPLACE FUNCTION app_guest_cancel_settings_set(en boolean, days integer, confirmed boolean, paid boolean, why text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s guest_cancellation_settings%ROWTYPE;
BEGIN
  SELECT * INTO s FROM guest_cancellation_settings WHERE id = 1;
  PERFORM app_guest_cancel_rule_set(en, days, s.cutoff_time, confirmed, paid, s.allow_partial, why);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_my_order_cancel_day(integer, date, text), app_admin_cancel_day(integer, date, text),
  app_guest_cancel_rule_set(boolean, integer, time, boolean, boolean, boolean, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_my_order_cancel_day(integer, date, text) TO agora_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_admin_cancel_day(integer, date, text), app_guest_cancel_rule_set(boolean, integer, time, boolean, boolean, boolean, text)
  TO agora_staff;
--> statement-breakpoint

-- The approved rule, unless an admin has already set one.
DO $$
DECLARE
  prev guest_cancellation_settings%ROWTYPE;
BEGIN
  SELECT * INTO prev FROM guest_cancellation_settings WHERE id = 1;
  IF FOUND AND prev.updated_by IS NULL AND NOT prev.enabled THEN
    UPDATE guest_cancellation_settings
    SET enabled = true, min_days_before = 1, cutoff_time = time '12:00', allow_confirmed = true, allow_paid = true,
        allow_partial = false,
        basis = 'Jóváhagyott szabály (2026-12-26): a vendég a rendelési napot megelőző nap 12:00-ig mondhatja le; utána csak admin; a visszatérítés kézi.',
        updated_at = now()
    WHERE id = 1;
    INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
    VALUES (NULL, 'system', 'lemondasi_szabaly', 'guest_cancellation_settings', 1, jsonb_build_object(
      'old', jsonb_build_object('enabled', prev.enabled, 'minDays', prev.min_days_before, 'confirmed', prev.allow_confirmed, 'paid', prev.allow_paid),
      'new', jsonb_build_object('enabled', true, 'minDays', 1, 'cutoff', '12:00', 'confirmed', true, 'paid', true, 'partial', false),
      'note', 'Jóváhagyott szabály (2026-12-26), migráció 0031'));
  END IF;
END
$$;
