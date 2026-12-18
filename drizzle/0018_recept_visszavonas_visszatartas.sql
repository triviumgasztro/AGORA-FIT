-- 0018 – visszavont vagy módosított recept; visszatartott rendelési tételek (2026-12-18).
--
-- 1. Visszavont vagy módosított recept. Eddig egy jóváhagyott étrend étkezése akkor is rendelhető maradt, ha a
--    receptjét az admin azóta visszavonta (piszkozat, archivált, inaktív), vagy az összetevőit megváltoztatta (új
--    összetevő, szűkebb mennyiségi tartomány). Most egy közös szabály (app_diet_meal_problem) mondja meg, hogy az
--    étkezés megfelel-e még a receptjének; ha nem:
--      - a vendég nem rendelheti (az adatbázis is elutasítja);
--      - az étrend nem tehető közzé, amíg az étkezést nem cserélik vagy frissítik;
--      - a már leadott, mai és jövőbeli tételek a recept visszavonásakor „recept_visszavonva” állapotba kerülnek:
--        a konyha nem gyártja őket, az admin dönt róluk.
--    Módosított receptnél a már leadott tétel a rendeléskor rögzített összetétellel készül (az allergénellenőrzés
--    a rögzített és a jelenlegi összetevők unióján fut – 0015); új rendelés csak a frissített étrendből adható le.
-- 2. Visszatartott tételek nyilvántartása (order_item_holds): mikor, miért, ki által; a feloldás vagy lemondás
--    indoklással, időponttal, az intézkedő admin azonosítójával. Az admin csak olvassa; csak az adatbázis írja.
-- 3. A visszatartás nem kerülhető meg: feloldani csak indoklással, csak mai vagy jövőbeli tételt lehet, és csak
--    akkor, ha az allergénellenőrzés és a recept állapota is rendben van; lemondott tétel nem éleszthető fel; a
--    leadott tétel tartalma (étel, összetevők, ár, nap) nem írható át (csak rendszerkörnyezetben).
-- Nem destruktív: új enumérték, új tábla, függvények és triggerek. Meglévő adat nem változik; a már visszatartott
-- tételekhez egy nyilvántartási sor kerül.

ALTER TYPE order_item_status ADD VALUE IF NOT EXISTS 'recept_visszavonva';
--> statement-breakpoint

-- Megfelel-e még az étrend étkezése a receptjének? NULL = igen; különben a rövid ok.
CREATE OR REPLACE FUNCTION app_diet_meal_problem(mid integer) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m record;
BEGIN
  SELECT dm.id, dm.recipe_id, dm.portion_factor, d.source INTO m
  FROM diet_meals dm JOIN diets d ON d.id = dm.diet_id WHERE dm.id = mid;
  IF NOT FOUND OR m.recipe_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM recipes r WHERE r.id = m.recipe_id AND r.status = 'jovahagyva' AND r.active) THEN
    RETURN 'a receptjét visszavonták';
  END IF;
  -- A feltöltött étrend nem a recept tételeiből épül (0003): ott csak a visszavonás számít.
  IF m.source = 'feltoltes' THEN
    RETURN NULL;
  END IF;
  IF EXISTS (
       SELECT 1 FROM diet_meal_items x LEFT JOIN recipe_items ri ON ri.id = x.recipe_item_id
       WHERE x.meal_id = mid AND (
         ri.id IS NULL OR ri.recipe_id <> m.recipe_id OR ri.ingredient_id <> x.ingredient_id
         OR x.amount < coalesce(ri.min_amount, ri.amount) * m.portion_factor
         OR x.amount > coalesce(ri.max_amount, ri.amount) * m.portion_factor))
     OR EXISTS (
       SELECT 1 FROM recipe_items ri WHERE ri.recipe_id = m.recipe_id
         AND NOT EXISTS (SELECT 1 FROM diet_meal_items x WHERE x.meal_id = mid AND x.recipe_item_id = ri.id)) THEN
    RETURN 'a receptje az étrend összeállítása óta megváltozott';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_diet_meal_problem(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_diet_meal_problem(integer) TO agora_app, agora_staff;
--> statement-breakpoint

-- A vendég rendelése: a 0005-ös ellenőrzések, és a terv étkezésénél a recept állapota is.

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

-- Közzététel: az allergiaellenőrzés (0016) mellett a recept állapota és összetétele is.
CREATE OR REPLACE FUNCTION trg_diets_publish_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m record;
  bad text;
BEGIN
  IF NEW.status = 'jovahagyva' AND OLD.status IS DISTINCT FROM 'jovahagyva' THEN
    FOR m IN SELECT id, name, recipe_id FROM diet_meals WHERE diet_id = NEW.id ORDER BY id LOOP
      bad := app_meal_conflict(NEW.customer_id, ARRAY(SELECT ingredient_id FROM diet_meal_items WHERE meal_id = m.id), false, m.recipe_id);
      IF bad IS NOT NULL THEN
        RAISE EXCEPTION 'Az étrend nem tehető közzé: a(z) „%” étkezés a vendég számára nem adható (%). Cseréld le vagy töröld.', m.name, bad
          USING ERRCODE = 'check_violation';
      END IF;
      bad := app_diet_meal_problem(m.id);
      IF bad IS NOT NULL THEN
        RAISE EXCEPTION 'Az étrend nem tehető közzé: a(z) „%” étkezés receptje nem használható (%). Cseréld le, vagy válaszd ki újra a receptet.', m.name, bad
          USING ERRCODE = 'check_violation';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint

-- ===================================================================== visszatartott tételek nyilvántartása

CREATE TABLE IF NOT EXISTS order_item_holds (
  id serial PRIMARY KEY,
  order_item_id integer NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('allergia', 'recept')),
  reason text NOT NULL,
  held_at timestamptz NOT NULL DEFAULT now(),
  held_by integer REFERENCES users(id) ON DELETE SET NULL,
  held_role text NOT NULL DEFAULT '',
  resolution text CHECK (resolution IN ('feloldva', 'lemondva')),
  resolution_note text,
  resolved_at timestamptz,
  resolved_by integer REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT order_item_holds_resolved CHECK ((resolution IS NULL) = (resolved_at IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS order_item_holds_open_uq ON order_item_holds (order_item_id) WHERE resolution IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_item_holds_held_at_idx ON order_item_holds (held_at DESC);
--> statement-breakpoint
-- Csak az adatbázis írja (a tételek állapotváltozásából); az admin csak olvassa.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON order_item_holds FROM agora_staff;
--> statement-breakpoint
ALTER TABLE order_item_holds ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE order_item_holds FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY order_item_holds_admin ON order_item_holds FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint

CREATE OR REPLACE FUNCTION trg_order_items_holds() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  note text := nullif(btrim(current_setting('app.status_note', true)), '');
BEGIN
  IF OLD.status::text = 'aktiv' AND NEW.status::text IN ('allergia_utkozes', 'recept_visszavonva') THEN
    INSERT INTO order_item_holds (order_item_id, kind, reason, held_by, held_role)
    VALUES (NEW.id,
            CASE WHEN NEW.status::text = 'allergia_utkozes' THEN 'allergia' ELSE 'recept' END,
            coalesce(CASE WHEN NEW.status::text = 'allergia_utkozes' THEN app_order_item_conflict(NEW) ELSE 'a receptet visszavonták' END,
                     note, 'kézi visszatartás'),
            app_user_id(), coalesce(nullif(app_role(), ''), 'system'));
  ELSIF OLD.status::text IN ('allergia_utkozes', 'recept_visszavonva') AND NEW.status::text IN ('aktiv', 'lemondva') THEN
    UPDATE order_item_holds
    SET resolution = CASE WHEN NEW.status::text = 'aktiv' THEN 'feloldva' ELSE 'lemondva' END,
        resolution_note = note, resolved_at = now(), resolved_by = app_user_id()
    WHERE order_item_id = NEW.id AND resolution IS NULL;
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_order_items_holds() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER order_items_holds AFTER UPDATE OF status ON order_items FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION trg_order_items_holds();
--> statement-breakpoint

-- A már visszatartott tételek (0003, 0015) is bekerülnek; az időpont a 0015-ös naplóbejegyzésből, ha van.
INSERT INTO order_item_holds (order_item_id, kind, reason, held_at, held_role)
SELECT oi.id, 'allergia',
       coalesce(app_order_item_conflict(oi), 'allergiaütközés'),
       coalesce((SELECT max(a.created_at) FROM audit_log a
                 WHERE a.action = 'allergia_ujraellenorzes' AND a.details -> 'order_items' @> to_jsonb(oi.id)), now()),
       'system'
FROM order_items oi
WHERE oi.status::text = 'allergia_utkozes'
  AND NOT EXISTS (SELECT 1 FROM order_item_holds h WHERE h.order_item_id = oi.id AND h.resolution IS NULL);
--> statement-breakpoint

-- ===================================================================== a tétel őre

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

-- ===================================================================== a recept visszavonása

-- A recept visszavonásakor (nem jóváhagyott vagy inaktív lesz) a még nem teljesített rendelések mai és későbbi
-- aktív tételei visszatartásra kerülnek: a konyha nem gyártja őket, az admin dönt (feloldás csak újra jóváhagyott
-- recepttel). Naplózva.
CREATE OR REPLACE FUNCTION trg_recipes_withdrawn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  held integer[];
BEGIN
  IF (OLD.status = 'jovahagyva' AND NEW.status <> 'jovahagyva') OR (OLD.active AND NOT NEW.active) THEN
    WITH f AS (
      UPDATE order_items oi SET status = 'recept_visszavonva'
      FROM orders o
      WHERE oi.recipe_id = NEW.id AND o.id = oi.order_id AND o.status::text NOT IN ('teljesitve', 'lemondva')
        AND oi.status::text = 'aktiv' AND oi.date >= app_today()
      RETURNING oi.id
    )
    SELECT array_agg(id ORDER BY id) INTO held FROM f;
    IF held IS NOT NULL THEN
      INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
      VALUES (app_user_id(), coalesce(nullif(app_role(), ''), 'system'), 'recept_visszavonas', 'recipes', NEW.id,
              jsonb_build_object('name', NEW.name, 'order_items', to_jsonb(held)));
    END IF;
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_recipes_withdrawn() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER recipes_withdrawn AFTER UPDATE OF status, active ON recipes FOR EACH ROW EXECUTE FUNCTION trg_recipes_withdrawn();
