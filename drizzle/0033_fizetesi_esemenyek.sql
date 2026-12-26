-- 0033 – fizetési szolgáltató integrációs pontja (2026-12-26, H7). Szolgáltató NINCS bekötve.
-- Amit előkészít: a szolgáltató (Barion, SimplePay, Stripe… – döntés D9) aláírt webhookjából érkező eseményt
-- ez a függvény rögzíti, egyszer (idempotens: ugyanaz az esemény másodszor nem hat). A rendelést csak akkor
-- lépteti „fizetve” állapotba, ha a rendelés fizetésre vár, nincs lemondva, és az összeg és a pénznem pontosan
-- egyezik a rendelés végösszegével. Minden más esetben csak rögzít, okkal, és az admin a rendelés oldalán látja.
-- Csak rendszer-környezetből hívható (a webhook-kezelő); vendég, edző, konyha és admin közvetlenül nem.
-- Az admin kézi fizetésrögzítése (setPaymentStatus) változatlan. Nem destruktív: új tábla és függvény.

CREATE TABLE IF NOT EXISTS payment_events (
  id serial PRIMARY KEY,
  provider text NOT NULL CHECK (provider ~ '^[a-z0-9_-]{1,40}$'),
  provider_ref text NOT NULL CHECK (length(provider_ref) BETWEEN 1 AND 200),
  kind text NOT NULL CHECK (kind IN ('fizetve', 'sikertelen', 'visszaterites')),
  order_id integer REFERENCES orders(id) ON DELETE RESTRICT,
  order_number text NOT NULL,
  amount integer NOT NULL,
  currency text NOT NULL,
  -- alkalmazva: a rendelés fizetési állapota ennek alapján változott; rogzitve: csak naplózva (az ok a result-ban)
  result text NOT NULL CHECK (result IN ('alkalmazva', 'rogzitve')),
  reason text NOT NULL DEFAULT '',
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_ref, kind)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payment_events_order_idx ON payment_events (order_id, received_at);
--> statement-breakpoint
REVOKE ALL ON payment_events FROM agora_app, agora_trainer, agora_kitchen, agora_staff;
--> statement-breakpoint
REVOKE ALL ON SEQUENCE payment_events_id_seq FROM agora_app, agora_trainer, agora_kitchen, agora_staff;
--> statement-breakpoint
GRANT SELECT ON payment_events TO agora_staff;
--> statement-breakpoint
ALTER TABLE payment_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE payment_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS payment_events_staff ON payment_events;
--> statement-breakpoint
CREATE POLICY payment_events_staff ON payment_events FOR SELECT TO agora_staff
  USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint

-- Egy szolgáltatói esemény rögzítése. Eredmény: 'alkalmazva', 'rogzitve' vagy 'ismetelt' (már rögzített esemény).
CREATE OR REPLACE FUNCTION app_payment_event(p_provider text, p_ref text, p_kind text, p_order_number text, p_amount integer, p_currency text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o record;
  why text := '';
  applied boolean := false;
BEGIN
  IF coalesce(nullif(app_role(), ''), '') <> 'system' THEN
    RAISE EXCEPTION 'Fizetési eseményt csak a fizetési szolgáltató webhookja rögzíthet.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_kind NOT IN ('fizetve', 'sikertelen', 'visszaterites') THEN
    RAISE EXCEPTION 'Ismeretlen fizetési esemény.' USING ERRCODE = 'check_violation';
  END IF;
  -- Egy szolgáltató egy eseménye egyszer hat (a webhook újraküldése nem fizet kétszer).
  PERFORM pg_advisory_xact_lock(33, hashtext(p_provider || '|' || p_ref || '|' || p_kind));
  IF EXISTS (SELECT 1 FROM payment_events e WHERE e.provider = p_provider AND e.provider_ref = p_ref AND e.kind = p_kind) THEN
    RETURN 'ismetelt';
  END IF;

  SELECT ord.id, ord.status::text AS status, ord.payment_status::text AS payment, ord.total INTO o
  FROM orders ord WHERE ord.number = p_order_number FOR UPDATE;

  IF o.id IS NULL THEN
    why := 'ismeretlen_rendeles';
  ELSIF p_kind <> 'fizetve' THEN
    -- Sikertelen fizetés és szolgáltatói visszatérítés: csak napló; a visszatérítést az admin zárja le (0022).
    why := CASE p_kind WHEN 'sikertelen' THEN 'sikertelen_fizetes' ELSE 'visszaterites_kezi_lezarasra_var' END;
  ELSIF p_currency <> 'HUF' THEN
    why := 'penznem_elter';
  ELSIF p_amount <> o.total THEN
    why := 'osszeg_elter';
  ELSIF o.status = 'lemondva' THEN
    why := 'lemondott_rendeles';
  ELSIF o.payment <> 'fizetesre_var' THEN
    why := 'nem_var_fizetesre';
  ELSE
    PERFORM set_config('app.status_note', left('Fizetési szolgáltató: ' || p_provider || ', azonosító: ' || p_ref, 500), true);
    UPDATE orders SET payment_status = 'fizetve' WHERE id = o.id;
    PERFORM set_config('app.status_note', '', true);
    applied := true;
  END IF;

  INSERT INTO payment_events (provider, provider_ref, kind, order_id, order_number, amount, currency, result, reason)
  VALUES (p_provider, p_ref, p_kind, o.id, left(p_order_number, 40), p_amount, left(p_currency, 8),
          CASE WHEN applied THEN 'alkalmazva' ELSE 'rogzitve' END, why);
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (NULL, 'system', 'fizetesi_esemeny', 'orders', o.id, jsonb_build_object(
    'provider', p_provider, 'ref', p_ref, 'kind', p_kind, 'order', p_order_number, 'amount', p_amount, 'currency', p_currency,
    'applied', applied, 'reason', why));
  RETURN CASE WHEN applied THEN 'alkalmazva' ELSE 'rogzitve' END;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_payment_event(text, text, text, text, integer, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_payment_event(text, text, text, text, integer, text) TO agora_staff;
