import { ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/order-labels";

/*
 * The text of each notification, from the event and the data stored with it in the outbox. One place for
 * every message, so a provider (when one is approved) only has to deliver `subject` and `text`.
 * No health data, no internal notes, no prices other than the order's total.
 */

export type NotificationEvent =
  | "regisztracio"
  | "rendeles_leadva"
  | "rendeles_allapot"
  | "rendeles_lemondva"
  | "edzoi_meghivo"
  | "etrend_kozzeteve"
  | "jelszo_visszaallitas";

export const EVENT_LABEL: Record<NotificationEvent, string> = {
  regisztracio: "Sikeres regisztráció",
  rendeles_leadva: "Rendelés visszaigazolása",
  rendeles_allapot: "Rendelés állapotváltozása",
  rendeles_lemondva: "Rendelés lemondása",
  edzoi_meghivo: "Edzői meghívó",
  etrend_kozzeteve: "Új étrend közzététele",
  jelszo_visszaallitas: "Jelszó-visszaállítás",
};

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
      return {
        subject: `Rendelésed lemondva – ${s(p, "orderNumber")}`,
        text:
          `A(z) ${s(p, "orderNumber")} számú rendelésed (${range(p)}) lemondásra került; ezeket az étkezéseket nem készítjük el.\n` +
          (s(p, "payment") === "visszateritesre_var" ? "A már kifizetett összeget visszatérítjük; erről külön tájékoztatunk.\n" : "") +
          "\nHa kérdésed van, keress minket." +
          SIGN,
      };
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
  }
}
