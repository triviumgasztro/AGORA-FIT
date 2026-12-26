// AGORA FIT – végső lezáró, teljes folyamatú próba (2026-12-26).
//
// Tíz új, elkülönített tesztvendég a valódi felületen (böngészőben), regisztrációtól a csomagolásig, és minden
// lépés után az adatbázis is: mindhárom regisztrációs út, profil és cím, MI-étrend, edzői meghívó és kód, csere és
// adag, több nap és több hét, kosár, minimum és határidő, kedvezmény, kupon és kombinálhatóság, lemondás határidő
// előtt és után, admin, konyhai gyártás, csomagolás, címkék, allergénütközés és visszatartás, értesítések,
// jogosultságok, mobil és asztali nézet.
//
// Futtatás: a buildelt alkalmazás fusson egy friss, demóadatos, HELYI adatbázison (Preview-szerű beállítással):
//   VERCEL_ENV=preview AGORA_DEMO_SEED=1 DEMO_PASSWORD=… DATABASE_URL=<helyi> npx tsx scripts/preview-db.ts
//   DATABASE_URL=<helyi> npx next start -p 3300
//   E2E_DATABASE_URL=<helyi> E2E_DEMO_PASSWORD=… node e2e/lezaras-teljes-folyamat.mjs
// A szkript csak localhost-adatbázissal fut: éles vagy Preview-adatbázisra nem ír.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const BASE = process.env.E2E_BASE ?? "http://localhost:3300";
const DB = process.env.E2E_DATABASE_URL ?? "postgres://neondb_owner:helyi-teszt@localhost:55432/pv_order";
const PW = process.env.E2E_DEMO_PASSWORD ?? "demo-jelszo-123";
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(DB) || !/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) {
  console.error("Csak helyi adatbázison és helyi szerveren futtatható.");
  process.exit(2);
}
const q = (s) => execFileSync("psql", [DB, "-tAc", s]).toString().trim();
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

const results = [];
const errors = [];
async function check(name, fn) {
  try {
    const r = await fn();
    results.push(`OK   ${name}${r ? ` – ${r}` : ""}`);
    return true;
  } catch (e) {
    results.push(`FAIL ${name}: ${String(e?.message ?? e).split("\n")[0]}`);
    return false;
  }
}
const must = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest" }).format(new Date());
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const D1 = addDays(today, 2); // the first orderable day: the kitchen's trial day
const D2 = addDays(today, 3);
const PRODUCTION = "('visszaigazolva','elokeszites','elkeszult','atadasra_var','teljesitve')";

const b = await chromium.launch();
const DEVICES = {
  iphone: { ...devices["iPhone 15"] },
  android: { ...devices["Pixel 7"] },
  desktop: { viewport: { width: 1280, height: 900 } },
  tablet: { viewport: { width: 768, height: 1024 }, hasTouch: true },
};
async function open(device, tag) {
  const ctx = await b.newContext({ ...DEVICES[device], locale: "hu-HU", timezoneId: "Europe/Budapest" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${tag} pageerror: ${e.message}`));
  p.on("console", (m) => m.type() === "error" && !/Failed to load resource|404/.test(m.text()) && errors.push(`${tag} console: ${m.text().slice(0, 200)}`));
  p.on("dialog", (d) => d.accept());
  return { ctx, p };
}
async function login(email, password, device = "desktop") {
  const s = await open(device, email);
  await s.p.goto(`${BASE}/belepes`);
  await s.p.fill('input[name="email"]', email);
  await s.p.fill('input[name="password"]', password);
  await Promise.all([s.p.waitForURL((u) => !u.pathname.startsWith("/belepes"), { timeout: 30000 }), s.p.click('main button[type="submit"]')]);
  return s;
}
const sheet = (p) => p.locator("dialog[open]");
const visibleBtn = (p, text) => p.locator(`button:has-text("${text}"):visible`).first();
const path = (p) => new URL(p.url()).pathname;
const noHScroll = async (p, where) => {
  const [sw, w] = await p.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  must(sw <= w, `${where}: vízszintes görgetés (${sw} > ${w})`);
};

// ------------------------------------------------------------------ the ten test guests
const stamp = Date.now() % 1000000;
const GUEST_PW = "Lezaras-Proba-2026";
const G = {};
const mk = (n, device, regPath, extra = {}) => ({ n, device, path: regPath, email: `lezaras.g${String(n).padStart(2, "0")}.${stamp}@pelda.hu`, last: "Lezárás", first: `Vendég${String(n).padStart(2, "0")}`, ...extra });
G[1] = mk(1, "iphone", "rendeles");
G[2] = mk(2, "desktop", "rendeles");
G[3] = mk(3, "android", "onallo", { goal: "fogyas" });
G[4] = mk(4, "desktop", "onallo", { goal: "fogyas" });
G[5] = mk(5, "iphone", "edzoi", { code: "SZABO-D-24", trainerName: "Szabó Dániel" });
G[6] = mk(6, "android", "edzoi", { trainerName: "Kata" });
G[7] = mk(7, "desktop", "edzoi", { trainerName: "Kovács Edző Péter" });
G[8] = mk(8, "iphone", "rendeles");
G[9] = mk(9, "android", "rendeles");
G[10] = mk(10, "desktop", "rendeles");

const customerId = (g) => q(`select c.id from customers c join users u on u.id = c.user_id where u.email = ${lit(g.email)}`);
const custRow = (g) =>
  q(`select c.path || '|' || coalesce(t.display_name, 'nincs') || '|' || coalesce(c.requested_trainer_name, '-') from users u join customers c on c.user_id = u.id left join trainers t on t.id = c.trainer_id where u.email = ${lit(g.email)}`);

async function register(g) {
  const s = await open(g.device, `G${g.n}`);
  g.s = s;
  const { p } = s;
  await p.goto(g.code ? `${BASE}/regisztracio?kod=${g.code.toLowerCase()}` : `${BASE}/regisztracio`, { waitUntil: "networkidle" });
  await p.fill('input[name="lastName"]', g.last);
  await p.fill('input[name="firstName"]', g.first);
  await p.fill('input[name="email"]', g.email);
  await p.fill('input[name="phone"]', `+36 30 555 ${String(1000 + g.n)}`);
  await p.fill('input[name="password"]', GUEST_PW);
  await p.fill('input[name="passwordConfirm"]', GUEST_PW);
  if (!g.code) await p.click(`label:has(input[name="path"][value="${g.path}"])`);
  if (g.path === "edzoi") await p.fill('input[name="trainerName"]', g.trainerName);
  if (g.path === "onallo") {
    await p.click(`label:has(input[name="goal"][value="${g.goal}"])`);
    await p.check('input[name="aiPlanning"]');
  }
  await p.check('input[name="terms"]');
  await p.check('input[name="healthData"]');
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith("/regisztracio"), { timeout: 30000 }), p.click('main button[type="submit"]')]);
  return path(p);
}

/** Dishes from the menu for one day: the first orderable dish of each listed slot, up to `max`. */
async function pickFromMenu(p, date, { max = 3, slots = ["ebed", "vacsora", "reggeli", "uzsonna", "tizorai"], confirmSevere = false } = {}) {
  await p.click(`button[data-date="${date}"]`);
  await sheet(p).waitFor();
  let chosen = 0;
  let dimmed = 0;
  for (const slot of slots) {
    if (chosen >= max) break;
    const slotBtn = sheet(p).locator(`li[data-slot="${slot}"] button`).first();
    if (!(await slotBtn.count())) continue;
    await slotBtn.click();
    await sheet(p).locator("button[data-recipe]").first().waitFor();
    dimmed += await sheet(p).locator("button[data-recipe].opacity-55").count();
    const ok = sheet(p).locator("section ul").first().locator("button[data-recipe]:not(.opacity-55)");
    if ((await ok.count()) === 0) {
      await sheet(p).locator('button:has-text("Vissza a naphoz")').click();
      continue;
    }
    await ok.first().click();
    const want = p.locator('dialog[open] button:has-text("Ezt kérem")');
    // Severe allergy: the dish asks for a separate confirmation; without it the button stays disabled.
    if (await want.isDisabled()) {
      must(confirmSevere, "az „Ezt kérem” gomb tiltva, megerősítés nélkül");
      await p.locator("dialog[open] input[type=checkbox]").first().check();
    }
    await want.click();
    await sheet(p).locator(`li[data-slot="${slot}"] [data-source="etlap"]`).waitFor();
    chosen++;
  }
  await sheet(p).locator('button:has-text("Kész")').click();
  await sheet(p).waitFor({ state: "detached" }).catch(() => {});
  return { chosen, dimmed };
}

/** Step 1 → step 2 → review. Returns the server's errors, if any; on success the shown total. */
async function toReview(p, { discount = "nincs", code = "" } = {}) {
  await visibleBtn(p, "Tovább").click();
  await p.locator("text=Átvétel és kedvezmény").first().waitFor({ timeout: 20000 });
  if (discount !== "nincs") {
    await p.click(`label:has(input[name="discount"][value="${discount}"])`);
    if (code) await p.locator('input[placeholder^="pl. "]:visible').last().fill(code);
  }
  await visibleBtn(p, "Tovább").click();
  const addr = sheet(p).locator('input[autocomplete="postal-code"]');
  await Promise.race([
    p.locator("text=Kockázati tájékoztató").first().waitFor({ timeout: 30000 }),
    p.locator('[role="alert"]:has-text("A rendelés így nem adható le")').first().waitFor({ timeout: 30000 }),
    addr.waitFor({ timeout: 30000 }),
  ]).catch(() => {});
  if (await addr.isVisible().catch(() => false)) {
    await sheet(p).locator('input[autocomplete="street-address"]').fill("Próba utca 1.");
    await sheet(p).locator('button:has-text("Kész")').click();
    await visibleBtn(p, "Tovább").click();
    await Promise.race([
      p.locator("text=Kockázati tájékoztató").first().waitFor({ timeout: 30000 }),
      p.locator('[role="alert"]:has-text("A rendelés így nem adható le")').first().waitFor({ timeout: 30000 }),
    ]).catch(() => {});
  }
  const box = p.locator('[role="alert"]:has-text("A rendelés így nem adható le")');
  if (await box.count()) return { errors: (await box.locator("li").allInnerTexts()).map((t) => t.trim()) };
  const main = (await p.locator("main").innerText()).replace(/\s+/g, " ");
  const total = Number((main.match(/Végösszeg\s*([\d\s ]+)\s*Ft/)?.[1] ?? "").replace(/\D/g, ""));
  return { errors: [], total };
}
async function place(p) {
  await p.check('input[name="acceptRisk"]');
  if (await p.locator('input[name="acceptSevere"]').count()) await p.check('input[name="acceptSevere"]');
  await Promise.all([p.waitForURL(/\/rendeleseim\/AF-/, { timeout: 40000 }), visibleBtn(p, "leadás").click()]);
  await p.locator("[data-confirmation]").waitFor();
  return decodeURIComponent(path(p).split("/").pop());
}
/** The order's money in the database: every line, the discount rows and the total must add up. */
function orderMoney(number) {
  const [status, sub, pack, del, disc, total, meals, discRows, discSum, itemsSum, first, last, created] = q(
    `select o.status, o.meals_subtotal, o.packaging_total, o.delivery_total, o.discount_total, o.total, o.meal_count,
            (select count(*) from order_discounts d where d.order_id = o.id), (select coalesce(sum(amount), 0) from order_discounts d where d.order_id = o.id),
            (select sum(unit_price * quantity) from order_items i where i.order_id = o.id), o.first_date, o.last_date, (o.created_at at time zone 'Europe/Budapest')::date
       from orders o where o.number = ${lit(number)}`,
  ).split("|");
  const n = (x) => Number(x);
  must(n(sub) === n(itemsSum), `${number}: ételek összege ${sub} ≠ tételek ${itemsSum}`);
  must(n(total) === n(sub) + n(pack) + n(del) - n(disc), `${number}: végösszeg ${total} ≠ ${sub}+${pack}+${del}−${disc}`);
  must(n(disc) === n(discSum), `${number}: kedvezmény ${disc} ≠ kedvezménysorok ${discSum}`);
  must(n(discRows) <= 1, `${number}: ${discRows} kedvezménysor (D8: legfeljebb egy)`);
  must(n(sub) >= 2000, `${number}: ételek összege ${sub} < 2000 Ft`);
  must(first >= addDays(created, 2), `${number}: első nap ${first} a 2 napos határidőn belül (${created})`);
  must(last <= addDays(created, 28), `${number}: utolsó nap ${last} a 4 hetes ablakon túl`);
  return { status, sub: n(sub), pack: n(pack), del: n(del), disc: n(disc), total: n(total), meals: n(meals), discRows: n(discRows) };
}
/** Allergens of an order's dishes, from the database: the snapshot's ingredients and their recorded allergens. */
const orderAllergens = (number) =>
  q(`select coalesce(string_agg(distinct a::text, ',' order by a::text), '') from order_items oi join orders o on o.id = oi.order_id, jsonb_array_elements(oi.items_snapshot) x join ingredients i on i.id = (x ->> 'ingredientId')::int, unnest(i.allergens) a where o.number = ${lit(number)}`);
const placedTotals = {};

// ================================================================== 1. Regisztráció mindhárom úton
await check("1a. Csak rendelés út (G01 iPhone, G02 asztali, G08 iPhone, G09 Android, G10 asztali) → a rendelés oldalra; az adatbázisban rendeles út, edző nélkül", async () => {
  const out = [];
  for (const n of [1, 2, 8, 9, 10]) {
    const to = await register(G[n]);
    const row = custRow(G[n]);
    must(to === "/rendeles" && row === "rendeles|nincs|-", `G${n}: → ${to}; ${row}`);
    out.push(`G${n}`);
  }
  return `${out.join(", ")}: rendeles|nincs`;
});

await check("1b. Saját (MI) étrend út (G03 Android, G04 asztali) → kérdőív; cél és MI-hozzájárulás az adatbázisban", async () => {
  for (const n of [3, 4]) {
    const to = await register(G[n]);
    const row = q(`select c.path || '|' || c.ai_goal || '|' || (select count(*) from consents k where k.user_id = u.id and k.kind = 'mi_tervezes') from users u join customers c on c.user_id = u.id where u.email = ${lit(G[n].email)}`);
    must(to.startsWith("/etrend-tervezo/kerdoiv") && row === "onallo|fogyas|1", `G${n}: → ${to}; ${row}`);
  }
  return "G03, G04: onallo|fogyas, MI-hozzájárulás rögzítve";
});

await check("1c. Edzői út kóddal (G05, meghívó link) → Szabó Dániel vendége; meghívóval (G06) → Molnár Kata vendége; csak névvel (G07) → nincs összekapcsolás", async () => {
  await register(G[5]);
  must(custRow(G[5]) === "edzoi|Szabó Dániel|Szabó Dániel", `G05: ${custRow(G[5])}`);
  const kata = await login("molnar.kata@example.hu", PW);
  await kata.p.goto(`${BASE}/edzo`, { waitUntil: "networkidle" });
  await kata.p.fill('input[name="email"]', G[6].email);
  await kata.p.click('button:has-text("Meghívó küldése")');
  await kata.p.getByText("Meghívó elküldve").first().waitFor({ timeout: 15000 });
  await kata.ctx.close();
  await register(G[6]);
  must(custRow(G[6]) === "edzoi|Molnár Kata|Kata", `G06: ${custRow(G[6])}`);
  await register(G[7]);
  must(custRow(G[7]) === "edzoi|nincs|Kovács Edző Péter", `G07: ${custRow(G[7])}`);
  await G[7].s.p.waitForSelector("[data-pending-trainer]");
  return `G05: ${custRow(G[5])}; G06: ${custRow(G[6])}; G07: ${custRow(G[7])} (függő jelzés látszik)`;
});

await check("1d. Mind a 10 tesztvendég létezik, ügyfél szerepkörrel; a hozzájárulások verziózva rögzítve", async () => {
  const emails = Object.values(G).map((g) => lit(g.email)).join(",");
  const row = q(`select count(*) || '|' || count(*) filter (where u.role = 'ugyfel') || '|' || (select count(distinct k.user_id) from consents k join users x on x.id = k.user_id where x.email in (${emails}) and k.kind = 'aszf') from users u where u.email in (${emails})`);
  must(row === "10|10|10", row);
  return `felhasználók|ügyfél|ÁSZF-elfogadás: ${row}`;
});

// ================================================================== 2. Profil és cím
await check("2. G01 profilcíme (1061 Budapest, Próba utca 8.) mentve; az új rendelés ezt tölti be, de nem írja felül", async () => {
  const { p } = G[1].s;
  await p.goto(`${BASE}/szallitas`, { waitUntil: "networkidle" });
  await p.fill('input[autocomplete="postal-code"]', "1061");
  await p.fill('input[autocomplete="address-level2"]', "Budapest");
  await p.fill('input[autocomplete="street-address"]', "Próba utca 8.");
  await p.click('button:has-text("Beállítások mentése")');
  await p.locator("text=Elmentettük").waitFor({ timeout: 15000 });
  const pr = q(`select postal_code || '|' || city || '|' || street from delivery_profiles where customer_id = ${customerId(G[1])}`);
  must(pr === "1061|Budapest|Próba utca 8.", pr);
  await noHScroll(p, "G01 /szallitas");
  return pr;
});

await check("2b. G02 allergiája (tej: allergia) mentve a profilban", async () => {
  const { p } = G[2].s;
  await p.goto(`${BASE}/profil/allergiak`, { waitUntil: "networkidle" });
  await p.click('[data-allergen="tej"] [data-level="allergia"]');
  await p.click('button:has-text("Mentés")');
  await p.locator("[data-saved]").waitFor({ timeout: 15000 });
  const row = q(`select string_agg(allergen || ':' || severity, ',') from customer_allergies where customer_id = ${customerId(G[2])}`);
  must(row === "tej:allergia", row);
  return row;
});

await check("2c. G10 súlyos földimogyoró-allergiája mentve", async () => {
  const { p } = G[10].s;
  await p.goto(`${BASE}/profil/allergiak`, { waitUntil: "networkidle" });
  await p.click('[data-allergen="foldimogyoro"] [data-level="sulyos"]');
  await p.click('button:has-text("Mentés")');
  await p.locator("[data-saved]").waitFor({ timeout: 15000 });
  const row = q(`select string_agg(allergen || ':' || severity, ',') from customer_allergies where customer_id = ${customerId(G[10])}`);
  must(row === "foldimogyoro:sulyos", row);
  return row;
});

// ================================================================== 3. MI-étrend (G03 egy hét, G04 két hét)
async function questionnaire(g, { sex, age, height, weight, target }) {
  const { p } = g.s;
  await p.waitForSelector("[data-profile-wizard]");
  await p.click(`label:has(input[name="sex"][value="${sex}"])`);
  await p.fill('input[name="age"]', String(age));
  await p.fill('input[name="heightCm"]', String(height));
  await p.fill('input[name="weightKg"]', String(weight));
  await visibleBtn(p, "Tovább").click();
  await p.click('label:has(input[name="pace"][value="lassu"])');
  await p.fill('input[name="targetWeightKg"]', String(target));
  await visibleBtn(p, "Tovább").click();
  await p.click('label:has(input[name="workType"][value="ulo"])');
  await p.fill('input[name="trainingPerWeek"]', "2");
  await p.selectOption('select[name="trainingType"]', "ero");
  await p.click('label:has(input[name="activity"][value="mersekelt"])');
  await visibleBtn(p, "Tovább").click();
  await p.click('label:has(input[name="mealsPerDay"][value="4"])');
  await p.click('label:has(input[name="dietStyle"][value="mindenevo"])');
  await visibleBtn(p, "Tovább").click();
  await p.waitForSelector("[data-allergy-step]:not([hidden])");
  await visibleBtn(p, "Tovább").click();
  for (const k of ["pregnancy", "chronicDisease", "eatingDisorder", "medicalDiet", "recentSurgery", "anaphylaxis"]) await p.click(`label:has(input[name="s_${k}"][value="nem"])`);
  await Promise.all([p.waitForURL(/\/etrend-tervezo\?mentve=1/, { timeout: 30000 }), visibleBtn(p, "Mentés és célértékek").click()]);
  return q(`select a.target_kcal || ' kcal|' || a.target_review || '|' || a.risk_flag from ai_profiles a where a.customer_id = ${customerId(g)}`);
}
async function approveTargets(emails) {
  const a = await login("admin@example.hu", PW);
  await a.p.goto(`${BASE}/admin/mi-etrendek`, { waitUntil: "networkidle" });
  for (const email of emails) {
    const row = a.p.locator(`[data-ai-review="${email}"]`);
    const form = row.locator("form").first();
    await form.locator('input[name="basis"]').fill("Lezáró próba: tesztadat, nem szakmai döntés");
    await form.locator('button[type="submit"]').click();
    await a.p.locator(`[data-ai-review-decided="${email}"]`).waitFor({ state: "attached", timeout: 20000 });
  }
  await a.ctx.close();
}
async function generate(g, weeks) {
  const { p } = g.s;
  await p.goto(`${BASE}/etrend-tervezo`, { waitUntil: "networkidle" });
  await p.selectOption('select[name="weeks"]', String(weeks));
  await Promise.all([p.waitForURL(/\/etrend-tervezo\/\d+$/, { timeout: 90000 }), visibleBtn(p, "Étrend készítése").click()]);
  g.dietId = Number(path(p).split("/").pop());
  await p.waitForSelector('[data-plan-editor][data-status="piszkozat"]');
  return q(`select source || '|' || status || '|' || valid_from || '…' || valid_to || '|' || (select count(*) from diet_meals m where m.diet_id = d.id) from diets d where d.id = ${g.dietId}`);
}
const planMessage = async (p, expected) => {
  const m = p.locator("[data-plan-message]");
  await m.filter({ hasText: expected }).waitFor({ timeout: 30000 });
};

await check("3a. G03, G04 kérdőív (6 lépés) → célértékek; tartomány nélkül szakmai ellenőrzésre vár (nincs automatikus jóváhagyás)", async () => {
  const r3 = await questionnaire(G[3], { sex: "no", age: 34, height: 166, weight: 74, target: 66 });
  const r4 = await questionnaire(G[4], { sex: "ferfi", age: 41, height: 182, weight: 95, target: 86 });
  must(r3.includes("|felulvizsgalatra_var|false") && r4.includes("|felulvizsgalatra_var|false"), `${r3} / ${r4}`);
  return `G03: ${r3}; G04: ${r4}`;
});

await check("3b. Az admin indoklással jóváhagyja a célértékeket → naplózva; utána tervezhető", async () => {
  await approveTargets([G[3].email, G[4].email]);
  const row = q(`select string_agg(a.target_review::text, ',') || '|' || (select count(*) from audit_log l where l.action = 'mi_celertek_jovahagyva' and l.entity_id in (select id from ai_profiles where customer_id in (${customerId(G[3])}, ${customerId(G[4])}))) from ai_profiles a where a.customer_id in (${customerId(G[3])}, ${customerId(G[4])})`);
  must(row === "jovahagyva,jovahagyva|2", row);
  return row;
});

await check("3c. Étrend: G03 1 hét, G04 2 hét → piszkozat, csak jóváhagyott MI-ételekből", async () => {
  const d3 = await generate(G[3], 1);
  const d4 = await generate(G[4], 2);
  for (const g of [G[3], G[4]]) {
    const foreign = q(`select count(*) from diet_meals m where m.diet_id = ${g.dietId} and not exists (select 1 from catalog_recipes cr join catalogs c on c.id = cr.catalog_id join recipes r on r.id = cr.recipe_id where cr.recipe_id = m.recipe_id and c.kind = 'mi' and r.status = 'jovahagyva')`);
    must(foreign === "0", `G${g.n}: ${foreign} nem jóváhagyott MI-étel`);
  }
  must(d3.startsWith("ai|piszkozat|") && d4.startsWith("ai|piszkozat|"), `${d3} / ${d4}`);
  return `G03: ${d3}; G04: ${d4}`;
});

// ================================================================== 5. Csere és adag
await check("5. G03: ebéd cseréje és adag 1,25× → az adatbázisban; aktiválás után jóváhagyott, rendelés nélkül", async () => {
  const { p } = G[3].s;
  const card = p.locator('[data-meal][data-slot="ebed"]').first();
  const mealId = await card.getAttribute("data-meal");
  const before = q(`select recipe_id from diet_meals where id = ${mealId}`);
  await card.locator("[data-swap-open]").click();
  await card.locator("[data-swap-list]").waitFor();
  await card.locator("[data-swap-option]").first().click();
  await planMessage(p, "Étel lecserélve");
  const after = q(`select recipe_id from diet_meals where diet_id = ${G[3].dietId} and id in (select id from diet_meals where diet_id = ${G[3].dietId}) and slot = 'ebed' order by day, id limit 1`);
  const second = p.locator("[data-meal]").nth(1);
  const sid = await second.getAttribute("data-meal");
  await second.locator("[data-portion]").selectOption("1.25");
  await planMessage(p, "Adag módosítva");
  const pf = q(`select portion_factor from diet_meals where id = ${sid}`);
  must(Number(pf) === 1.25, `adag: ${pf}`);
  await p.locator("[data-activate]").click();
  await p.waitForSelector('[data-plan-editor][data-status="jovahagyva"]', { timeout: 20000 });
  const orders = q(`select count(*) from orders where customer_id = ${customerId(G[3])}`);
  must(orders === "0", `rendelés jött létre aktiváláskor: ${orders}`);
  await noHScroll(p, "G03 étrend-szerkesztő");
  return `ebéd recept ${before} → ${after}; étkezés #${sid}: ${pf}×; állapot ${q(`select status from diets where id = ${G[3].dietId}`)}`;
});

await check("5b. G04: kéthetes étrend aktiválása", async () => {
  const { p } = G[4].s;
  await p.locator("[data-activate]").click();
  await p.waitForSelector('[data-plan-editor][data-status="jovahagyva"]', { timeout: 20000 });
  return q(`select status || ' ' || valid_from || '…' || valid_to from diets where id = ${G[4].dietId}`);
});

// ================================================================== 6–8. Rendelések: több nap, több hét, kosár, minimum, határidő, kedvezmény
await check(`6a. G01 (iPhone): étlapról 3 étel ${D1}-re; a profilcím töltődik be; leadás; az adatbázisban az összeg tételesen stimmel`, async () => {
  const { p } = G[1].s;
  await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
  await p.waitForSelector("[data-live-order]");
  const { chosen } = await pickFromMenu(p, D1, { max: 3 });
  await noHScroll(p, "G01 /rendeles");
  const r = await toReview(p);
  must(!r.errors.length, r.errors.join("; "));
  const main = (await p.locator("main").innerText()).replace(/\s+/g, " ");
  must(main.includes("1061 Budapest, Próba utca 8."), "nem a profilcím töltődött be");
  G[1].order = await place(p);
  const m = orderMoney(G[1].order);
  must(m.total === r.total && m.meals === chosen && m.status === "leadva", `UI ${r.total} / DB ${JSON.stringify(m)}`);
  const addr = q(`select address_snapshot ->> 'street' from orders where number = ${lit(G[1].order)}`);
  must(addr === "Próba utca 8.", `cím: ${addr}`);
  placedTotals[G[1].order] = m.total;
  return `${G[1].order}: ${chosen} étel, ${m.total} Ft (UI = DB), cím ${addr}`;
});

await check(`6b. G02 (asztali, tejallergia): a tejes ételek letiltva; ${D1} és ${D2}; az adatbázisban a rendelt ételekben nincs tej`, async () => {
  const { p } = G[2].s;
  await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
  await p.waitForSelector("[data-live-order]");
  const a = await pickFromMenu(p, D1, { max: 2, slots: ["reggeli", "ebed", "vacsora"] });
  const c = await pickFromMenu(p, D2, { max: 2, slots: ["reggeli", "ebed", "vacsora"] });
  must(a.dimmed + c.dimmed > 0, "egy tejes étel sincs letiltva");
  const r = await toReview(p);
  must(!r.errors.length, r.errors.join("; "));
  G[2].order = await place(p);
  const m = orderMoney(G[2].order);
  const al = orderAllergens(G[2].order);
  must(!al.split(",").includes("tej"), `tej a rendelésben: ${al}`);
  must(m.total === r.total, `UI ${r.total} ≠ DB ${m.total}`);
  placedTotals[G[2].order] = m.total;
  return `${G[2].order}: ${a.chosen + c.chosen} étel 2 napra, ${a.dimmed + c.dimmed} letiltott ajánlat; allergének: ${al || "nincs"}; ${m.total} Ft`;
});

await check(`6c. G03 (Android): MI-étrendből ${D1} és ${D2} → a tételek az étrendből, az étrendhez kötve`, async () => {
  const { p } = G[3].s;
  await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
  await p.waitForSelector("[data-live-order]");
  await p.click(`button[data-date="${D1}"]`);
  await p.click(`button[data-date="${D2}"]`);
  const r = await toReview(p);
  must(!r.errors.length, r.errors.join("; "));
  G[3].order = await place(p);
  const m = orderMoney(G[3].order);
  const src = q(`select string_agg(distinct oi.source::text, ',') || '|' || count(distinct oi.date) || '|' || bool_and(oi.diet_id = ${G[3].dietId}) from order_items oi join orders o on o.id = oi.order_id where o.number = ${lit(G[3].order)}`);
  must(src.endsWith("|2|true"), src);
  placedTotals[G[3].order] = m.total;
  return `${G[3].order}: források|napok|étrendhez kötve: ${src}; ${m.meals} adag, ${m.total} Ft`;
});

await check(`6d. G04 (asztali): több hét – ${D1} és ${addDays(D1, 7)} a kéthetes étrendből; az előre fizetett kedvezmény nem választható (nincs online fizetés)`, async () => {
  const { p } = G[4].s;
  await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
  await p.waitForSelector("[data-live-order]");
  await p.click(`button[data-date="${D1}"]`);
  await p.click(`button[data-date="${addDays(D1, 7)}"]`);
  await visibleBtn(p, "Tovább").click();
  await p.locator("text=Átvétel és kedvezmény").first().waitFor();
  const prepaid = p.locator('input[name="discount"][value="elore_fizetett"]');
  const prepaidOff = (await prepaid.count()) === 0 || (await prepaid.isDisabled());
  must(prepaidOff, "az előre fizetett kedvezmény választható, pedig nincs online fizetés");
  await visibleBtn(p, "Vissza").click().catch(() => {});
  await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
  await p.waitForSelector("[data-live-order]");
  await p.click(`button[data-date="${D1}"]`);
  await p.click(`button[data-date="${addDays(D1, 7)}"]`);
  const r = await toReview(p);
  must(!r.errors.length, r.errors.join("; "));
  G[4].order = await place(p);
  const m = orderMoney(G[4].order);
  const weeks = q(`select count(distinct date_trunc('week', oi.date)) || '|' || min(oi.date) || '…' || max(oi.date) from order_items oi join orders o on o.id = oi.order_id where o.number = ${lit(G[4].order)}`);
  must(weeks.startsWith("2|"), `hetek: ${weeks}`);
  placedTotals[G[4].order] = m.total;
  return `${G[4].order}: ${weeks}; ${m.meals} adag, ${m.total} Ft; előre fizetett: nem választható`;
});

await check("7. G07 (asztali): a holnapi nap és a 4 héten túli nap nem választható; 1 olcsó étel a minimum alatt → a Tovább hibát jelez; több étellel leadható", async () => {
  const { p } = G[7].s;
  await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
  await p.waitForSelector("[data-live-order]");
  const tomorrow = p.locator(`button[data-date="${addDays(today, 1)}"]`);
  must(!(await tomorrow.count()) || (await tomorrow.isDisabled()), "a holnapi nap választható");
  const far = p.locator(`button[data-date="${addDays(today, 29)}"]`);
  must(!(await far.count()) || (await far.isDisabled()), "a 29. nap választható");
  const last = p.locator(`button[data-date="${addDays(today, 28)}"]`);
  const lastOk = (await last.count()) > 0 && !(await last.isDisabled());
  await pickFromMenu(p, D2, { max: 1, slots: ["uzsonna", "tizorai", "reggeli"] });
  await visibleBtn(p, "Tovább").click();
  const minMsg = p.locator("text=/A minimális kosárérték/").first();
  await minMsg.waitFor({ timeout: 10000 });
  must(!(await p.locator("text=Átvétel és kedvezmény").first().isVisible().catch(() => false)), "a minimum alatt továbbengedett");
  await pickFromMenu(p, D2, { max: 2, slots: ["ebed", "vacsora"] });
  const r = await toReview(p);
  must(!r.errors.length, r.errors.join("; "));
  G[7].order = await place(p);
  const m = orderMoney(G[7].order);
  placedTotals[G[7].order] = m.total;
  return `holnap és +29. nap tiltva, +28. nap választható: ${lastOk}; minimumhiba szövege megjelent; ${G[7].order}: ${m.meals} étel, ${m.sub} Ft étel`;
});

await check("8a. Kedvezmény: G05 (Szabó vendége) edzői ajánlói kóddal → egy kedvezménysor, 10%; az adatbázisban az összeg stimmel", async () => {
  const { p } = G[5].s;
  await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
  await p.waitForSelector("[data-live-order]");
  await pickFromMenu(p, D1, { max: 3 });
  const r = await toReview(p, { discount: "edzoi_ajanlas", code: "SZABO-D-24" });
  must(!r.errors.length, r.errors.join("; "));
  G[5].order = await place(p);
  const m = orderMoney(G[5].order);
  const d = q(`select rule_key || '|' || amount from order_discounts d join orders o on o.id = d.order_id where o.number = ${lit(G[5].order)}`);
  const [key, amount] = d.split("|");
  must(key === "edzoi_ajanlas" && Math.abs(Number(amount) - Math.round(m.sub * 0.1)) <= 1 && m.discRows === 1, `${d}; étel ${m.sub}`);
  must(q(`select coalesce(trainer_id::text, 'nincs') from orders where number = ${lit(G[5].order)}`) === q(`select id from trainers where display_name = 'Szabó Dániel'`), "a rendelés nincs az edzőhöz kötve");
  placedTotals[G[5].order] = m.total;
  return `${G[5].order}: ${d}; ${m.sub} − ${m.disc} = ${m.total} Ft`;
});

await check("8b. Kombinálhatóság és jogosultság: G06 (Kata vendége) idegen edzői kóddal, Szabó kuponjával és nem létező kuponnal elutasítva; kedvezmény nélkül leadva", async () => {
  const { p } = G[6].s;
  await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
  await p.waitForSelector("[data-live-order]");
  await pickFromMenu(p, D2, { max: 3 });
  const out = [];
  const tries = [
    { discount: "edzoi_ajanlas", code: "SZABO-D-24" },
    { discount: "kupon", code: "SZABO10" },
    { discount: "kupon", code: "NEMLETEZO99" },
  ];
  for (const t of tries) {
    const r = await toReview(p, t);
    must(r.errors.length > 0, `${t.discount} ${t.code}: elfogadva`);
    out.push(`${t.code}: „${r.errors[0]}”`);
    await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
    await p.waitForSelector("[data-live-order]");
    await pickFromMenu(p, D2, { max: 3 });
  }
  const before = q(`select count(*) from orders where customer_id = ${customerId(G[6])}`);
  must(before === "0", `elutasított próbálkozásból rendelés lett: ${before}`);
  const r = await toReview(p);
  must(!r.errors.length, r.errors.join("; "));
  G[6].order = await place(p);
  const m = orderMoney(G[6].order);
  must(m.discRows === 0 && m.disc === 0, JSON.stringify(m));
  placedTotals[G[6].order] = m.total;
  return `${out.join("; ")}; ${G[6].order}: kedvezmény nélkül ${m.total} Ft`;
});

await check(`8c. G08 (iPhone) ${D1}–${D2} két napra; G09 (Android) ${D1}-re; G10 (asztali, súlyos földimogyoró) csak a felmért ételből, külön megerősítéssel`, async () => {
  const out = [];
  {
    const { p } = G[8].s;
    await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
    await p.waitForSelector("[data-live-order]");
    await pickFromMenu(p, D1, { max: 2 });
    await pickFromMenu(p, D2, { max: 2 });
    const r = await toReview(p);
    must(!r.errors.length, r.errors.join("; "));
    G[8].order = await place(p);
    placedTotals[G[8].order] = orderMoney(G[8].order).total;
    out.push(`G08 ${G[8].order}`);
  }
  {
    const { p } = G[9].s;
    await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
    await p.waitForSelector("[data-live-order]");
    await pickFromMenu(p, D1, { max: 3, slots: ["ebed", "vacsora", "reggeli", "tizorai", "uzsonna"] });
    const r = await toReview(p);
    must(!r.errors.length, r.errors.join("; "));
    G[9].order = await place(p);
    placedTotals[G[9].order] = orderMoney(G[9].order).total;
    out.push(`G09 ${G[9].order}`);
  }
  {
    const { p } = G[10].s;
    await p.goto(`${BASE}/rendeles`, { waitUntil: "networkidle" });
    await p.waitForSelector("[data-live-order]");
    let picked = 0;
    let dimmed = 0;
    for (let i = 0; i < 5; i++) {
      const r = await pickFromMenu(p, addDays(D1, i), { max: 5, confirmSevere: true });
      picked += r.chosen;
      dimmed += r.dimmed;
      if (!(await p.locator("text=/a minimumig/").first().isVisible().catch(() => false))) break;
    }
    const r = await toReview(p);
    must(!r.errors.length, r.errors.join("; "));
    must(await p.locator('input[name="acceptSevere"]').count(), "nincs külön megerősítés súlyos allergiánál");
    G[10].order = await place(p);
    const m = orderMoney(G[10].order);
    const rec = q(`select string_agg(distinct oi.recipe_id::text, ',') from order_items oi join orders o on o.id = oi.order_id where o.number = ${lit(G[10].order)}`);
    const assessed = q(`select string_agg(recipe_id::text, ',') from severe_allergy_assessments where allergen = 'foldimogyoro' and orderable and approved_at is not null and revoked_at is null`);
    must(rec.split(",").every((x) => assessed.split(",").includes(x)), `nem felmért recept: ${rec} (felmért: ${assessed})`);
    must(!orderAllergens(G[10].order).split(",").includes("foldimogyoro"), "földimogyoró a rendelésben");
    placedTotals[G[10].order] = m.total;
    out.push(`G10 ${G[10].order}: ${picked} adag, csak a felmért recept(ek) (${rec}); ${dimmed} letiltott ajánlat`);
  }
  return out.join("; ");
});

await check("6e. Mind a 10 vendégnek pontosan egy leadott rendelése van; minden végösszeg tételesen ellenőrizve", async () => {
  const rows = Object.values(G).map((g) => `${g.n}:${q(`select count(*) from orders where customer_id = ${customerId(g)}`)}`);
  must(rows.every((r) => r.endsWith(":1")), rows.join(","));
  for (const g of Object.values(G)) orderMoney(g.order);
  return `rendelések: ${Object.values(G).map((g) => g.order).join(", ")}`;
});

// ================================================================== 10. Admin: visszaigazolás
async function confirm(a, number) {
  await a.p.goto(`${BASE}/admin/rendelesek?q=${encodeURIComponent(number)}`, { waitUntil: "networkidle" });
  await a.p.locator(`[data-order-row="${number}"] a`).click();
  await a.p.waitForURL(/\/admin\/rendelesek\/\d+$/);
  const f = a.p.locator('form:has(input[name="op"][value="order.status"])');
  await f.locator('select[name="to"]').selectOption("visszaigazolva");
  await f.locator('button[type="submit"]').click();
  await a.p.getByText("Az állapot mentve és naplózva.").waitFor({ timeout: 15000 });
}
const admin = await login("admin@example.hu", PW);
await check("10. Admin: a 10 új rendelés a listában; mind visszaigazolva (G07 kivételével, az várakozik) → állapot és állapotnapló (ki, mikor) az adatbázisban", async () => {
  for (const g of Object.values(G)) if (g.n !== 7) await confirm(admin, g.order);
  const nums = Object.values(G).filter((g) => g.n !== 7).map((g) => lit(g.order)).join(",");
  const row = q(`select count(*) filter (where status = 'visszaigazolva') || '|' || count(*) filter (where confirmed_at is not null) || '|' || (select count(*) from order_status_history h where h.to_status = 'visszaigazolva' and h.role = 'admin' and h.changed_by is not null and h.order_id in (select id from orders where number in (${nums}))) from orders where number in (${nums})`);
  const [st, conf, log] = row.split("|").map(Number);
  must(st === 9 && conf === 9 && log === 9, row);
  must(q(`select status from orders where number = ${lit(G[7].order)}`) === "leadva", "G07 nem leadva");
  return `visszaigazolva|megerősítés ideje|naplósor: ${row}`;
});

// ================================================================== 9. Lemondás határidő előtt és után
await check(`9a. Határidő előtt: G08 lemondja a teljes rendelését (határidő ${addDays(D1, -1)} 12:00) → lemondva, napló, az ár változatlan, az admin értesítést kap`, async () => {
  const { p } = G[8].s;
  await p.goto(`${BASE}/rendeleseim/${encodeURIComponent(G[8].order)}`, { waitUntil: "networkidle" });
  const box = p.locator("[data-cancel-order]");
  await box.locator("[data-cancel-start]").click();
  await box.locator('textarea[name="reason"]').fill("Lezáró próba: elutazom");
  await box.locator("[data-cancel-confirm]").click();
  await p.locator("[data-order-cancelled]").waitFor({ timeout: 20000 });
  const row = q(`select o.status || '|' || (select count(*) from order_items i where i.order_id = o.id and i.status <> 'lemondva') || '|' || o.total || '|' || (select string_agg(c.scope || ':' || c.by_role, ',') from order_cancellations c where c.order_id = o.id) from orders o where o.number = ${lit(G[8].order)}`);
  must(row === `lemondva|0|${placedTotals[G[8].order]}|rendeles:ugyfel`, row);
  const note = q(`select count(*) from notifications n join users u on u.id = n.user_id where u.role = 'admin' and n.event = 'rendeles_lemondva' and n.payload ->> 'orderNumber' = ${lit(G[8].order)}`);
  must(Number(note) >= 1, "az admin nem kapott értesítést");
  return `állapot|aktív tétel|végösszeg|napló: ${row}; admin értesítés: ${note}`;
});

await check(`9b. Határidő után: Eszter (demó) ${addDays(today, 1)}-i napot is tartalmazó rendelése (AF-2026-0412) – a vendég már nem mondhatja le; az admin indoklással lemondja a ${D1}-i napot`, async () => {
  const e = await login("kovacs.eszter@example.hu", PW, "iphone");
  await e.p.goto(`${BASE}/rendeleseim/AF-2026-0412`, { waitUntil: "networkidle" });
  const startBtn = await e.p.locator("[data-cancel-order] [data-cancel-start], [data-cancel-day-start]").count();
  const text = (await e.p.locator("main").innerText()).replace(/\s+/g, " ");
  await e.ctx.close();
  must(startBtn === 0, "a vendég a határidő után is lemondhatná");
  const id = q(`select id from orders where number = 'AF-2026-0412'`);
  await admin.p.goto(`${BASE}/admin/rendelesek/${id}`, { waitUntil: "networkidle" });
  const box = admin.p.locator("[data-cancel-days-admin]");
  await box.locator('select[name="day"]').selectOption(D1);
  await box.locator('input[name="reason"]').fill("Lezáró próba: a vendég telefonon kérte");
  await box.locator('button[type="submit"]').click();
  await box.locator("[data-order-cancellation]").first().waitFor({ timeout: 20000 });
  const row = q(`select c.scope || '|' || c.day || '|' || c.by_role || '|' || (select count(*) from order_items i where i.order_id = c.order_id and i.date = c.day and i.status <> 'lemondva') from order_cancellations c where c.order_id = ${id} order by c.id desc limit 1`);
  must(row === `nap|${D1}|admin|0`, row);
  const guestNote = q(`select count(*) from notifications n join users u on u.id = n.user_id where u.email = 'kovacs.eszter@example.hu' and n.event = 'nap_lemondva'`);
  must(Number(guestNote) >= 1, "a vendég nem kapott értesítést");
  const deadlineText = /12:00/.test(text) ? "határidő szövege látszik" : "nincs határidő-szöveg";
  return `vendég: nincs lemondás gomb (${deadlineText}); admin: ${row}; vendég értesítés: ${guestNote}`;
});

// ================================================================== 13. Allergénütközés utólag → visszatartás
await check("13a. G09 a visszaigazolás után allergiát ad meg egy rendelt étel allergénjére → minden érintett tétel automatikusan visszatartva; a vendég, a konyha és az admin értesítést kap", async () => {
  const pick = q(`select oi.id || '|' || a::text from orders o join order_items oi on oi.order_id = o.id, jsonb_array_elements(oi.items_snapshot) x join ingredients i on i.id = (x ->> 'ingredientId')::int, unnest(i.allergens) a where o.number = ${lit(G[9].order)} order by oi.id limit 1`);
  must(pick, "a G09 rendelésében nincs allergénes étel");
  const [itemId, allergen] = pick.split("|");
  G[9].heldItem = itemId;
  G[9].heldAllergen = allergen;
  const { p } = G[9].s;
  await p.goto(`${BASE}/profil/allergiak`, { waitUntil: "networkidle" });
  await p.click(`[data-allergen="${allergen}"] [data-level="allergia"]`);
  await p.click('button:has-text("Mentés")');
  await p.locator("[data-saved]").waitFor({ timeout: 15000 });
  const st = q(`select status from order_items where id = ${itemId}`);
  must(st === "allergia_utkozes", `tétel állapota: ${st}`);
  const holds = q(`select count(*) from order_item_holds where order_item_id = ${itemId} and resolution is null`);
  must(holds === "1", `nyitott visszatartás: ${holds}`);
  // Every active line of the order that carries the allergen is held, not only the first one.
  const affected = q(`select count(distinct oi.id) from orders o join order_items oi on oi.order_id = o.id, jsonb_array_elements(oi.items_snapshot) x join ingredients i on i.id = (x ->> 'ingredientId')::int where o.number = ${lit(G[9].order)} and ${lit(allergen)}::allergen = any(i.allergens)`);
  const held = q(`select count(*) from order_items oi join orders o on o.id = oi.order_id where o.number = ${lit(G[9].order)} and oi.status = 'allergia_utkozes'`);
  must(affected === held, `${affected} érintett tétel, ${held} visszatartva`);
  const notes = q(`select string_agg(distinct n.event || ':' || u.role, ',') from notifications n join users u on u.id = n.user_id where n.event in ('tetel_visszatartva', 'allergen_problema') and n.payload ->> 'orderNumber' = ${lit(G[9].order)}`);
  for (const want of ["tetel_visszatartva:ugyfel", "tetel_visszatartva:konyha", "allergen_problema:admin"]) must(notes.includes(want), `hiányzó értesítés: ${want} (${notes})`);
  return `${held} érintett tétel visszatartva (pl. #${itemId}, ${allergen}); értesítés: ${notes}`;
});

// ================================================================== 11–12. Konyhai napi gyártás, csomagolás, címkék
const kitchen = await login("konyha@example.hu", PW, "tablet");
const expectedDishes = () =>
  q(`select coalesce(string_agg(x, ';' order by x), '') from (select oi.slot || ':' || oi.meal_name || ':' || sum(oi.quantity) as x from order_items oi join orders o on o.id = oi.order_id where oi.date = ${lit(D1)} and o.status in ${PRODUCTION} and oi.status = 'aktiv' group by oi.slot, oi.meal_name) s`);
const SLOT_HU = { reggeli: "Reggeli", tizorai: "Tízórai", ebed: "Ebéd", uzsonna: "Uzsonna", vacsora: "Vacsora" };
async function kitchenDishes() {
  await kitchen.p.goto(`${BASE}/konyha?nap=${D1}`, { waitUntil: "networkidle" });
  const rows = await kitchen.p.locator("[data-kitchen-dish]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-kitchen-dish"), e.children[1].textContent.trim(), e.children[2].textContent.trim()]));
  return rows.map(([slot, name, n]) => `${slot}:${name}:${n}`).sort().join(";");
}

await check(`11a. Konyha, ${D1}: a gyártási lista pontosan egyezik az adatbázisból számolt igénnyel (csak visszaigazolt, aktív tétel)`, async () => {
  const want = expectedDishes();
  const got = await kitchenDishes();
  must(want === got, `\n  várt: ${want}\n  kapott: ${got}`);
  const total = Number(q(`select coalesce(sum(oi.quantity), 0) from order_items oi join orders o on o.id = oi.order_id where oi.date = ${lit(D1)} and o.status in ${PRODUCTION} and oi.status = 'aktiv'`));
  const tile = Number((await kitchen.p.locator("[data-kitchen-totals] p").nth(1).innerText()).replace(/\D/g, ""));
  must(tile === total, `összes adag: csempe ${tile}, adatbázis ${total}`);
  await noHScroll(kitchen.p, "konyha (tablet)");
  return `${got.split(";").length} étel, ${total} adag`;
});

await check("11b. Konyha: a lemondott (G08 és 0412 napja) és a visszatartott (G09) tétel a „Ne készítsd el” blokkokban, és egyik sincs a gyártásban", async () => {
  await kitchen.p.goto(`${BASE}/konyha?nap=${D1}`, { waitUntil: "networkidle" });
  const held = (await kitchen.p.locator("[data-kitchen-held]").innerText().catch(() => "")).replace(/\s+/g, " ");
  const cancelled = (await kitchen.p.locator("[data-kitchen-cancelled]").innerText().catch(() => "")).replace(/\s+/g, " ");
  must(held.includes(G[9].order), `visszatartott blokk: ${held.slice(0, 120)}`);
  must(cancelled.includes(G[8].order) && cancelled.includes("AF-2026-0412"), `lemondott blokk: ${cancelled.slice(0, 160)}`);
  const leaked = q(`select count(*) from order_items oi join orders o on o.id = oi.order_id where oi.date = ${lit(D1)} and o.status in ${PRODUCTION} and oi.status = 'aktiv' and (o.number in (${lit(G[8].order)}) or oi.id = ${G[9].heldItem})`);
  must(leaked === "0", `lemondott/visszatartott a gyártásban: ${leaked}`);
  const pending = (await kitchen.p.locator("text=Visszaigazolásra váró rendelések").count()) > 0;
  return `visszatartva: ${G[9].order}; lemondva: ${G[8].order}, AF-2026-0412; várakozó rendelés jelzése: ${pending}`;
});

await check("11c. Súlyos allergia: G10 a „külön eljárás” blokkban, a kockázatértékelés intézkedésével", async () => {
  const sev = (await kitchen.p.locator("[data-kitchen-severe]").innerText().catch(() => "")).replace(/\s+/g, " ");
  must(sev.includes(G[10].order) && /Földimogyoró/i.test(sev) && !/nincs érvényes intézkedés/.test(sev), sev.slice(0, 200));
  return sev.slice(0, 140);
});

await check("12a. Csomagolás: csomag minden olyan rendelésnek, amelynek van aktív, visszaigazolt tétele erre a napra – a lemondottnak nincs; cím és ár nélkül", async () => {
  await kitchen.p.goto(`${BASE}/konyha/csomagolas?nap=${D1}`, { waitUntil: "networkidle" });
  const packs = (await kitchen.p.locator("[data-pack]").evaluateAll((els) => els.map((e) => e.getAttribute("data-pack")))).sort().join(",");
  const want = q(`select coalesce(string_agg(distinct o.number, ',' order by o.number), '') from order_items oi join orders o on o.id = oi.order_id where oi.date = ${lit(D1)} and o.status in ${PRODUCTION} and oi.status = 'aktiv'`);
  must(packs === want, `csomagok: ${packs}; várt: ${want}`);
  const html = await kitchen.p.locator("main").innerText();
  must(!html.includes("Próba utca") && !/\d[\d\s]*\sFt\b/.test(html) && !html.includes("@pelda.hu"), "cím, ár vagy e-mail a csomagolási listán");
  return `${packs.split(",").length} csomag`;
});

await check("12b. Címkék: adagonként egy, csak aktív tételre; G02 címkéin nincs tej; nyomtatásban A4 és címkenyomtató-mód (oldalszám)", async () => {
  await kitchen.p.goto(`${BASE}/konyha/cimkek?nap=${D1}`, { waitUntil: "networkidle" });
  const n = await kitchen.p.locator("[data-label]").count();
  const want = Number(q(`select coalesce(sum(oi.quantity), 0) from order_items oi join orders o on o.id = oi.order_id where oi.date = ${lit(D1)} and o.status in ${PRODUCTION} and oi.status = 'aktiv'`));
  must(n === want, `${n} címke, ${want} adag`);
  for (const num of [G[8].order]) must((await kitchen.p.locator(`[data-label="${num}"]`).count()) === 0, `címke a lemondott rendelésre: ${num}`);
  const g2 = await kitchen.p.locator(`[data-label="${G[2].order}"] [data-label-allergens]`).allInnerTexts();
  must(!g2.some((t) => /\bTej\b/i.test(t)), `G02 címkéjén tej: ${g2.join(" | ")}`);
  const body = await kitchen.p.locator("main").innerText();
  must(!body.includes("Próba utca") && !/\d[\d\s]*\sFt\b/.test(body), "cím vagy ár a címkén");
  const pdfA4 = await kitchen.p.pdf({ format: "A4", printBackground: true });
  const pagesA4 = (pdfA4.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  await kitchen.p.goto(`${BASE}/konyha/cimkek?nap=${D1}&elrendezes=egyenkent`, { waitUntil: "networkidle" });
  const pdfL = await kitchen.p.pdf({ width: "100mm", height: "150mm", printBackground: true, preferCSSPageSize: true });
  const pagesL = (pdfL.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  must(pagesL === n, `címkenyomtató-mód: ${pagesL} oldal ${n} címkére`);
  return `${n} címke = ${want} adag; A4: ${pagesA4} oldal; 100×150 mm: ${pagesL} oldal`;
});

await check("13b. Az admin dönt a visszatartott tételről (tétel lemondása indoklással) → lemondva; a gyártás változatlanul helyes; az ár nem változik", async () => {
  await admin.p.goto(`${BASE}/admin/visszatartott`, { waitUntil: "networkidle" });
  const card = admin.p.locator(`[data-hold-item="${G[9].heldItem}"]`);
  const form = card.locator("form", { has: admin.p.getByRole("button", { name: /Tétel lemondása/ }) });
  await form.locator('input[name="note"]').fill("Lezáró próba: a vendég allergiája miatt");
  await form.getByRole("button", { name: /Tétel lemondása/ }).click();
  for (let i = 0; i < 40 && q(`select status from order_items where id = ${G[9].heldItem}`) !== "lemondva"; i++) await admin.p.waitForTimeout(250);
  const row = q(`select oi.status || '|' || h.resolution || '|' || o.total from order_items oi join orders o on o.id = oi.order_id join order_item_holds h on h.order_item_id = oi.id where oi.id = ${G[9].heldItem} order by h.id desc limit 1`);
  must(row.startsWith("lemondva|") && row.endsWith(`|${placedTotals[G[9].order]}`), row);
  const want = expectedDishes();
  const got = await kitchenDishes();
  must(want === got, `gyártás a döntés után: várt ${want}, kapott ${got}`);
  return `tétel|döntés|végösszeg: ${row}`;
});

// ================================================================== 14. Értesítések
await check("14a. Értesítések az adatbázisban: regisztráció (10), rendelés leadva (10), állapotváltás (9); edzői meghívó G06-nak; valódi e-mail egy sem ment ki", async () => {
  const emails = Object.values(G).map((g) => lit(g.email)).join(",");
  const row = q(`select count(*) filter (where event = 'regisztracio') || '|' || count(*) filter (where event = 'rendeles_leadva') || '|' || count(*) filter (where event = 'rendeles_allapot') || '|' || count(*) filter (where event = 'edzoi_meghivo') from notifications where email in (${emails})`);
  const [reg, placed, statusN, invite] = row.split("|").map(Number);
  must(reg === 10 && placed === 10 && statusN >= 9 && invite >= 1, row);
  const sent = q(`select count(*) from notifications where status = 'elkuldve'`);
  must(sent === "0", `${sent} értesítés „elküldve” állapotú`);
  const st = q(`select string_agg(distinct status::text, ',') from notifications where email in (${emails})`);
  return `regisztráció|leadva|állapot|meghívó: ${row}; állapotok: ${st}; elküldve: 0`;
});

await check("14b. A vendég a fiókjában látja a saját rendelése állapotát (G01: Visszaigazolva); a G09 rendelésen a lemondott tétel látszik", async () => {
  const { p } = G[1].s;
  await p.goto(`${BASE}/rendeleseim/${encodeURIComponent(G[1].order)}`, { waitUntil: "networkidle" });
  await p.getByText("Visszaigazolva").first().waitFor();
  await noHScroll(p, "G01 rendelés részletei (iPhone)");
  const p9 = G[9].s.p;
  await p9.goto(`${BASE}/rendeleseim/${encodeURIComponent(G[9].order)}`, { waitUntil: "networkidle" });
  const t = (await p9.locator("main").innerText()).replace(/\s+/g, " ");
  must(/lemondva|Lemondva|lemondott/.test(t), "a G09 rendelésen nem látszik a lemondott tétel");
  await noHScroll(p9, "G09 rendelés részletei (Android)");
  return "G01: Visszaigazolva; G09: lemondott tétel jelölve";
});

// ================================================================== 3. Szerepkörök és jogosultságok
await check("R1. Vendég: admin, konyha és edzői oldal elzárva; másik vendég rendelése „nem található”; kijelentkezve a fiókoldalak a belépésre visznek", async () => {
  const { p } = G[1].s;
  const out = [];
  for (const x of ["/admin", "/admin/rendelesek", "/konyha", "/konyha/cimkek", "/edzo"]) {
    await p.goto(`${BASE}${x}`, { waitUntil: "networkidle" });
    must(!path(p).startsWith(x.split("/").slice(0, 2).join("/")) || (await p.getByText("Ezt az oldalt nem találjuk").count()) > 0, `${x} → ${path(p)}`);
    out.push(`${x}→${path(p)}`);
  }
  await p.goto(`${BASE}/rendeleseim/${encodeURIComponent(G[2].order)}`, { waitUntil: "networkidle" });
  must((await p.getByText("Ezt az oldalt nem találjuk").count()) > 0, "G01 látja G02 rendelését");
  const anon = await open("iphone", "anon");
  for (const x of ["/rendeleseim", "/profil", "/rendeles"]) {
    await anon.p.goto(`${BASE}${x}`, { waitUntil: "networkidle" });
    must(path(anon.p) === "/belepes", `kijelentkezve ${x} → ${path(anon.p)}`);
  }
  await anon.ctx.close();
  return `${out.join(", ")}; idegen rendelés: nem található; kijelentkezve: /belepes`;
});

await check("R2. Edző (Szabó): csak a saját vendégét látja (G05 igen, G06 és G07 nem); a saját vendég nevét és elérhetőségét igen, címét és fizetési állapotát nem (jóváhagyott szabály); admin és konyha elzárva", async () => {
  const s = await login("szabo.daniel@example.hu", PW, "android");
  await s.p.goto(`${BASE}/edzo`, { waitUntil: "networkidle" });
  const list = await s.p.locator("main").innerText();
  must(list.includes(G[5].first) && !list.includes(G[6].first) && !list.includes(G[7].first), "rossz vendéglista");
  await s.p.goto(`${BASE}/edzo/rendelesek`, { waitUntil: "networkidle" });
  const orders = await s.p.locator("main").innerText();
  must(orders.includes(G[5].order) && !orders.includes(G[6].order), "rossz rendeléslista");
  const id5 = customerId(G[5]);
  await s.p.goto(`${BASE}/edzo/vendegek/${id5}`, { waitUntil: "networkidle" });
  const detail = await s.p.locator("main").innerText();
  must(!detail.includes("Próba utca") && !/fizetésre vár|fizetve|visszatérít/i.test(detail), "cím vagy fizetési állapot az edzőnél");
  must(detail.includes(G[5].email), "a saját vendég elérhetősége nem látszik");
  must(!list.includes(G[6].email) && !list.includes(G[7].email), "idegen vendég elérhetősége az edzőnél");
  await s.p.goto(`${BASE}/edzo/vendegek/${customerId(G[6])}`, { waitUntil: "networkidle" });
  const foreign = await s.p.getByText("Ezt az oldalt nem találjuk").count();
  must(foreign > 0, "Szabó megnyitja Kata vendégét");
  const out = [];
  for (const x of ["/admin", "/konyha"]) {
    await s.p.goto(`${BASE}${x}`, { waitUntil: "networkidle" });
    must(!path(s.p).startsWith(x) || (await s.p.getByText("Ezt az oldalt nem találjuk").count()) > 0, `${x} → ${path(s.p)}`);
    out.push(`${x}→${path(s.p)}`);
  }
  await noHScroll(s.p, "edző (Android)");
  await s.ctx.close();
  return `saját vendég és rendelése látszik, idegen nem; ${out.join(", ")}`;
});

await check("R3. Edző (Kata): G06 látszik, G05 nem; Szabó kuponja nála nem jelenik meg", async () => {
  const s = await login("molnar.kata@example.hu", PW);
  await s.p.goto(`${BASE}/edzo`, { waitUntil: "networkidle" });
  const list = await s.p.locator("main").innerText();
  must(list.includes(G[6].first) && !list.includes(G[5].first), "rossz vendéglista");
  await s.p.goto(`${BASE}/edzo/kupon`, { waitUntil: "networkidle" });
  const kupon = await s.p.locator("main").innerText();
  must(!kupon.includes("SZABO10"), "Szabó kuponja Katánál");
  await s.ctx.close();
  return "saját vendég igen, idegen nem; idegen kupon nem látszik";
});

await check("R4. Konyha: admin, vendég- és edzői oldal elzárva; a konyhai oldalakon nincs e-mail, telefon, cím vagy ár", async () => {
  const out = [];
  for (const x of ["/admin", "/admin/rendelesek", "/rendeles", "/rendeleseim", "/edzo"]) {
    await kitchen.p.goto(`${BASE}${x}`, { waitUntil: "networkidle" });
    must(!path(kitchen.p).startsWith(x) || (await kitchen.p.getByText("Ezt az oldalt nem találjuk").count()) > 0, `${x} → ${path(kitchen.p)}`);
    out.push(`${x}→${path(kitchen.p)}`);
  }
  for (const x of ["/konyha", "/konyha/csomagolas", "/konyha/cimkek"]) {
    await kitchen.p.goto(`${BASE}${x}?nap=${D1}`, { waitUntil: "networkidle" });
    const t = await kitchen.p.locator("main").innerText();
    must(!t.includes("@pelda.hu") && !t.includes("+36 30 555") && !t.includes("Próba utca") && !/\d[\d\s]*\sFt\b/.test(t), `személyes adat vagy ár: ${x}`);
  }
  return out.join(", ");
});

await check("R5. Admin: minden admin oldal elérhető (200), a konyhai nézet is; főadminisztrátori szerepkör nincs (role enum: admin, ugyfel, edzo, konyha)", async () => {
  const pages = ["/admin", "/admin/rendelesek", "/admin/vendegek", "/admin/visszatartott", "/admin/lemondasok", "/admin/kedvezmenyek", "/admin/arazas", "/admin/naplo", "/admin/ertesitesek", "/admin/mi-etrendek", "/admin/fiokok", "/konyha"];
  const bad = [];
  for (const x of pages) {
    const r = await admin.p.goto(`${BASE}${x}`, { waitUntil: "networkidle" });
    if (r.status() !== 200 || path(admin.p) !== x) bad.push(`${x}: ${r.status()} → ${path(admin.p)}`);
  }
  must(!bad.length, bad.join(", "));
  const roles = q(`select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'role'`);
  must(roles === "admin,ugyfel,edzo,konyha", roles);
  admin.p.setViewportSize({ width: 390, height: 844 });
  await admin.p.goto(`${BASE}/admin/rendelesek`, { waitUntil: "networkidle" });
  await noHScroll(admin.p, "admin rendelések (390 px)");
  return `${pages.length} oldal 200; szerepkörök: ${roles}`;
});

// ================================================================== Árak: semmi nem változtatta meg a leadott rendelések árát
await check("Z. Egyik későbbi művelet (visszaigazolás, lemondás, visszatartás, döntés) sem változtatta meg egyetlen leadott rendelés árát sem", async () => {
  const changed = Object.entries(placedTotals).filter(([num, t]) => Number(q(`select total from orders where number = ${lit(num)}`)) !== t);
  must(!changed.length, changed.map(([n]) => n).join(","));
  return `${Object.keys(placedTotals).length} rendelés végösszege változatlan`;
});

for (const g of Object.values(G)) await g.s?.ctx.close();
await admin.ctx.close();
await kitchen.ctx.close();
await b.close();
console.log(results.join("\n"));
console.log(errors.length ? `\nBöngészőhibák (${errors.length}):\n${errors.slice(0, 15).join("\n")}` : "\nBöngészőhibák: nincs");
console.log(`\nÖsszesen: ${results.filter((r) => r.startsWith("OK")).length} OK, ${results.filter((r) => r.startsWith("FAIL")).length} FAIL`);
process.exit(results.some((r) => r.startsWith("FAIL")) || errors.length ? 1 : 0);
