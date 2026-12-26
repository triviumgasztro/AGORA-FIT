"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { ALLERGENS, type Allergen } from "@/server/db/schema";
import { assignTrainer } from "@/server/dal/admin";
import type { Result } from "@/server/dal/admin-common";
import * as K from "@/server/dal/admin-kinalat";
import * as E from "@/server/dal/admin-edzok";
import * as A from "@/server/dal/admin-arak";
import * as R from "@/server/dal/admin-orders";
import * as H from "@/server/dal/admin-holds";
import * as N from "@/server/dal/notifications";
import * as V from "@/server/dal/admin-refunds";
import * as M from "@/server/dal/admin-retention";
import * as AI from "@/server/dal/admin-ai";
import * as D from "@/server/dal/admin-discounts";
import * as UP from "@/server/dal/diet-uploads";
import { scheduleDelivery } from "@/server/notifications/schedule";

/*
 * The admin screens' single server action (stage 4b). It is a public POST endpoint like
 * every server action: it signs nothing in, it checks the admin role on every call
 * (requireUser, and the data functions check again), accepts only the operations listed
 * below, and builds the input from known fields only. The database enforces the rules a
 * third time. Results come back as a short message for the form.
 */

export type AdminFormState = {
  ok: boolean;
  message: string;
  /** Shown once, e.g. a temporary password. Never stored in readable form. */
  secret?: string;
  /** Changes on every reply, so the form can react to repeated results. */
  at: number;
} | null;

/* ----------------------------------------------------------- parsing */

const str = (d: FormData, k: string) => {
  const v = d.get(k);
  return typeof v === "string" ? v.slice(0, 10_000) : "";
};
/** "1 234,5" → 1234.5; empty → NaN (refused by the data functions). */
const num = (d: FormData, k: string) => {
  const s = str(d, k).replace(/\s/g, "").replace(",", ".");
  return s === "" ? Number.NaN : Number(s);
};
const optNum = (d: FormData, k: string) => (str(d, k).trim() === "" ? null : num(d, k));
const int = (d: FormData, k: string) => {
  const n = num(d, k);
  return Number.isInteger(n) ? n : Number.NaN;
};
const optInt = (d: FormData, k: string) => (str(d, k).trim() === "" ? null : int(d, k));
const bool = (d: FormData, k: string) => d.get(k) === "on" || d.get(k) === "true";
const discountInput = (d: FormData): D.DiscountRuleInput => ({
  label: str(d, "label"),
  amount: num(d, "amount"),
  active: bool(d, "active"),
  validFrom: str(d, "validFrom") || null,
  validTo: str(d, "validTo") || null,
  priority: str(d, "priority").trim() === "" ? 50 : int(d, "priority"),
  maxUses: optInt(d, "maxUses"),
  maxUsesPerCustomer: optInt(d, "maxUsesPerCustomer"),
  minBasket: optInt(d, "minBasket"),
  minDaysPerWeek: optInt(d, "minDaysPerWeek"),
  minMealsPerDay: optInt(d, "minMealsPerDay"),
  combinableWith: d.getAll("combinableWith").filter((v): v is string => typeof v === "string"),
});
const id = (d: FormData, k = "id") => {
  const n = Number(str(d, k));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const optDate = (d: FormData, k: string) => (str(d, k).trim() === "" ? null : str(d, k).trim());
const list = (d: FormData, k: string) => str(d, k).split(",");
/** Percent field ("10" or "10,5") → fraction. */
const pct = (d: FormData, k: string) => num(d, k) / 100;
const optPct = (d: FormData, k: string) => (str(d, k).trim() === "" ? null : pct(d, k));
const allergens = (d: FormData): Allergen[] | null =>
  bool(d, "allergensFilled") ? ALLERGENS.filter((a) => d.getAll("allergens").includes(a)) : null;
const slotMoney = (d: FormData, prefix: string) => ({
  reggeli: int(d, `${prefix}.reggeli`),
  tizorai: int(d, `${prefix}.tizorai`),
  ebed: int(d, `${prefix}.ebed`),
  uzsonna: int(d, `${prefix}.uzsonna`),
  vacsora: int(d, `${prefix}.vacsora`),
});

const ingredientInput = (d: FormData): K.IngredientInput => ({
  slug: str(d, "slug").trim() || K.slugify(str(d, "name")),
  name: str(d, "name"),
  unit: str(d, "unit") === "ml" ? "ml" : "g",
  category: str(d, "category"),
  kcal: num(d, "kcal"),
  protein: num(d, "protein"),
  carbs: num(d, "carbs"),
  fat: num(d, "fat"),
  pieceWeight: optNum(d, "pieceWeight"),
  purchasePricePerKg: optNum(d, "purchasePricePerKg"),
  yieldFactor: num(d, "yieldFactor"),
  allergens: allergens(d),
  amountBasis: str(d, "amountBasis") === "nyers" ? "nyers" : "kesz",
  standalone: bool(d, "standalone"),
  dietTags: list(d, "dietTags"),
  active: bool(d, "active"),
});

const recipeInput = (d: FormData): K.RecipeInput => ({
  name: str(d, "name"),
  slot: str(d, "slot") as K.Slot,
  description: str(d, "description"),
  preparation: str(d, "preparation"),
  shelfLifeDays: optInt(d, "shelfLifeDays"),
  storageNote: str(d, "storageNote"),
  dietTags: list(d, "dietTags"),
  active: bool(d, "active"),
});

const pricingInput = (d: FormData): A.PricingInput => ({
  mode: str(d, "mode") === "alapanyag" ? "alapanyag" : "mintaar",
  samplePrices: slotMoney(d, "samplePrices"),
  labourPerSlot: slotMoney(d, "labourPerSlot"),
  minPricePerSlot: slotMoney(d, "minPricePerSlot"),
  overheadPerPortion: int(d, "overheadPerPortion"),
  overheadRate: pct(d, "overheadRate"),
  profitMode: str(d, "profitMode") === "arres" ? "arres" : "haszonkulcs",
  profitRate: pct(d, "profitRate"),
  vatRate: optPct(d, "vatRate"),
  roundTo: int(d, "roundTo"),
  packagingPerMeal: { komposztalhato: int(d, "packaging.komposztalhato"), visszavalthato: int(d, "packaging.visszavalthato") },
  deliveryFeePerDrop: int(d, "deliveryFeePerDrop"),
  minOrderValue: int(d, "minOrderValue"),
  note: str(d, "note"),
});

/* ----------------------------------------------------------- operations */

type Db = NonNullable<ReturnType<typeof getDb>>;
type User = Awaited<ReturnType<typeof requireUser>>;
type Reply = { result: Result<unknown>; message: string; goTo?: (value: unknown) => string; secret?: (value: unknown) => string };
type Op = (db: Db, user: User, d: FormData) => Promise<Reply>;

const saved = (result: Result<unknown>, message = "Mentve."): Reply => ({ result, message });

const OPS: Record<string, Op> = {
  // ingredients
  "ingredient.save": async (db, user, d) => {
    const existing = id(d) || null;
    const result = await K.saveIngredient(db, user, existing, ingredientInput(d));
    return { result, message: "Az alapanyag mentve.", goTo: existing ? undefined : (v) => `/admin/alapanyagok/${v}` };
  },
  // recipes
  "recipe.save": async (db, user, d) => {
    const existing = id(d) || null;
    const result = await K.saveRecipe(db, user, existing, recipeInput(d));
    return { result, message: "A recept mentve.", goTo: existing ? undefined : (v) => `/admin/receptek/${v}` };
  },
  "recipe.status": async (db, user, d) => {
    const status = str(d, "status") as "piszkozat" | "jovahagyva" | "archivalt";
    const words = { piszkozat: "Visszaállítva piszkozatba.", jovahagyva: "A recept jóváhagyva.", archivalt: "A recept archiválva." };
    return saved(await K.setRecipeStatus(db, user, id(d), status), words[status] ?? "Mentve.");
  },
  "recipe.item.add": async (db, user, d) =>
    saved(
      await K.addRecipeItem(db, user, id(d, "recipeId"), {
        ingredientId: id(d, "ingredientId"),
        amount: num(d, "amount"),
        minAmount: optNum(d, "minAmount"),
        maxAmount: optNum(d, "maxAmount"),
      }),
      "Összetevő hozzáadva.",
    ),
  "recipe.item.update": async (db, user, d) =>
    saved(await K.updateRecipeItem(db, user, id(d), { amount: num(d, "amount"), minAmount: optNum(d, "minAmount"), maxAmount: optNum(d, "maxAmount") })),
  "recipe.item.remove": async (db, user, d) => saved(await K.removeRecipeItem(db, user, id(d)), "Összetevő törölve."),
  "crossContact.save": async (db, user, d) =>
    saved(
      await K.saveCrossContact(db, user, id(d, "recipeId"), {
        allergen: str(d, "allergen") as Allergen,
        risk: str(d, "risk") as K.CrossContactInput["risk"],
        source: str(d, "source") as K.CrossContactInput["source"],
        reason: str(d, "reason"),
      }),
      "Keresztszennyeződési bejegyzés mentve.",
    ),
  "crossContact.delete": async (db, user, d) => saved(await K.deleteCrossContact(db, user, id(d)), "Bejegyzés törölve."),
  "ingredientCrossContact.save": async (db, user, d) =>
    saved(
      await K.saveIngredientCrossContact(db, user, id(d, "ingredientId"), {
        allergen: str(d, "allergen") as Allergen,
        risk: str(d, "risk") as K.CrossContactInput["risk"],
        source: str(d, "source") as K.CrossContactInput["source"],
        reason: str(d, "reason"),
      }),
      "Keresztszennyeződési bejegyzés mentve.",
    ),
  "ingredientCrossContact.delete": async (db, user, d) => saved(await K.deleteIngredientCrossContact(db, user, id(d)), "Bejegyzés törölve."),
  "assessment.create": async (db, user, d) =>
    saved(
      await K.createAssessment(db, user, id(d, "recipeId"), {
        allergen: str(d, "allergen") as Allergen,
        hazards: str(d, "hazards"),
        measures: str(d, "measures"),
        residualRisk: str(d, "residualRisk"),
        documents: str(d, "documents")
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => ({ name: line.slice(0, 200), ref: "" })),
      }),
      "Az értékelés elkészült. Egy másik adminnak kell jóváhagynia.",
    ),
  "assessment.approve": async (db, user, d) =>
    saved(await K.approveAssessment(db, user, id(d), { orderable: bool(d, "orderable"), validUntil: str(d, "validUntil") }), "Az értékelés jóváhagyva."),
  "assessment.revoke": async (db, user, d) => saved(await K.revokeAssessment(db, user, id(d), str(d, "reason")), "Az értékelés visszavonva."),
  // catalogs
  "catalog.save": async (db, user, d) => {
    const existing = id(d) || null;
    const result = await K.saveCatalog(db, user, existing, { name: str(d, "name"), description: str(d, "description"), active: bool(d, "active") });
    return { result, message: "A kínálat mentve.", goTo: existing ? undefined : (v) => `/admin/kinalatok/${v}` };
  },
  "catalog.recipe.add": async (db, user, d) => saved(await K.addCatalogRecipe(db, user, id(d, "catalogId"), id(d, "recipeId"), optInt(d, "price")), "Recept hozzáadva."),
  "catalog.recipe.price": async (db, user, d) => saved(await K.setCatalogRecipePrice(db, user, id(d, "catalogId"), id(d, "recipeId"), optInt(d, "price")), "Ár mentve."),
  "catalog.recipe.remove": async (db, user, d) => saved(await K.removeCatalogRecipe(db, user, id(d, "catalogId"), id(d, "recipeId")), "Recept eltávolítva."),
  "catalog.ingredient.add": async (db, user, d) =>
    saved(
      await K.addCatalogIngredient(db, user, id(d, "catalogId"), { ingredientId: id(d, "ingredientId"), minAmount: num(d, "minAmount"), maxAmount: num(d, "maxAmount") }),
      "Alapanyag hozzáadva.",
    ),
  "catalog.ingredient.remove": async (db, user, d) => saved(await K.removeCatalogIngredient(db, user, id(d, "catalogId"), id(d, "ingredientId")), "Alapanyag eltávolítva."),
  "catalog.trainer.add": async (db, user, d) => saved(await K.assignCatalogToTrainer(db, user, id(d, "catalogId"), id(d, "trainerId")), "Kínálat kiosztva."),
  "catalog.trainer.remove": async (db, user, d) => saved(await K.unassignCatalogFromTrainer(db, user, id(d, "catalogId"), id(d, "trainerId")), "Kiosztás visszavonva."),
  // trainers
  "trainer.create": async (db, user, d) => ({
    result: await E.createTrainer(db, user, {
      email: str(d, "email"),
      lastName: str(d, "lastName"),
      firstName: str(d, "firstName"),
      displayName: str(d, "displayName"),
      title: str(d, "title"),
      code: str(d, "code"),
    }),
    message: "Az edzői fiók elkészült. Az ideiglenes jelszót most add át személyesen – később nem jelenik meg újra.",
    secret: (v) => (v as { temporaryPassword: string }).temporaryPassword,
  }),
  "trainer.update": async (db, user, d) =>
    saved(
      await E.updateTrainer(db, user, id(d), { lastName: str(d, "lastName"), firstName: str(d, "firstName"), displayName: str(d, "displayName"), title: str(d, "title") }),
    ),
  "trainer.active": async (db, user, d) =>
    saved(await E.setTrainerActive(db, user, id(d), bool(d, "active")), bool(d, "active") ? "Az edzői fiók újra aktív." : "Az edzői fiók letiltva, kijelentkeztettük."),
  "trainer.resetPassword": async (db, user, d) => ({
    result: await E.resetTrainerPassword(db, user, id(d)),
    message: "Új ideiglenes jelszó. Az edzőt kijelentkeztettük; első belépéskor újat kell választania.",
    secret: (v) => (v as { temporaryPassword: string }).temporaryPassword,
  }),
  "trainer.code.add": async (db, user, d) => saved(await E.addTrainerCode(db, user, id(d, "trainerId"), str(d, "code")), "Ajánlói kód hozzáadva."),
  "trainer.code.active": async (db, user, d) => saved(await E.setTrainerCodeActive(db, user, id(d), bool(d, "active"))),
  "trainer.coupon.create": async (db, user, d) =>
    saved(
      await E.createTrainerCoupon(db, user, id(d, "trainerId"), {
        code: str(d, "code"),
        label: str(d, "label"),
        rate: pct(d, "percent"),
        validFrom: optDate(d, "validFrom"),
        validTo: optDate(d, "validTo"),
        maxUses: optInt(d, "maxUses"),
        maxUsesPerCustomer: optInt(d, "maxUsesPerCustomer"),
      }),
      "Kupon létrehozva.",
    ),
  "trainer.coupon.active": async (db, user, d) => saved(await E.setCouponActive(db, user, id(d), bool(d, "active"))),
  // guests
  "guest.trainer": async (db, user, d) => {
    const trainerId = id(d, "trainerId") || null;
    const r = await assignTrainer(db, user, id(d, "customerId"), trainerId, str(d, "reason"));
    return saved(r.ok ? { ok: true, value: undefined } : { ok: false, error: r.error }, "Az edzőhozzárendelés mentve.");
  },
  "guest.active": async (db, user, d) =>
    saved(await R.setGuestActive(db, user, id(d, "customerId"), bool(d, "active")), bool(d, "active") ? "A fiók újra aktív." : "A fiók felfüggesztve; a vendéget kijelentkeztettük."),
  // kitchen accounts (never admin accounts)
  "kitchen.create": async (db, user, d) => ({
    result: await R.createKitchenAccount(db, user, { email: str(d, "email"), lastName: str(d, "lastName"), firstName: str(d, "firstName") }),
    message: "A konyhai fiók elkészült. Az ideiglenes jelszót most add át személyesen – később nem jelenik meg újra.",
    secret: (v) => (v as { temporaryPassword: string }).temporaryPassword,
  }),
  "kitchen.active": async (db, user, d) => saved(await R.setKitchenAccountActive(db, user, id(d), bool(d, "active")), bool(d, "active") ? "A fiók újra aktív." : "A fiók letiltva; kijelentkeztettük."),
  "kitchen.resetPassword": async (db, user, d) => ({
    result: await R.resetKitchenPassword(db, user, id(d)),
    message: "Új ideiglenes jelszó – add át személyesen; első belépéskor cserélni kell.",
    secret: (v) => (v as { temporaryPassword: string }).temporaryPassword,
  }),
  // notifications (package 6)
  "notifications.deliver": async (db, u) => {
    const r = await N.deliverNow(db, u);
    return { result: r, message: r.ok ? `${r.value.processed} értesítés feldolgozva${r.value.failed ? `, ${r.value.failed} hibás` : ""}.` : "" };
  },
  // orders
  "order.status": async (db, user, d) => saved(await R.setOrderStatus(db, user, id(d), str(d, "to"), str(d, "note")), "Az állapot mentve és naplózva."),
  "order.cancel": async (db, user, d) => saved(await R.cancelOrder(db, user, id(d), str(d, "reason")), "A rendelés lemondva; a tételei nem kerülnek gyártásba."),
  // the guest's own cancellation (0026): the database requires the deadline to switch it on, and a basis
  "order.guestCancel": async (db, user, d) =>
    saved(
      await R.setGuestCancelSettings(db, user, {
        enabled: bool(d, "enabled"),
        minDaysBefore: optInt(d, "minDaysBefore"),
        cutoffTime: str(d, "cutoffTime") || null,
        allowConfirmed: bool(d, "allowConfirmed"),
        allowPaid: bool(d, "allowPaid"),
        allowPartial: bool(d, "allowPartial"),
        basis: str(d, "basis"),
      }),
      "A lemondási szabály mentve és naplózva.",
    ),
  // 0031: one day of an order, by an admin (any time on or before the day, with a reason)
  "order.cancelDay": async (db, user, d) => {
    const r = await R.cancelOrderDay(db, user, id(d), str(d, "day"), str(d, "reason"));
    return saved(r, r.ok && r.value.orderCancelled ? "A nap lemondva; a rendelésnek nem maradt élő tétele, ezért a rendelés is lemondva." : "A nap lemondva és naplózva; a konyha nem készíti el.");
  },
  "order.payment": async (db, user, d) => saved(await R.setPaymentStatus(db, user, id(d), str(d, "to"), str(d, "note")), "A fizetési állapot rögzítve."),
  // held order lines (0018, 0019): the database decides whether a release is allowed
  "hold.release": async (db, user, d) => saved(await H.releaseHeldItem(db, user, id(d), str(d, "note")), "A tétel feloldva: visszakerült a konyhai gyártásba."),
  "hold.cancel": async (db, user, d) => {
    const result = await H.cancelHeldItem(db, user, id(d), str(d, "note"));
    const v = result.ok ? result.value : null;
    const message = [
      "A tétel lemondva; a konyha nem készíti el.",
      v?.paid ? "A rendelés ki van fizetve: a visszatérítést a rendelés oldalán készítheted elő (pénzmozgás nélkül, kézzel teljesítve)." : "",
      v?.activeLeft === 0 ? "A rendelésnek nincs több elkészítendő tétele: a teljes rendelést a rendelés oldalán mondhatod le." : "",
    ]
      .filter(Boolean)
      .join(" ");
    return { result, message };
  },
  // swap and refunds (0022): the database checks the deadline, the menu, the meal and the guest's allergies
  "item.swap": async (db, user, d) => {
    const result = await H.swapOrderItem(db, user, id(d), int(d, "recipeId"), str(d, "note"));
    const diff = result.ok ? result.value.difference : null;
    const message = [
      "Az étel kicserélve; a vendég értesítést kap. A rendelés ára nem változott.",
      diff ? `Az étlapi árkülönbözet ${diff > 0 ? "+" : "−"}${Math.abs(diff).toLocaleString("hu-HU")} Ft – rögzítve, nincs felszámítva.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    return { result, message };
  },
  "refund.prepare": async (db, user, d) =>
    saved(
      await V.prepareRefund(db, user, id(d), optInt(d, "itemId"), int(d, "amount"), str(d, "reason")),
      "Visszatérítés előkészítve. Pénz nem mozdult: a visszautalás után jelöld teljesítettnek.",
    ),
  "refund.close": async (db, user, d) =>
    saved(
      await V.closeRefund(db, user, id(d), str(d, "outcome") === "teljesitve", str(d, "method"), str(d, "note")),
      str(d, "outcome") === "teljesitve" ? "A visszatérítés teljesítettként rögzítve; a vendég értesítést kap." : "A visszatérítés elvetve.",
    ),
  // retention (0022): records the decision only; nothing is deleted
  "retention.set": async (db, user, d) =>
    saved(
      // An empty period means "no decision": the action chosen in the same form goes with it.
      await M.setRetention(db, user, str(d, "kind"), optInt(d, "months"), str(d, "note"), optInt(d, "months") === null ? null : str(d, "action") || null),
      "A megőrzési szabály tervezetként rögzítve és naplózva. Adat nem törlődött.",
    ),
  // 0029: approval of a complete draft, and the logged dry run – neither deletes anything
  "retention.approve": async (db, user, d) =>
    saved(await M.approveRetention(db, user, str(d, "kind")), "A megőrzési szabály jóváhagyva és naplózva. Automatikus törlés nem indul."),
  "retention.dryRun": async (db, user) => {
    const result = await M.retentionDryRun(db, user);
    const hit = result.ok
      ? result.value.filter((x) => x.older !== null).map((x) => `${M.RETENTION_LABEL[x.kind as M.RetentionKind] ?? x.kind}: ${x.older}`)
      : [];
    return saved(
      result,
      `Próbafuttatás naplózva. Adat nem törlődött.${hit.length ? ` A szabályok ma ennyi bejegyzést érintenének – ${hit.join("; ")}.` : " Egyik adatkörnek sincs megőrzési ideje."}`,
    );
  },
  // the MI targets' professional review (0025): the database checks the role, the basis and the state
  "aiReview.settings": async (db, user, d) => {
    const result = await AI.setAiReviewSettings(db, user, optInt(d, "kcalMin"), optInt(d, "kcalMax"), str(d, "basis"));
    return { result, message: `A tartomány rögzítve és naplózva. Újraértékelt kérdőívek: ${result.ok ? result.value : 0}.` };
  },
  "aiReview.decide": async (db, user, d) =>
    saved(
      await AI.decideAiTargets(db, user, int(d, "customerId"), str(d, "decision") === "jovahagy", str(d, "basis")),
      str(d, "decision") === "jovahagy" ? "A célértéket jóváhagytad; a vendég tervezhet." : "A célértéket elutasítottad; a vendég nem tervezhet vele.",
    ),
  // the guest's uploaded diet (0028): review only – never a diet or an approval by itself
  "dietUpload.review": async (db, user, d) =>
    saved(
      await UP.reviewDietUpload(db, user, id(d), str(d, "next") as UP.ReviewStatus, str(d, "note"), str(d, "dietId") ? id(d, "dietId") || -1 : null),
      "A feltöltés állapota mentve és naplózva; a vendég értesítést kap a fiókjában.",
    ),
  // discount rules (0027): the database logs every change with the basis; D8 (no stacking) stays
  "discount.update": async (db, user, d) => saved(await D.updateDiscountRule(db, user, id(d), discountInput(d), str(d, "basis")), "A kedvezményszabály mentve és naplózva; csak az új rendelésekre hat."),
  "discount.create": async (db, user, d) =>
    saved(
      await D.createDiscountRule(
        db,
        user,
        str(d, "type") as "kupon" | "napi",
        str(d, "kind") as "szazalek" | "fix",
        str(d, "code") || null,
        discountInput(d),
        str(d, "basis"),
      ),
      "Az új kedvezményszabály létrejött és naplózva.",
    ),
  // pricing and risk notice
  "pricing.create": async (db, user, d) =>
    saved(await A.createPricingVersion(db, user, pricingInput(d), bool(d, "activate")), bool(d, "activate") ? "Új árazási verzió mentve és érvénybe léptetve." : "Új árazási verzió mentve."),
  "pricing.activate": async (db, user, d) => saved(await A.activatePricingVersion(db, user, id(d)), "Ez a verzió van érvényben."),
  "risk.create": async (db, user, d) =>
    saved(await A.createRiskNotice(db, user, { version: str(d, "version"), text: str(d, "text"), severeText: str(d, "severeText") }), "A tájékoztató új verziója mentve (még nem érvényes)."),
  "risk.activate": async (db, user, d) => saved(await A.activateRiskNotice(db, user, id(d)), "A tájékoztató közzétéve: mostantól minden rendelésnél ezt kell elfogadni."),
};

export async function adminAction(_prev: AdminFormState, data: FormData): Promise<AdminFormState> {
  const db = getDb();
  if (!db) return { ok: false, message: "Az adatbázis nincs beállítva.", at: Date.now() };
  const user = await requireUser("admin");
  const op = OPS[str(data, "op")];
  if (!op) return { ok: false, message: "Ismeretlen művelet.", at: Date.now() };

  const reply = await op(db, user, data);
  if (!reply.result.ok) return { ok: false, message: reply.result.error, at: Date.now() };
  // An order's state change queues the guest's notification (database trigger): deliver it after the reply.
  scheduleDelivery(db);
  revalidatePath("/admin", "layout");
  if (reply.goTo) redirect(reply.goTo(reply.result.value));
  return { ok: true, message: reply.message, secret: reply.secret?.(reply.result.value), at: Date.now() };
}
