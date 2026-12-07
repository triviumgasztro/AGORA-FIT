CREATE TYPE "public"."allergen" AS ENUM('gluten', 'rakfelek', 'tojas', 'hal', 'foldimogyoro', 'szoja', 'tej', 'diofelek', 'zeller', 'mustar', 'szezammag', 'kendioxid', 'csillagfurt', 'puhatestuek');--> statement-breakpoint
CREATE TYPE "public"."allergy_severity" AS ENUM('intolerancia', 'allergia', 'sulyos');--> statement-breakpoint
CREATE TYPE "public"."amount_basis" AS ENUM('kesz', 'nyers');--> statement-breakpoint
CREATE TYPE "public"."catalog_kind" AS ENUM('altalanos', 'mi', 'etlap');--> statement-breakpoint
CREATE TYPE "public"."consent_kind" AS ENUM('aszf', 'adatkezeles', 'egeszsegugyi', 'edzoi_megosztas', 'mi_tervezes');--> statement-breakpoint
CREATE TYPE "public"."cross_contact_risk" AS ENUM('nyomokban', 'nem_azonositott');--> statement-breakpoint
CREATE TYPE "public"."cross_contact_source" AS ENUM('alapanyag_dokumentacio', 'konyhai_folyamat');--> statement-breakpoint
CREATE TYPE "public"."customer_path" AS ENUM('edzoi', 'onallo');--> statement-breakpoint
CREATE TYPE "public"."diet_meal_kind" AS ENUM('recept', 'osszeallitott');--> statement-breakpoint
CREATE TYPE "public"."diet_source" AS ENUM('edzo', 'ai', 'admin', 'feltoltes');--> statement-breakpoint
CREATE TYPE "public"."discount_scope" AS ENUM('etel', 'elofizetes');--> statement-breakpoint
CREATE TYPE "public"."order_item_source" AS ENUM('terv', 'etlap');--> statement-breakpoint
CREATE TYPE "public"."order_item_status" AS ENUM('aktiv', 'lemondva', 'allergia_utkozes');--> statement-breakpoint
CREATE TYPE "public"."recipe_status" AS ENUM('piszkozat', 'jovahagyva', 'archivalt');--> statement-breakpoint
ALTER TYPE "public"."diet_status" ADD VALUE 'piszkozat';--> statement-breakpoint
ALTER TYPE "public"."role" ADD VALUE 'konyha';--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"role" text NOT NULL,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" integer,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalog_ingredients" (
	"catalog_id" integer NOT NULL,
	"ingredient_id" integer NOT NULL,
	"min_amount" numeric(8, 2) NOT NULL,
	"max_amount" numeric(8, 2) NOT NULL,
	CONSTRAINT "catalog_ingredients_range" CHECK ("catalog_ingredients"."min_amount" > 0 and "catalog_ingredients"."min_amount" <= "catalog_ingredients"."max_amount")
);
--> statement-breakpoint
CREATE TABLE "catalog_recipes" (
	"catalog_id" integer NOT NULL,
	"recipe_id" integer NOT NULL,
	"price" integer,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "catalogs" (
	"id" serial PRIMARY KEY NOT NULL,
	"restaurant_id" integer DEFAULT 1 NOT NULL,
	"kind" "catalog_kind" DEFAULT 'altalanos' NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consents" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"kind" "consent_kind" NOT NULL,
	"version" text NOT NULL,
	"given_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "customer_allergies" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"allergen" "allergen" NOT NULL,
	"severity" "allergy_severity" NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_dislikes" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"ingredient_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diet_changes" (
	"id" serial PRIMARY KEY NOT NULL,
	"diet_id" integer NOT NULL,
	"table_name" text NOT NULL,
	"row_id" integer NOT NULL,
	"operation" text NOT NULL,
	"old_data" jsonb,
	"new_data" jsonb,
	"changed_by" integer,
	"changed_role" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recipe_cross_contact" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipe_id" integer NOT NULL,
	"allergen" "allergen" NOT NULL,
	"risk" "cross_contact_risk" NOT NULL,
	"source" "cross_contact_source" NOT NULL,
	"reason" text NOT NULL,
	"recorded_by" integer,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "restaurants" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- The first restaurant must exist before the restaurant_id foreign keys below (default 1).
INSERT INTO "restaurants" ("id", "name") VALUES (1, 'AGORA Étterem és Kávézó');
--> statement-breakpoint
SELECT setval(pg_get_serial_sequence('restaurants', 'id'), 1);
--> statement-breakpoint
CREATE TABLE "risk_acknowledgements" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"notice_id" integer NOT NULL,
	"severe" boolean DEFAULT false NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk_notices" (
	"id" serial PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"text" text NOT NULL,
	"severe_text" text NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "severe_allergy_assessments" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipe_id" integer NOT NULL,
	"allergen" "allergen" NOT NULL,
	"hazards" text NOT NULL,
	"measures" text NOT NULL,
	"residual_risk" text NOT NULL,
	"orderable" boolean DEFAULT false NOT NULL,
	"documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"prepared_by" integer NOT NULL,
	"prepared_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_by" integer,
	"approved_at" timestamp with time zone,
	"valid_until" date,
	"revoked_at" timestamp with time zone,
	"revoke_reason" text,
	CONSTRAINT "saa_four_eyes" CHECK ("severe_allergy_assessments"."approved_by" is null or "severe_allergy_assessments"."approved_by" <> "severe_allergy_assessments"."prepared_by"),
	CONSTRAINT "saa_approval_complete" CHECK (("severe_allergy_assessments"."approved_by" is null) = ("severe_allergy_assessments"."approved_at" is null) and ("severe_allergy_assessments"."approved_by" is null or "severe_allergy_assessments"."valid_until" is not null)),
	CONSTRAINT "saa_orderable_needs_approval" CHECK (not "severe_allergy_assessments"."orderable" or "severe_allergy_assessments"."approved_by" is not null)
);
--> statement-breakpoint
CREATE TABLE "trainer_catalogs" (
	"trainer_id" integer NOT NULL,
	"catalog_id" integer NOT NULL,
	"assigned_by" integer,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "diet_meals" DROP CONSTRAINT "diet_meals_recipe_id_recipes_id_fk";
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "path" "customer_path";--> statement-breakpoint
ALTER TABLE "diet_meal_items" ADD COLUMN "recipe_item_id" integer;--> statement-breakpoint
ALTER TABLE "diet_meals" ADD COLUMN "kind" "diet_meal_kind" DEFAULT 'recept' NOT NULL;--> statement-breakpoint
ALTER TABLE "diet_meals" ADD COLUMN "portion_factor" numeric(4, 2) DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "source" "diet_source" DEFAULT 'feltoltes' NOT NULL;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "supersedes_id" integer;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "created_by" integer;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "updated_by" integer;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "discount_rules" ADD COLUMN "trainer_id" integer;--> statement-breakpoint
ALTER TABLE "discount_rules" ADD COLUMN "scope" "discount_scope" DEFAULT 'etel' NOT NULL;--> statement-breakpoint
ALTER TABLE "ingredients" ADD COLUMN "category" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "ingredients" ADD COLUMN "allergens" "allergen"[];--> statement-breakpoint
ALTER TABLE "ingredients" ADD COLUMN "amount_basis" "amount_basis" DEFAULT 'kesz' NOT NULL;--> statement-breakpoint
ALTER TABLE "ingredients" ADD COLUMN "standalone" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ingredients" ADD COLUMN "diet_tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "source" "order_item_source" DEFAULT 'terv' NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "recipe_id" integer;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "status" "order_item_status" DEFAULT 'aktiv' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "restaurant_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "confirmed_by" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "coupon_rule_id" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "risk_acknowledgement_id" integer;--> statement-breakpoint
ALTER TABLE "recipe_items" ADD COLUMN "min_amount" numeric(8, 2);--> statement-breakpoint
ALTER TABLE "recipe_items" ADD COLUMN "max_amount" numeric(8, 2);--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "restaurant_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "status" "recipe_status" DEFAULT 'piszkozat' NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "approved_by" integer;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "shelf_life_days" integer;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "storage_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "diet_tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_ingredients" ADD CONSTRAINT "catalog_ingredients_catalog_id_catalogs_id_fk" FOREIGN KEY ("catalog_id") REFERENCES "public"."catalogs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_ingredients" ADD CONSTRAINT "catalog_ingredients_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_recipes" ADD CONSTRAINT "catalog_recipes_catalog_id_catalogs_id_fk" FOREIGN KEY ("catalog_id") REFERENCES "public"."catalogs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_recipes" ADD CONSTRAINT "catalog_recipes_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalogs" ADD CONSTRAINT "catalogs_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consents" ADD CONSTRAINT "consents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_allergies" ADD CONSTRAINT "customer_allergies_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_dislikes" ADD CONSTRAINT "customer_dislikes_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_dislikes" ADD CONSTRAINT "customer_dislikes_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_cross_contact" ADD CONSTRAINT "recipe_cross_contact_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_cross_contact" ADD CONSTRAINT "recipe_cross_contact_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_acknowledgements" ADD CONSTRAINT "risk_acknowledgements_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_acknowledgements" ADD CONSTRAINT "risk_acknowledgements_notice_id_risk_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."risk_notices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "severe_allergy_assessments" ADD CONSTRAINT "severe_allergy_assessments_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "severe_allergy_assessments" ADD CONSTRAINT "severe_allergy_assessments_prepared_by_users_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "severe_allergy_assessments" ADD CONSTRAINT "severe_allergy_assessments_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainer_catalogs" ADD CONSTRAINT "trainer_catalogs_trainer_id_trainers_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."trainers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainer_catalogs" ADD CONSTRAINT "trainer_catalogs_catalog_id_catalogs_id_fk" FOREIGN KEY ("catalog_id") REFERENCES "public"."catalogs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trainer_catalogs" ADD CONSTRAINT "trainer_catalogs_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_ingredients_uq" ON "catalog_ingredients" USING btree ("catalog_id","ingredient_id");--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_recipes_uq" ON "catalog_recipes" USING btree ("catalog_id","recipe_id");--> statement-breakpoint
CREATE UNIQUE INDEX "catalogs_special_uq" ON "catalogs" USING btree ("restaurant_id","kind") WHERE "catalogs"."kind" <> 'altalanos' and "catalogs"."active";--> statement-breakpoint
CREATE INDEX "consents_user_idx" ON "consents" USING btree ("user_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "consents_active_uq" ON "consents" USING btree ("user_id","kind") WHERE "consents"."withdrawn_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_allergies_uq" ON "customer_allergies" USING btree ("customer_id","allergen");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_dislikes_uq" ON "customer_dislikes" USING btree ("customer_id","ingredient_id");--> statement-breakpoint
CREATE INDEX "diet_changes_diet_idx" ON "diet_changes" USING btree ("diet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recipe_cross_contact_uq" ON "recipe_cross_contact" USING btree ("recipe_id","allergen");--> statement-breakpoint
CREATE INDEX "risk_acknowledgements_customer_idx" ON "risk_acknowledgements" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "risk_notices_version_uq" ON "risk_notices" USING btree ("version");--> statement-breakpoint
CREATE UNIQUE INDEX "risk_notices_active_uq" ON "risk_notices" USING btree ("active") WHERE "risk_notices"."active";--> statement-breakpoint
CREATE INDEX "severe_allergy_assessments_recipe_idx" ON "severe_allergy_assessments" USING btree ("recipe_id","allergen");--> statement-breakpoint
CREATE UNIQUE INDEX "trainer_catalogs_uq" ON "trainer_catalogs" USING btree ("trainer_id","catalog_id");--> statement-breakpoint
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_recipe_item_id_recipe_items_id_fk" FOREIGN KEY ("recipe_item_id") REFERENCES "public"."recipe_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diet_meals" ADD CONSTRAINT "diet_meals_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diets" ADD CONSTRAINT "diets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diets" ADD CONSTRAINT "diets_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_rules" ADD CONSTRAINT "discount_rules_trainer_id_trainers_id_fk" FOREIGN KEY ("trainer_id") REFERENCES "public"."trainers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_coupon_rule_id_discount_rules_id_fk" FOREIGN KEY ("coupon_rule_id") REFERENCES "public"."discount_rules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_risk_acknowledgement_id_risk_acknowledgements_id_fk" FOREIGN KEY ("risk_acknowledgement_id") REFERENCES "public"."risk_acknowledgements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diet_meals" ADD CONSTRAINT "diet_meals_portion" CHECK ("diet_meals"."portion_factor" > 0 and "diet_meals"."portion_factor" <= 3);--> statement-breakpoint
ALTER TABLE "recipe_items" ADD CONSTRAINT "recipe_items_range" CHECK (("recipe_items"."min_amount" is null or ("recipe_items"."min_amount" > 0 and "recipe_items"."min_amount" <= "recipe_items"."amount"))
        and ("recipe_items"."max_amount" is null or "recipe_items"."max_amount" >= "recipe_items"."amount"));