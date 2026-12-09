"use server";

import { revalidatePath } from "next/cache";
import { liveCustomer } from "@/server/auth/session";
import { saveMyDeliveryProfile, updateMyProfile } from "@/server/dal/customer";
import { saveMyHealthProfile, type SaveHealthResult } from "@/server/dal/allergies";
import type { DeliveryPreferences } from "@/lib/types";

/*
 * The customer's own settings. Public POST endpoints: the signed-in customer is
 * looked up from the session cookie (never taken from the request body), the data
 * access layer checks the role again, and the database only lets a customer write
 * their own rows.
 */

export type SaveState = { ok: true } | { ok: false; errors: Record<string, string | undefined> } | null;

const NO_DB = { ok: false as const, errors: { form: "Az adatbázis nincs beállítva – az előnézetben nincs mentés." } };
const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function updateProfileAction(_prev: SaveState, data: FormData): Promise<SaveState> {
  const live = await liveCustomer();
  if (!live) return NO_DB;
  // The e-mail field is not read: changing it needs a confirmation e-mail, which is not available yet.
  const result = await updateMyProfile(live.db, live.user, {
    lastName: str(data.get("lastName")),
    firstName: str(data.get("firstName")),
    phone: str(data.get("phone")),
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function saveDeliveryAction(input: unknown): Promise<SaveState> {
  const live = await liveCustomer();
  if (!live) return NO_DB;
  // Rebuild the value from known fields only; anything else in the request is ignored.
  const v = (input ?? {}) as Record<string, unknown>;
  const a = (v.address ?? {}) as Record<string, unknown>;
  const value = {
    mode: str(v.mode),
    address: { postalCode: str(a.postalCode), city: str(a.city), street: str(a.street), note: str(a.note) },
    timeSlotId: str(v.timeSlotId),
    frequency: str(v.frequency),
    packaging: str(v.packaging),
  } as DeliveryPreferences; // validated (unknown options refused) by the data access layer
  const result = await saveMyDeliveryProfile(live.db, live.user, value);
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? result : { ok: false, errors: { ...result.errors } };
}

/** The guest's allergies, intolerances and avoided ingredients (package 2). The database re-checks future orders. */
export async function saveHealthAction(input: unknown): Promise<SaveHealthResult> {
  const live = await liveCustomer();
  if (!live) return { ok: false, errors: [NO_DB.errors.form] };
  const result = await saveMyHealthProfile(live.db, live.user, input);
  if (result.ok) {
    revalidatePath("/profil", "layout");
    revalidatePath("/rendeles");
    revalidatePath("/rendeleseim", "layout");
  }
  return result;
}
