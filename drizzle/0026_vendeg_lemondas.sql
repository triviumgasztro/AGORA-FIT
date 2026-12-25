-- 0026 – A vendég saját rendelésének lemondása, admin által beállított szabály szerint (2026-12-25).
--
-- Eddig csak az admin mondhatott le rendelést (0006). Most a vendég is lemondhatja a sajátját, de csak akkor, ha az
-- admin ezt bekapcsolta, és a rendelés megfelel a rögzített szabálynak. A szabály értékeit NEM a rendszer adja:
--  * alapállapot: kikapcsolva; bekapcsolni csak a határidő (hány naptári nappal az első kiszállítási nap előtt)
--    megadásával lehet, indoklással (pl. „ÁSZF 5. pont”), naplózva;
--  * a már visszaigazolt rendelés lemondása külön engedély (alapból nem);
--  * a már kifizetett rendelés lemondása külön engedély (alapból nem); ha engedélyezett, a rendelés a meglévő
--    szabály szerint „visszatérítésre vár” állapotba kerül, és az admin visszatérítési listájában megjelenik
--    (pénz nem mozdul);
--  * technikai korlát (nem üzleti érték): csak még el nem kezdett rendelés mondható le egészében – „leadva” vagy
--    (engedéllyel) „visszaigazolva” állapotban, és csak ha egyik élő tétele sem esik a határidőn belülre. A konyhán
--    már készülő vagy kiszállított tétel nem mondható le a vendég által. Részleges (napra szóló) lemondás nincs:
--    az üzleti döntést igényel.
--  * Az árak nem változnak (0023: a leadott rendelés árai rögzítettek); a lemondás csak az állapotot váltja.
-- A lemondás a meglévő úton halad: állapotnapló (a vendég szerepkörével és az okkal), a tételek lemondása, a vendég
-- értesítése, visszaigazolt rendelésnél a konyha jelzése; ezen felül az adminok belső értesítést kapnak, és
-- naplóbejegyzés készül.

CREATE TABLE IF NOT EXISTS guest_cancellation_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  min_days_before integer CHECK (min_days_before IS NULL OR min_days_before BETWEEN 0 AND 60),
  allow_confirmed boolean NOT NULL DEFAULT false,
  allow_paid boolean NOT NULL DEFAULT false,
  basis text NOT NULL DEFAULT '',
  updated_by integer REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT guest_cancellation_needs_deadline CHECK (NOT enabled OR min_days_before IS NOT NULL)
);
--> statement-breakpoint
INSERT INTO guest_cancellation_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
REVOKE ALL ON guest_cancellation_settings FROM agora_app, agora_staff, agora_kitchen, agora_trainer;
--> statement-breakpoint
GRANT SELECT ON guest_cancellation_settings TO agora_staff;
--> statement-breakpoint
ALTER TABLE guest_cancellation_settings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE guest_cancellation_settings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS guest_cancellation_settings_staff ON guest_cancellation_settings;
--> statement-breakpoint
CREATE POLICY guest_cancellation_settings_staff ON guest_cancellation_settings FOR SELECT TO agora_staff
  USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint

-- Whether the signed-in guest may cancel this order of theirs now, and why not. Another guest's order (or no guest)
-- reads as "not found". Result: {allowed, code, minDays, lastDay}; code: null | kikapcsolva | nincs | allapot |
-- visszaigazolt | fizetett | hatarido. lastDay: the last day the cancellation is (or was) possible.
CREATE OR REPLACE FUNCTION app_my_order_cancel_check(oid integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s guest_cancellation_settings%ROWTYPE;
  o record;
  first_live date;
  last_day date;
  code text;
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
  last_day := first_live - s.min_days_before;
  code := CASE
    WHEN o.status NOT IN ('leadva', 'visszaigazolva') OR first_live IS NULL THEN 'allapot'
    WHEN o.status = 'visszaigazolva' AND NOT s.allow_confirmed THEN 'visszaigazolt'
    WHEN o.payment <> 'fizetesre_var' AND NOT s.allow_paid THEN 'fizetett'
    WHEN o.payment NOT IN ('fizetesre_var', 'fizetve') THEN 'allapot'
    WHEN app_today() > last_day THEN 'hatarido'
  END;
  RETURN jsonb_build_object('allowed', code IS NULL, 'code', code, 'minDays', s.min_days_before, 'lastDay', last_day);
END
$$;
--> statement-breakpoint

-- The guest cancels their own order. Checked again under a lock; the reason (optional) goes into the order's
-- history. The status guard (0006) moves a paid order to "refund pending".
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
  UPDATE orders SET status = 'lemondva' WHERE id = oid RETURNING payment_status::text INTO pay;
  SELECT ord.number, ord.first_date, ord.last_date, ord.total, u.last_name || ' ' || u.first_name AS guest INTO o
  FROM orders ord JOIN customers c ON c.id = ord.customer_id JOIN users u ON u.id = c.user_id WHERE ord.id = oid;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'ugyfel', 'rendeles_lemondva_vendeg', 'orders', oid,
          jsonb_build_object('number', o.number, 'reason', v_why, 'payment', pay, 'rule', chk));
  PERFORM app_notify_role('rendeles_lemondva', 'admin', jsonb_build_object(
    'audience', 'admin', 'orderNumber', o.number, 'firstDate', o.first_date, 'lastDate', o.last_date,
    'total', o.total, 'guest', o.guest, 'payment', pay), false);
  RETURN pay;
END
$$;
--> statement-breakpoint

-- The admin's rule. Enabling needs the deadline; every change needs a basis and is logged.
CREATE OR REPLACE FUNCTION app_guest_cancel_settings_set(en boolean, days integer, confirmed boolean, paid boolean, why text)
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
  SET enabled = coalesce(en, false), min_days_before = days, allow_confirmed = coalesce(confirmed, false),
      allow_paid = coalesce(paid, false), basis = v_note, updated_by = app_user_id(), updated_at = now()
  WHERE id = 1;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'lemondasi_szabaly', 'guest_cancellation_settings', 1, jsonb_build_object(
    'old', jsonb_build_object('enabled', prev.enabled, 'minDays', prev.min_days_before, 'confirmed', prev.allow_confirmed, 'paid', prev.allow_paid),
    'new', jsonb_build_object('enabled', coalesce(en, false), 'minDays', days, 'confirmed', coalesce(confirmed, false), 'paid', coalesce(paid, false)),
    'note', v_note));
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_my_order_cancel_check(integer), app_my_order_cancel(integer, text),
  app_guest_cancel_settings_set(boolean, integer, boolean, boolean, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_my_order_cancel_check(integer), app_my_order_cancel(integer, text) TO agora_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_guest_cancel_settings_set(boolean, integer, boolean, boolean, text) TO agora_staff;
