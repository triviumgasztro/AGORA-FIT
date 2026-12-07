CREATE TYPE "public"."day_key" AS ENUM('hetfo', 'kedd', 'szerda', 'csutortok', 'pentek', 'szombat', 'vasarnap');--> statement-breakpoint
CREATE TYPE "public"."diet_status" AS ENUM('feldolgozasra_var', 'ellenorzes_alatt', 'jovahagyva', 'lejart');--> statement-breakpoint
CREATE TYPE "public"."discount_kind" AS ENUM('szazalek', 'fix');--> statement-breakpoint
CREATE TYPE "public"."discount_type" AS ENUM('elore_fizetett_heti', 'napi', 'edzoi_ajanlas', 'kupon');--> statement-breakpoint
CREATE TYPE "public"."delivery_frequency" AS ENUM('naponta', 'ketnaponta', 'hetente_ketszer');--> statement-breakpoint
CREATE TYPE "public"."fulfilment_mode" AS ENUM('kiszallitas', 'szemelyes_atvetel');--> statement-breakpoint
CREATE TYPE "public"."meal_slot" AS ENUM('reggeli', 'tizorai', 'ebed', 'uzsonna', 'vacsora');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('leadva', 'visszaigazolva', 'teljesitve', 'lemondva');--> statement-breakpoint
CREATE TYPE "public"."packaging" AS ENUM('komposztalhato', 'visszavalthato');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('fizetesre_var', 'fizetve', 'visszateritve');--> statement-breakpoint
CREATE TYPE "public"."pricing_mode" AS ENUM('mintaar', 'alapanyag');--> statement-breakpoint
CREATE TYPE "public"."profit_mode" AS ENUM('haszonkulcs', 'arres');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('admin', 'ugyfel', 'edzo');--> statement-breakpoint
CREATE TYPE "public"."trainer_link_source" AS ENUM('kod', 'admin');--> statement-breakpoint
CREATE TYPE "public"."unit" AS ENUM('g', 'ml');--> statement-breakpoint
CREATE TABLE "customer_trainer_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"from_trainer_id" integer,
	"to_trainer_id" integer,
	"source" "trainer_link_source" NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"changed_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"accepted_terms_at" timestamp with time zone,
	"accepted_privacy_at" timestamp with time zone,
	"health_data_consent_at" timestamp with time zone,
	"trainer_id" integer,
	"trainer_code_id" integer,
	"trainer_linked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "delivery_profiles" (
	"customer_id" integer PRIMARY KEY NOT NULL,
	"mode" "fulfilment_mode" DEFAULT 'kiszallitas' NOT NULL,
	"postal_code" text DEFAULT '' NOT NULL,
	"city" text DEFAULT 'Budapest' NOT NULL,
	"street" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"time_slot_id" text DEFAULT 'reggel-6-8' NOT NULL,
	"frequency" "delivery_frequency" DEFAULT 'ketnaponta' NOT NULL,
	"packaging" "packaging" DEFAULT 'komposztalhato' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diet_meal_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"meal_id" integer NOT NULL,
	"ingredient_id" integer NOT NULL,
	"amount" numeric(8, 2) NOT NULL,
	"pieces" integer,
	"preparation" text,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "diet_meal_items_amount_pos" CHECK ("diet_meal_items"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "diet_meals" (
	"id" serial PRIMARY KEY NOT NULL,
	"diet_id" integer NOT NULL,
	"day" "day_key" NOT NULL,
	"slot" "meal_slot" NOT NULL,
	"name" text NOT NULL,
	"recipe_id" integer
);
--> statement-breakpoint
CREATE TABLE "diets" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"trainer_id" integer,
	"title" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date NOT NULL,
	"target_kcal" integer DEFAULT 0 NOT NULL,
	"target_protein" integer DEFAULT 0 NOT NULL,
	"target_carbs" integer DEFAULT 0 NOT NULL,
	"target_fat" integer DEFAULT 0 NOT NULL,
	"status" "diet_status" DEFAULT 'ellenorzes_alatt' NOT NULL,
	"approved_by" integer,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "diets_valid_range" CHECK ("diets"."valid_from" <= "diets"."valid_to")
);
--> statement-breakpoint
CREATE TABLE "discount_redemptions" (
	"id" serial PRIMARY KEY NOT NULL,
	"rule_id" integer NOT NULL,
	"customer_id" integer NOT NULL,
	"order_id" integer NOT NULL,
	"code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discount_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"type" "discount_type" NOT NULL,
	"label" text NOT NULL,
	"kind" "discount_kind" NOT NULL,
	"value" numeric(10, 4) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"valid_from" date,
	"valid_to" date,
	"conditions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"code" text,
	"combinable_with" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"priority" integer DEFAULT 50 NOT NULL,
	"max_uses" integer,
	"max_uses_per_customer" integer,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_rules_value_pos" CHECK ("discount_rules"."value" > 0),
	CONSTRAINT "discount_rules_pct_max" CHECK ("discount_rules"."kind" <> 'szazalek' or "discount_rules"."value" <= 1)
);
--> statement-breakpoint
CREATE TABLE "discount_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"stacking_enabled" boolean DEFAULT false NOT NULL,
	"max_total_rate" numeric(5, 4) DEFAULT 0.25 NOT NULL,
	"floor_at_ingredient_cost" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_settings_single" CHECK ("discount_settings"."id" = 1),
	CONSTRAINT "discount_settings_cap" CHECK ("discount_settings"."max_total_rate" <= 0.25)
);
--> statement-breakpoint
CREATE TABLE "ingredient_price_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"ingredient_id" integer NOT NULL,
	"old_price" numeric(10, 2),
	"new_price" numeric(10, 2),
	"changed_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ingredients" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"unit" "unit" DEFAULT 'g' NOT NULL,
	"kcal" numeric(7, 2) NOT NULL,
	"protein" numeric(6, 2) NOT NULL,
	"carbs" numeric(6, 2) NOT NULL,
	"fat" numeric(6, 2) NOT NULL,
	"piece_weight" numeric(7, 2),
	"purchase_price_per_kg" numeric(10, 2),
	"yield_factor" numeric(5, 3) DEFAULT 1 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"price_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredients_yield_pos" CHECK ("ingredients"."yield_factor" > 0),
	CONSTRAINT "ingredients_price_nonneg" CHECK ("ingredients"."purchase_price_per_kg" is null or "ingredients"."purchase_price_per_kg" >= 0)
);
--> statement-breakpoint
CREATE TABLE "order_discounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"rule_id" integer,
	"rule_key" text NOT NULL,
	"type" "discount_type" NOT NULL,
	"label" text NOT NULL,
	"kind" "discount_kind" NOT NULL,
	"value" numeric(10, 4) NOT NULL,
	"base" integer NOT NULL,
	"amount" integer NOT NULL,
	"code" text
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"date" date NOT NULL,
	"slot" "meal_slot" NOT NULL,
	"meal_name" text NOT NULL,
	"items_snapshot" jsonb NOT NULL,
	"ingredient_cost" integer,
	"unit_price" integer NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"number" text NOT NULL,
	"customer_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" "order_status" DEFAULT 'leadva' NOT NULL,
	"payment_status" "payment_status" DEFAULT 'fizetesre_var' NOT NULL,
	"mode" "fulfilment_mode" NOT NULL,
	"address_snapshot" jsonb,
	"time_slot_id" text NOT NULL,
	"time_slot_label" text NOT NULL,
	"frequency" "delivery_frequency" NOT NULL,
	"packaging" "packaging" NOT NULL,
	"first_date" date NOT NULL,
	"last_date" date NOT NULL,
	"meal_count" integer NOT NULL,
	"meals_subtotal" integer NOT NULL,
	"packaging_total" integer NOT NULL,
	"drop_count" integer NOT NULL,
	"delivery_total" integer NOT NULL,
	"discount_total" integer NOT NULL,
	"total" integer NOT NULL,
	"pricing_settings_id" integer NOT NULL,
	"diet_id" integer,
	"trainer_id" integer,
	"admin_note" text DEFAULT '' NOT NULL,
	CONSTRAINT "orders_total_nonneg" CHECK ("orders"."total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pricing_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"mode" "pricing_mode" DEFAULT 'mintaar' NOT NULL,
	"sample_prices" jsonb NOT NULL,
	"labour_per_slot" jsonb NOT NULL,
	"min_price_per_slot" jsonb NOT NULL,
	"overhead_per_portion" integer DEFAULT 0 NOT NULL,
	"overhead_rate" numeric(5, 4) DEFAULT 0 NOT NULL,
	"profit_mode" "profit_mode" DEFAULT 'haszonkulcs' NOT NULL,
	"profit_rate" numeric(6, 4) DEFAULT 0 NOT NULL,
	"vat_rate" numeric(5, 4),
	"round_to" integer DEFAULT 10 NOT NULL,
	"packaging_per_meal" jsonb NOT NULL,
	"delivery_fee_per_drop" integer NOT NULL,
	"min_order_value" integer NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pricing_settings_vat_range" CHECK ("pricing_settings"."vat_rate" is null or ("pricing_settings"."vat_rate" >= 0 and "pricing_settings"."vat_rate" < 1)),
	CONSTRAINT "pricing_settings_profit_nonneg" CHECK ("pricing_settings"."profit_rate" >= 0),
	CONSTRAINT "pricing_settings_margin_lt1" CHECK ("pricing_settings"."profit_mode" <> 'arres' or "pricing_settings"."profit_rate" < 1)
);
--> statement-breakpoint
CREATE TABLE "recipe_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipe_id" integer NOT NULL,
	"ingredient_id" integer NOT NULL,
	"amount" numeric(8, 2) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "recipe_items_amount_pos" CHECK ("recipe_items"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "recipes" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slot" "meal_slot" NOT NULL,
	"preparation" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trainer_codes" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"trainer_id" integer NOT NULL,
	"rate" numeric(5, 4),
	"active" boolean DEFAULT true NOT NULL,
	"valid_from" date,
	"valid_to" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trainer_codes_upper" CHECK ("trainer_codes"."code" = upper("trainer_codes"."code"))
);
--> statement-breakpoint
CREATE TABLE "trainers" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"display_name" text NOT NULL,
	"title" text DEFAULT 'Személyi edző' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trainers_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "role" DEFAULT 'ugyfel' NOT NULL,
	"last_name" text NOT NULL,
	"first_name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone,
	"failed_logins" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	CONSTRAINT "users_email_lower" CHECK ("users"."email" = lower("users"."email"))
);
--> statement-breakpoint
ALTER TABLE "customer_trainer_history" ADD CONSTRAINT "customer_trainer_history_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_trainer_history" ADD CONSTRAINT "customer_trainer_history_from_trainer_id_trainers_id_fk" FOREIGN KEY ("from_trainer_id") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_trainer_history" ADD CONSTRAINT "customer_trainer_history_to_trainer_id_trainers_id_fk" FOREIGN KEY ("to_trainer_id") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_trainer_history" ADD CONSTRAINT "customer_trainer_history_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_trainer_id_trainers_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_trainer_code_id_trainer_codes_id_fk" FOREIGN KEY ("trainer_code_id") REFERENCES "public"."trainer_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_profiles" ADD CONSTRAINT "delivery_profiles_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_meal_id_diet_meals_id_fk" FOREIGN KEY ("meal_id") REFERENCES "public"."diet_meals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diet_meals" ADD CONSTRAINT "diet_meals_diet_id_diets_id_fk" FOREIGN KEY ("diet_id") REFERENCES "public"."diets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diet_meals" ADD CONSTRAINT "diet_meals_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diets" ADD CONSTRAINT "diets_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diets" ADD CONSTRAINT "diets_trainer_id_trainers_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diets" ADD CONSTRAINT "diets_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_rule_id_discount_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."discount_rules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_rules" ADD CONSTRAINT "discount_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_price_history" ADD CONSTRAINT "ingredient_price_history_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_price_history" ADD CONSTRAINT "ingredient_price_history_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_discounts" ADD CONSTRAINT "order_discounts_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_discounts" ADD CONSTRAINT "order_discounts_rule_id_discount_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."discount_rules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_pricing_settings_id_pricing_settings_id_fk" FOREIGN KEY ("pricing_settings_id") REFERENCES "public"."pricing_settings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_diet_id_diets_id_fk" FOREIGN KEY ("diet_id") REFERENCES "public"."diets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_trainer_id_trainers_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."trainers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD CONSTRAINT "pricing_settings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_items" ADD CONSTRAINT "recipe_items_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_items" ADD CONSTRAINT "recipe_items_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainer_codes" ADD CONSTRAINT "trainer_codes_trainer_id_trainers_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."trainers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainers" ADD CONSTRAINT "trainers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "diet_meals_day_slot_uq" ON "diet_meals" USING btree ("diet_id","day","slot");--> statement-breakpoint
CREATE INDEX "diets_customer_idx" ON "diets" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "discount_redemptions_order_rule_uq" ON "discount_redemptions" USING btree ("order_id","rule_id");--> statement-breakpoint
CREATE INDEX "discount_redemptions_rule_customer_idx" ON "discount_redemptions" USING btree ("rule_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "discount_rules_key_uq" ON "discount_rules" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "discount_rules_code_uq" ON "discount_rules" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "ingredients_slug_uq" ON "ingredients" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "order_items_uq" ON "order_items" USING btree ("order_id","date","slot");--> statement-breakpoint
CREATE INDEX "order_items_date_idx" ON "order_items" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_number_uq" ON "orders" USING btree ("number");--> statement-breakpoint
CREATE INDEX "orders_customer_idx" ON "orders" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "orders_first_date_idx" ON "orders" USING btree ("first_date");--> statement-breakpoint
CREATE UNIQUE INDEX "pricing_settings_one_active_uq" ON "pricing_settings" USING btree ("active") WHERE "pricing_settings"."active";--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trainer_codes_code_uq" ON "trainer_codes" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "users" USING btree ("email");