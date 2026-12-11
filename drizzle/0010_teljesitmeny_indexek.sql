-- Performance: indexes for the lookups the screens and the database rules make by a foreign key that had no
-- index of its own. Only adds indexes (IF NOT EXISTS): no table, column or row changes.

-- The trainer's guests (screens and the row-level security policies), the trainer's orders.
CREATE INDEX IF NOT EXISTS customers_trainer_id_idx ON customers (trainer_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS orders_trainer_id_idx ON orders (trainer_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS trainer_codes_trainer_id_idx ON trainer_codes (trainer_id);--> statement-breakpoint
-- Order lists filtered by status; the discounts shown with an order.
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_discounts_order_id_idx ON order_discounts (order_id);--> statement-breakpoint
-- The diet editor: the components of a meal; the items of a recipe.
CREATE INDEX IF NOT EXISTS diet_meal_items_meal_id_idx ON diet_meal_items (meal_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS recipe_items_recipe_id_idx ON recipe_items (recipe_id);--> statement-breakpoint
-- When an ingredient's or a recipe's allergens change, the rules look up where it is used
-- (recipes, diets, the menu, open orders, guests who avoid it).
CREATE INDEX IF NOT EXISTS recipe_items_ingredient_id_idx ON recipe_items (ingredient_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS diet_meal_items_ingredient_id_idx ON diet_meal_items (ingredient_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS catalog_recipes_recipe_id_idx ON catalog_recipes (recipe_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_items_recipe_id_idx ON order_items (recipe_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS customer_dislikes_ingredient_id_idx ON customer_dislikes (ingredient_id);--> statement-breakpoint
-- A guest's trainer history, an ingredient's price history, a catalogue's trainers.
CREATE INDEX IF NOT EXISTS customer_trainer_history_customer_id_idx ON customer_trainer_history (customer_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ingredient_price_history_ingredient_id_idx ON ingredient_price_history (ingredient_id);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS trainer_catalogs_catalog_id_idx ON trainer_catalogs (catalog_id);
