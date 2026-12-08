import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, PageTitle, Section, TextBox } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import { listRiskNotices } from "@/server/dal/admin-arak";
import { day } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Kockázati tájékoztató" };

export default async function RiskNoticePage() {
  const { db, user } = await liveAdmin();
  const notices = await listRiskNotices(db, user);
  return (
    <>
      <PageTitle eyebrow="Allergének" title="Kockázati tájékoztató" />
      <Notice tone="warning" title="A szöveget az AGORA és a jogász adja" className="mb-5">
        A rendszer nem tartalmaz előre megírt szöveget. Minden rendelésnél az érvényes verziót kell a vendégnek elfogadnia; súlyos
        allergiánál a külön megerősítést is. Új verzió közzététele után a korábbi elfogadások megmaradnak, de az új rendelésekhez az
        új verzió kell.
      </Notice>
      <div className="flex flex-col gap-3">
        {notices.length === 0 && <p className="text-[14px] text-muted">Még nincs tájékoztató.</p>}
        {notices.map((n) => (
          <article key={n.id} className="rounded-[var(--radius-card)] border border-sand-200 bg-paper p-5 text-[14px]">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold text-ink">Verzió: {n.version}</h2>
              {n.active ? <Badge tone="good">érvényes – {day(n.publishedAt)} óta</Badge> : n.publishedAt ? <Badge>korábbi</Badge> : <Badge tone="warn">piszkozat</Badge>}
              {!n.active && (
                <AdminForm op="risk.activate" hidden={{ id: n.id }} submitLabel="Közzététel" layout="inline" confirm="Közzéteszed ezt a verziót? Ettől kezdve minden rendeléshez ezt kell elfogadni." />
              )}
            </div>
            <p className="mt-3 whitespace-pre-line text-ink-soft">{n.text}</p>
            <p className="mt-3 text-[12px] font-medium text-muted">Súlyos allergiára vonatkozó megerősítés</p>
            <p className="whitespace-pre-line text-ink-soft">{n.severeText}</p>
          </article>
        ))}
      </div>
      <Section title="Új verzió" className="mt-6">
        <AdminForm op="risk.create" submitLabel="Mentés piszkozatként" resetOnSuccess>
          <Input label="Verzió" name="version" required className="max-w-40" placeholder="pl. 2027-01" />
          <TextBox label="Tájékoztató (minden rendelésnél elfogadandó)" name="text" required minLength={50} rows={6} />
          <TextBox label="Súlyos allergiára vonatkozó külön megerősítés" name="severeText" required minLength={30} rows={3} />
        </AdminForm>
      </Section>
    </>
  );
}
