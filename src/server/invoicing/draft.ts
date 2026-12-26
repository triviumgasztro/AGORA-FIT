/*
 * Invoicing, independent of any invoicing service (H7, 2026-12-26). NO SERVICE IS INTEGRATED and the system issues
 * no invoice: today the restaurant invoices in its own program. Choosing the service (Számlázz.hu, Billingo…), the
 * VAT rates per item type, when an invoice is issued and what buyer data is collected are decisions for the owner
 * and the accountant (docs/fizetes-szamlazas-elokeszites.md). Nothing here assumes them:
 *
 *   – buildInvoiceDraft() lists the order's lines as stored (gross, whole forints) and refuses – naming what is
 *     missing – while any VAT rate, the seller's data or the buyer's billing data is unknown;
 *   – it computes no net amount or VAT: that is the invoicing service's job, with the accountant's settings;
 *   – activeInvoiceIssuer() answers "none": nothing is sent anywhere.
 */

export type VatCategory = "etel" | "csomagolas" | "kiszallitas";

export interface InvoiceSource {
  orderNumber: string;
  total: number;
  lines: { description: string; quantity: number; unitGross: number }[];
  packagingTotal: number;
  deliveryTotal: number;
  discountTotal: number;
  buyer: { name: string; billingAddress: string | null; taxNumber: string | null };
}

export interface InvoiceSettings {
  /** Per item type, set with the accountant; null = not decided. */
  vatRates: Record<VatCategory, number | null>;
  seller: { name: string; taxNumber: string; address: string } | null;
}

export interface InvoiceDraftLine {
  description: string;
  quantity: number;
  unitGross: number;
  gross: number;
  vatCategory: VatCategory;
  vatRate: number;
}

export interface InvoiceDraft {
  orderNumber: string;
  seller: NonNullable<InvoiceSettings["seller"]>;
  buyer: InvoiceSource["buyer"];
  lines: InvoiceDraftLine[];
  /** How the discount appears on the invoice is the accountant's decision: here it is reported, not placed. */
  discountTotal: number;
  total: number;
}

const CATEGORY_LABEL: Record<VatCategory, string> = { etel: "étel", csomagolas: "csomagolás", kiszallitas: "kiszállítás" };

export function buildInvoiceDraft(src: InvoiceSource, settings: InvoiceSettings): { ok: true; draft: InvoiceDraft } | { ok: false; missing: string[] } {
  const used: VatCategory[] = ["etel", ...(src.packagingTotal > 0 ? (["csomagolas"] as const) : []), ...(src.deliveryTotal > 0 ? (["kiszallitas"] as const) : [])];
  const missing: string[] = [];
  for (const c of used) if (settings.vatRates[c] === null) missing.push(`ÁFA-kulcs: ${CATEGORY_LABEL[c]} (könyvelő)`);
  if (!settings.seller) missing.push("Eladó adatai: név, adószám, cím");
  if (!src.buyer.billingAddress) missing.push("Vevő számlázási címe");
  if (missing.length) return { ok: false, missing };

  const rate = (c: VatCategory) => settings.vatRates[c] as number;
  const lines: InvoiceDraftLine[] = src.lines.map((l) => ({
    description: l.description,
    quantity: l.quantity,
    unitGross: l.unitGross,
    gross: l.unitGross * l.quantity,
    vatCategory: "etel",
    vatRate: rate("etel"),
  }));
  if (src.packagingTotal > 0)
    lines.push({ description: "Csomagolás", quantity: 1, unitGross: src.packagingTotal, gross: src.packagingTotal, vatCategory: "csomagolas", vatRate: rate("csomagolas") });
  if (src.deliveryTotal > 0)
    lines.push({ description: "Kiszállítás", quantity: 1, unitGross: src.deliveryTotal, gross: src.deliveryTotal, vatCategory: "kiszallitas", vatRate: rate("kiszallitas") });
  const sum = lines.reduce((s, l) => s + l.gross, 0) - src.discountTotal;
  if (sum !== src.total) return { ok: false, missing: [`A tételek összege (${sum} Ft) nem egyezik a rendelés végösszegével (${src.total} Ft).`] };
  return { ok: true, draft: { orderNumber: src.orderNumber, seller: settings.seller!, buyer: src.buyer, lines, discountTotal: src.discountTotal, total: src.total } };
}

export interface InvoiceIssuer {
  readonly id: string;
  /** Issues the invoice in the invoicing service (which reports it to NAV). Throws on any error. */
  issue(draft: InvoiceDraft): Promise<{ invoiceNumber: string }>;
}

/** The invoicing services this build knows. Empty: none has been chosen. */
const ISSUERS: Record<string, (env: Record<string, string | undefined>) => InvoiceIssuer> = {};

export function activeInvoiceIssuer(
  env: Record<string, string | undefined> = process.env,
): { ok: true; issuer: InvoiceIssuer } | { ok: false; message: string } {
  const chosen = (env.INVOICE_PROVIDER ?? "").trim().toLowerCase();
  const make = ISSUERS[chosen];
  if (!chosen) return { ok: false, message: "Számlázó nincs bekötve: a számlát a jelenlegi számlázóprogramban kell kiállítani." };
  if (!make) return { ok: false, message: `Nincs jóváhagyott számlázó („${chosen}”): számla nem készül.` };
  return { ok: true, issuer: make(env) };
}

/** The seller's data, from the environment (names only in the docs; values come from the owner). */
export function sellerFromEnv(env: Record<string, string | undefined> = process.env): InvoiceSettings["seller"] {
  const name = env.INVOICE_SELLER_NAME?.trim();
  const taxNumber = env.INVOICE_SELLER_TAX_NUMBER?.trim();
  const address = env.INVOICE_SELLER_ADDRESS?.trim();
  return name && taxNumber && address ? { name, taxNumber, address } : null;
}
