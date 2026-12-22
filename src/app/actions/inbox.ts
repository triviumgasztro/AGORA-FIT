"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import { markNotificationsRead } from "@/server/dal/notifications";

/**
 * Marks the signed-in user's own notifications read (one, or all of them). Any role; the database only ever
 * touches the caller's own rows, whatever ids are posted.
 */
export async function markNotificationsReadAction(data: FormData): Promise<void> {
  const db = getDb();
  if (!db) return;
  const user = await requireUser();
  const raw = String(data.get("ids") ?? "");
  const ids = raw === "all" ? null : raw.split(",").map((x) => Number(x));
  await markNotificationsRead(db, user, ids);
  revalidatePath("/", "layout");
}
