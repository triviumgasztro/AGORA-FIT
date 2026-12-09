-- 4d: rendelés leadása a vendég saját kontextusában (docs/4-szakasz-terv.md 3.6, 3.7, 6.3;
-- docs/rendeles-arazas-kedvezmeny-terv.md).
--
-- A rendelést a szerver számolja és ellenőrzi; az adatbázis másodszor, függetlenül kikényszeríti a
-- szabályokat. A vendég (agora_app, app.role = 'ugyfel') csak:
--   - a saját nevében rögzíthet rendelést, állapotot és fizetési állapotot nem állíthat (oszlopszintű jog);
--   - az éppen leadott (ebben a tranzakcióban létrehozott) saját rendeléséhez adhat tételt és kedvezményt;
--   - két naptári nappal előre, legfeljebb 28 napra rendelhet (src/lib/ordering/rules.ts);
--   - étkezésenként egy tételt, akkor is, ha több rendelése van;
--   - a tervből csak a jóváhagyott étrendje tételét, változatlan összetevőkkel és mennyiségekkel;
--   - az étlapról csak az adott étkezés aktív étlapos ételét, alapadaggal;
--   - az aktív árazási verzió áraival (mintaár módban az ár is ellenőrzött), legalább a minimum kosárértékkel;
--   - kupont csak az érvényességi és felhasználási korlátain belül.
-- A rendelésszámot az adatbázis adja. Az összesítők egyezését a tranzakció végén ellenőrizzük.
-- A „system” és az admin környezet (kezdőadatok, későbbi admin műveletek) ezeket a szabályokat nem kapja.

CREATE SEQUENCE IF NOT EXISTS order_number_seq START 1001;
--> statement-breakpoint
-- A mai nap az étterem időzónájában (a JS oldalon: todayIso).
CREATE OR REPLACE FUNCTION app_today() RETURNS date LANGUAGE sql STABLE AS $$
  SELECT (now() AT TIME ZONE 'Europe/Budapest')::date
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_day_key(d date) RETURNS day_key LANGUAGE sql IMMUTABLE AS $$
  SELECT (ARRAY['hetfo','kedd','szerda','csutortok','pentek','szombat','vasarnap'])[extract(isodow FROM d)::int]::day_key
$$;
--> statement-breakpoint

-- ===================================================================== rendelés (fej)

CREATE OR REPLACE FUNCTION trg_orders_place() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p record;
  n text;
BEGIN
  IF app_role() <> 'ugyfel' THEN
    RETURN NEW;
  END IF;
  IF NEW.customer_id IS DISTINCT FROM app_customer_id() THEN
    RAISE EXCEPTION 'Rendelést csak a saját nevedben adhatsz le.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Egy vendég rendelései egymás után rögzülnek (étkezésenként egy tétel, kuponkorlát).
  PERFORM pg_advisory_xact_lock(727100, NEW.customer_id);

  SELECT * INTO p FROM pricing_settings WHERE id = NEW.pricing_settings_id;
  IF NOT FOUND OR NOT p.active THEN
    RAISE EXCEPTION 'Az árak időközben megváltoztak. Nézd át újra a rendelést.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.meals_subtotal < p.min_order_value THEN
    RAISE EXCEPTION 'A minimális kosárérték % Ft.', p.min_order_value USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.packaging_total <> NEW.meal_count * coalesce((p.packaging_per_meal ->> (NEW.packaging::text))::integer, -1) THEN
    RAISE EXCEPTION 'A csomagolás díja nem egyezik az érvényes árral.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.drop_count < 1 OR NEW.delivery_total <> (CASE WHEN NEW.mode = 'kiszallitas' THEN NEW.drop_count * p.delivery_fee_per_drop ELSE 0 END) THEN
    RAISE EXCEPTION 'A kiszállítás díja nem egyezik az érvényes árral.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.mode = 'kiszallitas' AND (NEW.address_snapshot IS NULL OR coalesce(trim(NEW.address_snapshot ->> 'street'), '') = ''
       OR coalesce(trim(NEW.address_snapshot ->> 'postalCode'), '') = '') THEN
    RAISE EXCEPTION 'Kiszállításhoz meg kell adni a címet.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.diet_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM diets WHERE id = NEW.diet_id AND customer_id = NEW.customer_id AND status = 'jovahagyva') THEN
    RAISE EXCEPTION 'A rendelés csak a saját, jóváhagyott étrendedre hivatkozhat.' USING ERRCODE = 'check_violation';
  END IF;

  -- Amit a vendég nem dönthet el: az edző (a tartós kapcsolatból), az állapotok, az időpont és a szám.
  NEW.trainer_id := (SELECT trainer_id FROM customers WHERE id = NEW.customer_id);
  NEW.status := 'leadva';
  NEW.payment_status := 'fizetesre_var';
  NEW.created_at := now();
  NEW.confirmed_at := NULL;
  NEW.confirmed_by := NULL;
  NEW.admin_note := '';
  LOOP
    n := 'AF-' || to_char(app_today(), 'YYYY') || '-' || lpad(nextval('order_number_seq')::text, 4, '0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM orders WHERE number = n);
  END LOOP;
  NEW.number := n;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER orders_place BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION trg_orders_place();
--> statement-breakpoint

-- Az éppen leadott saját rendelés: ebben a tranzakcióban jött létre (created_at = now(), a tranzakció kezdete).
CREATE OR REPLACE FUNCTION app_placing_order(oid integer) RETURNS orders
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
BEGIN
  SELECT * INTO o FROM orders WHERE id = oid;
  IF NOT FOUND OR o.customer_id IS DISTINCT FROM app_customer_id() OR o.created_at <> now() OR o.status <> 'leadva' THEN
    RAISE EXCEPTION 'Tétel és kedvezmény csak az éppen leadott saját rendeléshez adható.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN o;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_placing_order(integer) FROM PUBLIC;
--> statement-breakpoint

-- ===================================================================== tételek

CREATE OR REPLACE FUNCTION trg_order_items_place() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
  p record;
  meal record;
  expected jsonb;
  got jsonb;
  price integer;
  today date := app_today();
BEGIN
  IF app_role() <> 'ugyfel' THEN
    RETURN NEW;
  END IF;
  o := app_placing_order(NEW.order_id);

  IF NEW.quantity <> 1 OR NEW.status <> 'aktiv' THEN
    RAISE EXCEPTION 'Egy étkezéshez egy adag rendelhető.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.date < today + 2 THEN
    RAISE EXCEPTION 'A(z) % napra már lejárt a rendelési határidő (2 nappal előtte, 23:59).', NEW.date USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.date > today + 28 THEN
    RAISE EXCEPTION 'A(z) % napra még nem nyílt meg a rendelés (legfeljebb 4 hétre előre).', NEW.date USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
       SELECT 1 FROM order_items oi JOIN orders oo ON oo.id = oi.order_id
       WHERE oo.customer_id = o.customer_id AND oo.status::text <> 'lemondva' AND oi.status = 'aktiv'
         AND oi.date = NEW.date AND oi.slot = NEW.slot) THEN
    RAISE EXCEPTION 'Erre az étkezésre (% %) már van rendelésed: egy étkezéshez egy étel tartozhat.', NEW.date, NEW.slot
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO p FROM pricing_settings WHERE id = o.pricing_settings_id;
  IF NEW.source = 'terv' THEN
    SELECT dm.id, dm.name, dm.recipe_id INTO meal
    FROM diets d JOIN diet_meals dm ON dm.diet_id = d.id
    WHERE d.id = o.diet_id AND d.customer_id = o.customer_id AND d.status = 'jovahagyva'
      AND NEW.date BETWEEN d.valid_from AND d.valid_to AND dm.day = app_day_key(NEW.date) AND dm.slot = NEW.slot;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ez az étkezés (% %) nem szerepel a jóváhagyott étrendedben.', NEW.date, NEW.slot USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.recipe_id IS DISTINCT FROM meal.recipe_id OR NEW.meal_name <> meal.name THEN
      RAISE EXCEPTION 'A tétel nem egyezik az étrended ételével.' USING ERRCODE = 'check_violation';
    END IF;
    expected := (SELECT coalesce(jsonb_agg(jsonb_build_array(ingredient_id, amount) ORDER BY position, id), '[]')
                 FROM diet_meal_items WHERE meal_id = meal.id);
    price := CASE WHEN p.mode = 'mintaar' THEN (p.sample_prices ->> (NEW.slot::text))::integer END;
  ELSE
    SELECT r.name, cr.price INTO meal
    FROM recipes r JOIN catalog_recipes cr ON cr.recipe_id = r.id JOIN catalogs c ON c.id = cr.catalog_id
    WHERE r.id = NEW.recipe_id AND c.kind = 'etlap' AND c.active AND r.slot = NEW.slot;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Az étlapról csak az adott étkezéshez tartozó étel rendelhető.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.meal_name <> meal.name THEN
      RAISE EXCEPTION 'A tétel nem egyezik az étlap ételével.' USING ERRCODE = 'check_violation';
    END IF;
    expected := (SELECT coalesce(jsonb_agg(jsonb_build_array(ingredient_id, amount) ORDER BY position, id), '[]')
                 FROM recipe_items WHERE recipe_id = NEW.recipe_id);
    price := coalesce(meal.price, CASE WHEN p.mode = 'mintaar' THEN (p.sample_prices ->> (NEW.slot::text))::integer END);
  END IF;

  -- Az ételek és mennyiségek pontosan az előírtak (az edzői étrend, illetve az étlap alapadagja).
  got := (SELECT coalesce(jsonb_agg(jsonb_build_array((e ->> 'ingredientId')::integer, (e ->> 'amount')::numeric) ORDER BY x.ord), '[]')
          FROM jsonb_array_elements(NEW.items_snapshot) WITH ORDINALITY AS x(e, ord));
  IF got IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'A tétel összetevői vagy mennyiségei nem egyeznek az előírással.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.unit_price <= 0 OR (price IS NOT NULL AND NEW.unit_price <> price) THEN
    RAISE EXCEPTION 'A tétel ára nem egyezik az érvényes árral.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER order_items_place BEFORE INSERT ON order_items FOR EACH ROW EXECUTE FUNCTION trg_order_items_place();
--> statement-breakpoint

-- ===================================================================== kedvezmények, kuponok

CREATE OR REPLACE FUNCTION app_rule_valid_today(r discount_rules) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT r.active AND (r.valid_from IS NULL OR r.valid_from <= app_today()) AND (r.valid_to IS NULL OR r.valid_to >= app_today())
$$;
--> statement-breakpoint
-- Edzői ajánlás: a kód a vendég saját (tartósan hozzárendelt) edzőjének aktív, érvényes kódja-e (D6).
-- A kódokat csak az edző látja, ezért az ellenőrzés egy szűk, igen/nem választ adó függvény.
CREATE OR REPLACE FUNCTION app_referral_code_ok(c text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT app_role() = 'ugyfel' AND EXISTS (
    SELECT 1 FROM customers cu JOIN trainer_codes tc ON tc.trainer_id = cu.trainer_id
    WHERE cu.id = app_customer_id() AND tc.code = upper(trim(c)) AND tc.active
      AND (tc.valid_from IS NULL OR tc.valid_from <= app_today()) AND (tc.valid_to IS NULL OR tc.valid_to >= app_today()))
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_order_discounts_place() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
  r discount_rules;
  stacking boolean;
BEGIN
  IF app_role() <> 'ugyfel' THEN
    RETURN NEW;
  END IF;
  o := app_placing_order(NEW.order_id);
  SELECT * INTO r FROM discount_rules WHERE id = NEW.rule_id;
  IF NOT FOUND OR NOT app_rule_valid_today(r) OR r.scope <> 'etel' THEN
    RAISE EXCEPTION 'Ez a kedvezmény most nem érvényes.' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.rule_key, NEW.type, NEW.kind, NEW.value) IS DISTINCT FROM (r.key, r.type, r.kind, r.value) THEN
    RAISE EXCEPTION 'A kedvezmény adatai nem egyeznek a szabállyal.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.amount <= 0 OR NEW.amount > NEW.base OR NEW.base > o.meals_subtotal
     OR (r.kind = 'szazalek' AND NEW.amount > ceil(NEW.base * r.value))
     OR (r.kind = 'fix' AND NEW.amount > r.value) THEN
    RAISE EXCEPTION 'A kedvezmény összege nem megengedett.' USING ERRCODE = 'check_violation';
  END IF;
  IF r.code IS NOT NULL AND r.id IS DISTINCT FROM o.coupon_rule_id THEN
    RAISE EXCEPTION 'A kupon nem ehhez a rendeléshez tartozik.' USING ERRCODE = 'check_violation';
  END IF;
  IF r.type = 'edzoi_ajanlas' AND NOT app_referral_code_ok(coalesce(NEW.code, '')) THEN
    RAISE EXCEPTION 'Edzői ajánlás csak a saját edződ érvényes ajánlói kódjával jár.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT stacking_enabled INTO stacking FROM discount_settings WHERE id = 1;
  IF NOT coalesce(stacking, false) AND EXISTS (SELECT 1 FROM order_discounts WHERE order_id = NEW.order_id) THEN
    RAISE EXCEPTION 'A kedvezmények nem vonhatók össze.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER order_discounts_place BEFORE INSERT ON order_discounts FOR EACH ROW EXECUTE FUNCTION trg_order_discounts_place();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION trg_redemptions_place() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
  r discount_rules;
BEGIN
  IF app_role() <> 'ugyfel' THEN
    RETURN NEW;
  END IF;
  o := app_placing_order(NEW.order_id);
  IF NEW.customer_id IS DISTINCT FROM o.customer_id THEN
    RAISE EXCEPTION 'A kupont csak a saját rendelésedhez használhatod.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- A szabály sorának zárolása: egyszerre leadott rendelések sem léphetik túl a korlátot.
  SELECT * INTO r FROM discount_rules WHERE id = NEW.rule_id FOR UPDATE;
  IF NOT FOUND OR NOT app_rule_valid_today(r) THEN
    RAISE EXCEPTION 'Ez a kupon most nem érvényes.' USING ERRCODE = 'check_violation';
  END IF;
  IF r.max_uses IS NOT NULL AND (
       SELECT count(*) FROM discount_redemptions d JOIN orders oo ON oo.id = d.order_id
       WHERE d.rule_id = r.id AND oo.status::text <> 'lemondva') >= r.max_uses THEN
    RAISE EXCEPTION 'Ezt a kupont már a megengedett számban felhasználták.' USING ERRCODE = 'check_violation';
  END IF;
  IF r.max_uses_per_customer IS NOT NULL AND (
       SELECT count(*) FROM discount_redemptions d JOIN orders oo ON oo.id = d.order_id
       WHERE d.rule_id = r.id AND d.customer_id = NEW.customer_id AND oo.status::text <> 'lemondva') >= r.max_uses_per_customer THEN
    RAISE EXCEPTION 'Ezt a kupont már annyiszor használtad, ahányszor lehet.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER redemptions_place BEFORE INSERT ON discount_redemptions FOR EACH ROW EXECUTE FUNCTION trg_redemptions_place();
--> statement-breakpoint

-- ===================================================================== összesítés a tranzakció végén

CREATE OR REPLACE FUNCTION trg_orders_totals() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o orders;
  s record;
  disc integer;
BEGIN
  IF app_role() <> 'ugyfel' THEN
    RETURN NULL;
  END IF;
  SELECT * INTO o FROM orders WHERE id = NEW.id;
  SELECT count(*) AS n, coalesce(sum(unit_price * quantity), 0) AS subtotal, min(date) AS first, max(date) AS last
  INTO s FROM order_items WHERE order_id = o.id;
  SELECT coalesce(sum(amount), 0) INTO disc FROM order_discounts WHERE order_id = o.id;
  IF s.n = 0 THEN
    RAISE EXCEPTION 'Üres rendelés nem adható le.' USING ERRCODE = 'check_violation';
  END IF;
  IF s.n <> o.meal_count OR s.subtotal <> o.meals_subtotal OR s.first <> o.first_date OR s.last <> o.last_date
     OR disc <> o.discount_total OR o.total <> o.meals_subtotal + o.packaging_total + o.delivery_total - o.discount_total THEN
    RAISE EXCEPTION 'A rendelés összesítése nem egyezik a tételekkel.' USING ERRCODE = 'check_violation';
  END IF;
  IF o.coupon_rule_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM discount_redemptions WHERE order_id = o.id AND rule_id = o.coupon_rule_id) THEN
    RAISE EXCEPTION 'A kupon felhasználása nincs rögzítve.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER orders_totals AFTER INSERT ON orders DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION trg_orders_totals();
--> statement-breakpoint

-- ===================================================================== jogok

GRANT INSERT (number, customer_id, mode, address_snapshot, time_slot_id, time_slot_label, frequency, packaging, first_date,
  last_date, meal_count, meals_subtotal, packaging_total, drop_count, delivery_total, discount_total, total,
  pricing_settings_id, diet_id, trainer_id, coupon_rule_id, risk_acknowledgement_id) ON orders TO agora_app;
--> statement-breakpoint
GRANT INSERT (order_id, date, slot, meal_name, items_snapshot, ingredient_cost, unit_price, quantity, source, recipe_id)
  ON order_items TO agora_app;
--> statement-breakpoint
GRANT INSERT (order_id, rule_id, rule_key, type, label, kind, value, base, amount, code) ON order_discounts TO agora_app;
--> statement-breakpoint
GRANT INSERT (rule_id, customer_id, order_id, code) ON discount_redemptions TO agora_app;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE orders_id_seq, order_items_id_seq, order_discounts_id_seq, discount_redemptions_id_seq TO agora_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE order_number_seq TO agora_staff;
--> statement-breakpoint
CREATE POLICY orders_own_insert ON orders FOR INSERT TO agora_app
  WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
CREATE POLICY order_items_own_insert ON order_items FOR INSERT TO agora_app
  WITH CHECK (app_role() = 'ugyfel' AND EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id AND o.customer_id = app_customer_id()));
--> statement-breakpoint
CREATE POLICY order_discounts_own_insert ON order_discounts FOR INSERT TO agora_app
  WITH CHECK (app_role() = 'ugyfel' AND EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id AND o.customer_id = app_customer_id()));
--> statement-breakpoint
CREATE POLICY discount_redemptions_own_insert ON discount_redemptions FOR INSERT TO agora_app
  WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id());
