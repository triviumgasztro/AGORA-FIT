import { sql, type SQL } from "drizzle-orm";
import type { Database } from "@/server/db/connect";
import type { AuthUser } from "@/server/auth/core";
import { adminRead } from "./admin-common";

/*
 * The admin's view of what was logged (2026-12-18): the audit log (allergen data, recipes, cross-contact, severe-allergy
 * assessments, accounts, holds of order lines, views of health data) and the orders' state history, in one list,
 * newest first. Filter by who, what, when and what it concerned (ingredient, recipe, order, guest, account).
 *
 * Read only. The database keeps both logs append-only (0003, 0006: no UPDATE or DELETE for the staff role), and this
 * module only reads; no screen offers a change. The guest-allergy entries carry no allergen (0003: details '{}'),
 * so the list shows no health data.
 */

export const AUDIT_PAGE_SIZE = 50;

/** What an entry concerned, as the filter offers it. */
export const AUDIT_TARGETS = {
  alapanyag: { label: "Alapanyag", entities: ["ingredients", "ingredient_allergens", "ingredient_cross_contact"] },
  recept: { label: "Recept", entities: ["recipes", "recipe_items", "recipe_cross_contact", "severe_allergy_assessment"] },
  rendeles: { label: "Rendelés", entities: ["orders", "order_items"] },
  vendeg: { label: "Vendég", entities: ["customers", "customer_allergies", "diet_uploads"] },
  fiok: { label: "Fiók", entities: ["users"] },
  beallitas: {
    label: "Szabályok, beállítások",
    entities: ["guest_cancellation_settings", "ai_target_review_settings", "ai_profiles", "discount_rules", "retention_policies"],
  },
} as const;
export type AuditTarget = keyof typeof AUDIT_TARGETS;

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  insert: "Létrehozás",
  update: "Módosítás",
  delete: "Törlés",
  letrehozas: "Fiók létrehozása",
  aktivalas: "Aktiválás",
  letiltas: "Letiltás",
  felfuggesztes: "Felfüggesztés",
  jelszo_visszaallitas: "Jelszó-visszaállítás",
  megtekintes: "Egészségügyi adat megtekintése",
  allergia_ujraellenorzes: "Allergén-újraellenőrzés",
  recept_allapot: "Recept állapota (jóváhagyás, visszavonás)",
  recept_visszavonas: "Recept visszavonása – tételek visszatartva",
  visszatartas: "Tétel visszatartása",
  visszatartas_feloldva: "Visszatartás feloldva",
  visszatartas_lemondva: "Visszatartott tétel lemondva",
  allapotvaltas: "Rendelés állapota",
  fizetes: "Fizetési állapot",
  // 0022
  etel_csere: "Ételcsere (admin)",
  visszaterites_elokeszitve: "Visszatérítés előkészítve",
  visszaterites_teljesitve: "Visszatérítés teljesítve",
  visszaterites_elvetve: "Visszatérítés elvetve",
  megorzes_beallitas: "Megőrzési szabály rögzítése",
  megorzes_jovahagyas: "Megőrzési szabály jóváhagyása",
  megorzes_probafuttatas: "Megőrzési próbafuttatás (törlés nélkül)",
  // 0025–0026 (2026-12-25)
  mi_celertek_jovahagyva: "MI-célérték jóváhagyva (szakmai ellenőrzés)",
  mi_celertek_elutasitva: "MI-célérték elutasítva (szakmai ellenőrzés)",
  mi_celertek_tartomany: "MI-célértékek automatikus tartománya",
  lemondasi_szabaly: "Vendég általi lemondás szabálya",
  rendeles_lemondva_vendeg: "Rendelés lemondva a vendég által",
  kedvezmeny_letrehozas: "Kedvezményszabály létrehozása",
  kedvezmeny_modositas: "Kedvezményszabály módosítása",
  // 0028
  etrend_feltoltes_bekuldve: "Étrend feltöltve (vendég)",
  etrend_feltoltes_visszavonva: "Feltöltött étrend visszavonva (vendég)",
  etrend_feltoltes_ellenorzes: "Feltöltött étrend ellenőrzése",
  // 0031
  rendeles_nap_lemondva: "Rendelés egy napja lemondva",
};

export const AUDIT_ENTITY_LABEL: Record<string, string> = {
  ingredients: "alapanyag",
  ingredient_allergens: "alapanyag allergénjei",
  ingredient_cross_contact: "alapanyag keresztszennyeződése",
  recipes: "recept",
  recipe_items: "recept összetevői",
  recipe_cross_contact: "recept keresztszennyeződése",
  severe_allergy_assessment: "súlyos allergiás kockázatértékelés",
  orders: "rendelés",
  order_items: "rendelési tétel",
  customers: "vendég",
  customer_allergies: "vendég allergiái",
  users: "fiók",
  retention_policies: "megőrzési szabály",
  ai_profiles: "MI-kérdőív célértékei",
  ai_target_review_settings: "MI-célérték tartomány",
  guest_cancellation_settings: "lemondási szabály",
  discount_rules: "kedvezményszabály",
  diet_uploads: "feltöltött étrend",
};

export interface AuditFilter {
  /** Name or e-mail of who did it. */
  user: string | null;
  action: string | null;
  target: AuditTarget | null;
  /** Name of the ingredient or recipe, order number, guest name or account e-mail it concerned. */
  subject: string | null;
  /** Budapest dates, inclusive. */
  from: string | null;
  to: string | null;
  page: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseAuditFilter(p: Record<string, string | string[] | undefined>): AuditFilter {
  const one = (k: string) => {
    const v = p[k];
    return typeof v === "string" ? v.trim().slice(0, 200) : "";
  };
  const target = one("targy");
  const action = one("muvelet");
  const page = Number(one("oldal"));
  return {
    user: one("ki") || null,
    action: /^[a-z_]{1,40}$/.test(action) ? action : null,
    target: target in AUDIT_TARGETS ? (target as AuditTarget) : null,
    subject: one("erintett") || null,
    from: DATE_RE.test(one("tol")) ? one("tol") : null,
    to: DATE_RE.test(one("ig")) ? one("ig") : null,
    page: Number.isSafeInteger(page) && page > 1 ? Math.min(page, 10_000) : 1,
  };
}

export interface AuditEntry {
  key: string;
  at: string;
  userName: string | null;
  userEmail: string | null;
  role: string;
  action: string;
  entity: string;
  entityId: number | null;
  /** The ingredient, recipe, order, guest or account it concerned, by name. */
  subject: string | null;
  /** Link to the admin page of the subject, when there is one. */
  href: string | null;
  details: Record<string, unknown>;
}

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** One page of the logs, newest first, with the total count and the actions that occur (for the filter). */
export function listAuditLog(db: Database, user: AuthUser, filter: AuditFilter) {
  return adminRead(db, user, async (tx) => {
    const conds: SQL[] = [];
    if (filter.user) {
      const p = like(filter.user);
      conds.push(sql`(u.email ilike ${p} or (u.last_name || ' ' || u.first_name) ilike ${p} or (u.first_name || ' ' || u.last_name) ilike ${p})`);
    }
    if (filter.action) conds.push(sql`l.action = ${filter.action}`);
    if (filter.target) conds.push(sql`l.entity in (${sql.join(AUDIT_TARGETS[filter.target].entities.map((e) => sql`${e}`), sql`, `)})`);
    if (filter.subject) conds.push(sql`s.subject ilike ${like(filter.subject)}`);
    if (filter.from) conds.push(sql`(l.at at time zone 'Europe/Budapest')::date >= ${filter.from}::date`);
    if (filter.to) conds.push(sql`(l.at at time zone 'Europe/Budapest')::date <= ${filter.to}::date`);
    const where = conds.length ? sql`where ${sql.join(conds, sql` and `)}` : sql``;

    const base = sql`
      with log as (
        select 'a' || a.id as key, a.created_at as at, a.user_id, a.role, a.action, a.entity, a.entity_id, a.details
        from audit_log a
        union all
        select 'h' || h.id, h.changed_at, h.changed_by, h.role,
               case when h.from_status is not distinct from h.to_status and h.from_payment is distinct from h.to_payment then 'fizetes' else 'allapotvaltas' end,
               'orders', h.order_id,
               jsonb_strip_nulls(jsonb_build_object('from', h.from_status, 'to', h.to_status, 'from_payment', h.from_payment,
                                                    'to_payment', h.to_payment, 'note', nullif(h.note, '')))
        from order_status_history h
      )
      select l.*, u.last_name || ' ' || u.first_name as user_name, u.email as user_email, s.subject, s.href
      from log l
      left join users u on u.id = l.user_id
      left join lateral (
        select case
          when l.entity in ('recipes', 'recipe_items', 'recipe_cross_contact') then (select r.name from recipes r where r.id = l.entity_id)
          when l.entity = 'severe_allergy_assessment' then (select r.name from severe_allergy_assessments x join recipes r on r.id = x.recipe_id where x.id = l.entity_id)
          when l.entity in ('ingredients', 'ingredient_allergens', 'ingredient_cross_contact') then (select i.name from ingredients i where i.id = l.entity_id)
          when l.entity = 'orders' then (select o.number from orders o where o.id = l.entity_id)
          when l.entity = 'order_items' then (select o.number || ' · ' || oi.meal_name from order_items oi join orders o on o.id = oi.order_id where oi.id = l.entity_id)
          when l.entity in ('customers', 'customer_allergies') then (select cu.last_name || ' ' || cu.first_name from customers c join users cu on cu.id = c.user_id where c.id = l.entity_id)
          when l.entity = 'users' then (select x.email from users x where x.id = l.entity_id)
        end as subject,
        case
          when l.entity in ('recipes', 'recipe_items', 'recipe_cross_contact') then '/admin/receptek/' || l.entity_id
          when l.entity = 'severe_allergy_assessment' then (select '/admin/receptek/' || x.recipe_id from severe_allergy_assessments x where x.id = l.entity_id)
          when l.entity in ('ingredients', 'ingredient_allergens', 'ingredient_cross_contact') then '/admin/alapanyagok/' || l.entity_id
          when l.entity = 'orders' then '/admin/rendelesek/' || l.entity_id
          when l.entity = 'order_items' then (select '/admin/rendelesek/' || oi.order_id from order_items oi where oi.id = l.entity_id)
          when l.entity in ('customers', 'customer_allergies') then '/admin/vendegek/' || l.entity_id
        end as href
      ) s on true
      ${where}`;

    const offset = (filter.page - 1) * AUDIT_PAGE_SIZE;
    const rows = (await tx.execute(sql`${base} order by l.at desc, l.key desc limit ${AUDIT_PAGE_SIZE} offset ${offset}`)).rows as Record<string, unknown>[];
    const [{ n }] = (await tx.execute(sql`select count(*)::int as n from (${base}) q`)).rows as { n: number }[];
    const actions = (
      (await tx.execute(sql`select distinct action from audit_log union select 'allapotvaltas' union select 'fizetes' order by 1`)).rows as { action: string }[]
    ).map((r) => r.action);

    const entries: AuditEntry[] = rows.map((r) => ({
      key: String(r.key),
      at: r.at instanceof Date ? r.at.toISOString() : String(r.at),
      userName: (r.user_name as string | null) ?? null,
      userEmail: (r.user_email as string | null) ?? null,
      role: String(r.role ?? ""),
      action: String(r.action),
      entity: String(r.entity),
      entityId: r.entity_id === null || r.entity_id === undefined ? null : Number(r.entity_id),
      subject: (r.subject as string | null) ?? null,
      href: (r.href as string | null) ?? null,
      details: (r.details as Record<string, unknown>) ?? {},
    }));
    return { entries, total: Number(n), actions, pageSize: AUDIT_PAGE_SIZE };
  });
}
