import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";

/*
 * H8 (2026-12-26): the database's protection, checked as a whole on a freshly migrated database – not per feature.
 * A future migration that widens access (a table without row-level security, a function anyone may run, a new grant
 * to the guest's or the trainer's role) fails here and has to be reviewed on purpose: the expected lists below are
 * the reviewed state, to be changed only together with that review.
 */

let conn: Connection;
const q = async (s: SQL) => (await conn.db.execute(s)).rows as Record<string, unknown>[];
const APP_ROLES = ["agora_app", "agora_trainer", "agora_kitchen", "agora_staff"];

/**
 * Tables without row-level security: reference and settings data with no personal data, readable by the guest and
 * the trainer only column by column (cost prices and margins are not among the columns).
 */
const NO_RLS = ["discount_settings", "ingredients", "pricing_settings", "restaurants", "risk_notices", "trainers"];

/** Whole-table privileges of the guest's and the trainer's database roles (everything else is column by column or none). */
const TABLE_GRANTS = {
  agora_app: [
    "ai_generations SELECT",
    "ai_profiles SELECT",
    "catalog_ingredients SELECT",
    "catalog_recipes SELECT",
    "consents SELECT",
    "customer_allergies DELETE,SELECT",
    "customer_dislikes DELETE,SELECT",
    "customer_trainer_history SELECT",
    "customers SELECT",
    "delivery_profiles INSERT,SELECT,UPDATE",
    "diet_changes SELECT",
    "diet_meal_items DELETE,SELECT",
    "diet_meals DELETE,SELECT",
    "diet_upload_files SELECT",
    "diet_uploads SELECT",
    "diets SELECT",
    "discount_settings SELECT",
    "risk_acknowledgements SELECT",
    "trainers SELECT",
  ],
  agora_trainer: [
    "catalog_ingredients SELECT",
    "catalog_recipes SELECT",
    "consents SELECT",
    "customer_allergies DELETE,SELECT",
    "customer_dislikes DELETE,SELECT",
    "customer_trainer_history SELECT",
    "customers SELECT",
    "diet_changes SELECT",
    "diet_meal_items DELETE,SELECT",
    "diet_meals DELETE,SELECT",
    "diets SELECT",
    "discount_settings SELECT",
    "trainers SELECT",
  ],
  agora_kitchen: [] as string[],
};

/** Columns no role but the staff may ever read. */
const SECRET_COLUMNS = [
  "users.password_hash",
  "password_resets.token_hash",
  "ingredients.purchase_price_per_kg",
  "ingredients.yield_factor",
  "pricing_settings.labour_per_slot",
  "pricing_settings.min_price_per_slot",
  "pricing_settings.overhead_per_portion",
  "pricing_settings.overhead_rate",
  "pricing_settings.profit_mode",
  "pricing_settings.profit_rate",
];

/** Staff-only tables: the guest's, the trainer's and the kitchen's roles have no privilege on them at all. */
const STAFF_ONLY = ["audit_log", "payment_events", "recipe_versions", "order_refunds", "order_item_swaps", "password_resets", "sessions", "notifications"];

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
}, 180_000);

afterAll(async () => {
  await conn?.close();
});

describe("adatbázis-védelem egészében", () => {
  it("minden táblán sorszintű védelem, kényszerítve – kivéve a felsorolt, személyes adatot nem tartalmazó törzsadatokat", async () => {
    const rows = await q(sql`select c.relname as t, c.relrowsecurity as rls, c.relforcerowsecurity as force from pg_class c
      join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`);
    expect(rows.length).toBeGreaterThan(40);
    expect(rows.filter((r) => !(r.rls && r.force)).map((r) => r.t)).toEqual(NO_RLS);
    const personal = await q(sql`select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public'
      and table_name in (${sql.join(NO_RLS.map((t) => sql`${t}`), sql`, `)}) and column_name ~ '(email|phone|address|password|birth|weight_kg|height_cm|health)'`);
    expect(personal).toEqual([]);
  });

  it("a SECURITY DEFINER függvények rögzített search_path-szal futnak, és egyiket sem hívhatja bárki (PUBLIC)", async () => {
    const noPath = await q(sql`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) x where x like 'search_path=%')`);
    expect(noPath).toEqual([]);
    const publicExec = await q(sql`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef
      and has_function_privilege('public', p.oid, 'EXECUTE') order by 1`);
    expect(publicExec).toEqual([]);
    expect(await q(sql`select has_function_privilege('agora_app', 'app_referral_code_ok(text)', 'EXECUTE') as app,
      has_function_privilege('agora_trainer', 'app_referral_code_ok(text)', 'EXECUTE') as trainer`)).toEqual([{ app: true, trainer: false }]);
  });

  it("nincs PUBLIC tábla- vagy szekvenciajog; az alkalmazás szerepköreinek nincs TRUNCATE, TRIGGER vagy REFERENCES joga", async () => {
    expect(await q(sql`select table_name from information_schema.role_table_grants where grantee = 'PUBLIC' and table_schema = 'public'`)).toEqual([]);
    expect(
      await q(sql`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'S'
        and (has_sequence_privilege('public', c.oid, 'USAGE') or has_sequence_privilege('public', c.oid, 'UPDATE'))`),
    ).toEqual([]);
    expect(
      await q(sql`select grantee, table_name, privilege_type from information_schema.role_table_grants where table_schema = 'public'
        and grantee in (${sql.join(APP_ROLES.map((r) => sql`${r}`), sql`, `)}) and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')`),
    ).toEqual([]);
  });

  it("az alkalmazás szerepkörei nem jelentkezhetnek be, nem superuserek, és nem kerülhetik meg a sorszintű védelmet", async () => {
    const roles = await q(sql`select rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname like 'agora\\_%' order by 1`);
    expect(roles.map((r) => r.rolname)).toEqual(APP_ROLES.slice().sort());
    for (const r of roles) expect(r, String(r.rolname)).toMatchObject({ rolcanlogin: false, rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false });
  });

  it("a vendég és az edző teljes táblás jogai pontosan az átnézett lista; a konyhának nincs tábla- vagy oszlopjoga", async () => {
    for (const [role, want] of Object.entries(TABLE_GRANTS)) {
      const got = await q(sql`select table_name || ' ' || string_agg(privilege_type, ',' order by privilege_type) as g from information_schema.role_table_grants
        where grantee = ${role} and table_schema = 'public' group by table_name order by 1`);
      expect(got.map((r) => r.g), role).toEqual(want);
    }
    expect(await q(sql`select table_name, column_name from information_schema.column_privileges where grantee = 'agora_kitchen' and table_schema = 'public'`)).toEqual([]);
  });

  it("jelszó, token, beszerzési ár, kihozatal, munkadíj, rezsi és haszon: csak a személyzet olvashatja", async () => {
    for (const role of ["agora_app", "agora_trainer", "agora_kitchen"]) {
      for (const tc of SECRET_COLUMNS) {
        const [table, column] = tc.split(".");
        const [r] = await q(sql`select has_column_privilege(${role}, ${table}, ${column}, 'SELECT') as can`);
        expect(r.can, `${role} ${tc}`).toBe(false);
      }
      for (const table of STAFF_ONLY) {
        const [r] = await q(sql`select exists (select 1 from information_schema.role_table_grants where grantee = ${role} and table_schema = 'public' and table_name = ${table})
          or exists (select 1 from information_schema.column_privileges where grantee = ${role} and table_schema = 'public' and table_name = ${table}) as any`);
        expect(r.any, `${role} ${table}`).toBe(false);
      }
    }
  });
});
