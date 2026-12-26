/*
 * Online payment, independent of any provider (H7, 2026-12-26). NO PROVIDER IS INTEGRATED: choosing one (Barion,
 * SimplePay, Stripe…) is the restaurant's decision (D9), with a contract, a merchant account and keys. Until then:
 *
 *   – activePaymentProvider() answers "none" (or refuses an unknown name): nothing starts a payment;
 *   – there is deliberately no test or "demo" provider in the product that reports success: a payment is never
 *     simulated (a test double exists only in the tests);
 *   – the guest pays as today (on receipt or by transfer) and the admin records it by hand;
 *   – the prepaid weekly discount stays off (src/lib/ordering/prepayment.ts).
 *
 * What a provider adapter has to do, once chosen, is fixed here; docs/fizetes-szamlazas-elokeszites.md lists the
 * data and decisions it needs.
 */

/** What we ask the provider to collect for one order: the order's own total, nothing recomputed. */
export interface PaymentRequest {
  orderNumber: string;
  /** Gross, whole forints – the order's total as stored at ordering. */
  amount: number;
  currency: "HUF";
  description: string;
  /** Where the guest returns after paying (an absolute https URL of this site). */
  returnUrl: string;
}

/** One verified event from the provider's webhook. */
export interface PaymentEvent {
  /** The provider's own id of the payment or refund: the same event sent twice has the same ref. */
  providerRef: string;
  kind: "fizetve" | "sikertelen" | "visszaterites";
  orderNumber: string;
  amount: number;
  currency: string;
}

export interface PaymentProvider {
  /** Lower-case id, stored with each event (e.g. "barion"). */
  readonly id: string;
  /** Starts a payment; the guest is sent to the returned URL. Throws on any provider error. */
  startPayment(request: PaymentRequest): Promise<{ redirectUrl: string; providerRef: string }>;
  /**
   * Checks the webhook's signature with the provider's secret and reads the event. Returns null for an event that
   * is not about a payment; throws when the signature does not verify – such a request changes nothing.
   */
  verifyWebhook(rawBody: string, headers: Headers): Promise<PaymentEvent | null>;
}

export type ProviderChoice = { ok: true; provider: PaymentProvider } | { ok: false; reason: "nincs_szolgaltato" | "ismeretlen_szolgaltato"; message: string };

/** The adapters this build knows. Empty: no provider has been chosen or contracted. */
const PROVIDERS: Record<string, (env: Record<string, string | undefined>) => PaymentProvider> = {};

export function activePaymentProvider(env: Record<string, string | undefined> = process.env): ProviderChoice {
  const chosen = (env.PAYMENT_PROVIDER ?? "").trim().toLowerCase();
  if (chosen === "") return { ok: false, reason: "nincs_szolgaltato", message: "Online fizetés nincs bekötve: a fizetést az admin rögzíti." };
  const make = PROVIDERS[chosen];
  if (!make) return { ok: false, reason: "ismeretlen_szolgaltato", message: `Nincs jóváhagyott fizetési szolgáltató („${chosen}”): online fizetés nem indul.` };
  return { ok: true, provider: make(env) };
}

export interface PayableOrder {
  number: string;
  status: string;
  paymentStatus: string;
  total: number;
}

/** The request for one order – or why none can be made. The amount is the stored total, never recomputed. */
export function buildPaymentRequest(order: PayableOrder, site: string): { ok: true; request: PaymentRequest } | { ok: false; error: string } {
  if (order.status === "lemondva") return { ok: false, error: "Lemondott rendelés nem fizethető." };
  if (order.paymentStatus !== "fizetesre_var") return { ok: false, error: "A rendelés nem vár fizetésre." };
  if (!Number.isSafeInteger(order.total) || order.total <= 0) return { ok: false, error: "A rendelés végösszege nem fizethető." };
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(site)) return { ok: false, error: "A visszatérési címhez https-cím kell." };
  return {
    ok: true,
    request: {
      orderNumber: order.number,
      amount: order.total,
      currency: "HUF",
      description: `AGORA FIT rendelés ${order.number}`,
      returnUrl: `${site}/rendeleseim?rendeles=${encodeURIComponent(order.number)}`,
    },
  };
}
