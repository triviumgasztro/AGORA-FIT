import type { Metadata } from "next";
import { AdminForm } from "@/components/admin/AdminForm";
import { Badge, Check, Input, PageTitle, Section, Select, Table } from "@/components/admin/fields";
import { Notice } from "@/components/ui/Notice";
import { liveAdmin } from "@/server/auth/session";
import {
  DISCOUNT_TYPE_LABEL,
  DISCOUNT_TYPES,
  combinesNow,
  discountRuleLog,
  listDiscountRules,
  type DiscountRuleRow,
} from "@/server/dal/admin-discounts";
import type { DiscountRuleType } from "@/lib/ordering/discounts";

export const metadata: Metadata = { title: "Kedvezmények" };

const when = new Intl.DateTimeFormat("hu-HU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Budapest" });
const huf = (v: number) => `${v.toLocaleString("hu-HU")} Ft`;
const amountOf = (r: Pick<DiscountRuleRow, "kind" | "value">) => (r.kind === "szazalek" ? `${Math.round(r.value * 10000) / 100}%` : huf(r.value));

const FIELD_LABEL: Record<string, string> = {
  label: "megnevezés",
  kind: "fajta",
  value: "mérték",
  active: "aktív",
  valid_from: "érvényes ettől",
  valid_to: "érvényes eddig",
  conditions: "feltételek",
  code: "kód",
  combinable_with: "kombinálható",
  priority: "sorrend",
  max_uses: "összes felhasználás",
  max_uses_per_customer: "vendégenként",
};
const CONDITION_LABEL: Record<string, string> = { minBasket: "legkisebb kosár", minDaysPerWeek: "nap/hét", minMealsPerDay: "étkezés/nap", weekdays: "napok", slots: "étkezések" };
/** A logged value in words: the rate as a percent, yes/no, the conditions by name. */
function show(field: string, v: unknown, kind: "szazalek" | "fix" | undefined): string {
  if (v === null || v === undefined) return "–";
  if (field === "value" && typeof v === "number") return kind === "fix" ? huf(v) : `${Math.round(v * 10000) / 100}%`;
  if (typeof v === "boolean") return v ? "igen" : "nem";
  if (field === "kind") return v === "szazalek" ? "százalék" : "fix összeg";
  if (field === "combinable_with" && Array.isArray(v)) return v.length ? v.map((x) => DISCOUNT_TYPE_LABEL[x as DiscountRuleType] ?? String(x)).join(", ") : "semmivel";
  if (field === "conditions" && typeof v === "object") {
    const parts = Object.entries(v as Record<string, unknown>).map(([k, x]) => `${CONDITION_LABEL[k] ?? k}: ${Array.isArray(x) ? x.join(", ") : String(x)}`);
    return parts.length ? parts.join("; ") : "nincs";
  }
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/**
 * Discount rules (2026-12-25, 0027). Every rule with its terms and use, what combines with what, editing with a
 * required basis (logged by the database), switching on and off, a new general coupon or daily rule, and the log.
 * Decision D8 – no stacking at launch – is shown and kept: the database refuses switching it on. Placed orders keep
 * their prices (0023): changes apply to new orders only.
 */
export default async function DiscountsPage() {
  const { db, user } = await liveAdmin();
  const [{ rules, settings }, log] = await Promise.all([listDiscountRules(db, user), discountRuleLog(db, user)]);
  const stacking = settings.stackingEnabled;
  const activeTypes = DISCOUNT_TYPES.filter((ty) => rules.some((r) => r.active && r.type === ty));

  return (
    <>
      <PageTitle eyebrow="Árazás" title="Kedvezmények">
        <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">
          A kedvezmények csak az ételek árából járnak (csomagolás és kiszállítás nem), legfeljebb {Math.round(settings.maxTotalRate * 100)}%-ig
          {settings.floorAtIngredientCost ? ", és soha nem az alapanyagköltség alá" : ""}. Kedvezményszabályt törölni nem lehet, csak kikapcsolni;
          minden változás az indoklással együtt a naplóba kerül.
        </p>
      </PageTitle>

      <Notice
        tone={stacking ? "warning" : "info"}
        title={stacking ? "A halmozás be van kapcsolva" : "Halmozás: kikapcsolva (D8 döntés) – egy rendelésre egy kedvezmény jár"}
        className="mb-4 max-w-3xl"
      >
        <span data-stacking={stacking ? "be" : "ki"}>
          {stacking
            ? "Két kedvezmény csak akkor vonható össze, ha mindkettő engedi a másik típusát (lásd a táblázatot)."
            : "Ha egy rendelésre több kedvezmény is járna, a rendszer csak a vendégnek legkedvezőbbet alkalmazza, a többit a pénztár jelzi („nem vonható össze”). Ezt az adatbázis is betartja. A szabályoknál rögzíthető, mivel lennének kombinálhatók, de ez csak akkor lép életbe, ha a halmozást külön üzleti döntés engedélyezi – ez fejlesztést (migrációt) igényel, innen nem kapcsolható be."}
        </span>
      </Notice>
      <Notice tone="info" title="A leadott rendelések ára nem változik" className="mb-6 max-w-3xl">
        A módosítás csak az ezután leadott rendelésekre hat. A már leadott rendelések tételárai és kedvezménysorai az adatbázisban rögzítettek
        (0023): sem innen, sem máshonnan nem írhatók át.
      </Notice>

      <Section title="Mi mivel kombinálható" description="Most érvényes állapot, a rendelés pillanatában ugyanígy dönt a rendszer.">
        <Table head={["", ...DISCOUNT_TYPES.map((ty) => DISCOUNT_TYPE_LABEL[ty])]} label="Kombinálhatóság">
          {DISCOUNT_TYPES.map((a) => (
            <tr key={a}>
              <th scope="row" className="px-3 py-2 text-left font-medium">
                {DISCOUNT_TYPE_LABEL[a]}
              </th>
              {DISCOUNT_TYPES.map((b) => {
                const pairs = a === b ? false : rules.some((x) => x.type === a && x.active && rules.some((y) => y.type === b && y.active && y.id !== x.id && combinesNow(stacking, x, y)));
                return (
                  <td key={b} className="px-3 py-2" data-combine={`${a}:${b}`} data-combine-value={a === b ? "egyedi" : pairs ? "igen" : "nem"}>
                    {a === b ? <span className="text-muted">–</span> : pairs ? <Badge tone="good">kombinálható</Badge> : <Badge tone="neutral">nem kombinálható</Badge>}
                  </td>
                );
              })}
            </tr>
          ))}
        </Table>
        <p className="mt-2 text-[12.5px] text-muted">
          Aktív típusok most: {activeTypes.length ? activeTypes.map((ty) => DISCOUNT_TYPE_LABEL[ty]).join(", ") : "nincs"}.
        </p>
      </Section>

      <Section title="Kedvezményszabályok" description="A sorrend döntetlennél számít (kisebb szám előrébb). A mérték és a feltételek a következő rendeléstől élnek.">
        <div className="space-y-3">
          {rules.map((r) => (
            <RuleCard key={r.id} rule={r} stacking={stacking} />
          ))}
        </div>
      </Section>

      <Section title="Új kedvezmény" description="Általános kupon (kóddal, minden vendégnek) vagy napi kedvezmény (kód nélkül, a feltételei szerint). Edzői kupon az edző oldalán készül.">
        <AdminForm op="discount.create" submitLabel="Létrehozás" resetOnSuccess className="max-w-3xl">
          <div data-discount-new className="grid gap-3 sm:grid-cols-2">
            <Select label="Típus" name="type" options={[{ value: "kupon", label: "Kupon (kóddal)" }, { value: "napi", label: "Napi (kód nélkül, automatikus)" }]} />
            <Select label="Fajta" name="kind" options={[{ value: "szazalek", label: "Százalék" }, { value: "fix", label: "Fix összeg (Ft)" }]} />
            <Input label="Kuponkód (csak kuponnál)" name="code" maxLength={20} placeholder="pl. TAVASZ10" />
            <Input label="Megnevezés" name="label" required maxLength={120} />
            <Input label="Mérték (% vagy Ft)" name="amount" required inputMode="decimal" />
            <Input label="Sorrend" name="priority" type="number" min={0} max={1000} defaultValue={50} />
            <Input label="Érvényes ettől" name="validFrom" type="date" />
            <Input label="Érvényes eddig" name="validTo" type="date" />
            <Input label="Összes felhasználás (üres = korlátlan)" name="maxUses" type="number" min={1} />
            <Input label="Vendégenként (üres = korlátlan)" name="maxUsesPerCustomer" type="number" min={1} />
            <Input label="Legkisebb kosár, Ft (üres = nincs)" name="minBasket" type="number" min={1} />
            <Input label="Napi kedvezménynél: legalább ennyi étkezés egy napon" name="minMealsPerDay" type="number" min={1} max={5} />
          </div>
          <CombineChecks own={null} defaults={[]} stacking={stacking} />
          <Check label="Létrehozáskor bekapcsolva" name="active" defaultChecked={false} className="mt-3" />
          <Input label="A létrehozás oka (kötelező, pl. üzleti döntés, kampány)" name="basis" required maxLength={450} className="mt-3" />
        </AdminForm>
      </Section>

      <Section title="Változásnapló" description="Az utolsó 30 változás. A teljes napló a Napló oldalon (Szabályok, beállítások).">
        <Table head={["Időpont", "Ki", "Szabály", "Változás", "Indoklás"]} label="Kedvezményszabályok változásai" empty={log.length === 0}>
          {log.map((l) => (
            <tr key={l.id} data-discount-log className="align-top">
              <td className="px-3 py-2 whitespace-nowrap">{when.format(new Date(l.at))}</td>
              <td className="px-3 py-2">{l.who ?? "rendszer"}</td>
              <td className="px-3 py-2">
                {l.details.label}
                {l.action === "kedvezmeny_letrehozas" && <span className="block text-[12px] text-muted">létrehozás</span>}
              </td>
              <td className="px-3 py-2 text-[12.5px]">
                {Object.entries(l.details.changes ?? {}).map(([k, c]) => (
                  <span key={k} className="block">
                    {FIELD_LABEL[k] ?? k}:{" "}
                    {l.action === "kedvezmeny_letrehozas"
                      ? show(k, c.new, l.details.kind)
                      : `${show(k, c.old, l.details.kind)} → ${show(k, c.new, l.details.kind)}`}
                  </span>
                ))}
              </td>
              <td className="px-3 py-2 text-[12.5px] text-ink-soft">{l.details.note || "–"}</td>
            </tr>
          ))}
        </Table>
      </Section>
    </>
  );
}

function CombineChecks({ own, defaults, stacking }: { own: DiscountRuleType | null; defaults: DiscountRuleType[]; stacking: boolean }) {
  return (
    <fieldset className="mt-3">
      <legend className="text-[13px] font-medium text-ink">Kombinálható ezekkel (ha a halmozás engedélyezett)</legend>
      <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
        {DISCOUNT_TYPES.filter((ty) => ty !== own).map((ty) => (
          <Check key={ty} label={DISCOUNT_TYPE_LABEL[ty]} name="combinableWith" value={ty} defaultChecked={defaults.includes(ty)} />
        ))}
      </div>
      {!stacking && <p className="mt-1 text-[12px] text-muted">A D8 döntés miatt most nem lép életbe: egy rendelésre egy kedvezmény jár.</p>}
    </fieldset>
  );
}

function RuleCard({ rule: r, stacking }: { rule: DiscountRuleRow; stacking: boolean }) {
  const c = r.conditions ?? {};
  const terms = [
    c.minBasket ? `legalább ${huf(c.minBasket)} kosár` : null,
    c.minDaysPerWeek ? `legalább ${c.minDaysPerWeek} nap egy héten` : null,
    c.minMealsPerDay ? `legalább ${c.minMealsPerDay} étkezés egy napon` : null,
    c.weekdays?.length ? `napok: ${c.weekdays.join(", ")}` : null,
    c.slots?.length ? `étkezések: ${c.slots.join(", ")}` : null,
  ].filter(Boolean);
  const window = r.validFrom || r.validTo ? `${r.validFrom ?? "…"} – ${r.validTo ?? "…"}` : "határidő nélkül";
  return (
    <details data-discount-rule={r.key} data-discount-active={r.active ? "igen" : "nem"} className="rounded-xl border border-line bg-surface">
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
        <span className="font-medium text-ink">{r.label}</span>
        <Badge tone="neutral">{DISCOUNT_TYPE_LABEL[r.type]}</Badge>
        <span className="tabular-nums" data-discount-amount>
          {amountOf(r)}
        </span>
        {r.active ? <Badge tone="good">aktív</Badge> : <Badge tone="warn">kikapcsolva</Badge>}
        {r.code && <span className="font-mono text-[12.5px]">{r.code}</span>}
        {r.trainer && <span className="text-[12.5px] text-muted">edző: {r.trainer}</span>}
        <span className="text-[12.5px] text-muted">{window}</span>
        <span className="text-[12.5px] text-muted" data-discount-used>
          {r.usedOn} rendelésen
        </span>
        <span className="text-[12.5px]" data-discount-combinable>
          {stacking && r.combinableWith.length
            ? `kombinálható: ${r.combinableWith.map((ty) => DISCOUNT_TYPE_LABEL[ty]).join(", ")}`
            : "nem kombinálható"}
        </span>
      </summary>
      <div className="space-y-4 border-t border-line px-4 py-4">
        <p className="text-[13px] text-ink-soft">
          Feltételek: {terms.length ? terms.join("; ") : "nincs külön feltétel"}
          {r.maxUses ? `; összesen legfeljebb ${r.maxUses} rendelés` : ""}
          {r.maxUsesPerCustomer ? `; vendégenként legfeljebb ${r.maxUsesPerCustomer}` : ""}.
          {r.usedOn > 0 && " A már leadott rendelésein a kedvezmény összege nem változik."}
        </p>
        <AdminForm op="discount.update" hidden={{ id: String(r.id) }} submitLabel="Módosítás mentése" className="max-w-3xl">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Megnevezés" name="label" required maxLength={120} defaultValue={r.label} />
            <Input
              label={r.kind === "szazalek" ? "Mérték (%)" : "Mérték (Ft)"}
              name="amount"
              required
              inputMode="decimal"
              defaultValue={r.kind === "szazalek" ? Math.round(r.value * 10000) / 100 : r.value}
            />
            <Input label="Érvényes ettől" name="validFrom" type="date" defaultValue={r.validFrom ?? ""} />
            <Input label="Érvényes eddig" name="validTo" type="date" defaultValue={r.validTo ?? ""} />
            <Input label="Sorrend" name="priority" type="number" min={0} max={1000} defaultValue={r.priority} />
            <Input label="Legkisebb kosár, Ft (üres = nincs)" name="minBasket" type="number" min={1} defaultValue={c.minBasket ?? ""} />
            <Input label="Összes felhasználás (üres = korlátlan)" name="maxUses" type="number" min={1} defaultValue={r.maxUses ?? ""} />
            <Input label="Vendégenként (üres = korlátlan)" name="maxUsesPerCustomer" type="number" min={1} defaultValue={r.maxUsesPerCustomer ?? ""} />
            {r.type === "elore_fizetett_heti" && (
              <Input label="Legalább ennyi nap egy héten" name="minDaysPerWeek" type="number" min={1} max={7} defaultValue={c.minDaysPerWeek ?? ""} />
            )}
            {r.type === "napi" && (
              <Input label="Legalább ennyi étkezés egy napon" name="minMealsPerDay" type="number" min={1} max={5} defaultValue={c.minMealsPerDay ?? ""} />
            )}
          </div>
          {r.type !== "elore_fizetett_heti" && <input type="hidden" name="minDaysPerWeek" value={c.minDaysPerWeek ?? ""} />}
          {r.type !== "napi" && <input type="hidden" name="minMealsPerDay" value={c.minMealsPerDay ?? ""} />}
          <CombineChecks own={r.type} defaults={r.combinableWith} stacking={stacking} />
          <Check label="Aktív" name="active" defaultChecked={r.active} className="mt-3" />
          <Input label="A módosítás oka (kötelező)" name="basis" required maxLength={450} className="mt-3" />
        </AdminForm>
      </div>
    </details>
  );
}
