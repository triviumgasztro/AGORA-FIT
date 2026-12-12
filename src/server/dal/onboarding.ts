import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { withContext } from "@/server/db/context";
import { contextOf, type AuthUser } from "@/server/auth/core";
import { assertRole } from "./access";

/*
 * Where a new guest stands after registration (docs/regisztracio-kerdoiv.md): the path they chose, and
 * whether the questionnaire still has to be filled in. A guest who chose their own (MI) diet cannot use the
 * guest screens until it is done – they may still switch to "ordering only" on the planner's page.
 */

export interface Onboarding {
  path: "edzoi" | "onallo" | "rendeles" | null;
  hasTrainer: boolean;
  /** The trainer's name the guest gave at registration (trainer path), if any. */
  requestedTrainerName: string | null;
  /** Own (MI) diet chosen, no trainer, and no questionnaire saved yet. */
  needsQuestionnaire: boolean;
}

export function getOnboarding(db: Database, user: AuthUser): Promise<Onboarding> {
  assertRole(user, "ugyfel");
  const ctx = contextOf(user);
  return withContext(db, ctx, async (tx) => {
    // The guest's own row only (row-level security): one small read.
    const r = await tx.execute(sql`
      select c.path::text as path, c.trainer_id is not null as has_trainer, c.requested_trainer_name as requested,
        exists (select 1 from ai_profiles p where p.customer_id = c.id) as has_profile
      from customers c where c.id = app_customer_id()`);
    const row = r.rows[0] as { path: Onboarding["path"]; has_trainer: boolean; requested: string | null; has_profile: boolean } | undefined;
    if (!row) return { path: null, hasTrainer: false, requestedTrainerName: null, needsQuestionnaire: false };
    return {
      path: row.path,
      hasTrainer: row.has_trainer,
      requestedTrainerName: row.requested,
      needsQuestionnaire: row.path === "onallo" && !row.has_trainer && !row.has_profile,
    };
  });
}

/** Said when an order is attempted before the questionnaire (the screens redirect before that). */
export const QUESTIONNAIRE_FIRST = "Előbb töltsd ki a kérdőívet a saját étrendedhez, vagy válaszd a „csak rendelek” lehetőséget.";
