import { describe, expect, it } from "vitest";
import { EVENT_LABEL, NOTIFICATION_EVENTS, renderNotification, audienceOf, type NotificationEvent } from "./templates";

/*
 * Every event renders for every audience it is sent to (0022), with the values the database puts in the payload –
 * no "undefined", no allergen, no internal note, no price other than the order total or a refund.
 */
const base = {
  orderNumber: "AF-2026-0001",
  firstName: "Anna",
  date: "2026-12-28",
  firstDate: "2026-12-28",
  lastDate: "2026-12-30",
  slot: "ebed",
  meal: "Spenótos rizottó",
  oldMeal: "Lazac",
  newMeal: "Csirkemell",
  kind: "allergia",
  total: 12345,
  amount: 2290,
  mealCount: 3,
  guest: "Teszt Elek",
  guestLabel: "Teszt E.",
  trainerName: "Szabó Dániel",
  recipeName: "Hummusz",
  dietTitle: "Alapétrend",
  diets: [{ title: "Alapétrend", guest: "Teszt Elek" }],
  status: "visszaigazolva",
  link: "https://pelda.hu/x",
  inviteLink: "https://pelda.hu/y",
};
const AUDIENCES: Partial<Record<NotificationEvent, string[]>> = {
  tetel_visszatartva: ["vendeg", "konyha"],
  tetel_feloldva: ["vendeg", "konyha"],
  rendeles_lemondva: ["vendeg", "konyha", "admin"],
  edzo_hozzarendelve: ["vendeg", "edzo"],
  recept_visszavonva: ["vendeg", "edzo"],
  uj_rendeles: ["admin"],
  allergen_problema: ["admin"],
  etrend_feltoltes: ["vendeg", "admin"],
  nap_lemondva: ["vendeg", "konyha", "admin"],
};

describe("notification texts", () => {
  it("render every event for every audience without gaps", () => {
    for (const ev of NOTIFICATION_EVENTS) {
      expect(EVENT_LABEL[ev]).toBeTruthy();
      for (const audience of AUDIENCES[ev] ?? ["vendeg"]) {
        const m = renderNotification(ev, { ...base, audience });
        expect(m.subject.length, `${ev}/${audience}`).toBeGreaterThan(5);
        expect(m.text.length, `${ev}/${audience}`).toBeGreaterThan(20);
        expect(`${m.subject} ${m.text}`, `${ev}/${audience}`).not.toMatch(/undefined|null|NaN|\[object/);
      }
    }
  });

  it("speak to the right reader and name no allergen", () => {
    const kitchen = renderNotification("tetel_visszatartva", { ...base, audience: "konyha" });
    expect(kitchen.subject).toMatch(/ne készítsd el/);
    expect(kitchen.text).toMatch(/Teszt E\./);
    const guest = renderNotification("tetel_visszatartva", { ...base, audience: "vendeg" });
    expect(guest.text).toMatch(/allergén/);
    expect(guest.text).not.toMatch(/Teszt E\./);
    expect(renderNotification("etel_csere", base).text).toMatch(/ára nem változott/);
    expect(renderNotification("edzo_hozzarendelve", { ...base, audience: "edzo" }).subject).toMatch(/Teszt Elek/);
    expect(renderNotification("recept_visszavonva", { ...base, audience: "edzo" }).text).toMatch(/Alapétrend \(Teszt Elek\)/);
    expect(renderNotification("visszaterites", base).text).toMatch(/2[\s ]?290/);
    // The guest's own cancellation (0026): the admins are told, with the refund when it was paid.
    const admin = renderNotification("rendeles_lemondva", { ...base, audience: "admin", payment: "visszateritesre_var" });
    expect(admin.subject).toMatch(/vendég lemondta/);
    expect(admin.text).toMatch(/Teszt Elek[\s\S]*visszatérítésre vár/);
    // One day cancelled (0031): the guest is told who cancelled it, never the admin's reason; the kitchen not to make it.
    const byAdmin = renderNotification("nap_lemondva", { ...base, audience: "vendeg", by: "admin", payment: "fizetve", reason: "belső megjegyzés" });
    expect(byAdmin.text).toMatch(/munkatársunk lemondta[\s\S]*többi napja változatlan[\s\S]*visszatérítéséről/);
    expect(byAdmin.text).not.toMatch(/belső megjegyzés/);
    expect(renderNotification("nap_lemondva", { ...base, by: "ugyfel", orderCancelled: true }).text).toMatch(/lemondtad[\s\S]*a rendelés lemondásra került/);
    expect(renderNotification("nap_lemondva", { ...base, audience: "konyha" }).subject).toMatch(/ne készítsd el.*2026\. 12\. 28\./);
    expect(renderNotification("nap_lemondva", { ...base, audience: "admin", value: 4580, payment: "fizetve" }).text).toMatch(/Teszt Elek[\s\S]*4[\s ]?580 Ft[\s\S]*kézi ügyintézés/);
    // Older rows without an audience are the guest's.
    expect(audienceOf({})).toBe("vendeg");
    expect(audienceOf({ audience: "valami" })).toBe("vendeg");
  });
});
