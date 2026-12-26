import { getDb } from "@/server/db";
import { handlePaymentWebhook } from "@/server/payments/webhook";

/*
 * The payment provider's webhook (H7). No provider is integrated: this answers 503 and changes nothing until one is
 * chosen and configured (docs/fizetes-szamlazas-elokeszites.md). The provider's signature is the only trust.
 */
export async function POST(request: Request) {
  const answer = await handlePaymentWebhook(getDb(), await request.text(), request.headers);
  return new Response(answer.body, { status: answer.status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
