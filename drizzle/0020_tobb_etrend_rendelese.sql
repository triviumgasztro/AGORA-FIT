-- 0020 – több egymást követő jóváhagyott étrend egy rendelésben (2026-12-18).
-- Eddig egy rendelés egy étrendhez tartozott (orders.diet_id), és a rendelési felület csak az ablakba eső ELSŐ
-- jóváhagyott étrendet töltötte be: a következő hét(ek) étrendjéből nem lehetett rendelni, amíg az előző tartott.
-- Most a terv-tétel a saját étrendjére hivatkozik (order_items.diet_id); a rendelési trigger ezt ellenőrzi
-- (a vendégé, jóváhagyott, a nap az érvényességén belül, az étkezés egyezik), és ha nincs megadva, a rendelés
-- étrendjét használja, mint eddig. A határidő (2 nap), az ablak (4 hét) és a minimum (DAL) nem változik.
-- Nem destruktív: új, üres oszlop; a meglévő tételek nem változnak (náluk a rendelés étrendje érvényes).

ALTER TABLE order_items ADD COLUMN IF NOT EXISTS diet_id integer REFERENCES diets(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_items_diet_id_idx ON order_items (diet_id);
--> statement-breakpoint
GRANT SELECT (diet_id) ON order_items TO agora_app;
--> statement-breakpoint
GRANT INSERT (diet_id) ON order_items TO agora_app;
--> statement-breakpoint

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
  problem text;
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
  -- 0020: a tétel saját étrendje (több egymást követő étrend egy rendelésben); csak terv-tételnél.
  IF NEW.diet_id IS NOT NULL AND NEW.source <> 'terv' THEN
    RAISE EXCEPTION 'Étlapról rendelt tételhez nem tartozik étrend.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.source = 'terv' THEN
    SELECT dm.id, dm.name, dm.recipe_id INTO meal
    FROM diets d JOIN diet_meals dm ON dm.diet_id = d.id
    WHERE d.id = coalesce(NEW.diet_id, o.diet_id) AND d.customer_id = o.customer_id AND d.status = 'jovahagyva'
      AND NEW.date BETWEEN d.valid_from AND d.valid_to AND dm.day = app_day_key(NEW.date) AND dm.slot = NEW.slot;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ez az étkezés (% %) nem szerepel a jóváhagyott étrendedben.', NEW.date, NEW.slot USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.recipe_id IS DISTINCT FROM meal.recipe_id OR NEW.meal_name <> meal.name THEN
      RAISE EXCEPTION 'A tétel nem egyezik az étrended ételével.' USING ERRCODE = 'check_violation';
    END IF;
    -- 0018: a recept azóta visszavont vagy megváltozott étkezése nem rendelhető, amíg az étrendet nem frissítik.
    problem := app_diet_meal_problem(meal.id);
    IF problem IS NOT NULL THEN
      RAISE EXCEPTION 'Ez az étkezés (% %) most nem rendelhető: %. Válassz helyette az étlapról, vagy kérd az étrend frissítését.', NEW.date, NEW.slot, problem
        USING ERRCODE = 'check_violation';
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
REVOKE ALL ON FUNCTION trg_order_items_place() FROM PUBLIC;
