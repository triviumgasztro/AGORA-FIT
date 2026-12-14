-- 0014 – alapanyag-szintű keresztszennyeződés („nyomokban tartalmazhat” az alapanyag saját dokumentációjából).
-- Ok: eddig csak recepthez lehetett „nyomokban” kockázatot rögzíteni, így a recept nélküli (feltöltött vagy
-- összeállított) étrend-étkezéseknél a konyha és a vendég semmilyen jelzést nem kapott. Az alapanyaghoz rögzített
-- kockázatot minden étel örökli, amely az alapanyagot tartalmazza – recepttel vagy anélkül.
-- Nem destruktív: új tábla, új jogok, új trigger; a konyhai alapanyag-függvény egy új oszloppal bővül. Meglévő adat
-- nem változik. A szabályok nem lazulnak: a változás a súlyos allergiás kockázatértékeléseket ugyanúgy visszavonja,
-- mint a receptszintű bejegyzés változása.

CREATE TABLE "ingredient_cross_contact" (
	"id" serial PRIMARY KEY NOT NULL,
	"ingredient_id" integer NOT NULL,
	"allergen" "allergen" NOT NULL,
	"risk" "cross_contact_risk" NOT NULL,
	"source" "cross_contact_source" DEFAULT 'alapanyag_dokumentacio' NOT NULL,
	"reason" text NOT NULL,
	"recorded_by" integer,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ingredient_cross_contact" ADD CONSTRAINT "ingredient_cross_contact_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_cross_contact" ADD CONSTRAINT "ingredient_cross_contact_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ingredient_cross_contact_uq" ON "ingredient_cross_contact" USING btree ("ingredient_id","allergen");--> statement-breakpoint

-- Jogok: az admin (agora_staff) írja; a vendég és az edző (agora_app) olvassa – mint az alapanyag allergénadatát –,
-- a konyha csak a kitchen_ingredients függvényen át látja. Ki rögzítette és miért: csak az admin.
GRANT SELECT, INSERT, UPDATE, DELETE ON ingredient_cross_contact TO agora_staff;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE ingredient_cross_contact_id_seq TO agora_staff;
--> statement-breakpoint
GRANT SELECT (id, ingredient_id, allergen, risk, source) ON ingredient_cross_contact TO agora_app;
--> statement-breakpoint
ALTER TABLE ingredient_cross_contact ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ingredient_cross_contact FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ingredient_cross_contact_staff ON ingredient_cross_contact TO agora_staff
  USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
-- Ugyanúgy mindenki láthatja, mint az alapanyag allergénadatát (az ingredients táblán sincs sorszintű szűrés):
-- egy figyelmeztetés soha ne maradjon el azért, mert a hívó szerepköre nem illeszkedik.
CREATE POLICY ingredient_cross_contact_visible ON ingredient_cross_contact FOR SELECT TO agora_app
  USING (true);
--> statement-breakpoint

-- Változáskor: minden recept súlyos allergiás értékelése, amely az alapanyagot tartalmazza, az adott allergénre
-- visszavonódik (újra kell értékelni), és a változás naplózódik – ugyanúgy, mint a receptszintű bejegyzésnél.
CREATE OR REPLACE FUNCTION trg_ingredient_cross_contact_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r ingredient_cross_contact := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  UPDATE severe_allergy_assessments SET revoked_at = now(), revoke_reason = 'Egy összetevő keresztszennyeződési adata megváltozott'
  WHERE allergen = r.allergen AND revoked_at IS NULL
    AND recipe_id IN (SELECT recipe_id FROM recipe_items WHERE ingredient_id = r.ingredient_id);
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), app_role(), lower(TG_OP), 'ingredient_cross_contact', r.ingredient_id,
          jsonb_build_object('old', CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
                             'new', CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END));
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER ingredient_cross_contact_changed AFTER INSERT OR UPDATE OR DELETE ON ingredient_cross_contact
  FOR EACH ROW EXECUTE FUNCTION trg_ingredient_cross_contact_changed();
--> statement-breakpoint

-- A konyha alapanyag-függvénye a „nyomokban” kockázatokat is visszaadja (a visszatérési típus változik, ezért
-- eldobjuk és újra létrehozzuk, ugyanazokkal a jogokkal).
DROP FUNCTION IF EXISTS kitchen_ingredients(integer[]);
--> statement-breakpoint
CREATE FUNCTION kitchen_ingredients(ids integer[])
RETURNS TABLE (
  id integer, name text, unit text, allergens text[], amount_basis text, yield_factor numeric, piece_weight numeric, category text,
  traces text[]
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_kitchen_check();
  RETURN QUERY
  SELECT i.id, i.name, i.unit::text, i.allergens::text[], i.amount_basis::text, i.yield_factor, i.piece_weight, i.category,
    ARRAY(SELECT x.allergen::text FROM ingredient_cross_contact x WHERE x.ingredient_id = i.id AND x.risk = 'nyomokban' ORDER BY 1)
  FROM ingredients i WHERE i.id = ANY(ids);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION kitchen_ingredients(integer[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION kitchen_ingredients(integer[]) TO agora_kitchen, agora_staff;
