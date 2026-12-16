import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * A structural guard (audit 2026-12-16): every exported data function that acts for a signed-in user checks
 * the user's role before it touches the database – directly (assertRole) or through its module's wrapper,
 * which itself checks it. The database's row-level security is the second lock; this keeps the first one
 * from being forgotten in a new function. No database needed.
 */

const DIR = join(__dirname, "..");
const files = readdirSync(DIR).filter((f) => f.endsWith(".ts"));
const source = (f: string) => readFileSync(join(DIR, f), "utf8");

/** Calls that check the role first (each wrapper is checked below). */
const GUARDS = ["assertRole(", "adminRead(", "adminWrite(", "trainerRead(", "trainerWrite(", "run(db, user", "write(db, user"];
/** Functions that delegate to another exported, guarded function – named, so a new one is a deliberate choice. */
const DELEGATES: Record<string, string> = { guestDiets: "getCustomerDietsForAdmin(db, user" };

function exportedUserFunctions(src: string) {
  const out: { name: string; body: string }[] = [];
  const re = /export (?:async )?function (\w+)(?:<[^>]*>)?\(([^)]*)\)/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (!m[2].includes("AuthUser")) continue;
    const next = src.indexOf("\nexport ", m.index + 1);
    out.push({ name: m[1], body: src.slice(m.index + m[0].length, next === -1 ? undefined : next) });
  }
  return out;
}

describe("szerepkör-ellenőrzés minden adatfüggvényben", () => {
  it("minden felhasználót kapó exportált DAL-függvény ellenőrzi a szerepkört", () => {
    const missing: string[] = [];
    let seen = 0;
    for (const f of files) {
      for (const fn of exportedUserFunctions(source(f))) {
        if (f === "access.ts") continue; // assertRole itself
        seen++;
        const ok = GUARDS.some((g) => fn.body.includes(g)) || (DELEGATES[fn.name] !== undefined && fn.body.includes(DELEGATES[fn.name]));
        if (!ok) missing.push(`${f}: ${fn.name}`);
      }
    }
    expect(seen).toBeGreaterThan(50);
    expect(missing).toEqual([]);
  });

  it("a modulok saját burkolói (run, write, adminRead/Write, trainerRead/Write) maguk is ellenőrzik a szerepkört", () => {
    const wrappers: string[] = [];
    for (const f of files) {
      const src = source(f);
      const re = /(?:const (run|write) = async|(?:export )?async function (run|write|adminRead|adminWrite|trainerRead|trainerWrite))\b[\s\S]*?\{([\s\S]*?)\n\}/g;
      for (let m = re.exec(src); m; m = re.exec(src)) {
        const name = m[1] ?? m[2];
        const body = m[3];
        wrappers.push(`${f}:${name}`);
        // A wrapper checks itself, or calls one that does (ai-plan's write → run).
        expect(body.includes("assertRole(") || body.includes("await run(db, user"), `${f}: ${name}`).toBe(true);
      }
    }
    expect(wrappers.length).toBeGreaterThanOrEqual(8);
  });
});
