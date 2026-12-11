"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import type { AuthUser } from "@/server/auth/core";
import type { Database } from "@/server/db/connect";
import { ForbiddenError } from "@/server/dal/access";
import type { Result } from "@/server/dal/admin-common";
import * as D from "@/server/dal/trainer-diets";
import { sendInvite } from "@/server/dal/trainer";
import { scheduleDelivery } from "@/server/notifications/schedule";
import { siteOrigin } from "@/server/site";
import type { AdminFormState } from "./admin";

/*
 * The trainer's screens' single server action (stage 4c). Like every server action it is
 * a public POST endpoint: it checks the trainer role on every call, accepts only the
 * operations listed below and builds the input from known fields only. The data
 * functions check that the guest and the diet are the trainer's own, and the database
 * checks it all again (row-level security, the meal trigger).
 */

const str = (d: FormData, k: string) => {
  const v = d.get(k);
  return typeof v === "string" ? v.slice(0, 2_000) : "";
};
/** "1 234,5" → 1234.5; empty → NaN (refused by the data functions). */
const num = (d: FormData, k: string) => {
  const s = str(d, k).replace(/\s/g, "").replace(",", ".");
  return s === "" ? Number.NaN : Number(s);
};
const int = (d: FormData, k: string) => {
  const n = num(d, k);
  return Number.isInteger(n) ? n : Number.NaN;
};
const id = (d: FormData, k = "id") => {
  const n = Number(str(d, k));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

const dietInput = (d: FormData): D.DietInput => ({
  title: str(d, "title"),
  validFrom: str(d, "validFrom"),
  validTo: str(d, "validTo"),
  targetKcal: int(d, "targetKcal"),
  targetProtein: int(d, "targetProtein"),
  targetCarbs: int(d, "targetCarbs"),
  targetFat: int(d, "targetFat"),
});

/** Item amounts posted as amount_<itemId>. */
const amounts = (d: FormData) => {
  const out: Record<number, number> = {};
  for (const [k] of d.entries()) {
    const m = /^amount_(\d{1,9})$/.exec(k);
    if (m) out[Number(m[1])] = num(d, k);
  }
  return out;
};

type Reply = { result: Result<unknown>; message: string; goTo?: (value: unknown) => string };
type Op = (db: Database, user: AuthUser, d: FormData) => Promise<Reply>;
const saved = (result: Result<unknown>, message = "Mentve."): Reply => ({ result, message });

const STATUS_MESSAGE = {
  jovahagyva: "Közzétéve: a vendég mostantól látja.",
  piszkozat: "Visszavonva: a vendég nem látja, amíg újra közzé nem teszed.",
  lejart: "Archiválva.",
} as const;

const OPS: Record<string, Op> = {
  "diet.create": async (db, u, d) => ({
    result: await D.createDiet(db, u, id(d, "customerId"), dietInput(d)),
    message: "Létrehozva.",
    goTo: (v) => `/edzo/etrendek/${v}`,
  }),
  "diet.update": async (db, u, d) => saved(await D.updateDiet(db, u, id(d), dietInput(d))),
  "diet.status": async (db, u, d) => {
    const status = str(d, "status") as keyof typeof STATUS_MESSAGE;
    return saved(await D.setDietStatus(db, u, id(d), status), STATUS_MESSAGE[status] ?? "Mentve.");
  },
  "diet.copy": async (db, u, d) => ({
    result: await D.copyDiet(db, u, id(d), { title: str(d, "title"), validFrom: str(d, "validFrom"), validTo: str(d, "validTo") }),
    message: "Másolat kész.",
    goTo: (v) => `/edzo/etrendek/${v}`,
  }),
  "diet.copyDay": async (db, u, d) => {
    const r = await D.copyDay(db, u, id(d), str(d, "from"), d.getAll("to").map(String));
    const v = r.ok ? r.value : null;
    return saved(r, v ? `${v.copied} étkezés átmásolva${v.skipped ? `, ${v.skipped} kihagyva (ott már volt étel)` : ""}.` : "");
  },
  "meal.copy": async (db, u, d) => {
    const r = await D.copyMealToDays(db, u, id(d), d.getAll("to").map(String));
    const v = r.ok ? r.value : null;
    return saved(r, v ? `${v.copied} napra átmásolva${v.skipped ? `, ${v.skipped} nap kihagyva (ott már volt étel)` : ""}.` : "");
  },
  "meal.recipe": async (db, u, d) =>
    saved(
      await D.addRecipeMeal(db, u, id(d, "dietId"), { day: str(d, "day"), slot: str(d, "slot"), recipeId: id(d, "recipeId"), portionFactor: num(d, "portionFactor") }),
      "Hozzáadva.",
    ),
  "meal.composed": async (db, u, d) =>
    saved(
      await D.addComposedMeal(db, u, id(d, "dietId"), {
        day: str(d, "day"),
        slot: str(d, "slot"),
        name: str(d, "name"),
        ingredientId: id(d, "ingredientId"),
        amount: num(d, "amount"),
      }),
      "Hozzáadva.",
    ),
  "meal.update": async (db, u, d) => saved(await D.updateMeal(db, u, id(d), { name: d.has("name") ? str(d, "name") : undefined, amounts: amounts(d) })),
  "meal.portion": async (db, u, d) => saved(await D.setPortion(db, u, id(d), num(d, "portionFactor"))),
  "meal.remove": async (db, u, d) => saved(await D.removeMeal(db, u, id(d)), "Törölve."),
  "component.add": async (db, u, d) => saved(await D.addComponent(db, u, id(d, "mealId"), { ingredientId: id(d, "ingredientId"), amount: num(d, "amount") }), "Hozzáadva."),
  "invite.send": async (db, u, d) =>
    saved(await sendInvite(db, u, str(d, "email"), await siteOrigin()), "Meghívó elküldve (Preview módban az AGORA értesítésnaplójába kerül, valódi levél nem megy ki)."),
  "component.remove": async (db, u, d) => saved(await D.removeComponent(db, u, id(d)), "Törölve."),
};

export async function trainerAction(_prev: AdminFormState, data: FormData): Promise<AdminFormState> {
  const db = getDb();
  if (!db) return { ok: false, message: "Az adatbázis nincs beállítva.", at: Date.now() };
  const user = await requireUser("edzo");
  const op = OPS[str(data, "op")];
  if (!op) return { ok: false, message: "Ismeretlen művelet.", at: Date.now() };
  let reply: Reply;
  try {
    reply = await op(db, user, data);
  } catch (e) {
    // Not the trainer's guest or diet: say so, without details.
    if (e instanceof ForbiddenError) return { ok: false, message: e.message, at: Date.now() };
    throw e;
  }
  if (!reply.result.ok) return { ok: false, message: reply.result.error, at: Date.now() };
  // Publishing a diet or inviting someone queues a notification: deliver it after the reply.
  scheduleDelivery(db);
  revalidatePath("/edzo", "layout");
  if (reply.goTo) redirect(reply.goTo(reply.result.value));
  return { ok: true, message: reply.message, at: Date.now() };
}
