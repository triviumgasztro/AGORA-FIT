import { and, eq, inArray } from "drizzle-orm";
import { MEAL_PRICES, DELIVERY_FEE_PER_DROP, DELIVERY_TIME_SLOTS, PICKUP_TIME_SLOTS } from "@/data/ordering";
import { countDrops } from "@/lib/pricing";
import { mondayOf } from "@/lib/ordering/calendar";
import { hashPassword } from "@/server/auth/password";
import { CONSENT_VERSION } from "@/server/auth/core";
import type { Database } from "./connect";
import { asSystem, withContext, type Tx } from "./context";
import { seedDemo, seedReference } from "./seed";
import { DEMO_ADMIN_EMAIL, DEMO_EMAILS, DEMO_KITCHEN_EMAIL } from "./demo-accounts";
import * as t from "./schema";
import type { Allergen } from "./schema";

/*
 * DEMO DATA for the separate Vercel Preview database (scripts/preview-db.ts) and local trials.
 * Every person, address and order here is made up; the allergen data of the ingredients and the
 * risk notice are illustrative and must be checked and replaced by AGORA before any real use.
 *
 * Accounts (all with the one demo password):
 *   admin@example.hu, admin2@example.hu,       admins (the four-eyes approvals need two people)
 *   admin3@example.hu
 *   konyha@example.hu                          the kitchen (production, packing list, labels)
 *   szabo.daniel@example.hu (code SZABO-D-24)   trainer with three guests and his own catalogue
 *   molnar.kata@example.hu (code MOLNAR-K-25)   trainer without guests yet
 *   kovacs.eszter@example.hu                    guest with the published sample diet and orders
 *   toth.bence@example.hu                       guest with a diet made by his trainer, and an order
 *   nagy.reka@example.hu                        guest without trainer and diet (severe allergy)
 */

type Slot = (typeof t.mealSlotEnum.enumValues)[number];
type Day = (typeof t.dayKeyEnum.enumValues)[number];

// Every account the demo creates (reserved addresses: no real account may use them).
export { DEMO_ADMIN_EMAIL, DEMO_EMAILS } from "./demo-accounts";

/** The demo would touch accounts or data that are not its own: nothing was loaded and nothing changed. */
export class DemoSeedRefused extends Error {}

/** Allergens of every reference ingredient (illustrative), purchase price per kg, and whether trainers may use it on its own. */
export const INGREDIENT_DATA: Record<string, { allergens: Allergen[]; price: number; standalone?: [number, number]; category: string }> = {
  zabpehely: { allergens: ["gluten"], price: 900, standalone: [30, 100], category: "Gabona" },
  sovany_tej: { allergens: ["tej"], price: 450, category: "Tejtermék" },
  afonya: { allergens: [], price: 6500, category: "Gyümölcs" },
  dio: { allergens: ["diofelek"], price: 6800, category: "Olajos mag" },
  mandula: { allergens: ["diofelek"], price: 7200, category: "Olajos mag" },
  tojasfeherje: { allergens: ["tojas"], price: 1900, category: "Tojás" },
  tojas: { allergens: ["tojas"], price: 1500, standalone: [55, 165], category: "Tojás" },
  spenot: { allergens: [], price: 3600, category: "Zöldség" },
  teljes_kiorlesu_kenyer: { allergens: ["gluten"], price: 1600, category: "Pékáru" },
  rozskenyer: { allergens: ["gluten"], price: 1500, category: "Pékáru" },
  sovany_turo: { allergens: ["tej"], price: 2400, category: "Tejtermék" },
  gorog_joghurt: { allergens: ["tej"], price: 2200, standalone: [100, 300], category: "Tejtermék" },
  cottage_cheese: { allergens: ["tej"], price: 2900, category: "Tejtermék" },
  pulykasonka: { allergens: [], price: 4200, category: "Hús" },
  alma: { allergens: [], price: 550, standalone: [80, 250], category: "Gyümölcs" },
  banan: { allergens: [], price: 700, standalone: [50, 200], category: "Gyümölcs" },
  eper: { allergens: [], price: 3200, category: "Gyümölcs" },
  avokado: { allergens: [], price: 4500, category: "Gyümölcs" },
  mez: { allergens: [], price: 3800, category: "Egyéb" },
  rizsgaleta: { allergens: [], price: 3300, category: "Gabona" },
  mogyorovaj: { allergens: ["foldimogyoro"], price: 4800, category: "Olajos mag" },
  hummusz: { allergens: ["szezammag"], price: 3500, category: "Hüvelyes" },
  csirkemell: { allergens: [], price: 3200, standalone: [80, 250], category: "Hús" },
  csirkecomb: { allergens: [], price: 2400, category: "Hús" },
  pulykamell: { allergens: [], price: 3900, standalone: [80, 250], category: "Hús" },
  marhahus: { allergens: [], price: 6900, category: "Hús" },
  lazac: { allergens: ["hal"], price: 9800, standalone: [80, 200], category: "Hal" },
  tokehal: { allergens: ["hal"], price: 7900, category: "Hal" },
  tonhal: { allergens: ["hal"], price: 6200, category: "Hal" },
  barna_rizs: { allergens: [], price: 1100, standalone: [50, 250], category: "Gabona" },
  bulgur: { allergens: ["gluten"], price: 1300, category: "Gabona" },
  quinoa: { allergens: [], price: 3400, standalone: [50, 250], category: "Gabona" },
  teljes_kiorlesu_teszta: { allergens: ["gluten"], price: 1200, category: "Gabona" },
  burgonya: { allergens: [], price: 350, category: "Zöldség" },
  edesburgonya: { allergens: [], price: 1100, standalone: [50, 300], category: "Zöldség" },
  lencse: { allergens: [], price: 1200, category: "Hüvelyes" },
  csicseriborso: { allergens: [], price: 1100, category: "Hüvelyes" },
  brokkoli: { allergens: [], price: 1500, standalone: [50, 300], category: "Zöldség" },
  zoldbab: { allergens: [], price: 1700, standalone: [50, 300], category: "Zöldség" },
  grill_zoldseg: { allergens: [], price: 1900, category: "Zöldség" },
  lecso: { allergens: [], price: 1400, category: "Zöldség" },
  vegyes_salata: { allergens: [], price: 2600, standalone: [30, 200], category: "Zöldség" },
  paradicsom: { allergens: [], price: 1200, category: "Zöldség" },
  paprika: { allergens: [], price: 1600, category: "Zöldség" },
  uborka: { allergens: [], price: 900, category: "Zöldség" },
  kovaszos_uborka: { allergens: ["gluten"], price: 1400, category: "Zöldség" },
  sargarepa: { allergens: [], price: 400, category: "Zöldség" },
  zeller: { allergens: ["zeller"], price: 900, category: "Zöldség" },
  olivaolaj: { allergens: [], price: 5200, standalone: [3, 15], category: "Olaj" },
};

/** [ingredient slug, base amount, min, max] – the range a trainer may set per base portion. */
type Line = [string, number, number?, number?];

export const RECIPES: { key: string; name: string; slot: Slot; description: string; lines: Line[]; price: number; mi?: boolean; draft?: boolean }[] = [
  {
    key: "zabkasa",
    name: "Zabkása bogyós gyümölccsel és mandulával",
    slot: "reggeli",
    description: "Tejjel főtt zabkása áfonyával, pirított mandulával.",
    lines: [["zabpehely", 60, 40, 90], ["sovany_tej", 250, 200, 300], ["afonya", 80, 50, 120], ["mandula", 10, 5, 20]],
    price: 2290,
    mi: true,
  },
  {
    key: "rantotta",
    name: "Spenótos tojásrántotta teljes kiőrlésű kenyérrel",
    slot: "reggeli",
    description: "Két tojásból, friss bébispenóttal.",
    lines: [["tojas", 110, 110, 165], ["spenot", 60, 40, 100], ["teljes_kiorlesu_kenyer", 60, 30, 90], ["olivaolaj", 5]],
    price: 2290,
    mi: true,
  },
  {
    key: "joghurt",
    name: "Görög joghurt eperrel és mézzel",
    slot: "tizorai",
    description: "Krémes görög joghurt friss eperrel.",
    lines: [["gorog_joghurt", 150, 120, 250], ["eper", 100, 80, 150], ["mez", 10, 5, 15]],
    price: 1190,
    mi: true,
  },
  {
    key: "alma",
    name: "Alma mogyoróvajjal",
    slot: "tizorai",
    description: "Szeletelt alma, mellé 100%-os mogyoróvaj.",
    lines: [["alma", 150, 120, 200], ["mogyorovaj", 15, 10, 25]],
    price: 1190,
    mi: true,
  },
  {
    key: "csirke_bulgur",
    name: "Csirkemell bulgurral és grillezett zöldségekkel",
    slot: "ebed",
    description: "Grillezett csirkemell, bulgur, sült cukkini, padlizsán és paprika.",
    lines: [["csirkemell", 150, 120, 200], ["bulgur", 150, 100, 220], ["grill_zoldseg", 150, 100, 200], ["olivaolaj", 5]],
    price: 3490,
    mi: true,
  },
  {
    key: "lazac",
    name: "Lazac édesburgonyával és brokkolival",
    slot: "ebed",
    description: "Sütőben sült lazacfilé, sült édesburgonya, párolt brokkoli.",
    lines: [["lazac", 140, 120, 180], ["edesburgonya", 180, 120, 250], ["brokkoli", 150, 100, 200], ["olivaolaj", 5]],
    price: 3890,
    mi: true,
  },
  {
    key: "pulykaragu",
    name: "Pulykaragu barna rizzsel",
    slot: "ebed",
    description: "Lecsós pulykaragu szárzellerrel, barna rizzsel.",
    lines: [["pulykamell", 150, 120, 200], ["barna_rizs", 160, 120, 220], ["lecso", 120], ["zeller", 20]],
    price: 3290,
    mi: true,
  },
  {
    key: "hummusz",
    name: "Hummusz zöldséghasábokkal",
    slot: "uzsonna",
    description: "Csicseriborsókrém tahinivel, ropogós zöldségekkel.",
    lines: [["hummusz", 60, 40, 90], ["sargarepa", 80], ["uborka", 80], ["paprika", 60]],
    price: 1190,
    mi: true,
  },
  {
    key: "cottage",
    name: "Cottage cheese paradicsommal és rozskenyérrel",
    slot: "uzsonna",
    description: "Cottage cheese friss paradicsommal, egy szelet rozskenyérrel.",
    lines: [["cottage_cheese", 100, 80, 150], ["paradicsom", 80], ["rozskenyer", 30, 30, 60]],
    price: 1190,
    mi: true,
  },
  {
    key: "csirkecomb",
    name: "Sült csirkecomb zöldbabbal és burgonyával",
    slot: "vacsora",
    description: "Fűszeres sült csirkecomb, főtt burgonya, párolt zöldbab.",
    lines: [["csirkecomb", 150, 120, 200], ["burgonya", 150, 100, 220], ["zoldbab", 150, 100, 200], ["olivaolaj", 5]],
    price: 3190,
    mi: true,
  },
  {
    key: "tokehal",
    name: "Tőkehal quinoával és vegyes salátával",
    slot: "vacsora",
    description: "Serpenyőben sült tőkehal, quinoa, friss vegyes saláta.",
    lines: [["tokehal", 160, 120, 200], ["quinoa", 150, 100, 200], ["vegyes_salata", 100, 60, 150], ["olivaolaj", 5]],
    price: 3390,
    mi: true,
  },
  {
    key: "marhaslencse",
    name: "Marhás lencseragu",
    slot: "vacsora",
    description: "Lassan főtt marhahús lencsével, lecsós alappal.",
    lines: [["marhahus", 120, 100, 160], ["lencse", 150, 100, 200], ["lecso", 100], ["zeller", 20]],
    price: 3290,
    mi: true,
  },
  {
    key: "tonhal_teszta",
    name: "Tonhalas teljes kiőrlésű tészta",
    slot: "ebed",
    description: "Piszkozat: az összetevők és a grammok még egyeztetés alatt.",
    lines: [["tonhal", 120], ["teljes_kiorlesu_teszta", 180], ["paradicsom", 100], ["olivaolaj", 5]],
    price: 3290,
    draft: true,
  },
];

const RISK_NOTICE = {
  version: "demo-1",
  text:
    "DEMÓ SZÖVEG – a végleges tájékoztatót az AGORA és a jogász adja. Az ételek közös konyhában készülnek, ahol a 14 " +
    "fő allergén mindegyikét feldolgozzuk. A keresztszennyeződés nem zárható ki teljesen, ezért az ételek nem " +
    "garantáltan allergénmentesek. Az étel összetevőként tartalmazott allergénjeit és a rögzített „nyomokban " +
    "tartalmazhat” bejegyzéseket az étel adatlapja mutatja.",
  severeText:
    "DEMÓ SZÖVEG – súlyos allergia esetén csak az AGORA által az adott allergénre dokumentáltan kockázatértékelt " +
    "étel rendelhető. A keresztszennyeződés teljes kizárását ekkor sem vállaljuk.",
};

const plusDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const DAY_KEYS: Day[] = ["vasarnap", "hetfo", "kedd", "szerda", "csutortok", "pentek", "szombat"];
const dayKey = (iso: string) => DAY_KEYS[new Date(`${iso}T12:00:00Z`).getUTCDay()];

/**
 * Loads the reference data, the base demo accounts and everything else a walk-through needs, next to
 * any real test accounts, which it never changes. Runs once: when the demo admin already exists it
 * changes nothing. It refuses (DemoSeedRefused, nothing changed) when
 *   - a demo e-mail address already belongs to someone else: the demo diet and orders would land on
 *     that account;
 *   - the database has a real admin: then it is not a Preview test database, and demo accounts with
 *     a shared password do not belong there.
 */
export async function seedPreviewDemo(database: Database, password: string, today: string) {
  await seedReference(database);
  // One transaction: the demo data is loaded whole or not at all (each step below runs as a savepoint
  // with its own role and context).
  return asSystem(database, async (tx) => {
    const [done] = await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, DEMO_ADMIN_EMAIL));
    if (done) return { created: false as const };
    const taken = await tx.select({ email: t.users.email }).from(t.users).where(inArray(t.users.email, [...DEMO_EMAILS]));
    if (taken.length > 0) {
      throw new DemoSeedRefused(
        `A demóadatok nem tölthetők be: ezekkel a demó-e-mail-címekkel már van fiók: ${taken.map((r) => r.email).join(", ")}. Semmi nem változott.`,
      );
    }
    const [admin] = await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.role, "admin")).limit(1);
    if (admin) {
      throw new DemoSeedRefused("A demóadatok nem tölthetők be: az adatbázisban már van valódi admin, ez nem Preview-tesztadatbázis. Semmi nem változott.");
    }
    await load(tx as unknown as Database, password, today);
    return { created: true as const };
  });
}

/**
 * The demo kitchen account came after the first demo data: a Preview database loaded before it gets the
 * account on its next build. Only where the demo admin exists (a demo database), and only if missing.
 */
export async function ensureDemoKitchen(database: Database, password: string) {
  return asSystem(database, async (tx) => {
    const [demo] = await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, DEMO_ADMIN_EMAIL));
    if (!demo) return false;
    const [kitchen] = await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, DEMO_KITCHEN_EMAIL));
    if (kitchen) return false;
    await user(tx, DEMO_KITCHEN_EMAIL, "Fekete", "Anna", "konyha", await hashPassword(password));
    return true;
  });
}

/** The MI catalogue of the first demo data; later demo data has every approved demo recipe in it. */
const FIRST_MI_KEYS = ["zabkasa", "joghurt", "csirke_bulgur", "lazac", "hummusz", "csirkecomb", "tokehal"];

/**
 * A Preview database loaded with the first demo data gets the other approved demo recipes in its MI
 * catalogue – once, and only while that catalogue is still exactly the first demo set, so an admin's own
 * changes are never overwritten. Only adds; returns the number of dishes added.
 */
export async function ensureDemoMiCatalog(database: Database) {
  return asSystem(database, async (tx) => {
    const [demo] = await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, DEMO_ADMIN_EMAIL));
    if (!demo) return 0;
    const [mi] = await tx.select({ id: t.catalogs.id }).from(t.catalogs).where(eq(t.catalogs.kind, "mi")).orderBy(t.catalogs.id).limit(1);
    if (!mi) return 0;
    const current = (
      await tx
        .select({ name: t.recipes.name })
        .from(t.catalogRecipes)
        .innerJoin(t.recipes, eq(t.recipes.id, t.catalogRecipes.recipeId))
        .where(eq(t.catalogRecipes.catalogId, mi.id))
    ).map((r) => r.name);
    const first = RECIPES.filter((r) => FIRST_MI_KEYS.includes(r.key)).map((r) => r.name);
    if (current.length !== first.length || !first.every((n) => current.includes(n))) return 0;
    const names = RECIPES.filter((r) => r.mi && !r.draft && !FIRST_MI_KEYS.includes(r.key)).map((r) => r.name);
    const found = await tx
      .select({ id: t.recipes.id, name: t.recipes.name })
      .from(t.recipes)
      .where(and(inArray(t.recipes.name, names), eq(t.recipes.status, "jovahagyva"), eq(t.recipes.active, true)));
    const add = names.map((n) => found.find((f) => f.name === n)).filter((f): f is { id: number; name: string } => Boolean(f));
    if (add.length === 0) return 0;
    await tx.insert(t.catalogRecipes).values(add.map((r, i) => ({ catalogId: mi.id, recipeId: r.id, position: first.length + i })));
    return add.length;
  });
}

async function load(db: Database, password: string, today: string) {
  await seedDemo(db, password);
  const passwordHash = await hashPassword(password);

  // People, ingredients and recipes (as the system, like the setup scripts).
  const base = await asSystem(db, async (tx) => {
    const admin = await user(tx, DEMO_ADMIN_EMAIL, "Varga", "Judit", "admin", passwordHash);
    const admin2 = await user(tx, "admin2@example.hu", "Horváth", "Péter", "admin", passwordHash);
    await user(tx, "admin3@example.hu", "Kiss", "Gábor", "admin", passwordHash);
    await user(tx, DEMO_KITCHEN_EMAIL, "Fekete", "Anna", "konyha", passwordHash);

    const ids = new Map((await tx.select({ id: t.ingredients.id, slug: t.ingredients.slug }).from(t.ingredients)).map((r) => [r.slug, r.id]));
    const ing = (slug: string) => {
      const id = ids.get(slug);
      if (!id) throw new Error(`Ismeretlen alapanyag a demóadatban: ${slug}`);
      return id;
    };
    for (const [slug, d] of Object.entries(INGREDIENT_DATA)) {
      await tx
        .update(t.ingredients)
        .set({ allergens: d.allergens, purchasePricePerKg: d.price, priceUpdatedAt: new Date(), standalone: !!d.standalone, category: d.category })
        .where(eq(t.ingredients.id, ing(slug)));
    }

    const recipe = new Map<string, number>();
    for (const r of RECIPES) {
      const [row] = await tx
        .insert(t.recipes)
        .values({ name: r.name, slot: r.slot, description: r.description, shelfLifeDays: 2, storageNote: "Hűtve, 0–5 °C között." })
        .returning({ id: t.recipes.id });
      await tx.insert(t.recipeItems).values(
        r.lines.map(([slug, amount, min, max], position) => ({
          recipeId: row.id,
          ingredientId: ing(slug),
          amount,
          minAmount: min ?? null,
          maxAmount: max ?? null,
          position,
        })),
      );
      recipe.set(r.key, row.id);
    }

    const trainer = (await tx.select({ id: t.trainers.id }).from(t.trainers).innerJoin(t.users, eq(t.users.id, t.trainers.userId)).where(eq(t.users.email, "szabo.daniel@example.hu")))[0].id;
    const kataUser = await user(tx, "molnar.kata@example.hu", "Molnár", "Kata", "edzo", passwordHash);
    const [kata] = await tx.insert(t.trainers).values({ userId: kataUser, displayName: "Molnár Kata", title: "Erőnléti edző" }).returning({ id: t.trainers.id });
    await tx.insert(t.trainerCodes).values({ code: "MOLNAR-K-25", trainerId: kata.id });

    return { admin, admin2, ing, recipe, trainer };
  });
  const { admin, admin2, ing, recipe, trainer } = base;

  // Approvals, catalogues and the risk assessment are an admin's work: they carry an admin's name.
  await withContext(db, { role: "admin", userId: admin }, async (tx) => {
    const approved = RECIPES.filter((r) => !r.draft).map((r) => recipe.get(r.key)!);
    await tx.update(t.recipes).set({ status: "jovahagyva" }).where(inArray(t.recipes.id, approved));

    await tx.insert(t.recipeCrossContact).values([
      { recipeId: recipe.get("zabkasa")!, allergen: "foldimogyoro", risk: "nyomokban", source: "alapanyag_dokumentacio", reason: "A zabpehely beszállítói specifikációja szerint nyomokban tartalmazhat földimogyorót.", recordedBy: admin2 },
      { recipeId: recipe.get("hummusz")!, allergen: "diofelek", risk: "nyomokban", source: "konyhai_folyamat", reason: "A hummusz ugyanazon a munkafelületen készül, ahol a mandulát pirítjuk.", recordedBy: admin2 },
      { recipeId: recipe.get("csirkecomb")!, allergen: "foldimogyoro", risk: "nem_azonositott", source: "konyhai_folyamat", reason: "Külön eszközzel, földimogyoró-feldolgozás előtt készül.", recordedBy: admin2 },
    ]);
    const now = new Date();
    await tx.insert(t.severeAllergyAssessments).values({
      recipeId: recipe.get("csirkecomb")!,
      allergen: "foldimogyoro",
      hazards: "Közös konyha; a mogyoróvajat egy másik munkaállomáson adagoljuk. Az összetevők beszállítói specifikációja ellenőrizve.",
      measures: "Elkülönített vágódeszka és edények, a műszak elején készül, külön csomagolás és jelölés.",
      residualRisk: "Alacsony; a közös konyha miatt nem zárható ki teljesen.",
      orderable: true,
      preparedBy: admin2,
      approvedBy: admin,
      approvedAt: now,
      validUntil: plusDays(today, 365),
    });

    const catalogs = await tx.select({ id: t.catalogs.id, kind: t.catalogs.kind }).from(t.catalogs);
    const byKind = (k: string) => catalogs.find((c) => c.kind === k)!.id;
    const etlap = byKind("etlap");
    const general = byKind("altalanos");
    const mi = byKind("mi");
    await tx.insert(t.catalogRecipes).values([
      ...RECIPES.filter((r) => !r.draft).map((r, position) => ({ catalogId: etlap, recipeId: recipe.get(r.key)!, price: r.price, position })),
      ...RECIPES.filter((r) => !r.draft).map((r, position) => ({ catalogId: general, recipeId: recipe.get(r.key)!, position })),
      ...RECIPES.filter((r) => r.mi).map((r, position) => ({ catalogId: mi, recipeId: recipe.get(r.key)!, position })),
    ]);
    await tx.insert(t.catalogIngredients).values(
      Object.entries(INGREDIENT_DATA)
        .filter(([, d]) => d.standalone)
        .map(([slug, d]) => ({ catalogId: general, ingredientId: ing(slug), minAmount: d.standalone![0], maxAmount: d.standalone![1] })),
    );
    await tx.insert(t.trainerCatalogs).values({ trainerId: trainer, catalogId: general, assignedBy: admin });

    await tx.insert(t.riskNotices).values({ ...RISK_NOTICE, active: true, publishedAt: now });
    await tx.insert(t.discountRules).values({
      key: `kupon-edzo-${trainer}-szabo10`,
      type: "kupon",
      label: "Szabó Dániel vendégeinek – 10%",
      kind: "szazalek",
      value: 0.1,
      code: "SZABO10",
      trainerId: trainer,
      scope: "etel",
      maxUsesPerCustomer: 3,
      createdBy: admin,
    });
  });

  // Guests, their diets and orders.
  await asSystem(db, async (tx) => {
    const now = new Date();
    const eszter = await customerId(tx, "kovacs.eszter@example.hu");
    await tx.insert(t.customerAllergies).values([
      { customerId: eszter, allergen: "rakfelek", severity: "allergia" },
      { customerId: eszter, allergen: "mustar", severity: "intolerancia" },
    ]);

    const bence = await newGuest(tx, passwordHash, now, {
      email: "toth.bence@example.hu",
      lastName: "Tóth",
      firstName: "Bence",
      phone: "+36 30 555 0142",
      trainerId: trainer,
      delivery: { mode: "szemelyes_atvetel", timeSlotId: "atvetel-17-20", frequency: "naponta", packaging: "visszavalthato" },
    });
    await tx.insert(t.customerAllergies).values({ customerId: bence, allergen: "diofelek", severity: "allergia" });
    await tx.insert(t.customerDislikes).values({ customerId: bence, ingredientId: ing("zeller") });

    const reka = await newGuest(tx, passwordHash, now, { email: "nagy.reka@example.hu", lastName: "Nagy", firstName: "Réka", phone: "+36 20 555 0178", trainerId: null });
    await tx.insert(t.customerAllergies).values([
      { customerId: reka, allergen: "foldimogyoro", severity: "sulyos" },
      { customerId: reka, allergen: "tej", severity: "intolerancia" },
    ]);

    // Bence: a published diet his trainer made from the catalogue, and a draft for the next period.
    const week = mondayOf(today);
    const plan = (i: number): [Slot, string][] => [
      ["reggeli", "rantotta"],
      ["tizorai", i % 2 ? "alma" : "joghurt"],
      ["ebed", i % 2 ? "lazac" : "csirke_bulgur"],
      ["uzsonna", i % 2 ? "cottage" : "hummusz"],
      ["vacsora", i % 2 ? "tokehal" : "csirkecomb"],
    ];
    const published = await trainerDiet(tx, bence, trainer, {
      title: "Tömegnövelő alapétrend",
      validFrom: week,
      validTo: plusDays(week, 13),
      status: "jovahagyva",
      target: [2600, 170, 300, 80],
    });
    for (let i = 0; i < 7; i++) {
      for (const [slot, key] of plan(i)) await recipeMeal(tx, published, DAY_KEYS[(i + 1) % 7], slot, recipe.get(key)!);
    }
    const draft = await trainerDiet(tx, bence, trainer, {
      title: "Tömegnövelő alapétrend (folytatás)",
      validFrom: plusDays(week, 14),
      validTo: plusDays(week, 20),
      status: "piszkozat",
      target: [2700, 175, 320, 82],
    });
    for (let i = 0; i < 2; i++) {
      for (const [slot, key] of plan(i)) await recipeMeal(tx, draft, DAY_KEYS[(i + 1) % 7], slot, recipe.get(key)!);
    }

    // Orders: priced like the order page (fixed price per meal type), each with an accepted risk notice.
    const [pricing] = await tx.select({ id: t.pricingSettings.id }).from(t.pricingSettings).where(eq(t.pricingSettings.active, true));
    const [notice] = await tx.select({ id: t.riskNotices.id }).from(t.riskNotices).where(eq(t.riskNotices.active, true));
    const rules = await tx.select().from(t.discountRules);
    const rule = (key: string) => rules.find((r) => r.key === key || r.code === key)!;
    const eszterDiet = (await tx.select({ id: t.diets.id }).from(t.diets).where(eq(t.diets.customerId, eszter)))[0].id;
    // Her uploaded sample diet (src/data/meal-plan.ts) has fixed dates, 2026-12-07 – 2027-01-03: seeded later, she had
    // no diet in force and her orders none behind them (found 2026-12-25). Its four weeks now start on the Monday
    // before the seed's week, so they cover yesterday's delivered order (a Monday seed too) and next week's order.
    await tx.update(t.diets).set({ validFrom: plusDays(week, -7), validTo: plusDays(week, 20) }).where(eq(t.diets.id, eszterDiet));

    const order = async (o: {
      number: string;
      customerId: number;
      dietId: number;
      dates: string[];
      slots: Slot[];
      status: "leadva" | "visszaigazolva" | "teljesitve";
      paid: boolean;
      mode: "kiszallitas" | "szemelyes_atvetel";
      timeSlotId: string;
      frequency: "naponta" | "ketnaponta" | "hetente_ketszer";
      packaging: "komposztalhato" | "visszavalthato";
      discount?: string;
    }) => {
      const items: { date: string; slot: Slot; name: string; recipeId: number | null; snapshot: t.OrderItemSnapshot[]; price: number }[] = [];
      for (const date of o.dates) {
        for (const slot of o.slots) {
          const meal = await dietMeal(tx, o.dietId, dayKey(date), slot);
          if (meal) items.push({ date, slot, ...meal, price: MEAL_PRICES[slot] });
        }
      }
      const mealsSubtotal = items.reduce((s, i) => s + i.price, 0);
      const packagingTotal = (o.packaging === "visszavalthato" ? 150 : 0) * items.length;
      const perWeek = new Map<string, number>();
      for (const d of o.dates) perWeek.set(mondayOf(d), (perWeek.get(mondayOf(d)) ?? 0) + 1);
      const frequency = o.dates.length <= 1 ? "naponta" : o.frequency;
      const dropCount = [...perWeek.values()].reduce((s, n) => s + countDrops(n, frequency), 0);
      const deliveryTotal = o.mode === "kiszallitas" ? dropCount * DELIVERY_FEE_PER_DROP : 0;
      const d = o.discount ? rule(o.discount) : null;
      const discountTotal = d ? Math.round(mealsSubtotal * d.value) : 0;
      const slotLabel = [...DELIVERY_TIME_SLOTS, ...PICKUP_TIME_SLOTS].find((s) => s.id === o.timeSlotId)!.label;
      const customer = (await tx.select().from(t.customers).where(eq(t.customers.id, o.customerId)))[0];
      const address = o.mode === "kiszallitas" ? (await tx.select().from(t.deliveryProfiles).where(eq(t.deliveryProfiles.customerId, o.customerId)))[0] : null;
      const [ack] = await tx.insert(t.riskAcknowledgements).values({ customerId: o.customerId, noticeId: notice.id }).returning({ id: t.riskAcknowledgements.id });
      const placedAt = new Date(`${plusDays(o.dates[0], -3)}T09:30:00Z`);
      const [row] = await tx
        .insert(t.orders)
        .values({
          number: o.number,
          customerId: o.customerId,
          placedAt,
          status: o.status,
          paymentStatus: o.paid ? "fizetve" : "fizetesre_var",
          mode: o.mode,
          addressSnapshot: address ? { postalCode: address.postalCode, city: address.city, street: address.street, note: address.note } : null,
          timeSlotId: o.timeSlotId,
          timeSlotLabel: slotLabel,
          frequency,
          packaging: o.packaging,
          firstDate: o.dates[0],
          lastDate: o.dates.at(-1)!,
          mealCount: items.length,
          mealsSubtotal,
          packagingTotal,
          dropCount,
          deliveryTotal,
          discountTotal,
          total: mealsSubtotal + packagingTotal + deliveryTotal - discountTotal,
          pricingSettingsId: pricing.id,
          dietId: o.dietId,
          trainerId: customer.trainerId,
          confirmedAt: o.status === "leadva" ? null : placedAt,
          confirmedBy: o.status === "leadva" ? null : admin,
          couponRuleId: d?.type === "kupon" ? d.id : null,
          riskAcknowledgementId: ack.id,
        })
        .returning({ id: t.orders.id });
      await tx.insert(t.orderItems).values(
        items.map((i) => ({
          orderId: row.id,
          date: i.date,
          slot: i.slot,
          mealName: i.name,
          itemsSnapshot: i.snapshot,
          unitPrice: i.price,
          source: "terv" as const,
          recipeId: i.recipeId,
        })),
      );
      if (d) {
        await tx.insert(t.orderDiscounts).values({
          orderId: row.id,
          ruleId: d.id,
          ruleKey: d.key,
          type: d.type,
          label: d.label,
          kind: d.kind,
          value: d.value,
          base: mealsSubtotal,
          amount: discountTotal,
          code: d.code,
        });
        await tx.insert(t.discountRedemptions).values({ ruleId: d.id, customerId: o.customerId, orderId: row.id, code: d.code });
      }
    };

    const all: Slot[] = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"];
    const yesterday = plusDays(today, -1);
    const nextWeek = plusDays(week, 7);
    await order({ number: "AF-2026-0398", customerId: eszter, dietId: eszterDiet, dates: [yesterday], slots: all, status: "teljesitve", paid: true, mode: "kiszallitas", timeSlotId: "reggel-6-8", frequency: "naponta", packaging: "komposztalhato" });
    await order({
      number: "AF-2026-0412",
      customerId: eszter,
      dietId: eszterDiet,
      dates: [1, 2, 3].map((n) => plusDays(today, n)),
      slots: all,
      status: "visszaigazolva",
      paid: false,
      mode: "kiszallitas",
      timeSlotId: "reggel-6-8",
      frequency: "ketnaponta",
      packaging: "komposztalhato",
      discount: "SZABO10",
    });
    await order({
      number: "AF-2026-0419",
      customerId: eszter,
      dietId: eszterDiet,
      // Never the days of AF-2026-0412 (seeded from Friday to Sunday they would overlap): one guest has at most one
      // live order per meal, as the database enforces for real orders (2026-12-25).
      dates: [0, 1, 2, 3, 4].map((n) => plusDays(nextWeek, n)).filter((date) => date > plusDays(today, 3)),
      slots: ["reggeli", "ebed", "vacsora"],
      status: "leadva",
      paid: false,
      mode: "szemelyes_atvetel",
      timeSlotId: "atvetel-17-20",
      frequency: "naponta",
      packaging: "komposztalhato",
      // No prepaid discount: its condition, an online advance payment, cannot be met yet (src/lib/ordering/prepayment.ts).
    });
    await order({
      number: "AF-2026-0421",
      customerId: bence,
      dietId: published,
      dates: [2, 3].map((n) => plusDays(today, n)),
      slots: ["reggeli", "ebed", "uzsonna", "vacsora"],
      status: "leadva",
      paid: false,
      mode: "szemelyes_atvetel",
      timeSlotId: "atvetel-17-20",
      frequency: "naponta",
      packaging: "visszavalthato",
    });
  });
}

async function user(tx: Tx, email: string, lastName: string, firstName: string, role: "admin" | "edzo" | "ugyfel" | "konyha", passwordHash: string) {
  const [row] = await tx.insert(t.users).values({ email, passwordHash, role, lastName, firstName }).returning({ id: t.users.id });
  return row.id;
}

async function customerId(tx: Tx, email: string) {
  const [row] = await tx.select({ id: t.customers.id }).from(t.customers).innerJoin(t.users, eq(t.users.id, t.customers.userId)).where(eq(t.users.email, email));
  return row.id;
}

async function newGuest(
  tx: Tx,
  passwordHash: string,
  now: Date,
  g: {
    email: string;
    lastName: string;
    firstName: string;
    phone: string;
    trainerId: number | null;
    delivery?: { mode: "kiszallitas" | "szemelyes_atvetel"; timeSlotId: string; frequency: "naponta" | "ketnaponta" | "hetente_ketszer"; packaging: "komposztalhato" | "visszavalthato" };
  },
) {
  const userId = await user(tx, g.email, g.lastName, g.firstName, "ugyfel", passwordHash);
  const [code] = g.trainerId ? await tx.select({ id: t.trainerCodes.id }).from(t.trainerCodes).where(eq(t.trainerCodes.trainerId, g.trainerId)) : [];
  const [row] = await tx
    .insert(t.customers)
    .values({
      userId,
      phone: g.phone,
      acceptedTermsAt: now,
      acceptedPrivacyAt: now,
      healthDataConsentAt: now,
      trainerId: g.trainerId,
      trainerCodeId: code?.id ?? null,
      trainerLinkedAt: g.trainerId ? now : null,
      path: g.trainerId ? "edzoi" : null,
    })
    .returning({ id: t.customers.id });
  await tx.insert(t.consents).values(
    (["aszf", "adatkezeles", "egeszsegugyi", ...(g.trainerId ? (["edzoi_megosztas"] as const) : [])] as const).map((kind) => ({
      userId,
      kind,
      version: CONSENT_VERSION,
      givenAt: now,
    })),
  );
  if (g.trainerId) {
    await tx.insert(t.customerTrainerHistory).values({ customerId: row.id, toTrainerId: g.trainerId, source: "kod", reason: "Regisztráció ajánlói kóddal (demó)" });
  }
  if (g.delivery) await tx.insert(t.deliveryProfiles).values({ customerId: row.id, ...g.delivery });
  return row.id;
}

async function trainerDiet(
  tx: Tx,
  customerId: number,
  trainerId: number,
  d: { title: string; validFrom: string; validTo: string; status: "jovahagyva" | "piszkozat"; target: [number, number, number, number] },
) {
  const [row] = await tx
    .insert(t.diets)
    .values({
      customerId,
      trainerId,
      title: d.title,
      validFrom: d.validFrom,
      validTo: d.validTo,
      targetKcal: d.target[0],
      targetProtein: d.target[1],
      targetCarbs: d.target[2],
      targetFat: d.target[3],
      status: d.status,
      source: "edzo",
      approvedAt: d.status === "jovahagyva" ? new Date() : null,
    })
    .returning({ id: t.diets.id });
  return row.id;
}

/** A recipe in its base portion, as the trainer's editor adds it. */
async function recipeMeal(tx: Tx, dietId: number, day: Day, slot: Slot, recipeId: number) {
  const [r] = await tx.select({ name: t.recipes.name }).from(t.recipes).where(eq(t.recipes.id, recipeId));
  const items = await tx.select().from(t.recipeItems).where(eq(t.recipeItems.recipeId, recipeId)).orderBy(t.recipeItems.position);
  const [meal] = await tx.insert(t.dietMeals).values({ dietId, day, slot, name: r.name, recipeId, kind: "recept", portionFactor: 1 }).returning({ id: t.dietMeals.id });
  await tx.insert(t.dietMealItems).values(
    items.map((i) => ({ mealId: meal.id, ingredientId: i.ingredientId, amount: i.amount, position: i.position, recipeItemId: i.id })),
  );
}

/** The prescription of one meal of a diet, as an order item records it. */
async function dietMeal(tx: Tx, dietId: number, day: Day, slot: Slot) {
  const meal = (await tx.select().from(t.dietMeals).where(eq(t.dietMeals.dietId, dietId))).find((m) => m.day === day && m.slot === slot);
  if (!meal) return null;
  const items = await tx
    .select({ ingredientId: t.dietMealItems.ingredientId, name: t.ingredients.name, unit: t.ingredients.unit, amount: t.dietMealItems.amount, pieces: t.dietMealItems.pieces })
    .from(t.dietMealItems)
    .innerJoin(t.ingredients, eq(t.ingredients.id, t.dietMealItems.ingredientId))
    .where(eq(t.dietMealItems.mealId, meal.id))
    .orderBy(t.dietMealItems.position);
  return {
    name: meal.name,
    recipeId: meal.recipeId,
    snapshot: items.map((i) => ({ ingredientId: i.ingredientId, ingredient: i.name, amount: i.amount, unit: i.unit, ...(i.pieces ? { pieces: i.pieces } : {}) })),
  };
}
