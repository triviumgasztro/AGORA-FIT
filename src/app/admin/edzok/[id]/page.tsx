import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Input, NumberInput, PageTitle, Section, Select, Table } from "@/components/admin/fields";
import { liveAdmin } from "@/server/auth/session";
import { getTrainer, MAX_COUPON_RATE } from "@/server/dal/admin-edzok";
import { day, dec } from "@/lib/admin-labels";

export const metadata: Metadata = { title: "Edző" };

export default async function TrainerPage({ params }: { params: Promise<{ id: string }> }) {
  const { db, user } = await liveAdmin();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const data = await getTrainer(db, user, id);
  if (!data) notFound();
  const { trainer, codes, catalogs, availableCatalogs, coupons, guests } = data;

  return (
    <>
      <PageTitle eyebrow="Edzők" title={trainer.displayName}>
        <div className="flex flex-wrap items-center gap-2">
          {!trainer.active ? <Badge>letiltva</Badge> : trainer.mustChangePassword ? <Badge tone="warn">ideiglenes jelszó</Badge> : <Badge tone="good">aktív</Badge>}
          <AdminForm
            op="trainer.active"
            hidden={{ id, active: !trainer.active }}
            submitLabel={trainer.active ? "Letiltás" : "Újraengedélyezés"}
            variant={trainer.active ? "danger" : "secondary"}
            layout="inline"
            confirm={trainer.active ? "Letiltod az edzői fiókot? Azonnal kijelentkeztetjük; a vendégei hozzárendelése megmarad." : undefined}
          />
        </div>
      </PageTitle>
      <div className="flex flex-col gap-5">
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Adatok">
            <AdminForm op="trainer.update" hidden={{ id }}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input label="Vezetéknév" name="lastName" required defaultValue={trainer.lastName} />
                <Input label="Keresztnév" name="firstName" required defaultValue={trainer.firstName} />
                <Input label="Megjelenített név" name="displayName" required defaultValue={trainer.displayName} />
                <Input label="Titulus" name="title" defaultValue={trainer.title} />
              </div>
              <p className="text-[12.5px] text-muted">
                Belépés: {trainer.email} · utoljára: {day(trainer.lastLoginAt)}
              </p>
            </AdminForm>
          </Section>
          <Section title="Jelszó" description="Új ideiglenes jelszót adhatsz, ha az edző elfelejtette. Az edzőt kijelentkeztetjük, és első belépéskor újat kell választania.">
            <AdminForm op="trainer.resetPassword" hidden={{ id }} submitLabel="Új ideiglenes jelszó" variant="secondary" confirm="Új ideiglenes jelszót adsz? A régi azonnal érvényét veszti." />
          </Section>
        </div>

        <Section title="Kiosztott kínálatok" description="Az edző csak ezek jóváhagyott receptjeiből állíthat össze étrendet.">
          {catalogs.length === 0 ? (
            <p className="text-[13.5px] text-muted">Még nincs kiosztott kínálat: az edző nem tud étrendet összeállítani.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {catalogs.map((c) => (
                <li key={c.id} className="flex items-center gap-3 text-[14px]">
                  <Link href={`/admin/kinalatok/${c.id}`} className="-my-1 inline-block py-1 text-forest-800 hover:underline">
                    {c.name}
                  </Link>
                  <AdminForm op="catalog.trainer.remove" hidden={{ catalogId: c.id, trainerId: id }} submitLabel="Visszavonás" variant="link" layout="inline" />
                </li>
              ))}
            </ul>
          )}
          {availableCatalogs.length > 0 && (
            <AdminForm op="catalog.trainer.add" hidden={{ trainerId: id }} layout="inline" submitLabel="Kiosztás" className="mt-4">
              <Select label="Általános kínálat" name="catalogId" options={availableCatalogs.map((c) => ({ value: c.id, label: c.name }))} className="min-w-56" />
            </AdminForm>
          )}
        </Section>

        <Section title="Ajánlói kódok" description="Regisztrációkor ezzel kapcsolódik a vendég az edzőhöz.">
          <ul className="flex flex-col gap-2">
            {codes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 text-[14px]">
                <code className="font-mono">{c.code}</code>
                {c.active ? <Badge tone="good">aktív</Badge> : <Badge>inaktív</Badge>}
                <AdminForm op="trainer.code.active" hidden={{ id: c.id, active: !c.active }} submitLabel={c.active ? "Kikapcsolás" : "Bekapcsolás"} variant="link" layout="inline" />
              </li>
            ))}
          </ul>
          <AdminForm op="trainer.code.add" hidden={{ trainerId: id }} layout="inline" submitLabel="Hozzáadás" resetOnSuccess className="mt-4">
            <Input label="Új kód" name="code" required className="w-48" placeholder="NEV-24" />
          </AdminForm>
        </Section>

        <Section title="Edzői kuponok" description={`Csak ennek az edzőnek a vendégei használhatják, csak ételre (az adatbázis is ellenőrzi). Legfeljebb ${MAX_COUPON_RATE * 100}%.`}>
          <Table head={["Kód", "Megnevezés", "Mérték", "Érvényes", "Korlát", "Felhasználva", ""]} empty={coupons.length === 0}>
            {coupons.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-2 font-mono">{c.code}</td>
                <td className="px-3 py-2">{c.label}</td>
                <td className="px-3 py-2 tabular-nums">{dec(c.value * 100)}%</td>
                <td className="px-3 py-2">{c.validFrom || c.validTo ? `${c.validFrom ?? "…"} – ${c.validTo ?? "…"}` : "nincs korlát"}</td>
                <td className="px-3 py-2">{[c.maxUses && `${c.maxUses} összesen`, c.maxUsesPerCustomer && `${c.maxUsesPerCustomer} / vendég`].filter(Boolean).join(", ") || "–"}</td>
                <td className="px-3 py-2 tabular-nums">{c.used}</td>
                <td className="px-3 py-2 text-right">
                  <AdminForm op="trainer.coupon.active" hidden={{ id: c.id, active: !c.active }} submitLabel={c.active ? "Kikapcsolás" : "Bekapcsolás"} variant="link" layout="inline" />
                </td>
              </tr>
            ))}
          </Table>
          <AdminForm op="trainer.coupon.create" hidden={{ trainerId: id }} layout="inline" submitLabel="Kupon létrehozása" resetOnSuccess className="mt-4">
            <Input label="Kód" name="code" required className="w-36" placeholder="NEV10" />
            <Input label="Megnevezés" name="label" required className="min-w-48" />
            <NumberInput label="Mérték (%)" name="percent" required className="w-24" defaultValue="10" />
            <Input label="Érvényes ettől" name="validFrom" type="date" />
            <Input label="eddig" name="validTo" type="date" />
            <NumberInput label="Összes" name="maxUses" className="w-20" />
            <NumberInput label="Vendégenként" name="maxUsesPerCustomer" className="w-24" />
          </AdminForm>
        </Section>

        <Section title={`Vendégek (${guests.length})`} description="Az edzőhöz kapcsolt vendégek. A hozzárendelést a Vendégek oldalon lehet módosítani, indoklással.">
          {guests.length === 0 ? (
            <p className="text-[13.5px] text-muted">Még nincs vendége.</p>
          ) : (
            <ul className="grid gap-1 text-[14px] sm:grid-cols-2">
              {guests.map((g) => (
                <li key={g.customerId}>
                  {g.lastName} {g.firstName} <span className="text-[12.5px] text-muted">· {day(g.linkedAt)} óta</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
