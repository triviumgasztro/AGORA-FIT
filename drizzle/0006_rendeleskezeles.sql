-- 0006 – admin rendeléskezelés (6. pont): bővített rendelési állapotok, visszatérítésre váró fizetési állapot,
-- állapotváltás-napló és az engedélyezett állapotváltások adatbázis-szintű védelme.
-- Nem destruktív: csak új enum-értékeket, új táblát, triggereket és jogokat ad hozzá; meglévő adatot nem töröl és nem ír át.
-- Az új enum-értékek ugyanebben a tranzakcióban még nem használhatók, ezért minden összehasonlítás ::text alapú.

ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'elokeszites' BEFORE 'teljesitve';
--> statement-breakpoint
ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'elkeszult' BEFORE 'teljesitve';
--> statement-breakpoint
ALTER TYPE order_status ADD VALUE IF NOT EXISTS 'atadasra_var' BEFORE 'teljesitve';
--> statement-breakpoint
ALTER TYPE payment_status ADD VALUE IF NOT EXISTS 'visszateritesre_var' BEFORE 'visszateritve';
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS order_status_history (
  id serial PRIMARY KEY,
  order_id integer NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  from_payment text,
  to_payment text,
  note text NOT NULL DEFAULT '',
  changed_by integer REFERENCES users(id),
  role text NOT NULL DEFAULT '',
  changed_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_status_history_order_idx ON order_status_history (order_id, changed_at);
--> statement-breakpoint

-- A napló csak bővíthető, és csak a triggerek írják: az admin sem tud kézzel bejegyzést írni, módosítani vagy törölni.
REVOKE INSERT, UPDATE, DELETE ON order_status_history FROM agora_staff;
--> statement-breakpoint
GRANT SELECT (id, order_id, from_status, to_status, changed_at) ON order_status_history TO agora_app;
--> statement-breakpoint
ALTER TABLE order_status_history ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE order_status_history FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY order_status_history_staff ON order_status_history FOR SELECT TO agora_staff
  USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY order_status_history_visible ON order_status_history FOR SELECT TO agora_app
  USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id));
--> statement-breakpoint

-- Engedélyezett állapotváltások (csak előre, illetve lemondás a teljesítés előtt). A 'system' szerepkör
-- (migráció, kezdőadatok) kivétel. Lemondáskor a már kifizetett rendelés visszatérítésre vár.
CREATE OR REPLACE FUNCTION trg_orders_status_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  f text := OLD.status::text;
  t text := NEW.status::text;
  pf text := OLD.payment_status::text;
  pt text := NEW.payment_status::text;
BEGIN
  IF f IS DISTINCT FROM t AND app_role() IS DISTINCT FROM 'system' THEN
    IF NOT (
         (f = 'leadva' AND t IN ('visszaigazolva', 'lemondva'))
      OR (f = 'visszaigazolva' AND t IN ('elokeszites', 'lemondva'))
      OR (f = 'elokeszites' AND t IN ('elkeszult', 'lemondva'))
      OR (f = 'elkeszult' AND t IN ('atadasra_var', 'teljesitve', 'lemondva'))
      OR (f = 'atadasra_var' AND t IN ('teljesitve', 'lemondva'))
    ) THEN
      RAISE EXCEPTION 'Ez az állapotváltás nem engedélyezett (% → %).', f, t USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF t = 'visszaigazolva' AND f IS DISTINCT FROM t AND NEW.confirmed_at IS NULL THEN
    NEW.confirmed_at := now();
  END IF;
  IF t = 'lemondva' AND f IS DISTINCT FROM t AND pf = 'fizetve' THEN
    NEW.payment_status := 'visszateritesre_var';
    pt := 'visszateritesre_var';
  END IF;
  IF pf IS DISTINCT FROM pt AND app_role() IS DISTINCT FROM 'system' THEN
    IF NOT (
         (pf = 'fizetesre_var' AND pt = 'fizetve' AND t <> 'lemondva')
      OR (pf = 'fizetve' AND pt = 'visszateritesre_var' AND t = 'lemondva')
      OR (pf = 'visszateritesre_var' AND pt = 'visszateritve')
    ) THEN
      RAISE EXCEPTION 'Ez a fizetésiállapot-váltás nem engedélyezett (% → %).', pf, pt USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER orders_status_guard BEFORE UPDATE OF status, payment_status ON orders
  FOR EACH ROW EXECUTE FUNCTION trg_orders_status_guard();
--> statement-breakpoint

-- Naplózás és a lemondás következményei: a tételek lemondva állapotba kerülnek (a konyha nem gyártja le őket).
CREATE OR REPLACE FUNCTION trg_orders_status_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO order_status_history (order_id, from_status, to_status, from_payment, to_payment, note, changed_by, role, changed_at)
    VALUES (NEW.id, NULL, NEW.status::text, NULL, NEW.payment_status::text, '', app_user_id(), coalesce(app_role(), ''),
      least(coalesce(NEW.created_at, now()), now()));
    RETURN NULL;
  END IF;
  IF OLD.status IS DISTINCT FROM NEW.status OR OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
    INSERT INTO order_status_history (order_id, from_status, to_status, from_payment, to_payment, note, changed_by, role)
    VALUES (NEW.id, OLD.status::text, NEW.status::text, OLD.payment_status::text, NEW.payment_status::text,
      left(coalesce(nullif(current_setting('app.status_note', true), ''), ''), 500), app_user_id(), coalesce(app_role(), ''));
  END IF;
  IF NEW.status::text = 'lemondva' AND OLD.status::text <> 'lemondva' THEN
    UPDATE order_items SET status = 'lemondva' WHERE order_id = NEW.id AND status <> 'lemondva';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER orders_status_log AFTER INSERT OR UPDATE OF status, payment_status ON orders
  FOR EACH ROW EXECUTE FUNCTION trg_orders_status_log();
--> statement-breakpoint

-- A meglévő rendelések kiinduló naplóbejegyzése (csak új sorok; a rendeléseket nem érinti).
INSERT INTO order_status_history (order_id, from_status, to_status, from_payment, to_payment, note, role, changed_at)
SELECT o.id, NULL, o.status::text, NULL, o.payment_status::text, 'Állapot a naplózás bevezetésekor', 'system', o.created_at
FROM orders o
WHERE NOT EXISTS (SELECT 1 FROM order_status_history h WHERE h.order_id = o.id);
--> statement-breakpoint

-- Az allergia-újraellenőrzés minden még nem teljesített, nem lemondott rendelésre vonatkozzon (az új köztes
-- állapotokra is), ne csak a leadott és visszaigazolt rendelésekre.
CREATE OR REPLACE FUNCTION trg_customer_allergy_recheck() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cid integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.customer_id ELSE NEW.customer_id END;
BEGIN
  UPDATE order_items oi SET status = 'allergia_utkozes'
  FROM orders o
  WHERE o.id = oi.order_id AND o.customer_id = cid AND o.status::text NOT IN ('teljesitve', 'lemondva')
    AND oi.status = 'aktiv' AND oi.date > current_date AND app_order_item_conflict(oi) IS NOT NULL;
  IF TG_TABLE_NAME = 'customer_allergies' THEN
    INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
    VALUES (app_user_id(), app_role(), lower(TG_OP), 'customer_allergies', cid, '{}');
  END IF;
  RETURN NULL;
END
$$;
