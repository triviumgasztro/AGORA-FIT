import Link from "next/link";
import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Select } from "@/components/admin/fields";
import { buttonStyle } from "@/components/admin/button-style";
import { liveAdmin } from "@/server/auth/session";
import { listHeldItems, parseHoldFilter, type HeldItem } from "@/server/dal/admin-holds";
import { day, SLOT_LABEL } from "@/lib/admin-labels";
import { ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/order-labels";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Visszatartott tételek" };

const when = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Budapest" });
const KIND_LABEL = { allergia: "Allergiaütközés", recept: "Visszavont recept" } as const;
const slotLabel = (s: string) => SLOT_LABEL[s as keyof typeof SLOT_LABEL] ?? s;

/**
 * Order lines the kitchen must not make (0018, 0019): why, whose, which meal, since when, and the admin's decision.
 * A release is checked by the database – an allergy clash cannot be clicked away.
 */
export default async function HeldItemsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { db, user } = await liveAdmin();
  const filter = parseHoldFilter(await searchParams);
  const { rows, counts } = await listHeldItems(db, user, filter);
  const filtered = Boolean(filter.q || filter.kind || filter.state !== "nyitott");
  const chip = (state: string, label: string, n?: number) => {
    const qs = new URLSearchParams();
    if (state !== "nyitott") qs.set("allapot", state);
    if (filter.kind) qs.set("tipus", filter.kind);
    if (filter.q) qs.set("q", filter.q);
    const active = filter.state === state;
    return (
      <Link
        key={state}
        href={`/admin/visszatartott${qs.size ? `?${qs}` : ""}`}
        aria-current={active ? "page" : undefined}
        className={cn(
          "press inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium whitespace-nowrap",
          active ? "border-forest-800 bg-forest-800 text-cream" : "border-sand-200 bg-white text-ink-soft hover:border-forest-800/40",
        )}
      >
        {label}
        {n !== undefined && <span className={cn("tabular-nums", active ? "text-cream/80" : "text-muted")}>{n}</span>}
      </Link>
    );
  };

  return (
    <>
      <PageTitle eyebrow="Élelmiszer-biztonság" title="Visszatartott tételek">
        <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">
          Ezeket a tételeket a konyha nem készíti el: a rendelés után allergiaütközés derült ki, vagy a receptjüket visszavonták. Feloldani
          csak indoklással lehet, és csak akkor, ha az ok megszűnt – az adatbázis is ellenőrzi, felülbírálni nem lehet. Minden döntés
          naplózva van.
        </p>
      </PageTitle>
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2" data-hold-filter>
        <Input label="Vendég, rendelésszám vagy étel" name="q" defaultValue={filter.q ?? ""} placeholder="név, e-mail, AF-…, étel" className="w-64" />
        <Select
          label="Ok"
          name="tipus"
          defaultValue={filter.kind ?? ""}
          options={[
            { value: "", label: "Mind" },
            { value: "allergia", label: KIND_LABEL.allergia },
            { value: "recept", label: KIND_LABEL.recept },
          ]}
          className="w-48"
        />
        {filter.state !== "nyitott" && <input type="hidden" name="allapot" value={filter.state} />}
        <button type="submit" className={buttonStyle("primary")}>
          Szűrés
        </button>
        {filtered && (
          <Link href="/admin/visszatartott" className={buttonStyle("link")}>
            Szűrők törlése
          </Link>
        )}
      </form>
      <nav aria-label="Állapot szerint" className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {chip("nyitott", "Döntésre vár", counts.open)}
        {chip("lezart", "Lezárt", counts.closed)}
        {chip("mind", "Mind")}
      </nav>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-sand-200 bg-white px-4 py-6 text-center text-[14px] text-muted" data-hold-empty>
          {filter.state === "nyitott" ? "Nincs döntésre váró visszatartott tétel." : "Nincs a szűrésnek megfelelő tétel."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3" data-hold-list>
          {rows.map((h) => (
            <HoldCard key={h.holdId} h={h} />
          ))}
        </ul>
      )}
      {rows.length === 200 && <p className="mt-2 text-[12.5px] text-muted">Az első 200 tétel – szűkíts a szűrőkkel.</p>}
    </>
  );
}

function HoldCard({ h }: { h: HeldItem }) {
  const open = h.resolution === null;
  return (
    <li className="rounded-xl border border-sand-200 bg-white p-4" data-hold-item={h.itemId} data-hold-state={open ? "nyitott" : h.resolution}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[15px] font-semibold text-ink">
            {h.mealName}
            <span className="ml-2 text-[13px] font-normal text-muted">
              {day(h.date)} · {slotLabel(h.slot)}
            </span>
          </p>
          <p className="text-[13px] text-ink-soft">
            {h.guestName} <span className="text-muted">({h.guestEmail})</span> ·{" "}
            <Link href={`/admin/rendelesek/${h.orderId}`} className="text-forest-800 hover:underline">
              {h.orderNumber}
            </Link>{" "}
            <span className="text-muted">
              · {ORDER_STATUS_LABEL[h.orderStatus as keyof typeof ORDER_STATUS_LABEL] ?? h.orderStatus} ·{" "}
              {PAYMENT_STATUS_LABEL[h.paymentStatus as keyof typeof PAYMENT_STATUS_LABEL] ?? h.paymentStatus}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={h.kind === "allergia" ? "bad" : "warn"}>{KIND_LABEL[h.kind]}</Badge>
          {open ? <Badge tone="bad">Döntésre vár</Badge> : <Badge tone={h.resolution === "feloldva" ? "good" : "neutral"}>{h.resolution === "feloldva" ? "Feloldva" : "Lemondva"}</Badge>}
        </div>
      </div>
      <dl className="mt-2 grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1 text-[13.5px]">
        <dt className="text-muted">Ok</dt>
        <dd data-hold-reason>{h.reason}</dd>
        <dt className="text-muted">Visszatartva</dt>
        <dd>
          {when.format(new Date(h.heldAt))} · {h.heldBy}
        </dd>
        {!open && (
          <>
            <dt className="text-muted">Döntés</dt>
            <dd>
              {h.resolvedAt ? when.format(new Date(h.resolvedAt)) : "–"} · {h.resolvedBy ?? "rendszer"}
              {h.resolutionNote && <span className="block text-ink-soft">„{h.resolutionNote}”</span>}
            </dd>
          </>
        )}
      </dl>
      {open && (
        <div className="mt-3 flex flex-col gap-3 border-t border-sand-100 pt-3">
          {h.releaseProblem ? (
            <p className="rounded-lg bg-danger-light px-3 py-2 text-[13px] text-danger" data-hold-blocked>
              Nem oldható fel: {h.releaseProblem}
            </p>
          ) : (
            <AdminForm op="hold.release" hidden={{ id: h.itemId }} layout="inline" submitLabel="Feloldás – mehet a konyhára" variant="secondary">
              <Input label="A feloldás indoka (kötelező)" name="note" required maxLength={450} className="min-w-72" placeholder="pl. a vendéggel egyeztetve, az adat javítva" />
            </AdminForm>
          )}
          <AdminForm
            op="hold.cancel"
            hidden={{ id: h.itemId }}
            layout="inline"
            submitLabel="Tétel lemondása"
            variant="danger"
            confirm="Biztosan lemondod ezt a tételt? A konyha nem készíti el; ez nem vonható vissza."
          >
            <Input label="A lemondás oka (kötelező)" name="note" required maxLength={450} className="min-w-72" placeholder="pl. a vendég nem kér helyette mást" />
          </AdminForm>
          <p className="text-[13px]">
            <Link href={`/admin/rendelesek/${h.orderId}/csere/${h.itemId}`} className="font-medium text-forest-800 underline underline-offset-2" data-hold-swap-link>
              Csere másik ételre
            </Link>{" "}
            <span className="text-muted">– az aktív étlapról, a rendeléskori áron; legkésőbb 2 nappal a nap előtt.</span>
          </p>
          {h.paymentStatus === "fizetve" && (
            <p className="text-[12.5px] text-muted" data-hold-refund-note>
              A rendelés ki van fizetve. Lemondás után a tétel árának visszatérítését a rendelés oldalán készítheted elő; a rendszer pénzt
              nem mozgat, a fizetési állapotot nem változtatja meg.
            </p>
          )}
          {h.activeLeft === 0 && (
            <p className="text-[12.5px] text-muted">A rendelésnek nincs más elkészítendő tétele.</p>
          )}
        </div>
      )}
    </li>
  );
}
