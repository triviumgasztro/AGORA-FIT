-- 0016 – közzétételkor az étrend minden étkezése újra átmegy az allergiaellenőrzésen (audit, 2026-12-16).
-- Hiba, amelyet javít: az étkezés allergiaellenőrzése (app_check_diet_meal) csak akkor futott, amikor az étkezést
-- felvették vagy módosították. Ha egy piszkozatban lévő étel azóta tiltottá vált (a vendég új allergiát vagy
-- kerülendő alapanyagot rögzített, egy alapanyag allergénadata vagy egy súlyos allergiás kockázatértékelés
-- megváltozott), az edző közzétehette, a vendég pedig aktiválhatta (MI-terv) az étrendet. Most a jóváhagyott
-- állapotba lépéskor minden étkezést ugyanaz a szabály (app_meal_conflict) ellenőriz, bármelyik felületről
-- (edző, MI-tervező, admin, nyers SQL) történik.
-- Nem destruktív: csak egy függvény és egy trigger; meglévő adat nem változik. A szabály nem lazul: szigorítás.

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
    END LOOP;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION trg_diets_publish_check() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER diets_publish_check BEFORE UPDATE OF status ON diets FOR EACH ROW EXECUTE FUNCTION trg_diets_publish_check();
