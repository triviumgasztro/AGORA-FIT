"use server";

import { revalidatePath } from "next/cache";
import { liveCustomer } from "@/server/auth/session";
import { cancelMyOrder } from "@/server/dal/orders";

/*
 * The guest's own order actions. The signed-in guest comes from the session cookie, never from the request; the
 * database checks the owner and the admin's cancellation rule again (0026).
 */

export type CancelState = { ok: true; refund: boolean } | { ok: false; error: string } | null;

export async function cancelMyOrderAction(_prev: CancelState, data: FormData): Promise<CancelState> {
  const live = await liveCustomer();
  if (!live) return { ok: false, error: "Az adatbázis nincs beállítva – az előnézetben nincs lemondás." };
  const number = typeof data.get("number") === "string" ? String(data.get("number")) : "";
  const reason = typeof data.get("reason") === "string" ? String(data.get("reason")) : "";
  if (data.get("confirm") !== "1") return { ok: false, error: "A lemondást erősítsd meg." };
  const r = await cancelMyOrder(live.db, live.user, number, reason);
  if (!r.ok) return r;
  revalidatePath("/rendeleseim", "layout");
  revalidatePath("/etrend", "layout");
  revalidatePath("/vezerlopult");
  return { ok: true, refund: r.paymentStatus === "visszateritesre_var" };
}
