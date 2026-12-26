import { sql } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import { asSystem } from "@/server/db/context";
import { activePaymentProvider, type PaymentProvider } from "./provider";

/*
 * The payment provider's webhook (H7). Without a configured provider it answers 503 and changes nothing. With one,
 * the provider verifies the signature; a verified event goes to app_payment_event (0033), which applies it once and
 * only when the order waits for payment and the amount and currency match exactly – otherwise it is only recorded.
 * Nothing from the request body is logged here: the database keeps what it needs.
 */

export interface WebhookAnswer {
  status: number;
  body: string;
}

export async function handlePaymentWebhook(
  db: Database | null,
  rawBody: string,
  headers: Headers,
  env: Record<string, string | undefined> = process.env,
  provider?: PaymentProvider,
): Promise<WebhookAnswer> {
  const choice = provider ? ({ ok: true, provider } as const) : activePaymentProvider(env);
  if (!choice.ok) return { status: 503, body: "Nincs fizetési szolgáltató beállítva." };
  if (!db) return { status: 503, body: "Nincs adatbázis." };
  if (rawBody.length > 64 * 1024) return { status: 413, body: "Túl nagy kérés." };
  let event;
  try {
    event = await choice.provider.verifyWebhook(rawBody, headers);
  } catch {
    return { status: 400, body: "Érvénytelen aláírás." };
  }
  if (!event) return { status: 200, body: "Nem fizetési esemény." };
  if (!Number.isSafeInteger(event.amount) || !event.providerRef || !event.orderNumber) return { status: 400, body: "Hiányos esemény." };
  const result = await asSystem(db, async (tx) => {
    const [r] = (
      await tx.execute(
        sql`select app_payment_event(${choice.provider.id}, ${event.providerRef.slice(0, 200)}, ${event.kind}, ${event.orderNumber.slice(0, 40)}, ${event.amount}, ${event.currency.slice(0, 8)}) as r`,
      )
    ).rows as { r: string }[];
    return r.r;
  });
  return { status: 200, body: result };
}
