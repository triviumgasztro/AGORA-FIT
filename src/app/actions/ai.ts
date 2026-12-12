"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { liveCustomer } from "@/server/auth/session";
import * as ai from "@/server/dal/ai-plan";
import { parseHealthInput, type HealthInput } from "@/server/dal/allergies";
import { getOnboarding } from "@/server/dal/onboarding";
import type { ProfileErrors, ProfileInput, Screening } from "@/lib/ai-planner/targets";

/*
 * Self-service (MI) planning. Public POST endpoints: the guest comes from the session cookie (never from
 * the request), the data access layer checks the role and every pick, and the database checks again.
 */

const NO_DB = "Az adatbázis nincs beállítva – az előnézetben nincs mentés.";
const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const num = (v: FormDataEntryValue | null) => {
  const s = str(v).replace(",", ".");
  return s === "" ? Number.NaN : Number(s);
};

export type ActionState = { ok: true; message?: string } | { ok: false; error: string } | null;

function refresh() {
  revalidatePath("/etrend-tervezo", "layout");
  revalidatePath("/vezerlopult");
  revalidatePath("/etrend", "layout");
  revalidatePath("/rendeles");
  revalidatePath("/profil");
}

/** The guest's path choice (no trainer: self-service planning or ordering only). */
export async function choosePathAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  const live = await liveCustomer();
  if (!live) return { ok: false, error: NO_DB };
  const path = str(data.get("path"));
  if (path === "edzoi") return { ok: false, error: "Edzőhöz az edződ meghívó linkjével vagy ajánlói kódjával kapcsolódhatsz." };
  if (path !== "onallo" && path !== "rendeles") return { ok: false, error: "Válassz a lehetőségek közül." };
  const r = await ai.setMyPath(live.db, live.user, path);
  if (!r.ok) return { ok: false, error: r.error };
  if (path === "onallo" && data.get("consent") === "on") {
    const c = await ai.setAiConsent(live.db, live.user, true);
    if (!c.ok) return { ok: false, error: c.error };
  }
  refresh();
  // Own diet: the questionnaire comes first (the hub, if it is already filled in); ordering only: the menu.
  if (path === "rendeles") redirect("/rendeles");
  redirect((await getOnboarding(live.db, live.user)).needsQuestionnaire ? "/etrend-tervezo/kerdoiv" : "/etrend-tervezo");
}

export async function consentAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  const live = await liveCustomer();
  if (!live) return { ok: false, error: NO_DB };
  const give = str(data.get("give")) === "1";
  if (give && data.get("consent") !== "on") return { ok: false, error: "A folytatáshoz fogadd el az automatikus tervezést." };
  const r = await ai.setAiConsent(live.db, live.user, give);
  if (!r.ok) return { ok: false, error: r.error };
  refresh();
  // With the consent given, a guest still without a questionnaire goes straight on to it.
  if (give && (await getOnboarding(live.db, live.user)).needsQuestionnaire) redirect("/etrend-tervezo/kerdoiv");
  return { ok: true, message: give ? "Hozzájárulás rögzítve." : "A hozzájárulást visszavontad: új étrendet nem tervezünk." };
}

export type ProfileState =
  | { ok: true; risk: false }
  | { ok: true; risk: true; reasons: string[]; closedPlans: number }
  | { ok: false; errors: ProfileErrors }
  | null;

export async function saveProfileAction(_prev: ProfileState, data: FormData): Promise<ProfileState> {
  const live = await liveCustomer();
  if (!live) return { ok: false, errors: { form: NO_DB } };
  const target = str(data.get("targetWeightKg"));
  const input: ProfileInput = {
    sex: str(data.get("sex")) as ProfileInput["sex"],
    age: num(data.get("age")),
    heightCm: num(data.get("heightCm")),
    weightKg: num(data.get("weightKg")),
    targetWeightKg: target === "" ? null : num(data.get("targetWeightKg")),
    goal: str(data.get("goal")) as ProfileInput["goal"],
    pace: (str(data.get("pace")) || "lassu") as ProfileInput["pace"],
    activity: str(data.get("activity")) as ProfileInput["activity"],
    workType: str(data.get("workType")) as ProfileInput["workType"],
    trainingPerWeek: num(data.get("trainingPerWeek")),
    trainingType: (str(data.get("trainingType")) || "nincs") as ProfileInput["trainingType"],
    mealsPerDay: num(data.get("mealsPerDay")),
    dietStyle: (str(data.get("dietStyle")) || "mindenevo") as ProfileInput["dietStyle"],
    likedCategories: data.getAll("liked").map((v) => String(v)).slice(0, 20),
    sports: str(data.get("sports")),
    dislikedRecipes: data.getAll("disliked").map((v) => Number(v)).slice(0, 50),
  };
  const yes = (k: keyof Screening) => str(data.get(`s_${k}`)) === "igen";
  const screening: Screening = {
    pregnancy: yes("pregnancy"),
    chronicDisease: yes("chronicDisease"),
    eatingDisorder: yes("eatingDisorder"),
    medicalDiet: yes("medicalDiet"),
    recentSurgery: yes("recentSurgery"),
    anaphylaxis: yes("anaphylaxis"),
  };
  // Every screening question needs an answer (yes or no); none is stored.
  const unanswered = (["pregnancy", "chronicDisease", "eatingDisorder", "medicalDiet", "recentSurgery", "anaphylaxis"] as const).some(
    (k) => !["igen", "nem"].includes(str(data.get(`s_${k}`))),
  );
  if (unanswered) return { ok: false, errors: { form: "Válaszolj minden egészségügyi kérdésre (igen vagy nem)." } };
  // The allergy step: the allergies page's own input (checked there again), saved in the same transaction.
  let health: HealthInput | undefined;
  if (str(data.get("health")) === "1") {
    const parsed = parseHealthInput({
      allergies: Object.fromEntries(data.getAll("allergy").map((v) => String(v).split(":"))),
      dislikes: data.getAll("avoid").map((v) => Number(v)),
      consent: data.get("healthConsent") === "on",
    });
    if (!parsed) return { ok: false, errors: { form: "Hibás allergiaadatok – nézd át az Allergiák lépést." } };
    health = parsed;
  }
  const r = await ai.saveAiProfile(live.db, live.user, input, screening, health);
  if (!r.ok) return r;
  refresh();
  if (r.risk) return r;
  redirect("/etrend-tervezo?mentve=1");
}

export async function generateAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  const live = await liveCustomer();
  if (!live) return { ok: false, error: NO_DB };
  const r = await ai.generatePlan(live.db, live.user, { weeks: num(data.get("weeks")) });
  if (!r.ok) return { ok: false, error: r.error };
  refresh();
  redirect(`/etrend-tervezo/${r.value}`);
}

/** The editor's small changes: one action, the change named by `op`. */
export async function editPlanAction(_prev: ActionState, data: FormData): Promise<ActionState> {
  const live = await liveCustomer();
  if (!live) return { ok: false, error: NO_DB };
  const op = str(data.get("op"));
  const mealId = num(data.get("mealId"));
  const dietId = num(data.get("dietId"));
  let r: { ok: true } | { ok: false; error: string };
  let message = "";
  switch (op) {
    case "swap":
      r = await ai.swapMeal(live.db, live.user, mealId, num(data.get("recipeId")));
      message = "Étel lecserélve, a grammokat a napodhoz igazítottuk.";
      break;
    case "portion":
      r = await ai.setMealPortion(live.db, live.user, mealId, num(data.get("factor")));
      message = "Adag módosítva.";
      break;
    case "meal":
      r = await ai.regenerateMeal(live.db, live.user, mealId);
      message = "Új étel került az étkezésre.";
      break;
    case "day":
      r = await ai.regenerateDay(live.db, live.user, dietId, str(data.get("day")));
      message = "A napot újraterveztük.";
      break;
    case "activate":
      r = await ai.activatePlan(live.db, live.user, dietId);
      message = "Az étrended aktív: a Hét nézetben látod, és rendelhetsz belőle.";
      break;
    case "close":
      r = await ai.closePlan(live.db, live.user, dietId);
      if (r.ok) {
        refresh();
        redirect("/etrend-tervezo");
      }
      break;
    default:
      return { ok: false, error: "Ismeretlen művelet." };
  }
  if (!r.ok) return { ok: false, error: r.error };
  refresh();
  return { ok: true, message };
}
