import { ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/order-labels";
import { SLOT_LABEL } from "@/lib/admin-labels";

/*
 * The text of each notification, from the event and the data stored with it in the outbox. One place for
 * every message, so a provider (when one is approved) only has to deliver `subject` and `text`.
 * No health data, no internal notes, no prices other than the order's total (and a refund's amount).
 * 0022: one event may reach several roles; the payload's `audience` (vendeg, edzo, admin, konyha) picks the text.
 */

export type NotificationEvent =
  | "regisztracio"
  | "rendeles_leadva"
  | "rendeles_allapot"
  | "rendeles_lemondva"
  | "edzoi_meghivo"
  | "etrend_kozzeteve"
  | "jelszo_visszaallitas"
  | "tetel_visszatartva"
  | "tetel_feloldva"
  | "tetel_lemondva"
  | "etel_csere"
  | "edzo_hozzarendelve"
  | "recept_visszavonva"
  | "uj_rendeles"
  | "allergen_problema"
  | "visszaterites"
  | "etrend_feltoltes"
  | "nap_lemondva";

export const EVENT_LABEL: Record<NotificationEvent, string> = {
  regisztracio: "Sikeres regisztráció",
  rendeles_leadva: "Rendelés visszaigazolása",
  rendeles_allapot: "Rendelés állapotváltozása",
  rendeles_lemondva: "Rendelés lemondása",
  edzoi_meghivo: "Edzői meghívó",
  etrend_kozzeteve: "Új étrend közzététele",
  jelszo_visszaallitas: "Jelszó-visszaállítás",
  tetel_visszatartva: "Visszatartott étkezés",
  tetel_feloldva: "Visszatartás feloldva",
  tetel_lemondva: "Étkezés lemondva",
  etel_csere: "Ételcsere",
  edzo_hozzarendelve: "Edző-hozzárendelés",
  recept_visszavonva: "Visszavont recept",
  uj_rendeles: "Új rendelés",
  allergen_problema: "Allergénprobléma",
  visszaterites: "Visszatérítés",
  etrend_feltoltes: "Feltöltött étrend",
  nap_lemondva: "Egy nap lemondása",
};

/** Who an event's message is written for (0022); older rows without `audience` are the guest's. */
export type Audience = "vendeg" | "edzo" | "admin" | "konyha";

export const NOTIFICATION_EVENTS = Object.keys(EVENT_LABEL) as NotificationEvent[];

export interface Rendered {
  subject: string;
  text: string;
}

type Payload = Record<string, unknown>;
const s = (p: Payload, k: string) => (typeof p[k] === "string" ? (p[k] as string) : p[k] == null ? "" : String(p[k]));
const date = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(0, 4)}. ${iso.slice(5, 7)}. ${iso.slice(8, 10)}.` : iso);
const ft = (n: unknown) => `${Number(n ?? 0).toLocaleString("hu-HU").replace(/ /g, " ")} Ft`;
const range = (p: Payload) => {
  const a = date(s(p, "firstDate"));
  const b = date(s(p, "lastDate"));
  return a === b ? a : `${a} – ${b}`;
};
const hello = (p: Payload) => (s(p, "firstName") ? `Kedves ${s(p, "firstName")}!` : "Kedves Vendégünk!");
const slot = (p: Payload) => (SLOT_LABEL as Record<string, string>)[s(p, "slot")]?.toLowerCase() ?? s(p, "slot");
/** "2026. 12. 28. – ebéd (Spenótos rizottó)" */
const meal = (p: Payload) => `${date(s(p, "date"))} – ${slot(p)} (${s(p, "meal")})`;
export const audienceOf = (p: Payload): Audience => (["edzo", "admin", "konyha"].includes(s(p, "audience")) ? (s(p, "audience") as Audience) : "vendeg");
const holdReason = (p: Payload) =>
  s(p, "kind") === "allergia" ? "élelmiszer-biztonsági (allergén-) ellenőrzés miatt" : "mert az étel receptjét átdolgozás miatt visszavontuk";
const KITCHEN_SIGN = "\n\n– AGORA FIT konyhai értesítés";
const STAFF_SIGN = "\n\n– AGORA FIT rendszerüzenet";
const SIGN = "\n\nÜdvözlettel:\nAGORA FIT";

export function renderNotification(event: NotificationEvent, p: Payload): Rendered {
  switch (event) {
    case "regisztracio":
      return {
        subject: "Üdvözlünk az AGORA FIT-ben",
        text:
          `${hello(p)}\n\nA regisztrációd sikeres, a fiókod elkészült. Belépés után megadhatod az allergiáidat és a szállítási adataidat, ` +
          (s(p, "trainerName") ? `és láthatod az edződ (${s(p, "trainerName")}) által összeállított étrendet.` : "és rendelhetsz az étlapról.") +
          SIGN,
      };
    case "rendeles_leadva":
      return {
        subject: `Rendelésed beérkezett – ${s(p, "orderNumber")}`,
        text:
          `Köszönjük a rendelésed!\n\nRendelésszám: ${s(p, "orderNumber")}\nNapok: ${range(p)}\nÉtkezések: ${s(p, "mealCount")}\nVégösszeg: ${ft(p.total)}\n` +
          `Fizetés: ${PAYMENT_STATUS_LABEL[s(p, "payment")] ?? s(p, "payment")}\n\n` +
          "Munkatársunk hamarosan feldolgozza és visszaigazolja. A rendelés részleteit a Rendeléseim oldalon látod." +
          SIGN,
      };
    case "rendeles_allapot":
      return {
        subject: `Rendelésed állapota: ${ORDER_STATUS_LABEL[s(p, "to")] ?? s(p, "to")} – ${s(p, "orderNumber")}`,
        text:
          `A(z) ${s(p, "orderNumber")} számú rendelésed (${range(p)}) új állapota: ${ORDER_STATUS_LABEL[s(p, "to")] ?? s(p, "to")}.\n\n` +
          "A részleteket a Rendeléseim oldalon látod." +
          SIGN,
      };
    case "rendeles_lemondva":
      if (audienceOf(p) === "admin")
        return {
          subject: `A vendég lemondta: ${s(p, "orderNumber")}`,
          text:
            `${s(p, "guest")} a beállított lemondási szabály szerint maga mondta le a(z) ${s(p, "orderNumber")} számú rendelését (${range(p)}, ${ft(p.total)}). ` +
            (s(p, "payment") === "visszateritesre_var" ? "A rendelés ki volt fizetve: visszatérítésre vár (Visszatérítések oldal). " : "") +
            "Az ok és az előzmény a rendelés oldalán látható." +
            STAFF_SIGN,
        };
      if (audienceOf(p) === "konyha")
        return {
          subject: `Lemondott rendelés – ne készítsd el: ${s(p, "orderNumber")}`,
          text:
            `A(z) ${s(p, "orderNumber")} számú, már visszaigazolt rendelést (${s(p, "guestLabel")}) lemondták. ` +
            `A(z) ${range(p)} napokra szóló tételeit ne készítsd el; a napi listák már nem tartalmazzák.` +
            KITCHEN_SIGN,
        };
      return {
        subject: `Rendelésed lemondva – ${s(p, "orderNumber")}`,
        text:
          `A(z) ${s(p, "orderNumber")} számú rendelésed (${range(p)}) lemondásra került; ezeket az étkezéseket nem készítjük el.\n` +
          (s(p, "payment") === "visszateritesre_var" ? "A már kifizetett összeget visszatérítjük; erről külön tájékoztatunk.\n" : "") +
          "\nHa kérdésed van, keress minket." +
          SIGN,
      };
    // 0031: one day of an order cancelled (by the guest or an admin). The admin's reason is not sent to the guest.
    case "nap_lemondva": {
      const whole = p.orderCancelled === true;
      if (audienceOf(p) === "admin")
        return {
          subject: `A vendég lemondott egy napot: ${s(p, "orderNumber")}, ${date(s(p, "date"))}`,
          text:
            `${s(p, "guest")} a lemondási szabály szerint lemondta a(z) ${s(p, "orderNumber")} számú rendelése ${date(s(p, "date"))} napját ` +
            `(${s(p, "mealCount")} étkezés, ${ft(p.value)}). ` +
            (whole ? "A rendelésnek nem maradt élő tétele, ezért a rendelés is lemondásra került. " : "") +
            (s(p, "payment") === "fizetve" ? "A rendelés ki volt fizetve: a visszatérítés kézi ügyintézés (Lemondások oldal). " : "") +
            "Az ár nem változott; a részletek a rendelés oldalán láthatók." +
            STAFF_SIGN,
        };
      if (audienceOf(p) === "konyha")
        return {
          subject: `Lemondott nap – ne készítsd el: ${s(p, "orderNumber")}, ${date(s(p, "date"))}`,
          text:
            `A(z) ${s(p, "orderNumber")} számú, már visszaigazolt rendelés (${s(p, "guestLabel")}) ${date(s(p, "date"))} napját lemondták ` +
            `(${s(p, "mealCount")} étkezés). Ezeket ne készítsd el; a napi listák már nem tartalmazzák.` +
            KITCHEN_SIGN,
        };
      return {
        subject: `Lemondott nap a rendelésedben – ${s(p, "orderNumber")}`,
        text:
          `${hello(p)}\n\nA(z) ${s(p, "orderNumber")} számú rendelésed ${date(s(p, "date"))} napját (${s(p, "mealCount")} étkezés) ` +
          (s(p, "by") === "admin" ? "munkatársunk lemondta" : "lemondtad") +
          "; ezeket az étkezéseket nem készítjük el. " +
          (whole ? "A rendelésednek nem maradt más étkezése, így a rendelés lemondásra került. " : "A rendelés többi napja változatlan. ") +
          (s(p, "payment") === "fizetve" ? "A már kifizetett összeg visszatérítéséről külön tájékoztatunk. " : "") +
          "\n\nHa kérdésed van, keress minket." +
          SIGN,
      };
    }
    case "edzoi_meghivo":
      return {
        subject: `${s(p, "trainerName")} meghívott az AGORA FIT-be`,
        text:
          `Szia!\n\n${s(p, "trainerName")} személyi edző az AGORA FIT-ben állítja össze az étrendedet. Regisztrálj ezen a hivatkozáson:\n` +
          `${s(p, "link")}\n\nA regisztrációnál az edzői kód: ${s(p, "code")}\n\n` +
          "Ha nem számítottál erre a levélre, nyugodtan hagyd figyelmen kívül." +
          SIGN,
      };
    case "etrend_kozzeteve":
      return {
        subject: `Új étrended érkezett: ${s(p, "dietTitle")}`,
        text:
          `${s(p, "trainerName")} közzétette az étrendedet: „${s(p, "dietTitle")}” (${date(s(p, "validFrom"))} – ${date(s(p, "validTo"))}).\n\n` +
          "Belépés után megnézheted, és rendelhetsz belőle." +
          SIGN,
      };
    case "jelszo_visszaallitas":
      return {
        subject: "Jelszó-visszaállítás",
        text:
          `${hello(p)}\n\nÚj jelszót kértél az AGORA FIT fiókodhoz. Az alábbi hivatkozással állíthatod be (${s(p, "minutes") || "60"} percig érvényes, egyszer használható):\n` +
          `${s(p, "link") || "(a hivatkozás kézbesítés után már nem tárolódik)"}\n\nHa nem te kérted, hagyd figyelmen kívül: a jelszavad nem változik.` +
          SIGN,
      };
    case "tetel_visszatartva":
      if (audienceOf(p) === "konyha")
        return {
          subject: `Visszatartott tétel – ne készítsd el: ${s(p, "orderNumber")}`,
          text:
            `${meal(p)}, ${s(p, "orderNumber")} (${s(p, "guestLabel")}): a tételt ${holdReason(p).replace("visszavontuk", "visszavonták")} visszatartották. ` +
            "Ne készítsd el, amíg az admin nem dönt róla; a napi lapon a „Ne készítsd el” listában szerepel." +
            KITCHEN_SIGN,
        };
      return {
        subject: `Egy étkezésed most nem készül el – ${s(p, "orderNumber")}`,
        text:
          `A(z) ${s(p, "orderNumber")} számú rendelésed egyik étkezését – ${meal(p)} – ${holdReason(p)} visszatartottuk. ` +
          "Amíg erről nem döntünk, nem készítjük el. Munkatársunk hamarosan keres; az étkezés állapotát a Rendeléseim oldalon látod." +
          SIGN,
      };
    case "tetel_feloldva":
      if (audienceOf(p) === "konyha")
        return {
          subject: `Feloldott tétel – mehet a gyártásba: ${s(p, "orderNumber")}`,
          text: `${meal(p)}, ${s(p, "orderNumber")} (${s(p, "guestLabel")}): a visszatartást feloldották, a tétel újra a gyártási listán van.` + KITCHEN_SIGN,
        };
      return {
        subject: `Az étkezésed rendben van – ${s(p, "orderNumber")}`,
        text: `A(z) ${s(p, "orderNumber")} számú rendelésed visszatartott étkezését – ${meal(p)} – ellenőriztük: elkészítjük.` + SIGN,
      };
    case "tetel_lemondva":
      return {
        subject: `Egy étkezésed lemondásra került – ${s(p, "orderNumber")}`,
        text:
          `A(z) ${s(p, "orderNumber")} számú rendelésed egyik étkezését – ${meal(p)} – lemondtuk, nem készítjük el. ` +
          "A rendelés többi étkezése változatlan. Ha kérdésed van (például az elszámolásról), keress minket." +
          SIGN,
      };
    case "etel_csere":
      return {
        subject: `Ételcsere a rendelésedben – ${s(p, "orderNumber")}`,
        text:
          `A(z) ${s(p, "orderNumber")} számú rendelésedben ${date(s(p, "date"))} ${slot(p)} étkezésére a(z) „${s(p, "oldMeal")}” helyett ` +
          `ezt készítjük: „${s(p, "newMeal")}”. A rendelésed ára nem változott. Az új étel allergénadatait a Rendeléseim oldalon látod.` +
          SIGN,
      };
    case "edzo_hozzarendelve":
      if (audienceOf(p) === "edzo")
        return {
          subject: `Új vendéged van: ${s(p, "guest")}`,
          text: `${s(p, "guest")} mostantól a te vendéged az AGORA FIT-ben. Az adatait és az étrendjét a Vendégeim oldalon látod.` + SIGN,
        };
      return {
        subject: "Megvan az edződ az AGORA FIT-ben",
        text: `${hello(p)}\n\nMostantól ${s(p, "trainerName")} az edződ: ő állítja össze az étrendedet, és belépés után látod, amikor közzéteszi.` + SIGN,
      };
    case "recept_visszavonva": {
      if (audienceOf(p) === "edzo") {
        const diets = Array.isArray(p.diets) ? (p.diets as { title?: string; guest?: string }[]) : [];
        return {
          subject: `Visszavont étel az étrendjeidben: ${s(p, "recipeName")}`,
          text:
            `A(z) „${s(p, "recipeName")}” receptjét visszavonták. Amíg nincs újra jóváhagyva, az ezt tartalmazó étkezések nem rendelhetők, ` +
            "és az étrend sem tehető közzé vele. Érintett étrendek:\n" +
            diets.map((d) => `– ${d.title ?? ""} (${d.guest ?? ""})`).join("\n") +
            "\n\nCseréld le az ételt az étrend szerkesztőjében." +
            SIGN,
        };
      }
      return {
        subject: `Egy étel átmenetileg nem rendelhető: ${s(p, "recipeName")}`,
        text:
          `A(z) „${s(p, "dietTitle")}” étrendedben szereplő „${s(p, "recipeName")}” most nem rendelhető, mert a receptjét átdolgozás miatt visszavontuk. ` +
          "Helyette választhatsz az étlapról, vagy kérheted az étrend frissítését." +
          SIGN,
      };
    }
    case "uj_rendeles":
      return {
        subject: `Új rendelés: ${s(p, "orderNumber")}`,
        text:
          `${s(p, "guest")} új rendelést adott le: ${s(p, "orderNumber")}, ${range(p)}, ${s(p, "mealCount")} étkezés, ${ft(p.total)}. ` +
          "Visszaigazolásra vár a Rendelések oldalon." +
          STAFF_SIGN,
      };
    case "allergen_problema":
      return {
        subject: `Allergiaütközés miatt visszatartott tétel: ${s(p, "orderNumber")}`,
        text:
          `${s(p, "guest")}, ${s(p, "orderNumber")}: ${meal(p)}. Az allergénellenőrzés ütközést talált, a tétel visszatartva. ` +
          "Döntés (feloldás, csere vagy lemondás) a Visszatartott tételek oldalon." +
          STAFF_SIGN,
      };
    case "visszaterites":
      return {
        subject: `Visszatérítés – ${s(p, "orderNumber")}`,
        text: `A(z) ${s(p, "orderNumber")} számú rendelésedhez ${ft(p.amount)} visszatérítés teljesült.` + SIGN,
      };
    // 0028: no file name, no diet content, no review note in the message – only that something changed.
    case "etrend_feltoltes": {
      if (audienceOf(p) === "admin")
        return {
          subject: `Új feltöltött étrend ellenőrzésre: ${s(p, "guest")}`,
          text:
            `${s(p, "guest")} feltöltötte az edzőjétől kapott étrendjét (${s(p, "fileCount")} fájl). ` +
            "Ellenőrzésre vár az admin felület Feltöltött étrendek oldalán. Automatikusan nem lesz belőle étrend." +
            SIGN,
        };
      const state: Record<string, string> = {
        ellenorzes_alatt: "Munkatársunk elkezdte ellenőrizni.",
        rogzitve: "Munkatársunk ellenőrizte és feldolgozta. Az étrendet a megszokott módon, jóváhagyás után látod.",
        elutasitva: "Munkatársunk nem tudta feldolgozni. Az okát a fiókodban, az Étrend feltöltése oldalon látod.",
      };
      return {
        subject: "A feltöltött étrended állapota változott",
        text: `${state[s(p, "status")] ?? "A feltöltött étrended állapota változott."}` + SIGN,
      };
    }
  }
}
