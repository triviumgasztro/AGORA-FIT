import { desc, eq } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import * as t from "@/server/db/schema";
import type { AuthUser } from "@/server/auth/core";
import { adminRead, adminWrite, fail, ok, type Result } from "./admin-common";

/*
 * Admin: pricing versions and the cross-contact risk notice (stage 4b).
 * Pricing is versioned: a save is a new row, and exactly one version is in force.
 * Orders keep the version they were priced with. (Placing orders in the database
 * comes in stage 4d; until then the guest screens still show the sample prices.)
 */

type SlotMoney = t.SlotMoney;
const SLOT_KEYS = ["reggeli", "tizorai", "ebed", "uzsonna", "vacsora"] as const;

export interface PricingInput {
  mode: "mintaar" | "alapanyag";
  samplePrices: SlotMoney;
  labourPerSlot: SlotMoney;
  minPricePerSlot: SlotMoney;
  overheadPerPortion: number;
  overheadRate: number;
  profitMode: "haszonkulcs" | "arres";
  profitRate: number;
  vatRate: number | null;
  roundTo: number;
  packagingPerMeal: { komposztalhato: number; visszavalthato: number };
  deliveryFeePerDrop: number;
  minOrderValue: number;
  note: string;
}

const pick = (m: SlotMoney): SlotMoney => ({ reggeli: m.reggeli, tizorai: m.tizorai, ebed: m.ebed, uzsonna: m.uzsonna, vacsora: m.vacsora });
const money = (v: number, max = 100_000) => Number.isInteger(v) && v >= 0 && v <= max;

export function validatePricing(p: PricingInput): string | null {
  if (!["mintaar", "alapanyag"].includes(p.mode)) return "Válassz árazási módot.";
  for (const [label, m] of [["Fix ár", p.samplePrices], ["Munkadíj", p.labourPerSlot], ["Minimumár", p.minPricePerSlot]] as const) {
    if (!SLOT_KEYS.every((k) => money(m[k]))) return `${label}: minden étkezésnél 0 és 100 000 Ft közötti egész szám legyen.`;
  }
  if (p.mode === "mintaar" && !SLOT_KEYS.every((k) => p.samplePrices[k] > 0)) return "Fix áras módban minden étkezésnek legyen ára.";
  if (!money(p.overheadPerPortion, 10_000)) return "Az adagonkénti rezsi 0 és 10 000 Ft közötti egész szám legyen.";
  if (!Number.isFinite(p.overheadRate) || p.overheadRate < 0 || p.overheadRate > 1) return "A rezsiarány 0 és 100% között legyen.";
  if (!["haszonkulcs", "arres"].includes(p.profitMode)) return "Válaszd ki, hogyan számoljuk a hasznot.";
  if (!Number.isFinite(p.profitRate) || p.profitRate < 0 || p.profitRate > 5) return "A haszon 0 és 500% között legyen.";
  if (p.profitMode === "arres" && p.profitRate >= 1) return "Az árrés 100% alatt legyen.";
  if (p.vatRate !== null && (!Number.isFinite(p.vatRate) || p.vatRate < 0 || p.vatRate >= 1)) return "Az ÁFA-kulcs 0 és 100% közé essen, vagy maradjon üresen.";
  if (![1, 5, 10, 50, 100].includes(p.roundTo)) return "Kerekítés: 1, 5, 10, 50 vagy 100 Ft.";
  if (!money(p.packagingPerMeal.komposztalhato, 5_000) || !money(p.packagingPerMeal.visszavalthato, 5_000)) return "A csomagolás díja 0 és 5 000 Ft közötti egész szám legyen.";
  if (!money(p.deliveryFeePerDrop, 20_000)) return "A kiszállítási díj 0 és 20 000 Ft közötti egész szám legyen.";
  if (!money(p.minOrderValue, 100_000)) return "A minimális rendelési érték 0 és 100 000 Ft közötti egész szám legyen.";
  return null;
}

export function listPricingVersions(db: Database, user: AuthUser) {
  return adminRead(db, user, (tx) => tx.select().from(t.pricingSettings).orderBy(desc(t.pricingSettings.id)).limit(20));
}

/** Saves a new version; with `activate` it takes over from the one in force (in one transaction). */
/** Ingredient-based prices need the VAT rate, which is not guessed (D3: to be set with the accountant). */
const VAT_NEEDED = "Az alapanyag-alapú árazás nem aktiválható, amíg az ÁFA-kulcs nincs beállítva (a könyvelővel egyeztetendő). Mentheted aktiválás nélkül.";

export function createPricingVersion(db: Database, user: AuthUser, input: PricingInput, activate: boolean): Promise<Result<number>> {
  const error = validatePricing(input) ?? (activate && input.mode === "alapanyag" && input.vatRate === null ? VAT_NEEDED : null);
  if (error) return Promise.resolve(fail(error));
  return adminWrite(db, user, async (tx) => {
    if (activate) await tx.update(t.pricingSettings).set({ active: false }).where(eq(t.pricingSettings.active, true));
    const [row] = await tx
      .insert(t.pricingSettings)
      .values({
        // Only the known fields: whatever else the caller passes (an id, a date) is ignored.
        mode: input.mode,
        samplePrices: pick(input.samplePrices),
        labourPerSlot: pick(input.labourPerSlot),
        minPricePerSlot: pick(input.minPricePerSlot),
        overheadPerPortion: input.overheadPerPortion,
        overheadRate: input.overheadRate,
        profitMode: input.profitMode,
        profitRate: input.profitRate,
        vatRate: input.vatRate,
        roundTo: input.roundTo,
        packagingPerMeal: { komposztalhato: input.packagingPerMeal.komposztalhato, visszavalthato: input.packagingPerMeal.visszavalthato },
        deliveryFeePerDrop: input.deliveryFeePerDrop,
        minOrderValue: input.minOrderValue,
        note: input.note.trim(),
        active: activate,
        createdBy: user.userId,
      })
      .returning({ id: t.pricingSettings.id });
    return ok(row.id);
  });
}

export function activatePricingVersion(db: Database, user: AuthUser, id: number): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    const [exists] = await tx
      .select({ id: t.pricingSettings.id, mode: t.pricingSettings.mode, vatRate: t.pricingSettings.vatRate })
      .from(t.pricingSettings)
      .where(eq(t.pricingSettings.id, id));
    if (!exists) return fail("Nincs ilyen árazási verzió.");
    if (exists.mode === "alapanyag" && exists.vatRate === null) return fail(VAT_NEEDED);
    await tx.update(t.pricingSettings).set({ active: false }).where(eq(t.pricingSettings.active, true));
    await tx.update(t.pricingSettings).set({ active: true }).where(eq(t.pricingSettings.id, id));
    return ok(id);
  });
}

/* ============================================================ risk notice */

export function listRiskNotices(db: Database, user: AuthUser) {
  return adminRead(db, user, (tx) => tx.select().from(t.riskNotices).orderBy(desc(t.riskNotices.id)));
}

/**
 * A new version of the risk notice. Its wording comes from AGORA and their lawyer (D14 f);
 * nothing is pre-filled. It is a draft until it is activated.
 */
export function createRiskNotice(db: Database, user: AuthUser, input: { version: string; text: string; severeText: string }): Promise<Result<number>> {
  if (!/^[\w.\-]{1,30}$/.test(input.version.trim())) return Promise.resolve(fail("A verzió 1–30 karakter (betű, szám, pont, kötőjel)."));
  if (input.text.trim().length < 50) return Promise.resolve(fail("A tájékoztató szövege legalább 50 karakter legyen."));
  if (input.severeText.trim().length < 30) return Promise.resolve(fail("A súlyos allergiára vonatkozó megerősítés legalább 30 karakter legyen."));
  return adminWrite(db, user, async (tx) => {
    const [row] = await tx
      .insert(t.riskNotices)
      .values({ version: input.version.trim(), text: input.text.trim(), severeText: input.severeText.trim() })
      .returning({ id: t.riskNotices.id });
    return ok(row.id);
  });
}

/** Publishes a version: from now on every order needs its acceptance. Earlier acceptances stay on record. */
export function activateRiskNotice(db: Database, user: AuthUser, id: number): Promise<Result<number>> {
  return adminWrite(db, user, async (tx) => {
    const [n] = await tx.select({ id: t.riskNotices.id }).from(t.riskNotices).where(eq(t.riskNotices.id, id));
    if (!n) return fail("Nincs ilyen tájékoztató.");
    await tx.update(t.riskNotices).set({ active: false }).where(eq(t.riskNotices.active, true));
    await tx.update(t.riskNotices).set({ active: true, publishedAt: new Date() }).where(eq(t.riskNotices.id, id));
    return ok(id);
  });
}

export { SLOT_KEYS };
