-- Jogosultságok az adatbázis szintjén (docs/adatbazis-admin-terv.md, 2. és 6. pont).
-- Az alkalmazás minden kérést egy tranzakcióban futtat, és abban átvált egy szűk jogú szerepkörre:
--   agora_app   – ügyfél és edző: csak a szükséges oszlopok, és sorszintű szabályok (RLS) szerint csak a saját,
--                 illetve a hozzárendelt ügyfelek adatai. Az étrendet csak olvashatja.
--   agora_staff – admin és a rendszer (belépés, regisztráció, migráció, kezdőadatok).
-- A kérés kontextusa: app.role, app.user_id, app.customer_id, app.trainer_id (SET LOCAL, set_config(…, true)).
-- Ha nincs beállítva, semmi sem látszik (zárt alapállapot).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agora_app') THEN
    CREATE ROLE agora_app NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'agora_staff') THEN
    CREATE ROLE agora_staff NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
GRANT agora_app TO CURRENT_USER;
--> statement-breakpoint
GRANT agora_staff TO CURRENT_USER;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO agora_app, agora_staff;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO agora_staff;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO agora_staff;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO agora_staff;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO agora_staff;
--> statement-breakpoint
GRANT SELECT (id, email, role, last_name, first_name, active, created_at, last_login_at) ON users TO agora_app;
--> statement-breakpoint
GRANT UPDATE (last_name, first_name) ON users TO agora_app;
--> statement-breakpoint
GRANT SELECT ON trainers TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, code, trainer_id, active, valid_from, valid_to) ON trainer_codes TO agora_app;
--> statement-breakpoint
GRANT SELECT ON customers TO agora_app;
--> statement-breakpoint
GRANT UPDATE (phone) ON customers TO agora_app;
--> statement-breakpoint
GRANT SELECT ON customer_trainer_history TO agora_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON delivery_profiles TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, slug, name, unit, kcal, protein, carbs, fat, piece_weight, active) ON ingredients TO agora_app;
--> statement-breakpoint
GRANT SELECT ON diets, diet_meals, diet_meal_items TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, mode, sample_prices, packaging_per_meal, delivery_fee_per_drop, min_order_value, vat_rate, active) ON pricing_settings TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, key, type, label, kind, value, active, valid_from, valid_to, conditions, combinable_with, priority) ON discount_rules TO agora_app;
--> statement-breakpoint
GRANT SELECT ON discount_settings TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, number, customer_id, created_at, status, payment_status, mode, address_snapshot, time_slot_id, time_slot_label, frequency, packaging, first_date, last_date, meal_count, meals_subtotal, packaging_total, drop_count, delivery_total, discount_total, total, diet_id, trainer_id) ON orders TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, order_id, date, slot, meal_name, items_snapshot, unit_price, quantity) ON order_items TO agora_app;
--> statement-breakpoint
GRANT SELECT (id, order_id, rule_key, type, label, kind, value, base, amount) ON order_discounts TO agora_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.role', true), '')
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_user_id() RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::integer
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_customer_id() RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.customer_id', true), '')::integer
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_trainer_id() RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.trainer_id', true), '')::integer
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_can_see_customer(cid integer) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT (app_role() = 'ugyfel' AND cid = app_customer_id())
      OR (app_role() = 'edzo' AND EXISTS (
            SELECT 1 FROM customers c WHERE c.id = cid AND c.trainer_id = app_trainer_id()))
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_role(), app_user_id(), app_customer_id(), app_trainer_id(), app_can_see_customer(integer) TO agora_app, agora_staff;
--> statement-breakpoint
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE users FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY users_staff ON users TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY sessions_staff ON sessions TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY customers_staff ON customers TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE customer_trainer_history ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE customer_trainer_history FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY customer_trainer_history_staff ON customer_trainer_history TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE delivery_profiles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE delivery_profiles FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY delivery_profiles_staff ON delivery_profiles TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE trainer_codes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE trainer_codes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY trainer_codes_staff ON trainer_codes TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE diets ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE diets FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY diets_staff ON diets TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE diet_meals ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE diet_meals FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY diet_meals_staff ON diet_meals TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE diet_meal_items ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE diet_meal_items FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY diet_meal_items_staff ON diet_meal_items TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY orders_staff ON orders TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE order_items FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY order_items_staff ON order_items TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE order_discounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE order_discounts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY order_discounts_staff ON order_discounts TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE discount_redemptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE discount_redemptions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY discount_redemptions_staff ON discount_redemptions TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
ALTER TABLE ingredient_price_history ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ingredient_price_history FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ingredient_price_history_staff ON ingredient_price_history TO agora_staff USING (app_role() IN ('admin', 'system')) WITH CHECK (app_role() IN ('admin', 'system'));
--> statement-breakpoint
CREATE POLICY users_self_or_trainer ON users AS PERMISSIVE FOR SELECT TO agora_app USING (id = app_user_id() OR (app_role() = 'edzo' AND EXISTS (
    SELECT 1 FROM customers c WHERE c.user_id = users.id AND c.trainer_id = app_trainer_id())));
--> statement-breakpoint
CREATE POLICY users_self_update ON users AS PERMISSIVE FOR UPDATE TO agora_app USING (id = app_user_id()) WITH CHECK (id = app_user_id());
--> statement-breakpoint
CREATE POLICY customers_visible ON customers AS PERMISSIVE FOR SELECT TO agora_app USING ((app_role() = 'ugyfel' AND id = app_customer_id()) OR (app_role() = 'edzo' AND trainer_id = app_trainer_id()));
--> statement-breakpoint
CREATE POLICY customers_self_update ON customers AS PERMISSIVE FOR UPDATE TO agora_app USING (app_role() = 'ugyfel' AND id = app_customer_id()) WITH CHECK (app_role() = 'ugyfel' AND id = app_customer_id());
--> statement-breakpoint
CREATE POLICY cth_visible ON customer_trainer_history AS PERMISSIVE FOR SELECT TO agora_app USING (app_can_see_customer(customer_id));
--> statement-breakpoint
CREATE POLICY dp_own ON delivery_profiles AS PERMISSIVE FOR ALL TO agora_app USING (app_role() = 'ugyfel' AND customer_id = app_customer_id()) WITH CHECK (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
CREATE POLICY tc_own ON trainer_codes AS PERMISSIVE FOR SELECT TO agora_app USING (app_role() = 'edzo' AND trainer_id = app_trainer_id());
--> statement-breakpoint
CREATE POLICY diets_visible ON diets AS PERMISSIVE FOR SELECT TO agora_app USING (app_can_see_customer(customer_id));
--> statement-breakpoint
CREATE POLICY diet_meals_visible ON diet_meals AS PERMISSIVE FOR SELECT TO agora_app USING (EXISTS (SELECT 1 FROM diets d WHERE d.id = diet_id));
--> statement-breakpoint
CREATE POLICY diet_meal_items_visible ON diet_meal_items AS PERMISSIVE FOR SELECT TO agora_app USING (EXISTS (SELECT 1 FROM diet_meals m WHERE m.id = meal_id));
--> statement-breakpoint
CREATE POLICY orders_visible ON orders AS PERMISSIVE FOR SELECT TO agora_app USING (app_can_see_customer(customer_id));
--> statement-breakpoint
CREATE POLICY order_items_visible ON order_items AS PERMISSIVE FOR SELECT TO agora_app USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id));
--> statement-breakpoint
CREATE POLICY order_discounts_visible ON order_discounts AS PERMISSIVE FOR SELECT TO agora_app USING (EXISTS (SELECT 1 FROM orders o WHERE o.id = order_id));
