import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  time,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/*
 * AGORA FIT database schema (PostgreSQL). See docs/adatbazis-admin-terv.md.
 * Money is stored in whole forints (integer); ingredient prices in HUF per kg / l
 * with two decimals; rates as numeric fractions (0.27 = 27%).
 */

/** "konyha": the kitchen's production screens (stage 4f). */
export const roleEnum = pgEnum("role", ["admin", "ugyfel", "edzo", "konyha"]);
export const mealSlotEnum = pgEnum("meal_slot", [
  "reggeli",
  "tizorai",
  "ebed",
  "uzsonna",
  "vacsora",
]);
export const dayKeyEnum = pgEnum("day_key", [
  "hetfo",
  "kedd",
  "szerda",
  "csutortok",
  "pentek",
  "szombat",
  "vasarnap",
]);
export const unitEnum = pgEnum("unit", ["g", "ml"]);
export const dietStatusEnum = pgEnum("diet_status", [
  "feldolgozasra_var",
  "ellenorzes_alatt",
  "jovahagyva",
  "lejart",
  "piszkozat",
]);
/** Order workflow (drizzle/0006): új → visszaigazolva → előkészítés → elkészült → átadásra vár → kiszállítva/átadva; or lemondva. */
export const orderStatusEnum = pgEnum("order_status", [
  "leadva",
  "visszaigazolva",
  "elokeszites",
  "elkeszult",
  "atadasra_var",
  "teljesitve",
  "lemondva",
]);
export const paymentStatusEnum = pgEnum("payment_status", [
  "fizetesre_var",
  "fizetve",
  "visszateritesre_var",
  "visszateritve",
]);
export const fulfilmentEnum = pgEnum("fulfilment_mode", [
  "kiszallitas",
  "szemelyes_atvetel",
]);
export const frequencyEnum = pgEnum("delivery_frequency", [
  "naponta",
  "ketnaponta",
  "hetente_ketszer",
]);
export const packagingEnum = pgEnum("packaging", [
  "komposztalhato",
  "visszavalthato",
]);
export const discountTypeEnum = pgEnum("discount_type", [
  "elore_fizetett_heti",
  "napi",
  "edzoi_ajanlas",
  "kupon",
]);
export const discountKindEnum = pgEnum("discount_kind", ["szazalek", "fix"]);
export const pricingModeEnum = pgEnum("pricing_mode", ["mintaar", "alapanyag"]);
export const profitModeEnum = pgEnum("profit_mode", ["haszonkulcs", "arres"]);
export const trainerLinkSourceEnum = pgEnum("trainer_link_source", [
  "kod",
  "admin",
]);
/** The 14 allergens of EU Regulation 1169/2011, Annex II. */
export const ALLERGENS = [
  "gluten",
  "rakfelek",
  "tojas",
  "hal",
  "foldimogyoro",
  "szoja",
  "tej",
  "diofelek",
  "zeller",
  "mustar",
  "szezammag",
  "kendioxid",
  "csillagfurt",
  "puhatestuek",
] as const;
export type Allergen = (typeof ALLERGENS)[number];
export const allergenEnum = pgEnum("allergen", ALLERGENS);
/** Whether an ingredient's grams mean the cooked or the raw weight (D21). */
export const amountBasisEnum = pgEnum("amount_basis", ["kesz", "nyers"]);
export const recipeStatusEnum = pgEnum("recipe_status", [
  "piszkozat",
  "jovahagyva",
  "archivalt",
]);
export const crossContactRiskEnum = pgEnum("cross_contact_risk", [
  "nyomokban",
  "nem_azonositott",
]);
export const crossContactSourceEnum = pgEnum("cross_contact_source", [
  "alapanyag_dokumentacio",
  "konyhai_folyamat",
]);
export const catalogKindEnum = pgEnum("catalog_kind", ["altalanos", "mi", "etlap"]);
/** edzoi: works with a trainer; onallo: plans their own diet with the rule-based (MI) planner; rendeles: orders from the menu only (0011). */
export const customerPathEnum = pgEnum("customer_path", ["edzoi", "onallo", "rendeles"]);
export const allergySeverityEnum = pgEnum("allergy_severity", [
  "intolerancia",
  "allergia",
  "sulyos",
]);
export const consentKindEnum = pgEnum("consent_kind", [
  "aszf",
  "adatkezeles",
  "egeszsegugyi",
  "edzoi_megosztas",
  "mi_tervezes",
]);
export const discountScopeEnum = pgEnum("discount_scope", ["etel", "elofizetes"]);
export const dietSourceEnum = pgEnum("diet_source", ["edzo", "ai", "admin", "feltoltes"]);
export const dietMealKindEnum = pgEnum("diet_meal_kind", ["recept", "osszeallitott"]);
export const orderItemSourceEnum = pgEnum("order_item_source", ["terv", "etlap"]);
export const orderItemStatusEnum = pgEnum("order_item_status", [
  "aktiv",
  "lemondva",
  "allergia_utkozes",
  /** The recipe was withdrawn after the order (0018): held, the kitchen does not make it. */
  "recept_visszavonva",
]);

const created = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/* ---------------------------------------------------------- restaurants */

/** One row today (id 1: AGORA). Catalogs, recipes and orders carry the restaurant for a later multi-site setup. */
export const restaurants = pgTable("restaurants", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});
const restaurantId = () =>
  integer("restaurant_id")
    .notNull()
    .default(1)
    .references(() => restaurants.id, { onDelete: "restrict" });

/* ---------------------------------------------------------------- users */

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: roleEnum("role").notNull().default("ugyfel"),
    lastName: text("last_name").notNull(),
    firstName: text("first_name").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: created(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    failedLogins: integer("failed_logins").notNull().default(0),
    /** Set when an admin creates the account or resets its password (D10): changed at first login. */
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("users_email_uq").on(t.email),
    check("users_email_lower", sql`${t.email} = lower(${t.email})`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 hash of the cookie token (hex). The raw token is never stored. */
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: created(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const trainers = pgTable("trainers", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "restrict" }),
  displayName: text("display_name").notNull(),
  title: text("title").notNull().default("Személyi edző"),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
});

export const trainerCodes = pgTable(
  "trainer_codes",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    trainerId: integer("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "restrict" }),
    /** Overrides the referral rule's rate for this code (fraction); null = the rule's rate. */
    rate: numeric("rate", { precision: 5, scale: 4, mode: "number" }),
    active: boolean("active").notNull().default(true),
    validFrom: date("valid_from"),
    validTo: date("valid_to"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("trainer_codes_code_uq").on(t.code),
    check("trainer_codes_upper", sql`${t.code} = upper(${t.code})`),
  ],
);

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "restrict" }),
  phone: text("phone").notNull().default(""),
  acceptedTermsAt: timestamp("accepted_terms_at", { withTimezone: true }),
  acceptedPrivacyAt: timestamp("accepted_privacy_at", { withTimezone: true }),
  healthDataConsentAt: timestamp("health_data_consent_at", {
    withTimezone: true,
  }),
  /** Decision D6: a lasting link, changed only by an admin. */
  trainerId: integer("trainer_id").references(() => trainers.id, {
    onDelete: "set null",
  }),
  trainerCodeId: integer("trainer_code_id").references(() => trainerCodes.id, {
    onDelete: "set null",
  }),
  trainerLinkedAt: timestamp("trainer_linked_at", { withTimezone: true }),
  /** Trainer's guest or self-guided (AI) guest; null = not chosen yet (onboarding). */
  path: customerPathEnum("path"),
  /**
   * The trainer's name the guest gave at registration (trainer path). Only a note for AGORA: a guest is
   * linked to a trainer by the trainer's code or invitation, or by an admin – never by this name.
   */
  requestedTrainerName: text("requested_trainer_name"),
  /** The goal chosen at registration on the self-service path; the questionnaire starts from it. */
  aiGoal: text("ai_goal").$type<"fogyas" | "tartas" | "izomepites">(),
  createdAt: created(),
}, (t) => [
  check("customers_requested_trainer_name", sql`${t.requestedTrainerName} is null or length(${t.requestedTrainerName}) between 2 and 80`),
  check("customers_ai_goal", sql`${t.aiGoal} is null or ${t.aiGoal} in ('fogyas', 'tartas', 'izomepites')`),
]);

export const customerTrainerHistory = pgTable("customer_trainer_history", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  fromTrainerId: integer("from_trainer_id").references(() => trainers.id, {
    onDelete: "set null",
  }),
  toTrainerId: integer("to_trainer_id").references(() => trainers.id, {
    onDelete: "set null",
  }),
  source: trainerLinkSourceEnum("source").notNull(),
  reason: text("reason").notNull().default(""),
  changedBy: integer("changed_by").references(() => users.id, {
    onDelete: "set null",
  }),
  changedAt: created(),
});

export const deliveryProfiles = pgTable("delivery_profiles", {
  customerId: integer("customer_id")
    .primaryKey()
    .references(() => customers.id, { onDelete: "cascade" }),
  mode: fulfilmentEnum("mode").notNull().default("kiszallitas"),
  postalCode: text("postal_code").notNull().default("2800"),
  city: text("city").notNull().default("Tatabánya"),
  street: text("street").notNull().default(""),
  note: text("note").notNull().default(""),
  timeSlotId: text("time_slot_id").notNull().default("reggel-6-8"),
  frequency: frequencyEnum("frequency").notNull().default("ketnaponta"),
  packaging: packagingEnum("packaging").notNull().default("komposztalhato"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/* ---------------------------------------------------- ingredients, recipes */

export const ingredients = pgTable(
  "ingredients",
  {
    id: serial("id").primaryKey(),
    /** Stable text key (also used by the sample diet), e.g. "csirkemell". */
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    unit: unitEnum("unit").notNull().default("g"),
    kcal: numeric("kcal", { precision: 7, scale: 2, mode: "number" }).notNull(),
    protein: numeric("protein", {
      precision: 6,
      scale: 2,
      mode: "number",
    }).notNull(),
    carbs: numeric("carbs", {
      precision: 6,
      scale: 2,
      mode: "number",
    }).notNull(),
    fat: numeric("fat", { precision: 6, scale: 2, mode: "number" }).notNull(),
    pieceWeight: numeric("piece_weight", {
      precision: 7,
      scale: 2,
      mode: "number",
    }),
    /** Net purchase price, HUF per kg (or per litre). Null = not priced yet. */
    purchasePricePerKg: numeric("purchase_price_per_kg", {
      precision: 10,
      scale: 2,
      mode: "number",
    }),
    /** Usable share after cleaning / cooking (0.75 = 75%); can be above 1 (rice, pasta). */
    yieldFactor: numeric("yield_factor", {
      precision: 5,
      scale: 3,
      mode: "number",
    })
      .notNull()
      .default(1),
    active: boolean("active").notNull().default(true),
    priceUpdatedAt: timestamp("price_updated_at", { withTimezone: true }),
    category: text("category").notNull().default(""),
    /** Allergens it contains as an ingredient. Null = not filled in yet; [] = filled in, contains none. */
    allergens: allergenEnum("allergens").array(),
    amountBasis: amountBasisEnum("amount_basis").notNull().default("kesz"),
    /** Can be served on its own in a composed meal (a portion of rice, a chicken breast). */
    standalone: boolean("standalone").notNull().default(false),
    dietTags: text("diet_tags").array().notNull().default(sql`'{}'::text[]`),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("ingredients_slug_uq").on(t.slug),
    check("ingredients_yield_pos", sql`${t.yieldFactor} > 0`),
    check(
      "ingredients_price_nonneg",
      sql`${t.purchasePricePerKg} is null or ${t.purchasePricePerKg} >= 0`,
    ),
  ],
);

export const ingredientPriceHistory = pgTable("ingredient_price_history", {
  id: serial("id").primaryKey(),
  ingredientId: integer("ingredient_id")
    .notNull()
    .references(() => ingredients.id, { onDelete: "cascade" }),
  oldPrice: numeric("old_price", { precision: 10, scale: 2, mode: "number" }),
  newPrice: numeric("new_price", { precision: 10, scale: 2, mode: "number" }),
  changedBy: integer("changed_by").references(() => users.id, {
    onDelete: "set null",
  }),
  changedAt: created(),
});

export const recipes = pgTable("recipes", {
  id: serial("id").primaryKey(),
  restaurantId: restaurantId(),
  name: text("name").notNull(),
  slot: mealSlotEnum("slot").notNull(),
  description: text("description").notNull().default(""),
  preparation: text("preparation").notNull().default(""),
  active: boolean("active").notNull().default(true),
  /** Only approved recipes reach trainers, the AI and the menu. Approval needs every ingredient's allergen data. */
  status: recipeStatusEnum("status").notNull().default("piszkozat"),
  approvedBy: integer("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  shelfLifeDays: integer("shelf_life_days"),
  storageNote: text("storage_note").notNull().default(""),
  dietTags: text("diet_tags").array().notNull().default(sql`'{}'::text[]`),
  createdAt: created(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  /** Last change of the composition from the admin or trainer screens (0022): the kitchen flags older orders. */
  contentChangedAt: timestamp("content_changed_at", { withTimezone: true }),
});

export const recipeItems = pgTable(
  "recipe_items",
  {
    id: serial("id").primaryKey(),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "restrict" }),
    amount: numeric("amount", {
      precision: 8,
      scale: 2,
      mode: "number",
    }).notNull(),
    position: integer("position").notNull().default(0),
    /** The range a trainer or the AI may set (per base portion). Null = the base amount only. */
    minAmount: numeric("min_amount", { precision: 8, scale: 2, mode: "number" }),
    maxAmount: numeric("max_amount", { precision: 8, scale: 2, mode: "number" }),
  },
  (t) => [
    check("recipe_items_amount_pos", sql`${t.amount} > 0`),
    check(
      "recipe_items_range",
      sql`(${t.minAmount} is null or (${t.minAmount} > 0 and ${t.minAmount} <= ${t.amount}))
        and (${t.maxAmount} is null or ${t.maxAmount} >= ${t.amount})`,
    ),
  ],
);

/* ------------------------------------------------------- allergen safety (3.6) */

/** Cross-contact risk per recipe and allergen. No row = not assessed (never "free from"). */
export const recipeCrossContact = pgTable(
  "recipe_cross_contact",
  {
    id: serial("id").primaryKey(),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    allergen: allergenEnum("allergen").notNull(),
    risk: crossContactRiskEnum("risk").notNull(),
    source: crossContactSourceEnum("source").notNull(),
    reason: text("reason").notNull(),
    recordedBy: integer("recorded_by").references(() => users.id, { onDelete: "set null" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("recipe_cross_contact_uq").on(t.recipeId, t.allergen)],
);

/**
 * Cross-contact risk of an ingredient itself, e.g. a bought product's "may contain" from its supplier's
 * documentation. Every meal that uses the ingredient inherits it – with or without a recipe – so a diet's
 * composed or uploaded meals carry it to the order, the kitchen and the label too. No row = not assessed.
 */
export const ingredientCrossContact = pgTable(
  "ingredient_cross_contact",
  {
    id: serial("id").primaryKey(),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    allergen: allergenEnum("allergen").notNull(),
    risk: crossContactRiskEnum("risk").notNull(),
    source: crossContactSourceEnum("source").notNull().default("alapanyag_dokumentacio"),
    reason: text("reason").notNull(),
    recordedBy: integer("recorded_by").references(() => users.id, { onDelete: "set null" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ingredient_cross_contact_uq").on(t.ingredientId, t.allergen)],
);

/**
 * Documented risk assessment for serving a recipe to guests with a severe allergy to one
 * allergen. Default: not orderable. Four eyes (preparer ≠ approver), limited validity,
 * revoked automatically when the recipe, its ingredients or the allergen data change.
 */
export const severeAllergyAssessments = pgTable(
  "severe_allergy_assessments",
  {
    id: serial("id").primaryKey(),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    allergen: allergenEnum("allergen").notNull(),
    hazards: text("hazards").notNull(),
    measures: text("measures").notNull(),
    residualRisk: text("residual_risk").notNull(),
    orderable: boolean("orderable").notNull().default(false),
    documents: jsonb("documents").$type<{ name: string; ref: string }[]>().notNull().default([]),
    preparedBy: integer("prepared_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    preparedAt: timestamp("prepared_at", { withTimezone: true }).notNull().defaultNow(),
    approvedBy: integer("approved_by").references(() => users.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    validUntil: date("valid_until"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokeReason: text("revoke_reason"),
  },
  (t) => [
    index("severe_allergy_assessments_recipe_idx").on(t.recipeId, t.allergen),
    check("saa_four_eyes", sql`${t.approvedBy} is null or ${t.approvedBy} <> ${t.preparedBy}`),
    check(
      "saa_approval_complete",
      sql`(${t.approvedBy} is null) = (${t.approvedAt} is null) and (${t.approvedBy} is null or ${t.validUntil} is not null)`,
    ),
    check("saa_orderable_needs_approval", sql`not ${t.orderable} or ${t.approvedBy} is not null`),
  ],
);

/* --------------------------------------------------------------- catalogs */

/**
 * What trainers and the AI may compose diets from, and what the menu offers. Exactly one
 * active "mi" and one active "etlap" catalog per restaurant.
 */
export const catalogs = pgTable(
  "catalogs",
  {
    id: serial("id").primaryKey(),
    restaurantId: restaurantId(),
    kind: catalogKindEnum("kind").notNull().default("altalanos"),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    active: boolean("active").notNull().default(true),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("catalogs_special_uq")
      .on(t.restaurantId, t.kind)
      .where(sql`${t.kind} <> 'altalanos' and ${t.active}`),
  ],
);

export const catalogRecipes = pgTable(
  "catalog_recipes",
  {
    catalogId: integer("catalog_id")
      .notNull()
      .references(() => catalogs.id, { onDelete: "cascade" }),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    /** Menu only: the base portion's price (HUF); null = priced by the pricing settings. */
    price: integer("price"),
    position: integer("position").notNull().default(0),
  },
  (t) => [uniqueIndex("catalog_recipes_uq").on(t.catalogId, t.recipeId)],
);

/** Standalone components a trainer or the AI may use in composed meals. */
export const catalogIngredients = pgTable(
  "catalog_ingredients",
  {
    catalogId: integer("catalog_id")
      .notNull()
      .references(() => catalogs.id, { onDelete: "cascade" }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
    minAmount: numeric("min_amount", { precision: 8, scale: 2, mode: "number" }).notNull(),
    maxAmount: numeric("max_amount", { precision: 8, scale: 2, mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("catalog_ingredients_uq").on(t.catalogId, t.ingredientId),
    check("catalog_ingredients_range", sql`${t.minAmount} > 0 and ${t.minAmount} <= ${t.maxAmount}`),
  ],
);

export const trainerCatalogs = pgTable(
  "trainer_catalogs",
  {
    trainerId: integer("trainer_id")
      .notNull()
      .references(() => trainers.id, { onDelete: "cascade" }),
    catalogId: integer("catalog_id")
      .notNull()
      .references(() => catalogs.id, { onDelete: "cascade" }),
    assignedBy: integer("assigned_by").references(() => users.id, { onDelete: "set null" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("trainer_catalogs_uq").on(t.trainerId, t.catalogId)],
);

/* ------------------------------------------------------------------ diets */

export const diets = pgTable(
  "diets",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    trainerId: integer("trainer_id").references(() => trainers.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to").notNull(),
    targetKcal: integer("target_kcal").notNull().default(0),
    targetProtein: integer("target_protein").notNull().default(0),
    targetCarbs: integer("target_carbs").notNull().default(0),
    targetFat: integer("target_fat").notNull().default(0),
    status: dietStatusEnum("status").notNull().default("ellenorzes_alatt"),
    approvedBy: integer("approved_by").references(() => users.id, {
      onDelete: "set null",
    }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    /** Who composed it. Only "feltoltes" (the stage 1–3 uploaded diets) may use free ingredients. */
    source: dietSourceEnum("source").notNull().default("feltoltes"),
    version: integer("version").notNull().default(1),
    supersedesId: integer("supersedes_id"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: integer("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: created(),
  },
  (t) => [
    index("diets_customer_idx").on(t.customerId),
    check("diets_valid_range", sql`${t.validFrom} <= ${t.validTo}`),
  ],
);

export const dietMeals = pgTable(
  "diet_meals",
  {
    id: serial("id").primaryKey(),
    dietId: integer("diet_id")
      .notNull()
      .references(() => diets.id, { onDelete: "cascade" }),
    day: dayKeyEnum("day").notNull(),
    slot: mealSlotEnum("slot").notNull(),
    name: text("name").notNull(),
    recipeId: integer("recipe_id").references(() => recipes.id, {
      onDelete: "restrict",
    }),
    /** A catalog recipe, or a meal composed of standalone components. */
    kind: dietMealKindEnum("kind").notNull().default("recept"),
    portionFactor: numeric("portion_factor", { precision: 4, scale: 2, mode: "number" }).notNull().default(1),
  },
  (t) => [
    uniqueIndex("diet_meals_day_slot_uq").on(t.dietId, t.day, t.slot),
    check("diet_meals_portion", sql`${t.portionFactor} > 0 and ${t.portionFactor} <= 3`),
  ],
);

export const dietMealItems = pgTable(
  "diet_meal_items",
  {
    id: serial("id").primaryKey(),
    mealId: integer("meal_id")
      .notNull()
      .references(() => dietMeals.id, { onDelete: "cascade" }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "restrict" }),
    /** The trainer's prescribed quantity (g / ml) – binding, never altered by the customer. */
    amount: numeric("amount", {
      precision: 8,
      scale: 2,
      mode: "number",
    }).notNull(),
    pieces: integer("pieces"),
    preparation: text("preparation"),
    position: integer("position").notNull().default(0),
    /** For a recipe meal: the recipe line this amount belongs to (its range applies). */
    recipeItemId: integer("recipe_item_id").references(() => recipeItems.id, { onDelete: "restrict" }),
  },
  (t) => [check("diet_meal_items_amount_pos", sql`${t.amount} > 0`)],
);

/** Every change of a trainer-, AI- or admin-made diet (written by a database trigger). */
export const dietChanges = pgTable(
  "diet_changes",
  {
    id: serial("id").primaryKey(),
    dietId: integer("diet_id").notNull(),
    tableName: text("table_name").notNull(),
    rowId: integer("row_id").notNull(),
    operation: text("operation").notNull(),
    oldData: jsonb("old_data"),
    newData: jsonb("new_data"),
    changedBy: integer("changed_by"),
    changedRole: text("changed_role").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("diet_changes_diet_idx").on(t.dietId)],
);

/* ---------------------------------------------------------------- pricing */

export interface SlotMoney {
  reggeli: number;
  tizorai: number;
  ebed: number;
  uzsonna: number;
  vacsora: number;
}

/** Versioned: a new row on every save, exactly one active. Orders keep the version they were priced with. */
export const pricingSettings = pgTable(
  "pricing_settings",
  {
    id: serial("id").primaryKey(),
    mode: pricingModeEnum("mode").notNull().default("mintaar"),
    /** Fixed prices per meal type ("mintaar" mode), gross HUF. */
    samplePrices: jsonb("sample_prices").$type<SlotMoney>().notNull(),
    /** Labour per portion, net HUF, per meal type. */
    labourPerSlot: jsonb("labour_per_slot").$type<SlotMoney>().notNull(),
    /** Minimum gross selling price per meal type. */
    minPricePerSlot: jsonb("min_price_per_slot").$type<SlotMoney>().notNull(),
    overheadPerPortion: integer("overhead_per_portion").notNull().default(0),
    /** Overhead as a share of the ingredient cost (0.1 = 10%). */
    overheadRate: numeric("overhead_rate", {
      precision: 5,
      scale: 4,
      mode: "number",
    })
      .notNull()
      .default(0),
    /**
     * How the profit is set (see src/lib/ordering/ingredient-pricing.ts):
     *   "haszonkulcs" (markup on cost):   net = cost × (1 + rate)   – 0.5 → +50% on top of the cost
     *   "arres" (margin on the net price): net = cost ÷ (1 − rate)   – 0.4 → 40% of the net price is profit
     */
    profitMode: profitModeEnum("profit_mode").notNull().default("haszonkulcs"),
    profitRate: numeric("profit_rate", { precision: 6, scale: 4, mode: "number" }).notNull().default(0),
    /** VAT rate (0.27 = 27%). Null = to be set with the accountant (D3). */
    vatRate: numeric("vat_rate", { precision: 5, scale: 4, mode: "number" }),
    roundTo: integer("round_to").notNull().default(10),
    packagingPerMeal: jsonb("packaging_per_meal")
      .$type<Record<"komposztalhato" | "visszavalthato", number>>()
      .notNull(),
    deliveryFeePerDrop: integer("delivery_fee_per_drop").notNull(),
    minOrderValue: integer("min_order_value").notNull(),
    active: boolean("active").notNull().default(false),
    note: text("note").notNull().default(""),
    createdBy: integer("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: created(),
  },
  (t) => [
    // Exactly one version is in force at a time.
    uniqueIndex("pricing_settings_one_active_uq")
      .on(t.active)
      .where(sql`${t.active}`),
    check(
      "pricing_settings_vat_range",
      sql`${t.vatRate} is null or (${t.vatRate} >= 0 and ${t.vatRate} < 1)`,
    ),
    check("pricing_settings_profit_nonneg", sql`${t.profitRate} >= 0`),
    // A margin of 100% or more is impossible (division by zero / negative price).
    check("pricing_settings_margin_lt1", sql`${t.profitMode} <> 'arres' or ${t.profitRate} < 1`),
  ],
);

/* -------------------------------------------------------------- discounts */

export const discountRules = pgTable(
  "discount_rules",
  {
    id: serial("id").primaryKey(),
    /** Stable key used by the engine ("elore_fizetett", "edzoi_ajanlas", "kupon-…"). */
    key: text("key").notNull(),
    type: discountTypeEnum("type").notNull(),
    label: text("label").notNull(),
    kind: discountKindEnum("kind").notNull(),
    value: numeric("value", {
      precision: 10,
      scale: 4,
      mode: "number",
    }).notNull(),
    active: boolean("active").notNull().default(true),
    validFrom: date("valid_from"),
    validTo: date("valid_to"),
    conditions: jsonb("conditions")
      .$type<{
        minBasket?: number;
        minDaysPerWeek?: number;
        minMealsPerDay?: number;
        weekdays?: string[];
        slots?: string[];
      }>()
      .notNull()
      .default({}),
    code: text("code"),
    combinableWith: jsonb("combinable_with")
      .$type<string[]>()
      .notNull()
      .default([]),
    priority: integer("priority").notNull().default(50),
    maxUses: integer("max_uses"),
    maxUsesPerCustomer: integer("max_uses_per_customer"),
    /** A trainer's own coupon: only that trainer's guests may use it (checked in the database too). */
    trainerId: integer("trainer_id").references(() => trainers.id, { onDelete: "restrict" }),
    scope: discountScopeEnum("scope").notNull().default("etel"),
    createdBy: integer("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("discount_rules_key_uq").on(t.key),
    uniqueIndex("discount_rules_code_uq").on(t.code),
    check("discount_rules_value_pos", sql`${t.value} > 0`),
    check(
      "discount_rules_pct_max",
      sql`${t.kind} <> 'szazalek' or ${t.value} <= 1`,
    ),
  ],
);

/** Single row (id = 1). */
export const discountSettings = pgTable(
  "discount_settings",
  {
    id: integer("id").primaryKey().default(1),
    stackingEnabled: boolean("stacking_enabled").notNull().default(false),
    maxTotalRate: numeric("max_total_rate", {
      precision: 5,
      scale: 4,
      mode: "number",
    })
      .notNull()
      .default(0.25),
    floorAtIngredientCost: boolean("floor_at_ingredient_cost")
      .notNull()
      .default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("discount_settings_single", sql`${t.id} = 1`),
    check("discount_settings_cap", sql`${t.maxTotalRate} <= 0.25`),
  ],
);

/* ----------------------------------------------------------------- orders */

export interface OrderItemSnapshot {
  /** Lets the database check the item against the guest's allergies (stage 4). */
  ingredientId?: number;
  ingredient: string;
  amount: number;
  unit: "g" | "ml";
  pieces?: number;
}

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    number: text("number").notNull(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    placedAt: created(),
    status: orderStatusEnum("status").notNull().default("leadva"),
    paymentStatus: paymentStatusEnum("payment_status")
      .notNull()
      .default("fizetesre_var"),
    mode: fulfilmentEnum("mode").notNull(),
    addressSnapshot: jsonb("address_snapshot").$type<{
      postalCode: string;
      city: string;
      street: string;
      note: string;
    } | null>(),
    timeSlotId: text("time_slot_id").notNull(),
    timeSlotLabel: text("time_slot_label").notNull(),
    frequency: frequencyEnum("frequency").notNull(),
    packaging: packagingEnum("packaging").notNull(),
    firstDate: date("first_date").notNull(),
    lastDate: date("last_date").notNull(),
    mealCount: integer("meal_count").notNull(),
    mealsSubtotal: integer("meals_subtotal").notNull(),
    packagingTotal: integer("packaging_total").notNull(),
    dropCount: integer("drop_count").notNull(),
    deliveryTotal: integer("delivery_total").notNull(),
    discountTotal: integer("discount_total").notNull(),
    total: integer("total").notNull(),
    pricingSettingsId: integer("pricing_settings_id")
      .notNull()
      .references(() => pricingSettings.id, { onDelete: "restrict" }),
    dietId: integer("diet_id").references(() => diets.id, {
      onDelete: "set null",
    }),
    trainerId: integer("trainer_id").references(() => trainers.id, {
      onDelete: "set null",
    }),
    adminNote: text("admin_note").notNull().default(""),
    restaurantId: restaurantId(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    confirmedBy: integer("confirmed_by").references(() => users.id, { onDelete: "set null" }),
    couponRuleId: integer("coupon_rule_id").references(() => discountRules.id, { onDelete: "restrict" }),
    /** The risk notice the guest accepted for this order (D14 a). */
    riskAcknowledgementId: integer("risk_acknowledgement_id").references(() => riskAcknowledgements.id, {
      onDelete: "restrict",
    }),
  },
  (t) => [
    uniqueIndex("orders_number_uq").on(t.number),
    index("orders_customer_idx").on(t.customerId),
    index("orders_first_date_idx").on(t.firstDate),
    check("orders_total_nonneg", sql`${t.total} >= 0`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    slot: mealSlotEnum("slot").notNull(),
    mealName: text("meal_name").notNull(),
    /** The prescribed foods and quantities at the time of ordering. */
    itemsSnapshot: jsonb("items_snapshot")
      .$type<OrderItemSnapshot[]>()
      .notNull(),
    ingredientCost: integer("ingredient_cost"),
    unitPrice: integer("unit_price").notNull(),
    quantity: integer("quantity").notNull().default(1),
    /** From the guest's own plan or from the menu (D25) – shown apart everywhere, priced alike. */
    source: orderItemSourceEnum("source").notNull().default("terv"),
    recipeId: integer("recipe_id").references(() => recipes.id, { onDelete: "restrict" }),
    /** A diet line's own diet (0020: one order may span consecutive diets); null = the order's diet. */
    dietId: integer("diet_id").references(() => diets.id, { onDelete: "set null" }),
    status: orderItemStatusEnum("status").notNull().default("aktiv"),
  },
  (t) => [
    // 0022: one live line per (date, meal) in an order; a cancelled one stays as history beside its swap.
    uniqueIndex("order_items_uq").on(t.orderId, t.date, t.slot).where(sql`status <> 'lemondva'`),
    index("order_items_date_idx").on(t.date),
  ],
);

/**
 * Why and when an order line was held, and how the hold ended (0018). Written only by the database (from the
 * line's status changes); the admin reads it.
 */
export const orderItemHolds = pgTable("order_item_holds", {
  id: serial("id").primaryKey(),
  orderItemId: integer("order_item_id")
    .notNull()
    .references(() => orderItems.id, { onDelete: "restrict" }),
  kind: text("kind").$type<"allergia" | "recept">().notNull(),
  reason: text("reason").notNull(),
  heldAt: timestamp("held_at", { withTimezone: true }).notNull().defaultNow(),
  heldBy: integer("held_by").references(() => users.id, { onDelete: "set null" }),
  heldRole: text("held_role").notNull().default(""),
  resolution: text("resolution").$type<"feloldva" | "lemondva">(),
  resolutionNote: text("resolution_note"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolvedBy: integer("resolved_by").references(() => users.id, { onDelete: "set null" }),
});

/**
 * An admin's swap of an ordered line for another approved menu dish (0022): the old line is cancelled, the new one
 * keeps the price fixed at ordering; `difference` = the menu's list price minus that price (settling it needs a
 * business decision). Written only by app_admin_swap_item().
 */
export const orderItemSwaps = pgTable(
  "order_item_swaps",
  {
    id: serial("id").primaryKey(),
    oldItemId: integer("old_item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "restrict" }),
    newItemId: integer("new_item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "restrict" }),
    note: text("note").notNull(),
    keptPrice: integer("kept_price").notNull(),
    listPrice: integer("list_price"),
    difference: integer("difference"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [uniqueIndex("order_item_swaps_old_uq").on(t.oldItemId)],
);

/**
 * A refund prepared by an admin and completed by hand (0022): no money moves through the platform. For a cancelled
 * line or the order; never more than the order's total in all. Written only by app_refund_prepare/close().
 */
export const refunds = pgTable(
  "refunds",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    orderItemId: integer("order_item_id").references(() => orderItems.id, { onDelete: "restrict" }),
    amount: integer("amount").notNull(),
    reason: text("reason").notNull(),
    status: text("status").$type<"elokeszitve" | "teljesitve" | "elvetve">().notNull().default("elokeszitve"),
    method: text("method").notNull().default(""),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: created(),
    closedBy: integer("closed_by").references(() => users.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closeNote: text("close_note"),
  },
  (t) => [
    index("refunds_order_idx").on(t.orderId),
    uniqueIndex("refunds_item_uq").on(t.orderItemId).where(sql`order_item_id IS NOT NULL AND status <> 'elvetve'`),
    check("refunds_amount_check", sql`amount > 0`),
  ],
);


export const orderDiscounts = pgTable("order_discounts", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  ruleId: integer("rule_id").references(() => discountRules.id, {
    onDelete: "set null",
  }),
  ruleKey: text("rule_key").notNull(),
  type: discountTypeEnum("type").notNull(),
  label: text("label").notNull(),
  kind: discountKindEnum("kind").notNull(),
  value: numeric("value", {
    precision: 10,
    scale: 4,
    mode: "number",
  }).notNull(),
  base: integer("base").notNull(),
  amount: integer("amount").notNull(),
  code: text("code"),
});

/** Who used which discount on which order – for coupon limits (total and per customer). */
export const discountRedemptions = pgTable(
  "discount_redemptions",
  {
    id: serial("id").primaryKey(),
    ruleId: integer("rule_id")
      .notNull()
      .references(() => discountRules.id, { onDelete: "restrict" }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    code: text("code"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("discount_redemptions_order_rule_uq").on(t.orderId, t.ruleId),
    index("discount_redemptions_rule_customer_idx").on(t.ruleId, t.customerId),
  ],
);

/* ------------------------------------------------- guests: allergies, consents */

export const customerAllergies = pgTable(
  "customer_allergies",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    allergen: allergenEnum("allergen").notNull(),
    severity: allergySeverityEnum("severity").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("customer_allergies_uq").on(t.customerId, t.allergen)],
);

/** Ingredients the guest avoids (from AGORA's ingredient list). Treated like an allergen clash. */
export const customerDislikes = pgTable(
  "customer_dislikes",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    ingredientId: integer("ingredient_id")
      .notNull()
      .references(() => ingredients.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex("customer_dislikes_uq").on(t.customerId, t.ingredientId)],
);

/** Consents by kind and document version; withdrawal keeps the row. */
export const consents = pgTable(
  "consents",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: consentKindEnum("kind").notNull(),
    version: text("version").notNull(),
    givenAt: timestamp("given_at", { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (t) => [
    index("consents_user_idx").on(t.userId, t.kind),
    uniqueIndex("consents_active_uq").on(t.userId, t.kind).where(sql`${t.withdrawnAt} is null`),
  ],
);

/** Versions of the cross-contact risk notice. Its text comes from AGORA and their lawyer (D14 f). */
export const riskNotices = pgTable(
  "risk_notices",
  {
    id: serial("id").primaryKey(),
    version: text("version").notNull(),
    text: text("text").notNull(),
    /** The extra confirmation for guests with a severe allergy. */
    severeText: text("severe_text").notNull(),
    active: boolean("active").notNull().default(false),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("risk_notices_version_uq").on(t.version),
    uniqueIndex("risk_notices_active_uq").on(t.active).where(sql`${t.active}`),
  ],
);

export const riskAcknowledgements = pgTable(
  "risk_acknowledgements",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    noticeId: integer("notice_id")
      .notNull()
      .references(() => riskNotices.id, { onDelete: "restrict" }),
    /** The guest also confirmed the severe-allergy notice. */
    severe: boolean("severe").notNull().default(false),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("risk_acknowledgements_customer_idx").on(t.customerId)],
);

/* -------------------------------------------------------------- audit log */

/** Who looked at health data and what admins changed. Written by the server and by triggers only. */
/** Every change of an order's state or payment state, by whom and why (drizzle/0006; written by a trigger). */
export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    fromPayment: text("from_payment"),
    toPayment: text("to_payment"),
    note: text("note").notNull().default(""),
    changedBy: integer("changed_by").references(() => users.id),
    role: text("role").notNull().default(""),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_status_history_order_idx").on(t.orderId, t.changedAt)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id"),
    role: text("role").notNull(),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: integer("entity_id"),
    details: jsonb("details").notNull().default({}),
    createdAt: created(),
  },
  (t) => [index("audit_log_entity_idx").on(t.entity, t.entityId)],
);

/* ------------------------------------------------------------ notifications (package 6, migration 0009) */

export const notificationEventEnum = pgEnum("notification_event", [
  "regisztracio",
  "rendeles_leadva",
  "rendeles_allapot",
  "rendeles_lemondva",
  "edzoi_meghivo",
  "etrend_kozzeteve",
  "jelszo_visszaallitas",
  // 0022
  "tetel_visszatartva",
  "tetel_feloldva",
  "tetel_lemondva",
  "etel_csere",
  "edzo_hozzarendelve",
  "recept_visszavonva",
  "uj_rendeles",
  "allergen_problema",
  "visszaterites",
  // 0028
  "etrend_feltoltes",
  // 0031
  "nap_lemondva",
]);

/**
 * varakozik: in the outbox; elfogva: Preview mode kept it here instead of sending; elkuldve: handed to a provider;
 * belso (0022): only for the in-app inbox (staff and kitchen notices), never e-mailed.
 */
export const notificationStatusEnum = pgEnum("notification_status", ["varakozik", "elfogva", "elkuldve", "hiba", "belso"]);

/**
 * The outbox: every message the platform would send, written in the same transaction as the event
 * (order and diet events by database triggers). A provider-independent sender delivers them later.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    event: notificationEventEnum("event").notNull(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    email: text("email").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: notificationStatusEnum("status").notNull().default("varakozik"),
    transport: text("transport").notNull().default(""),
    attempts: integer("attempts").notNull().default(0),
    error: text("error").notNull().default(""),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    /** In-app inbox (0022): when the recipient read it. */
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [
    index("notifications_status_idx").on(t.status, t.id),
    index("notifications_created_idx").on(t.createdAt),
    index("notifications_user_idx").on(t.userId, t.id),
  ],
);

/** Self-service password reset: only the token's hash is kept; one hour, one use. */
export const passwordResets = pgTable(
  "password_resets",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("password_resets_token_uq").on(t.tokenHash), index("password_resets_user_idx").on(t.userId, t.createdAt)],
);

/* ------------------------------------------------------------ self-service (MI) diet planning (migration 0011) */

/**
 * The answers a trainerless guest gives the rule-based planner (docs/4-szakasz-terv.md 3.5, 4.2), one row per
 * guest, readable and writable only by the guest and the staff. The health screening's answers are not
 * stored: only whether it raised a risk, when, and under which questionnaire version.
 */
export const aiProfiles = pgTable(
  "ai_profiles",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .unique()
      .references(() => customers.id, { onDelete: "cascade" }),
    sex: text("sex").$type<"no" | "ferfi" | "nem_adom_meg">().notNull(),
    age: integer("age").notNull(),
    heightCm: integer("height_cm").notNull(),
    weightKg: numeric("weight_kg", { precision: 5, scale: 1, mode: "number" }).notNull(),
    targetWeightKg: numeric("target_weight_kg", { precision: 5, scale: 1, mode: "number" }),
    goal: text("goal").$type<"fogyas" | "tartas" | "izomepites">().notNull(),
    pace: text("pace").$type<"lassu" | "kozepes">().notNull().default("lassu"),
    activity: text("activity").$type<"ulo" | "enyhe" | "mersekelt" | "aktiv" | "nagyon_aktiv">().notNull(),
    workType: text("work_type").$type<"ulo" | "allo" | "vegyes" | "fizikai">().notNull(),
    trainingPerWeek: integer("training_per_week").notNull().default(0),
    trainingType: text("training_type").$type<"nincs" | "ero" | "allokepesseg" | "vegyes">().notNull().default("nincs"),
    mealsPerDay: integer("meals_per_day").notNull().default(3),
    dietStyle: text("diet_style").$type<"mindenevo" | "pescetarianus" | "vegetarianus">().notNull().default("mindenevo"),
    /** Ingredient categories the guest likes (preferred, never required). */
    likedCategories: text("liked_categories").array().notNull().default(sql`'{}'::text[]`),
    /** The sports the guest does, in their own words (informative; the activity level drives the numbers). */
    sports: text("sports").notNull().default(""),
    /** Dishes (recipe ids of the MI catalogue) the guest does not like: the planner never picks them. */
    dislikedRecipes: integer("disliked_recipes").array().notNull().default(sql`'{}'::integer[]`),
    riskFlag: boolean("risk_flag").notNull().default(false),
    riskCheckedAt: timestamp("risk_checked_at", { withTimezone: true }),
    questionnaireVersion: text("questionnaire_version").notNull(),
    /** The computed targets and the formula version they come from (4.2). */
    formulaVersion: text("formula_version").notNull(),
    bmr: integer("bmr").notNull().default(0),
    tdee: integer("tdee").notNull().default(0),
    targetKcal: integer("target_kcal").notNull().default(0),
    targetProtein: integer("target_protein").notNull().default(0),
    targetCarbs: integer("target_carbs").notNull().default(0),
    targetFat: integer("target_fat").notNull().default(0),
    /**
     * The professional review of the computed targets (0025): set by the database alone (trigger), decided by an admin.
     * nem_kell: within the admin's range and supported by the guest's own answers; felulvizsgalatra_var: waits for
     * a decision (no plan meanwhile); jovahagyva / elutasitva: decided by an admin, with the basis in the note.
     */
    targetReview: text("target_review")
      .$type<"nem_kell" | "felulvizsgalatra_var" | "jovahagyva" | "elutasitva">()
      .notNull()
      .default("felulvizsgalatra_var"),
    targetReviewReasons: text("target_review_reasons").array().notNull().default(sql`'{}'::text[]`),
    targetReviewNote: text("target_review_note").notNull().default(""),
    targetReviewedBy: integer("target_reviewed_by").references(() => users.id),
    targetReviewedAt: timestamp("target_reviewed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: created(),
  },
  (t) => [
    check("ai_profiles_target_review", sql`${t.targetReview} in ('nem_kell', 'felulvizsgalatra_var', 'jovahagyva', 'elutasitva')`),
    check("ai_profiles_sex", sql`${t.sex} in ('no', 'ferfi', 'nem_adom_meg')`),
    check("ai_profiles_age", sql`${t.age} between 14 and 100`),
    check("ai_profiles_height", sql`${t.heightCm} between 120 and 230`),
    check("ai_profiles_weight", sql`${t.weightKg} between 30 and 300`),
    check("ai_profiles_target_weight", sql`${t.targetWeightKg} is null or ${t.targetWeightKg} between 30 and 300`),
    check("ai_profiles_goal", sql`${t.goal} in ('fogyas', 'tartas', 'izomepites')`),
    check("ai_profiles_pace", sql`${t.pace} in ('lassu', 'kozepes')`),
    check("ai_profiles_activity", sql`${t.activity} in ('ulo', 'enyhe', 'mersekelt', 'aktiv', 'nagyon_aktiv')`),
    check("ai_profiles_work", sql`${t.workType} in ('ulo', 'allo', 'vegyes', 'fizikai')`),
    check("ai_profiles_sports", sql`length(${t.sports}) <= 200`),
    check("ai_profiles_training", sql`${t.trainingPerWeek} between 0 and 14`),
    check("ai_profiles_training_type", sql`${t.trainingType} in ('nincs', 'ero', 'allokepesseg', 'vegyes')`),
    check("ai_profiles_meals", sql`${t.mealsPerDay} between 3 and 5`),
    check("ai_profiles_style", sql`${t.dietStyle} in ('mindenevo', 'pescetarianus', 'vegetarianus')`),
  ],
);

/** Every planner run, for the admin's "sikertelen generálás" signal. No health data, only the outcome. */
export const aiGenerations = pgTable(
  "ai_generations",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    dietId: integer("diet_id").references(() => diets.id, { onDelete: "set null" }),
    kind: text("kind").$type<"het" | "nap" | "etkezes">().notNull(),
    ok: boolean("ok").notNull(),
    reason: text("reason").notNull().default(""),
    formulaVersion: text("formula_version").notNull(),
    createdAt: created(),
  },
  (t) => [
    index("ai_generations_customer_idx").on(t.customerId, t.createdAt),
    index("ai_generations_failed_idx").on(t.createdAt).where(sql`not ${t.ok}`),
    check("ai_generations_kind", sql`${t.kind} in ('het', 'nap', 'etkezes')`),
  ],
);

/**
 * Retention (0022): the decided period per data set, in months; null = no decision yet, everything is kept.
 * Nothing deletes by it yet: app_retention_report() shows what a decision would affect.
 */
/** The range of daily energy targets accepted without a person's review (0025); null: not set, every target is reviewed. */
export const aiTargetReviewSettings = pgTable("ai_target_review_settings", {
  id: integer("id").primaryKey().default(1),
  autoKcalMin: integer("auto_kcal_min"),
  autoKcalMax: integer("auto_kcal_max"),
  basis: text("basis").notNull().default(""),
  updatedBy: integer("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * A diet the guest received from their (outside) trainer and uploaded (0028). Never becomes a diet or an approval on
 * its own: piszkozat → feltoltve → ellenorzes_alatt → rogzitve | elutasitva (or visszavonva by the guest). Written
 * only through the app_diet_upload_* functions; read by the guest (own) and the admin.
 */
export const dietUploads = pgTable("diet_uploads", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  trainerName: text("trainer_name").notNull(),
  trainerEmail: text("trainer_email"),
  title: text("title"),
  validFrom: date("valid_from").notNull(),
  guestNote: text("guest_note"),
  status: text("status").notNull().default("piszkozat"),
  reviewNote: text("review_note"),
  reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  dietId: integer("diet_id").references(() => diets.id, { onDelete: "set null" }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  createdAt: created(),
});

/** The files of an upload (0028): PDF, JPEG, PNG, HEIC or DOCX, at most 4 MB each, the type checked by its first bytes. */
export const dietUploadFiles = pgTable("diet_upload_files", {
  id: serial("id").primaryKey(),
  uploadId: integer("upload_id")
    .notNull()
    .references(() => dietUploads.id, { onDelete: "cascade" }),
  fileName: text("file_name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  sha256: text("sha256").notNull(),
  content: bytea("content").notNull(),
  createdAt: created(),
});

/** The admin's rule for a guest cancelling their own order (0026). Off until the admin sets a deadline. */
export const guestCancellationSettings = pgTable("guest_cancellation_settings", {
  id: integer("id").primaryKey().default(1),
  enabled: boolean("enabled").notNull().default(false),
  minDaysBefore: integer("min_days_before"),
  /** 0031: the deadline's time of day (local); null = the end of the deadline day. */
  cutoffTime: time("cutoff_time"),
  allowConfirmed: boolean("allow_confirmed").notNull().default(false),
  allowPaid: boolean("allow_paid").notNull().default(false),
  /** 0031: the guest may cancel single days (each with its own deadline). Off by default: a business decision. */
  allowPartial: boolean("allow_partial").notNull().default(false),
  basis: text("basis").notNull().default(""),
  updatedBy: integer("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Every cancellation (0031): a whole order or one day, by the guest (within the rule) or an admin. Written only by
 * the database (trigger and functions); admins read it. The basis of the "Lemondások" list and the manual refund.
 */
export const orderCancellations = pgTable(
  "order_cancellations",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    scope: text("scope").$type<"rendeles" | "nap">().notNull(),
    day: date("day", { mode: "string" }),
    byRole: text("by_role").notNull(),
    byUser: integer("by_user").references(() => users.id, { onDelete: "set null" }),
    reason: text("reason").notNull().default(""),
    itemCount: integer("item_count").notNull(),
    itemValue: integer("item_value").notNull(),
    paymentStatus: text("payment_status").notNull(),
    guestDeadline: timestamp("guest_deadline", { mode: "string" }),
    createdAt: created(),
  },
  (t) => [index("order_cancellations_order_idx").on(t.orderId), index("order_cancellations_created_idx").on(t.createdAt.desc())],
);

/**
 * 0032: every approved state of a recipe, numbered – written only by the database (on approval and on every change
 * of an approved recipe's content), read by admins. The recipe's history; orders keep their own stored portions.
 */
/** Events from a payment provider's signed webhook (0033). No provider is integrated yet; written only by app_payment_event. */
export const paymentEvents = pgTable(
  "payment_events",
  {
    id: serial("id").primaryKey(),
    provider: text("provider").notNull(),
    providerRef: text("provider_ref").notNull(),
    kind: text("kind").$type<"fizetve" | "sikertelen" | "visszaterites">().notNull(),
    orderId: integer("order_id").references(() => orders.id, { onDelete: "restrict" }),
    orderNumber: text("order_number").notNull(),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    result: text("result").$type<"alkalmazva" | "rogzitve">().notNull(),
    reason: text("reason").notNull().default(""),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("payment_events_provider_provider_ref_kind_key").on(t.provider, t.providerRef, t.kind), index("payment_events_order_idx").on(t.orderId, t.receivedAt)],
);

export const recipeVersions = pgTable(
  "recipe_versions",
  {
    id: serial("id").primaryKey(),
    recipeId: integer("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    reason: text("reason").notNull(),
    snapshot: jsonb("snapshot").$type<RecipeSnapshot>().notNull(),
    byUser: integer("by_user").references(() => users.id, { onDelete: "set null" }),
    byRole: text("by_role").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("recipe_versions_recipe_id_version_key").on(t.recipeId, t.version), index("recipe_versions_recipe_idx").on(t.recipeId, t.version.desc())],
);

export interface RecipeSnapshot {
  name: string;
  slot: string;
  status: string;
  active: boolean;
  description: string;
  preparation: string;
  shelfLifeDays: number | null;
  storageNote: string;
  dietTags: string[];
  items: { ingredientId: number; ingredient: string; unit: "g" | "ml"; amount: number; min: number | null; max: number | null; allergens: string[] | null }[];
  crossContact: { allergen: string; risk: string; source: string }[];
}

export const retentionPolicies = pgTable("retention_policies", {
  kind: text("kind")
    .$type<
      | "audit_log"
      | "order_status_history"
      | "notifications"
      | "sessions"
      | "password_resets"
      | "ai_generations"
      | "diet_uploads"
      | "orders"
      | "ai_profiles"
      | "inactive_accounts"
    >()
    .primaryKey(),
  months: integer("months"),
  /** 0029: what happens to rows past the period (null = not decided yet). Nothing runs it yet. */
  action: text("action").$type<"torles" | "anonimizalas">(),
  /** 0029: nincs_dontes → tervezet (recorded) → jovahagyva (approved); any change sets it back to tervezet. */
  status: text("status").$type<"nincs_dontes" | "tervezet" | "jovahagyva">().notNull().default("nincs_dontes"),
  note: text("note").notNull().default(""),
  decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  approvedBy: integer("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
});
