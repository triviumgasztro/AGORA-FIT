import { forcedToday } from "./test-clock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { connect, migrate, type Connection } from "@/server/db/connect";
import { asSystem, withContext, type DbContext } from "@/server/db/context";
import { seedReference } from "@/server/db/seed";
import { seedPreviewDemo } from "@/server/db/demo";
import { authenticate, contextOf, createSession, resolveSession, type AuthUser } from "@/server/auth/core";
import * as U from "@/server/dal/diet-uploads";
import { detectUploadType, safeFileName } from "@/lib/upload-types";
import { todayIso } from "@/lib/ordering/calendar";
import { pinDatabaseToday } from "./test-clock";

/*
 * 0028: the guest uploads the diet they received from their trainer. Never a diet or an approval by itself; the admin
 * reviews it (in review → recorded / refused with a reason). The file type is checked by its first bytes, in the
 * application and again in the database; at most 4 MB and 10 files. Only the guest (own) and the admin read the
 * files – not another guest, the trainer or the kitchen, not even directly. Nobody deletes. Files here are made up.
 */

let conn: Connection;
const PASSWORD = "demo-jelszo-123";
const today = forcedToday ?? todayIso(Date.now());
const u = {} as Record<"admin" | "eszter" | "bence" | "trainer" | "kitchen", AuthUser>;

const PDF = new Uint8Array([...Buffer.from("%PDF-1.4\n% teszt\n"), ...new Uint8Array(200).fill(32)]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const HEIC = new Uint8Array([0, 0, 0, 24, ...Buffer.from("ftypheic"), 0, 0, 0, 0]);
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 20, 0, 0, 0]);
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]);
const HTML = new Uint8Array(Buffer.from("<!doctype html><script>alert(1)</script>"));

async function login(email: string) {
  const r = await authenticate(conn.db, email, PASSWORD);
  if (!r.ok) throw new Error(email);
  const user = await resolveSession(conn.db, (await createSession(conn.db, r.userId)).token);
  if (!user) throw new Error(email);
  return user;
}
const raw = (ctx: DbContext, q: SQL) =>
  withContext(conn.db, ctx, async (tx) => (await tx.execute(q)).rows as Record<string, unknown>[]).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.cause instanceof Error ? e.cause.message : String(e));
  });
const sys = async (q: SQL) => (await asSystem(conn.db, (tx) => tx.execute(q))).rows as Record<string, unknown>[];
const start = (who: AuthUser, over: Partial<U.UploadStart> = {}) =>
  U.startMyDietUpload(conn.db, who, { trainerName: "Külső Edző", trainerEmail: "", title: "Szálkásító", validFrom: today, note: "", ...over });
const id = <T>(r: { ok: true; value: T } | { ok: false; error: string }) => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

let submitted = 0;
let fileId = 0;

beforeAll(async () => {
  conn = connect(process.env.TEST_DATABASE_URL ?? "pglite:memory");
  await migrate(conn);
  await pinDatabaseToday(conn);
  await seedReference(conn.db);
  await seedPreviewDemo(conn.db, PASSWORD, today);
  u.admin = await login("admin@example.hu");
  u.eszter = await login("kovacs.eszter@example.hu");
  u.bence = await login("toth.bence@example.hu");
  u.trainer = await login("szabo.daniel@example.hu");
  u.kitchen = await login("konyha@example.hu");
}, 120_000);

afterAll(async () => {
  await conn?.close();
});

describe("file type by content (application side)", () => {
  it("tells the type by the first bytes, not by the name", () => {
    expect(detectUploadType(PDF, "x.pdf")).toBe("application/pdf");
    expect(detectUploadType(PDF, "x.png")).toBe("application/pdf");
    expect(detectUploadType(PNG, "x.png")).toBe("image/png");
    expect(detectUploadType(JPG, "x.jpg")).toBe("image/jpeg");
    expect(detectUploadType(HEIC, "x.heic")).toBe("image/heic");
    expect(detectUploadType(ZIP, "x.docx")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(detectUploadType(ZIP, "x.zip")).toBeNull();
    expect(detectUploadType(EXE, "etrend.pdf")).toBeNull();
    expect(detectUploadType(HTML, "etrend.pdf")).toBeNull();
  });
  it("keeps the file name harmless", () => {
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName('C:\\x\\"a<b>.pdf')).toBe("_a_b_.pdf");
    expect(safeFileName(".rejtett.pdf")).toBe("rejtett.pdf");
    expect(safeFileName("étrend – március.pdf")).toBe("étrend – március.pdf");
    expect(safeFileName("")).toBe("feltoltes");
  });
});

describe("the guest's upload", () => {
  it("checks the details, the type and the size; a draft is not shown to the admin", async () => {
    expect(await start(u.eszter, { trainerName: " " })).toMatchObject({ ok: false });
    expect(await start(u.eszter, { trainerEmail: "nem-email" })).toMatchObject({ ok: false });
    expect(await start(u.eszter, { validFrom: "2027-13-45" })).toMatchObject({ ok: false });
    const draft = id(await start(u.eszter));
    expect(await U.addMyDietUploadFile(conn.db, u.eszter, draft, "etrend.pdf", EXE)).toMatchObject({ ok: false, error: expect.stringContaining("tartalma") });
    expect(await U.addMyDietUploadFile(conn.db, u.eszter, draft, "etrend.pdf", HTML)).toMatchObject({ ok: false });
    expect(await U.addMyDietUploadFile(conn.db, u.eszter, draft, "nagy.pdf", new Uint8Array(4 * 1024 * 1024 + 1))).toMatchObject({ ok: false });
    expect(await U.submitMyDietUpload(conn.db, u.eszter, draft)).toMatchObject({ ok: false, error: expect.stringContaining("legalább egy") });
    expect((await U.listDietUploads(conn.db, u.admin)).some((r) => r.id === draft)).toBe(false);
    expect(await U.withdrawMyDietUpload(conn.db, u.eszter, draft)).toEqual({ ok: true, value: undefined });
    // A withdrawn draft was never sent: it is not in the guest's list either.
    expect((await U.listMyDietUploads(conn.db, u.eszter)).some((r) => r.id === draft)).toBe(false);
  });

  it("the database checks the bytes too, even when called directly", async () => {
    const draft = id(await start(u.eszter));
    await expect(
      raw(contextOf(u.eszter), sql`select app_diet_upload_add_file(${draft}, 'x.pdf', 'application/pdf', ${Buffer.from(EXE)}::bytea)`),
    ).rejects.toThrow(/nem egyezik/);
    await expect(
      raw(contextOf(u.eszter), sql`select app_diet_upload_add_file(${draft}, 'x.exe', 'application/x-msdownload', ${Buffer.from(EXE)}::bytea)`),
    ).rejects.toThrow(/nem egyezik/);
    await U.withdrawMyDietUpload(conn.db, u.eszter, draft);
  });

  it("submits a PDF and a photo; the admin is notified; nothing becomes a diet", async () => {
    const dietsBefore = await sys(sql`select string_agg(id || ':' || status::text, ',' order by id) as d from diets`);
    submitted = id(await start(u.eszter, { trainerEmail: "edzo@pelda.hu", note: "Laktózérzékeny vagyok." }));
    fileId = id(await U.addMyDietUploadFile(conn.db, u.eszter, submitted, "../etrend.pdf", PDF));
    id(await U.addMyDietUploadFile(conn.db, u.eszter, submitted, "foto.png", PNG));
    expect(await U.addMyDietUploadFile(conn.db, u.eszter, submitted, "ujra.pdf", PDF)).toMatchObject({ ok: false, error: expect.stringContaining("már hozzáadtad") });
    expect(await U.submitMyDietUpload(conn.db, u.eszter, submitted)).toEqual({ ok: true, value: undefined });
    expect(await U.addMyDietUploadFile(conn.db, u.eszter, submitted, "kesobb.jpg", JPG)).toMatchObject({ ok: false });

    const mine = await U.listMyDietUploads(conn.db, u.eszter);
    expect(mine[0]).toMatchObject({ id: submitted, status: "feltoltve", files: [{ fileName: "etrend.pdf", mime: "application/pdf" }, { fileName: "foto.png", mime: "image/png" }] });
    const n = await sys(sql`select count(*) as n from notifications where event = 'etrend_feltoltes' and payload->>'audience' = 'admin' and (payload->>'uploadId')::int = ${submitted}`);
    expect(Number(n[0].n)).toBeGreaterThan(0);
    const [audit] = await sys(sql`select action, details from audit_log where entity = 'diet_uploads' and entity_id = ${submitted}`);
    expect(audit).toMatchObject({ action: "etrend_feltoltes_bekuldve", details: { files: 2 } });
    expect(await sys(sql`select string_agg(id || ':' || status::text, ',' order by id) as d from diets`)).toEqual(dietsBefore);
    const f = await U.getMyDietUploadFile(conn.db, u.eszter, fileId);
    expect(f && Buffer.compare(f.content, Buffer.from(PDF))).toBe(0);
  });

  it("at most 3 open uploads at a time", async () => {
    const a = id(await start(u.eszter));
    const b = id(await start(u.eszter));
    expect(await start(u.eszter)).toMatchObject({ ok: false, error: expect.stringContaining("legfeljebb 3") });
    await U.withdrawMyDietUpload(conn.db, u.eszter, a);
    await U.withdrawMyDietUpload(conn.db, u.eszter, b);
  });
});

describe("who can see and change it", () => {
  it("another guest, the trainer and the kitchen cannot read the uploads or the files, not even directly", async () => {
    expect(await U.getMyDietUploadFile(conn.db, u.bence, fileId)).toBeNull();
    expect(await U.listMyDietUploads(conn.db, u.bence)).toEqual([]);
    expect(await raw(contextOf(u.bence), sql`select id from diet_upload_files`)).toEqual([]);
    for (const who of [u.trainer, u.kitchen]) {
      await expect(raw(contextOf(who), sql`select id from diet_uploads`)).rejects.toThrow();
      await expect(raw(contextOf(who), sql`select content from diet_upload_files`)).rejects.toThrow();
      await expect(raw(contextOf(who), sql`select app_diet_upload_review(${submitted}, 'rogzitve', 'x', null)`)).rejects.toThrow();
    }
    await expect(U.listDietUploads(conn.db, u.trainer)).rejects.toThrow();
  });

  it("another guest cannot add to, submit or withdraw someone else's upload", async () => {
    expect(await U.withdrawMyDietUpload(conn.db, u.bence, submitted)).toMatchObject({ ok: false, error: expect.stringContaining("Nincs ilyen") });
    expect(await U.addMyDietUploadFile(conn.db, u.bence, submitted, "x.pdf", PDF)).toMatchObject({ ok: false });
  });

  it("nobody writes or deletes directly – the guest neither", async () => {
    for (const who of [u.eszter, u.admin]) {
      await expect(raw(contextOf(who), sql`update diet_uploads set status = 'rogzitve', review_note = 'x' where id = ${submitted}`)).rejects.toThrow();
      await expect(raw(contextOf(who), sql`delete from diet_upload_files where upload_id = ${submitted}`)).rejects.toThrow();
      await expect(raw(contextOf(who), sql`insert into diet_uploads (customer_id, trainer_name, valid_from) values (1, 'x', current_date)`)).rejects.toThrow();
    }
    await expect(raw(contextOf(u.eszter), sql`select app_diet_upload_review(${submitted}, 'rogzitve', 'x', null)`)).rejects.toThrow();
    expect((await sys(sql`select status from diet_uploads where id = ${submitted}`))[0].status).toBe("feltoltve");
  });
});

describe("the admin's review – never an automatic approval", () => {
  it("lists the submitted upload with the guest's diets to link; reads the file", async () => {
    const rows = await U.listDietUploads(conn.db, u.admin);
    const r = rows.find((x) => x.id === submitted)!;
    expect(r).toMatchObject({ status: "feltoltve", trainerEmail: "edzo@pelda.hu", guestNote: "Laktózérzékeny vagyok.", files: [{}, {}] });
    expect(r.diets.length).toBeGreaterThan(0);
    const f = await U.getDietUploadFileForAdmin(conn.db, u.admin, fileId);
    expect(f?.mime).toBe("application/pdf");
  });

  it("checks the transitions and the reason; links only the guest's own diet and does not touch its status", async () => {
    expect(await U.reviewDietUpload(conn.db, u.admin, submitted, "rogzitve", " ", null)).toMatchObject({ ok: false, error: expect.stringContaining("indoklást") });
    expect(await U.reviewDietUpload(conn.db, u.admin, submitted, "ellenorzes_alatt", "", null)).toEqual({ ok: true, value: undefined });
    expect(await U.reviewDietUpload(conn.db, u.admin, submitted, "ellenorzes_alatt", "", null)).toMatchObject({ ok: false, error: expect.stringContaining("nem lehetséges") });
    expect(await U.withdrawMyDietUpload(conn.db, u.eszter, submitted)).toMatchObject({ ok: false });

    const other = await sys(sql`select d.id from diets d join customers c on c.id = d.customer_id join users us on us.id = c.user_id where us.email = 'toth.bence@example.hu' limit 1`);
    if (other.length) {
      expect(await U.reviewDietUpload(conn.db, u.admin, submitted, "rogzitve", "x", Number(other[0].id))).toMatchObject({ ok: false, error: expect.stringContaining("saját étrendje") });
    }
    const own = (await U.listDietUploads(conn.db, u.admin)).find((x) => x.id === submitted)!.diets[0];
    const before = await sys(sql`select status::text as s, approved_by, approved_at from diets where id = ${own.id}`);
    const note = "TESZT: a PDF alapján az étrend rögzítve (tesztadat).";
    expect(await U.reviewDietUpload(conn.db, u.admin, submitted, "rogzitve", note, own.id)).toEqual({ ok: true, value: undefined });
    expect(await sys(sql`select status::text as s, approved_by, approved_at from diets where id = ${own.id}`)).toEqual(before);

    const [row] = await sys(sql`select status, review_note, reviewed_by, diet_id from diet_uploads where id = ${submitted}`);
    expect(row).toMatchObject({ status: "rogzitve", review_note: note, reviewed_by: u.admin.userId, diet_id: own.id });
    expect(await U.reviewDietUpload(conn.db, u.admin, submitted, "elutasitva", "késő", null)).toMatchObject({ ok: false });

    const log = await sys(sql`select action, details->>'from' as f, details->>'to' as t from audit_log where entity = 'diet_uploads' and entity_id = ${submitted} order by id`);
    expect(log.map((l) => `${String(l.action)}:${String(l.f)}>${String(l.t)}`)).toEqual([
      "etrend_feltoltes_bekuldve:null>null",
      "etrend_feltoltes_ellenorzes:feltoltve>ellenorzes_alatt",
      "etrend_feltoltes_ellenorzes:ellenorzes_alatt>rogzitve",
    ]);
    const guestNotes = await sys(sql`select payload->>'status' as s from notifications where event = 'etrend_feltoltes' and payload->>'audience' = 'vendeg' order by id`);
    expect(guestNotes.map((g) => g.s)).toEqual(["ellenorzes_alatt", "rogzitve"]);
    expect((await U.listMyDietUploads(conn.db, u.eszter)).find((r) => r.id === submitted)).toMatchObject({ status: "rogzitve", reviewNote: note });
  });

  it("at most 5 uploads started in 24 hours", async () => {
    // So far 5 were started today; the 6th waits a day.
    expect(await start(u.eszter)).toMatchObject({ ok: false, error: expect.stringContaining("legfeljebb 5") });
    // Test only: move the withdrawn ones back two days, as the owner (no application role may write the table).
    await conn.db.execute(sql`update diet_uploads set created_at = created_at - interval '2 days' where status = 'visszavonva'`);
  });

  it("a refusal needs a reason, which the guest sees", async () => {
    const x = id(await start(u.eszter));
    id(await U.addMyDietUploadFile(conn.db, u.eszter, x, "olvashatatlan.jpg", JPG));
    id(await U.submitMyDietUpload(conn.db, u.eszter, x));
    expect(await U.reviewDietUpload(conn.db, u.admin, x, "elutasitva", "", null)).toMatchObject({ ok: false });
    id(await U.reviewDietUpload(conn.db, u.admin, x, "elutasitva", "A fotó olvashatatlan, kérlek töltsd fel újra.", null));
    expect((await U.listMyDietUploads(conn.db, u.eszter)).find((r) => r.id === x)).toMatchObject({ status: "elutasitva", reviewNote: expect.stringContaining("olvashatatlan") });
  });
});
