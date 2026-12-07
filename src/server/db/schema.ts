import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/*
 * AGORA FIT database schema (PostgreSQL). See docs/adatbazis-admin-terv.md.
 * Money is stored in whole forints (integer); ingredient prices in HUF per kg / l
 * with two decimals; rates as numeric fractions (0.27 = 27%).
 */

export const roleEnum = pgEnum("role", ["admin", "ugyfel", "edzo"]);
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
]);
export const orderStatusEnum = pgEnum("order_status", [
  "leadva",
  "visszaigazolva",
  "teljesitve",
  "lemondva",
]);
export const paymentStatusEnum = pgEnum("payment_status", [
  "fizetesre_var",
  "fizetve",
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

const created = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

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
  createdAt: created(),
});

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
  postalCode: text("postal_code").notNull().default(""),
  city: text("city").notNull().default("Budapest"),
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
  name: text("name").notNull(),
  slot: mealSlotEnum("slot").notNull(),
  preparation: text("preparation").notNull().default(""),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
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
  },
  (t) => [check("recipe_items_amount_pos", sql`${t.amount} > 0`)],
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
      onDelete: "set null",
    }),
  },
  (t) => [uniqueIndex("diet_meals_day_slot_uq").on(t.dietId, t.day, t.slot)],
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
  },
  (t) => [check("diet_meal_items_amount_pos", sql`${t.amount} > 0`)],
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
  },
  (t) => [
    uniqueIndex("order_items_uq").on(t.orderId, t.date, t.slot),
    index("order_items_date_idx").on(t.date),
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
