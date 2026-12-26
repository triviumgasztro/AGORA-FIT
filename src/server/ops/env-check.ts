import { activePaymentProvider } from "@/server/payments/provider";
import { activeInvoiceIssuer } from "@/server/invoicing/draft";
import { activeTransport } from "@/server/notifications/transport";

/*
 * Environment check (H10, 2026-12-26). Names the variables that are missing or wrong – never their values, so its
 * output may be shown in a log or a terminal. "hiba": the app must not run like this; "figyelmeztetes": runs, but
 * someone should look.
 */

type Env = Record<string, string | undefined>;
export type EnvIssue = { name: string; level: "hiba" | "figyelmeztetes"; message: string };

export function deploymentOf(env: Env): "production" | "preview" | "development" {
  if (env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview") return env.VERCEL_ENV;
  return env.NODE_ENV === "production" && env.VERCEL_ENV !== "development" ? "production" : "development";
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function checkEnv(env: Env = process.env): EnvIssue[] {
  const out: EnvIssue[] = [];
  const where = deploymentOf(env);
  const deployed = where !== "development";
  const add = (name: string, level: EnvIssue["level"], message: string) => out.push({ name, level, message });

  const url = (env.DATABASE_URL ?? "").trim();
  if (!url) {
    if (deployed) add("DATABASE_URL", "hiba", "Nincs beállítva: az alkalmazás adatbázis nélkül nem működik.");
  } else if (url.startsWith("pglite:")) {
    if (deployed) add("DATABASE_URL", "hiba", "Beágyazott fejlesztői adatbázis (pglite) telepített környezetben nem használható.");
  } else if (/^postgres(ql)?:\/\//.test(url)) {
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {
      add("DATABASE_URL", "hiba", "Nem értelmezhető PostgreSQL-cím.");
    }
    if (parsed && !LOCAL_HOSTS.has(parsed.hostname)) {
      const mode = parsed.searchParams.get("sslmode");
      if (!mode || mode === "disable" || mode === "allow" || mode === "prefer")
        add("DATABASE_URL", "figyelmeztetes", "Távoli adatbázis titkosítás előírása nélkül (sslmode=require vagy verify-full ajánlott).");
    }
  } else {
    add("DATABASE_URL", "hiba", "Ismeretlen formátum (postgres://, postgresql:// vagy pglite: kell).");
  }

  if (where === "production") {
    if (env.AGORA_DEMO_SEED) add("AGORA_DEMO_SEED", "hiba", "Demóadat csak Preview-ban tölthető; Productionben nem lehet beállítva.");
    if (env.DEMO_PASSWORD) add("DEMO_PASSWORD", "figyelmeztetes", "Productionben nincs rá szükség; törölni kell.");
    if (env.ADMIN_PASSWORD) add("ADMIN_PASSWORD", "figyelmeztetes", "Csak az első admin létrehozásához kell; utána törölni kell.");
    for (const name of Object.keys(env).filter((n) => n.startsWith("TEST_") && env[n]))
      add(name, "figyelmeztetes", "Tesztváltozó Productionben; törölni kell.");
  }

  const transport = activeTransport(env);
  if (!transport.ok) add("NOTIFY_TRANSPORT", "hiba", "Nincs ilyen jóváhagyott e-mail-szolgáltató; az értesítések nem mennek ki.");
  const pay = activePaymentProvider(env);
  if (!pay.ok && pay.reason === "ismeretlen_szolgaltato") add("PAYMENT_PROVIDER", "hiba", "Nincs ilyen bekötött fizetési szolgáltató.");
  const inv = activeInvoiceIssuer(env);
  if (!inv.ok && (env.INVOICE_PROVIDER ?? "").trim()) add("INVOICE_PROVIDER", "hiba", "Nincs ilyen bekötött számlázó.");

  const seller = ["INVOICE_SELLER_NAME", "INVOICE_SELLER_TAX_NUMBER", "INVOICE_SELLER_ADDRESS"];
  const set = seller.filter((n) => (env[n] ?? "").trim());
  if (set.length > 0 && set.length < seller.length)
    for (const n of seller.filter((x) => !set.includes(x))) add(n, "figyelmeztetes", "Az eladó adatai hiányosak; számla nem készülhet.");

  return out;
}
