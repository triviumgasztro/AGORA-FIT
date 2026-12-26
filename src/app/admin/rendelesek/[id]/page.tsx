import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Section, Select, Table } from "@/components/admin/fields";
import { liveAdmin } from "@/server/auth/session";
import { getOrderForAdmin } from "@/server/dal/admin-orders";
import { getOrderRefunds } from "@/server/dal/admin-refunds";
import { paymentOverview } from "@/server/dal/admin-payments";
import { ALLERGEN_LABEL, day, huf, SEVERITY_LABEL, SLOT_LABEL } from "@/lib/admin-labels";
import {
  FREQUENCY_LABEL,
  FULFILMENT_LABEL,
  ITEM_STATUS_LABEL,
  ORDER_STATUS_LABEL,
  ORDER_STATUS_TONE,
  PACKAGING_LABEL,
  PAYMENT_STATUS_LABEL,
  SOURCE_LABEL_HU,
} from "@/lib/order-labels";
import { cn } from "@/lib/cn";
import { PendingText } from "@/components/ui/LinkPending";

export const metadata: Metadata = { title: "Rendelés" };

const when = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Budapest" });
const weekday = new Intl.DateTimeFormat("hu-HU", { weekday: "long", timeZone: "Europe/Budapest" });
const dayName = (iso: string) => `${day(iso)} · ${weekday.format(new Date(`${iso}T12:00:00Z`))}`;
const ROLE = { admin: "admin", system: "rendszer", ugyfel: "vendég", edzo: "edző", konyha: "konyha" } as Record<string, string>;

export default async function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, user } = await liveAdmin();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  // Side by side: two transactions on two connections instead of one after the other.
  const [o, refunds, pay] = await Promise.all([getOrderForAdmin(db, user, id), getOrderRefunds(db, user, id), paymentOverview(db, user, id)]);
  if (!o) notFound();

  const byDay = new Map<string, typeof o.items>();
  for (const item of o.items) byDay.set(item.date, [...(byDay.get(item.date) ?? []), item]);
  const conflicts = o.items.filter((i) => i.status === "allergia_utkozes" || i.status === "recept_visszavonva").length;
  // The prepaid weekly discount needs an online advance payment; an unpaid order that carries it is flagged, never repriced.
  const unpaidPrepaid = o.paymentStatus !== "fizetve" && o.discounts.some((d) => d.type === "elore_fizetett_heti");
  const address = o.address ? `${o.address.postalCode} ${o.address.city}, ${o.address.street}` : null;

  return (
    <>
      <PageTitle eyebrow={`Rendelés · leadva ${when.format(o.placedAt)}`} title={o.number}>
        <div className="flex flex-wrap items-center gap-2" data-order-status={o.status} data-payment-status={o.paymentStatus}>
          <Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
          <Badge tone={o.paymentStatus === "visszateritesre_var" ? "warn" : "neutral"}>{PAYMENT_STATUS_LABEL[o.paymentStatus]}</Badge>
          {conflicts > 0 && (
            <Link href={`/admin/visszatartott?q=${encodeURIComponent(o.number)}`} className="hover:underline" data-order-held-link>
              <Badge tone="bad">{conflicts} visszatartott tétel – döntés</Badge>
            </Link>
          )}
          {unpaidPrepaid && <Badge tone="warn">Előre fizetett kedvezmény fizetés nélkül</Badge>}
        </div>
      </PageTitle>

      <div className="flex flex-col gap-5">
        <Section
          title="Állapot"
          description="Csak a következő lépés választható; az adatbázis is ellenőrzi. Minden változás bekerül az állapotnaplóba, a megjegyzéssel együtt."
        >
          <div className="flex flex-col gap-4">
            {o.next.length > 0 ? (
              <AdminForm op="order.status" hidden={{ id: o.id }} layout="inline" submitLabel="Állapot mentése">
                <Select label="Új állapot" name="to" options={o.next.map((s) => ({ value: s, label: ORDER_STATUS_LABEL[s] }))} className="w-52" />
                <Input label="Megjegyzés (nem kötelező)" name="note" maxLength={500} className="min-w-64" />
              </AdminForm>
            ) : (
              <p className="text-[13.5px] text-muted">A rendelés lezárult ({ORDER_STATUS_LABEL[o.status]}); az állapota már nem változtatható.</p>
            )}
            {o.cancellable && (
              <AdminForm
                op="order.cancel"
                hidden={{ id: o.id }}
                layout="inline"
                submitLabel="Rendelés lemondása"
                variant="danger"
                confirm="Biztosan lemondod a rendelést? Minden tétele lemondott lesz, a konyha nem készíti el. Ez nem vonható vissza."
              >
                <Input label="A lemondás oka (kötelező)" name="reason" required maxLength={450} className="min-w-72" placeholder="pl. a vendég kérésére" />
              </AdminForm>
            )}
            {o.nextPayment.length > 0 && (
              <AdminForm op="order.payment" hidden={{ id: o.id }} layout="inline" submitLabel="Fizetési állapot rögzítése" variant="secondary">
                <Select label="Fizetés" name="to" options={o.nextPayment.map((s) => ({ value: s, label: PAYMENT_STATUS_LABEL[s] }))} className="w-52" />
                <Input label="Megjegyzés" name="note" maxLength={500} className="min-w-64" placeholder="pl. készpénz átvételkor / visszautalva" />
              </AdminForm>
            )}
            <p className="text-[12.5px] text-muted">
              Online fizetés még nincs bekötve: itt csak kézzel rögzíted, ha a fizetés beérkezett vagy a visszatérítés megtörtént. Pénzmozgás
              nem indul.
            </p>
          </div>
        </Section>

        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Vendég">
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-[14px]">
              <dt className="text-muted">Név</dt>
              <dd>
                <Link href={`/admin/vendegek/${o.customerId}`} className="-my-1 inline-block py-1 text-forest-800 hover:underline">
                  <PendingText>
                    {o.lastName} {o.firstName}
                  </PendingText>
                </Link>
              </dd>
              <dt className="text-muted">E-mail</dt>
              <dd className="break-all">{o.email}</dd>
              <dt className="text-muted">Telefon</dt>
              <dd>{o.phone || "–"}</dd>
              <dt className="text-muted">Edző</dt>
              <dd>{o.trainer ?? "nincs (önálló vendég)"}</dd>
            </dl>
          </Section>
          <Section title={FULFILMENT_LABEL[o.mode]}>
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-[14px]">
              {o.mode === "kiszallitas" && (
                <>
                  <dt className="text-muted">Cím</dt>
                  <dd>
                    {address ?? "–"}
                    {o.address?.note && <span className="block text-[12.5px] text-muted">{o.address.note}</span>}
                  </dd>
                </>
              )}
              <dt className="text-muted">Időablak</dt>
              <dd>{o.timeSlotLabel}</dd>
              <dt className="text-muted">Gyakoriság</dt>
              <dd>{FREQUENCY_LABEL[o.frequency]}</dd>
              <dt className="text-muted">Csomagolás</dt>
              <dd>{PACKAGING_LABEL[o.packaging]}</dd>
              <dt className="text-muted">Időszak</dt>
              <dd>{o.firstDate === o.lastDate ? day(o.firstDate) : `${day(o.firstDate)} – ${day(o.lastDate)}`}</dd>
            </dl>
          </Section>
        </div>

        <Section
          title="Allergiák és kerülendők"
          description="Egészségügyi adat: csak az ételek biztonságos elkészítéséhez. A megtekintést naplózzuk."
        >
          <div data-health className="flex flex-wrap gap-1.5 text-[13.5px]">
            {o.health.allergies.length === 0 && o.health.dislikes.length === 0 && <span className="text-muted">A vendég nem adott meg allergiát vagy kerülendő alapanyagot.</span>}
            {o.health.allergies.map((a) => (
              <Badge key={a.allergen} tone={a.severity === "intolerancia" ? "warn" : "bad"}>
                {ALLERGEN_LABEL[a.allergen]} · {SEVERITY_LABEL[a.severity]}
              </Badge>
            ))}
            {o.health.dislikes.map((d) => (
              <Badge key={d.ingredientId}>kerülendő: {d.name}</Badge>
            ))}
          </div>
        </Section>

        <Section
          title={`Tételek (${o.items.length})`}
          description="Napok és étkezések szerint, a rendeléskor rögzített adaggal és árral. Csere legkésőbb 2 nappal a nap előtt, az aktív étlap jóváhagyott ételére; az ár nem változik."
        >
          <div className="flex flex-col gap-5">
            {[...byDay].map(([date, items]) => (
              <div key={date}>
                <h3 className="mb-2 text-[13.5px] font-semibold text-ink capitalize">{dayName(date)}</h3>
                <Table head={["Étkezés", "Étel", "Adag", "Forrás", "Ár", "Tétel", ""]} label={`Tételek – ${dayName(date)}`}>
                  {items.map((i) => (
                    <tr key={i.id} data-admin-item={i.status} className={i.status === "lemondva" ? "text-muted" : ""}>
                      <td className="px-3 py-2 whitespace-nowrap">{SLOT_LABEL[i.slot]}</td>
                      <td className="px-3 py-2">
                        {i.name}
                        {i.warnings.length > 0 && (
                          <ul className="mt-1 flex flex-col gap-0.5" data-item-warnings>
                            {i.warnings.map((w) => (
                              <li key={w} className="text-[12px] font-medium text-danger">
                                ⚠ {w}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[12.5px] text-ink-soft">
                        {i.portion} · {i.quantity} adag
                        {i.swappedFor && (
                          <p className="mt-0.5 text-[12px]" data-item-swapped>
                            Kicserélve – „{i.swappedFor.note}”
                            {i.swappedFor.difference ? ` · étlapi árkülönbözet: ${i.swappedFor.difference > 0 ? "+" : "−"}${huf(Math.abs(i.swappedFor.difference))} (nincs felszámítva)` : ""}
                          </p>
                        )}
                        {i.swappedFrom && <p className="mt-0.5 text-[12px]">Csere eredménye: a rendeléskori ár maradt.</p>}
                      </td>
                      <td className="px-3 py-2">{SOURCE_LABEL_HU[i.source]}</td>
                      <td className="px-3 py-2 tabular-nums whitespace-nowrap">{huf(i.unitPrice * i.quantity)}</td>
                      <td className="px-3 py-2">
                        <Badge tone={i.status === "aktiv" ? "good" : i.status === "lemondva" ? "neutral" : "bad"}>{ITEM_STATUS_LABEL[i.status]}</Badge>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {i.swappable && (
                          <Link href={`/admin/rendelesek/${o.id}/csere/${i.id}`} className="text-[13px] font-medium text-forest-800 underline underline-offset-2" data-item-swap-link>
                            Csere
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>
            ))}
          </div>
        </Section>

        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Összesítés">
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[14px] tabular-nums">
              <dt className="text-muted">Ételek ({o.mealCount})</dt>
              <dd>{huf(o.mealsSubtotal)}</dd>
              <dt className="text-muted">Csomagolás</dt>
              <dd>{huf(o.packagingTotal)}</dd>
              <dt className="text-muted">Szállítás ({o.dropCount} alkalom)</dt>
              <dd>{huf(o.deliveryTotal)}</dd>
              {o.discounts.map((d) => (
                <div key={d.label} className="contents">
                  <dt className="text-muted">
                    {d.label}
                    {d.code ? ` (${d.code})` : ""}
                  </dt>
                  <dd>−{huf(d.amount)}</dd>
                </div>
              ))}
              {unpaidPrepaid && (
                <p className="col-span-2 rounded-lg bg-brass-light px-3 py-2 text-[13px] leading-relaxed text-[#5f4718]" data-unpaid-prepaid>
                  Ez a rendelés az előre fizetett heti kedvezménnyel rögzült, de nincs kifizetve. A kedvezmény feltétele az
                  online előrefizetés, ami még nincs bekötve; az új rendeléseknél a rendszer már nem adja meg. A rögzített
                  árat a rendszer nem módosítja – a rendelés további kezeléséről az admin dönt.
                </p>
              )}
              <dt className="border-t border-sand-200 pt-1.5 font-semibold">Végösszeg</dt>
              <dd className="border-t border-sand-200 pt-1.5 font-semibold" data-admin-total={o.total}>
                {huf(o.total)}
              </dd>
            </dl>
          </Section>
          <Section title="Állapotnapló" description="Ki, mikor, mire állította. Nem szerkeszthető és nem törölhető.">
            <ol className="flex flex-col gap-2.5 text-[13.5px]" data-history>
              {o.history.map((h) => (
                <li key={h.id} className="border-l-2 border-sand-200 pl-3">
                  <p className={cn("font-medium", h.toStatus === "lemondva" && "text-danger")}>
                    {h.fromStatus && h.fromStatus !== h.toStatus ? `${ORDER_STATUS_LABEL[h.fromStatus] ?? h.fromStatus} → ` : ""}
                    {ORDER_STATUS_LABEL[h.toStatus] ?? h.toStatus}
                    {h.fromPayment !== h.toPayment && h.toPayment && (
                      <span className="font-normal text-ink-soft"> · fizetés: {PAYMENT_STATUS_LABEL[h.toPayment] ?? h.toPayment}</span>
                    )}
                  </p>
                  <p className="text-[12px] text-muted">
                    {when.format(h.changedAt)} · {h.byLastName ? `${h.byLastName} ${h.byFirstName}` : ROLE[h.role] || "rendszer"}
                  </p>
                  {h.note && <p className="text-[12.5px] text-ink-soft">{h.note}</p>}
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <Section
          title="Lemondás napokra"
          description="Egy-egy nap lemondása admin által: a vendég határideje (a jóváhagyott szabály szerint az előző nap 12:00) után is, indoklással. Elmúlt nap nem mondható le. Az árak nem változnak; a vendég (visszaigazolt rendelésnél a konyha is) értesítést kap. Ha nem marad élő tétel, a rendelés is lemondásra kerül."
        >
          <div className="flex flex-col gap-4" data-cancel-days-admin>
            {o.cancelDays.length > 0 ? (
              <AdminForm
                op="order.cancelDay"
                hidden={{ id: o.id }}
                layout="inline"
                submitLabel="Nap lemondása"
                variant="danger"
                resetOnSuccess
                confirm="Biztosan lemondod ezt a napot? A nap tételei lemondottak lesznek, a konyha nem készíti el. Ez nem vonható vissza."
              >
                <Select
                  label="Nap"
                  name="day"
                  options={o.cancelDays.map((d) => ({
                    value: d.date,
                    label: `${dayName(d.date)} – ${d.guestCanStill ? "a vendég még maga is lemondhatja" : "a vendég határideje lejárt"}`,
                  }))}
                  className="min-w-80"
                />
                <Input label="A lemondás oka (kötelező)" name="reason" required maxLength={450} className="min-w-72" placeholder="pl. a vendég telefonos kérésére" />
              </AdminForm>
            ) : (
              <p className="text-[13.5px] text-muted">Nincs lemondható nap (a rendelés lezárult, vagy minden napja elmúlt vagy lemondott).</p>
            )}
            {o.cancellations.length > 0 && (
              <ol className="flex flex-col gap-2 text-[13.5px]" data-order-cancellations>
                {o.cancellations.map((c) => (
                  <li key={c.id} className="border-l-2 border-danger/40 pl-3" data-order-cancellation={c.scope}>
                    <p className="font-medium">
                      {c.scope === "nap" && c.day ? `${dayName(c.day)} lemondva` : "A teljes rendelés lemondva"} · {c.itemCount} tétel · {huf(c.itemValue)}
                    </p>
                    <p className="text-[12px] text-muted">
                      {when.format(new Date(c.at))} · {c.by ?? ROLE[c.byRole] ?? c.byRole} ({ROLE[c.byRole] ?? c.byRole})
                      {c.payment === "fizetve" ? " · kifizetett rendelés: kézi visszatérítés" : ""}
                    </p>
                    {c.reason && <p className="text-[12.5px] text-ink-soft">{c.reason}</p>}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Section>

        {pay && (
          <Section
            title="Online fizetés és számla"
            description="Előkészítve, szolgáltató nélkül: a rendszer nem indít fizetést és nem állít ki számlát. A fizetést a fenti fizetési állapottal rögzítsd."
          >
            <div className="flex flex-col gap-3 text-[13.5px]" data-payment-overview>
              <p data-payment-provider={pay.provider.configured ? "be" : "nincs"}>{pay.provider.message}</p>
              {pay.events.length > 0 && (
                <Table head={["Érkezett", "Szolgáltató", "Esemény", "Összeg", "Eredmény"]}>
                  {pay.events.map((e, i) => (
                    <tr key={i} data-payment-event>
                      <td className="px-3 py-2">{day(e.receivedAt)}</td>
                      <td className="px-3 py-2">{e.provider}</td>
                      <td className="px-3 py-2">{e.kind}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {e.amount.toLocaleString("hu-HU")} {e.currency}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={e.result === "alkalmazva" ? "good" : "warn"}>{e.result === "alkalmazva" ? "alkalmazva" : `csak rögzítve: ${e.reason}`}</Badge>
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
              <div data-invoice-status>
                <p>{pay.invoice.issuer.message}</p>
                {pay.invoice.missing.length > 0 && (
                  <p className="mt-1 text-muted">Rendszerből kiállított számlához még hiányzik: {pay.invoice.missing.join("; ")}.</p>
                )}
              </div>
            </div>
          </Section>
        )}

        <Section
          title="Visszatérítés"
          description="Előkészítés és nyilvántartás: a rendszer nem mozgat pénzt. A visszautalás vagy kifizetés után jelöld teljesítettnek, a móddal együtt; ekkor a vendég értesítést kap."
        >
          <div className="flex flex-col gap-4" data-refunds>
            {refunds.refunds.length > 0 && (
              <ul className="flex flex-col gap-2 text-[13.5px]">
                {refunds.refunds.map((r) => (
                  <li key={r.id} className="rounded-lg border border-sand-200 bg-white p-3" data-refund={r.status}>
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold tabular-nums">{huf(r.amount)}</span>
                      <Badge tone={r.status === "teljesitve" ? "good" : r.status === "elvetve" ? "neutral" : "warn"}>{REFUND_LABEL[r.status]}</Badge>
                      <span className="text-ink-soft">{r.itemLabel ?? "a rendelésre"}</span>
                    </p>
                    <p className="text-ink-soft">„{r.reason}” · {when.format(new Date(r.createdAt))} · {r.createdBy ?? "–"}</p>
                    {r.closedAt && (
                      <p className="text-ink-soft">
                        {r.status === "teljesitve" ? `Teljesítve (${r.method})` : "Elvetve"} · {when.format(new Date(r.closedAt))} · {r.closedBy ?? "–"}
                        {r.closeNote ? ` – „${r.closeNote}”` : ""}
                      </p>
                    )}
                    {r.status === "elokeszitve" && (
                      <div className="mt-2 flex flex-col gap-2">
                        <AdminForm op="refund.close" hidden={{ id: r.id, outcome: "teljesitve" }} layout="inline" submitLabel="Teljesítve" variant="secondary">
                          <Input label="Mód (kötelező)" name="method" required maxLength={120} placeholder="pl. banki átutalás" className="w-56" />
                          <Input label="Megjegyzés" name="note" maxLength={450} className="w-56" />
                        </AdminForm>
                        <AdminForm op="refund.close" hidden={{ id: r.id, outcome: "elvetve" }} layout="inline" submitLabel="Elvetés" variant="link">
                          <Input label="Az elvetés oka (kötelező)" name="note" required maxLength={450} className="w-72" />
                        </AdminForm>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[13px] text-ink-soft tabular-nums">
              Rögzítve: {huf(refunds.committed)} · még visszatéríthető legfeljebb: {huf(refunds.remaining)}
            </p>
            {refunds.canPrepare ? (
              refunds.remaining > 0 && (
                <AdminForm op="refund.prepare" hidden={{ id: o.id }} layout="inline" submitLabel="Visszatérítés előkészítése" variant="secondary" resetOnSuccess>
                  <Select
                    label="Mire"
                    name="itemId"
                    options={[
                      { value: "", label: "A rendelésre (pl. díj, kedvezmény)" },
                      ...refunds.cancelledLines.map((l) => ({ value: l.itemId, label: `${l.label} (${huf(l.price)})` })),
                    ]}
                    className="w-80"
                  />
                  <Input label="Összeg (Ft)" name="amount" type="number" min={1} max={refunds.remaining} step={1} required className="w-32" />
                  <Input label="Ok (kötelező)" name="reason" required maxLength={450} className="w-72" placeholder="pl. lemondott tétel ára" />
                </AdminForm>
              )
            ) : (
              <p className="text-[13px] text-muted">Visszatérítés csak kifizetett rendeléshez rögzíthető (a fizetési állapotot fent állíthatod).</p>
            )}
          </div>
        </Section>
      </div>
    </>
  );
}

const REFUND_LABEL = { elokeszitve: "Előkészítve – teljesítésre vár", teljesitve: "Teljesítve", elvetve: "Elvetve" } as const;
