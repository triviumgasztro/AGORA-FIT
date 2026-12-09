import { after } from "next/server";
import type { Database } from "@/server/db/connect";
import { deliverPending } from "./deliver";

/**
 * After a server action that may have queued notifications: deliver them once the response is sent.
 * Best effort – what is not delivered now stays in the outbox, and the admin can start delivery by hand.
 */
export function scheduleDelivery(db: Database) {
  try {
    after(() => deliverPending(db).then(() => undefined, () => undefined));
  } catch {
    // Outside a request (tests, scripts): nothing to schedule.
  }
}
