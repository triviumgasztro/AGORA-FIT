import { asc, eq, and } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import * as t from "@/server/db/schema";
import type { AuthUser } from "@/server/auth/core";
import { activePaymentProvider } from "@/server/payments/provider";
import { activeInvoiceIssuer, buildInvoiceDraft, sellerFromEnv, type InvoiceSettings } from "@/server/invoicing/draft";
import { adminRead } from "./admin-common";

/*
 * Admin, order page (H7): where online payment and invoicing stand for this order. Read only. No provider and no
 * invoicing service is integrated; this shows that, the provider events recorded for the order (0033) and what is
 * still missing before the system could prepare an invoice. Nothing is computed or assumed in place of a decision.
 */

export interface PaymentOverview {
  provider: { configured: boolean; message: string };
  events: { receivedAt: Date; provider: string; kind: string; amount: number; currency: string; result: string; reason: string }[];
  invoice: { issuer: { configured: boolean; message: string }; missing: string[] };
}

/** VAT rate per item type: not stored anywhere yet – decided with the accountant (D3). */
const VAT_NOT_DECIDED: InvoiceSettings["vatRates"] = { etel: null, csomagolas: null, kiszallitas: null };

export function paymentOverview(db: Database, user: AuthUser, orderId: number, env: Record<string, string | undefined> = process.env): Promise<PaymentOverview | null> {
  return adminRead(db, user, async (tx) => {
    const [o] = await tx
      .select({
        number: t.orders.number,
        total: t.orders.total,
        packagingTotal: t.orders.packagingTotal,
        deliveryTotal: t.orders.deliveryTotal,
        discountTotal: t.orders.discountTotal,
        lastName: t.users.lastName,
        firstName: t.users.firstName,
      })
      .from(t.orders)
      .innerJoin(t.customers, eq(t.customers.id, t.orders.customerId))
      .innerJoin(t.users, eq(t.users.id, t.customers.userId))
      .where(eq(t.orders.id, orderId));
    if (!o) return null;
    const lines = await tx
      .select({ description: t.orderItems.mealName, quantity: t.orderItems.quantity, unitGross: t.orderItems.unitPrice })
      .from(t.orderItems)
      .where(and(eq(t.orderItems.orderId, orderId), eq(t.orderItems.status, "aktiv")))
      .orderBy(asc(t.orderItems.date), asc(t.orderItems.id));
    const events = await tx
      .select({
        receivedAt: t.paymentEvents.receivedAt,
        provider: t.paymentEvents.provider,
        kind: t.paymentEvents.kind,
        amount: t.paymentEvents.amount,
        currency: t.paymentEvents.currency,
        result: t.paymentEvents.result,
        reason: t.paymentEvents.reason,
      })
      .from(t.paymentEvents)
      .where(eq(t.paymentEvents.orderId, orderId))
      .orderBy(asc(t.paymentEvents.receivedAt));
    const provider = activePaymentProvider(env);
    const issuer = activeInvoiceIssuer(env);
    const draft = buildInvoiceDraft(
      {
        orderNumber: o.number,
        total: o.total,
        lines,
        packagingTotal: o.packagingTotal,
        deliveryTotal: o.deliveryTotal,
        discountTotal: o.discountTotal,
        // Billing data is not collected yet (a decision: name, address, company tax number).
        buyer: { name: `${o.lastName} ${o.firstName}`, billingAddress: null, taxNumber: null },
      },
      { vatRates: VAT_NOT_DECIDED, seller: sellerFromEnv(env) },
    );
    return {
      provider: { configured: provider.ok, message: provider.ok ? `Online fizetés: ${provider.provider.id}` : provider.message },
      events,
      invoice: { issuer: { configured: issuer.ok, message: issuer.ok ? `Számlázó: ${issuer.issuer.id}` : issuer.message }, missing: draft.ok ? [] : draft.missing },
    };
  });
}
