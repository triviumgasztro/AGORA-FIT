import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Section } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import { getOrderForAdmin } from "@/server/dal/admin-orders";
import { listSwapCandidates } from "@/server/dal/admin-holds";
import { day, huf, SLOT_LABEL } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Ételcsere" };

/**
 * An admin's swap of one ordered line (0022): the active menu's approved dishes for the same meal, each with the
 * database's allergen verdict for this guest. The price fixed at ordering stays; the list-price difference is shown
 * and recorded, not charged.
 */
export default async function SwapPage({ params }: { params: Promise<{ id: string; tetel: string }> }) {
  const { db, user } = await liveAdmin();
  const p = await params;
  const orderId = Number(p.id);
  const itemId = Number(p.tetel);
  if (![orderId, itemId].every((n) => Number.isSafeInteger(n) && n > 0)) notFound();
  const o = await getOrderForAdmin(db, user, orderId);
  const item = o?.items.find((i) => i.id === itemId);
  if (!o || !item) notFound();
  const candidates = item.swappable ? await listSwapCandidates(db, user, itemId) : [];
  const price = item.unitPrice * item.quantity;

  return (
    <>
      <PageTitle eyebrow={`${o.number} · ételcsere`} title={item.name}>
        <p className="mt-1 text-[13.5px] text-ink-soft">
          {day(item.date)} · {SLOT_LABEL[item.slot]} · {item.quantity} adag · rendeléskori ár: {huf(price)}
        </p>
      </PageTitle>
      <div className="flex max-w-3xl flex-col gap-5">
        <Link href={`/admin/rendelesek/${o.id}`} className="text-[13.5px] font-medium text-forest-800 underline underline-offset-2">
          ← Vissza a rendeléshez
        </Link>
        {item.swappedFor ? (
          <div data-swap-done>
            <Notice tone="success" title="A tétel ki lett cserélve">
              Helyette: <span className="font-medium">{o.items.find((i) => i.id === Number(item.swappedFor!.newId))?.name ?? "új tétel"}</span>. Indoklás: „
              {item.swappedFor.note}”. A vendég értesítést kap; a rendelés ára nem változott
              {item.swappedFor.difference
                ? ` (az étlapi árkülönbözet, ${item.swappedFor.difference > 0 ? "+" : "−"}${huf(Math.abs(item.swappedFor.difference))}, csak rögzítve van)`
                : ""}
              .
            </Notice>
          </div>
        ) : !item.swappable ? (
          <Notice tone="info" title="Ez a tétel nem cserélhető">
            Csere csak nem lemondott tételnél, nyitott rendelésben, legkésőbb 2 nappal a nap előtt lehetséges.
            {item.status === "lemondva" && " Ez a tétel már le van mondva (vagy ki lett cserélve)."}
          </Notice>
        ) : (
          <>
            <Notice tone="info" title="Mi történik a cserénél?">
              A régi tétel lemondott állapotba kerül (előzményként megmarad), az új az aktív étlap kiválasztott ételének alapadagjával kerül
              a rendelésbe. A vendég a rendeléskori árat fizeti; az étlapi árkülönbözet csak rögzítésre kerül – felszámításáról vagy
              elengedéséről üzleti döntés kell. Az adatbázis az új ételt is ellenőrzi a vendég allergiáira; súlyos allergiánál csak
              jóváhagyott kockázatértékelés mellett engedi. A vendég értesítést kap.
            </Notice>
            <Section title="Választható ételek" description="Az aktív étlap jóváhagyott ételei ugyanerre az étkezésre.">
              {candidates.length === 0 ? (
                <p className="text-[14px] text-muted">Az aktív étlapon nincs más jóváhagyott étel erre az étkezésre.</p>
              ) : (
                <ul className="flex flex-col gap-3" data-swap-candidates>
                  {candidates.map((c) => {
                    const diff = c.listPrice === null ? null : c.listPrice * item.quantity - price;
                    return (
                      <li key={c.recipeId} className="rounded-xl border border-sand-200 bg-white p-4" data-swap-candidate={c.recipeId} data-swap-ok={c.problem ? "0" : "1"}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[15px] font-semibold text-ink">{c.name}</p>
                          <p className="text-[13px] text-ink-soft tabular-nums">
                            étlapi ár: {c.listPrice === null ? "nincs megadva" : huf(c.listPrice)}
                            {diff ? ` · különbözet: ${diff > 0 ? "+" : "−"}${huf(Math.abs(diff))}` : ""}
                          </p>
                        </div>
                        {c.problem ? (
                          <p className="mt-2 flex items-center gap-2 text-[13px] text-danger">
                            <Badge tone="bad">nem választható</Badge> {c.problem}
                          </p>
                        ) : (
                          <AdminForm
                            op="item.swap"
                            hidden={{ id: item.id, recipeId: c.recipeId, orderId: o.id }}
                            layout="inline"
                            submitLabel="Csere erre"
                            variant="secondary"
                            confirm={`Biztosan erre cseréled: ${c.name}? A régi tétel lemondásra kerül; ez nem vonható vissza.`}
                            className="mt-3"
                          >
                            <Input label="A csere oka (kötelező)" name="note" required maxLength={450} className="min-w-72" placeholder="pl. a vendéggel egyeztetve" />
                          </AdminForm>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          </>
        )}
      </div>
    </>
  );
}
