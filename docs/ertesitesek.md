# Értesítések

Állapot: 2026-12-22, migrációk 0009 és 0022. **Valódi e-mail nem megy ki.** A rendszer Preview módban van: minden
üzenet az adatbázisban marad, az admin az értesítési naplóban látja.

## Felépítés

- **Események:** adatbázis-triggerek és SECURITY DEFINER függvények írják őket a `notifications` táblába, ugyanabban
  a tranzakcióban, mint a kiváltó műveletet. Ha a művelet elbukik, értesítés sem keletkezik.
- **Állapot:**
  - `varakozik` – e-mailre vár;
  - `belso` – csak az alkalmazáson belül jelenik meg, e-mail nem lesz belőle;
  - továbbá elküldve vagy hibás.
- **Szerepkör szerinti szöveg:** a `src/server/notifications/templates.ts` a payload `audience` mezője alapján
  választ (vendég, edző, admin, konyha).
- **Postafiók:** mind a négy szerepkör a sajátját látja:
  - vendég: `/ertesitesek` (a Profilból nyílik);
  - edző: `/edzo/ertesitesek`;
  - admin: `/admin/postafiok`;
  - konyha: `/konyha/ertesitesek`.

  Csak a saját sorok olvashatók, ezt sorszintű szabály biztosítja. Az olvasottnak jelölést függvény végzi.
- **A rendszer-szerepkör által végzett műveletek** (pl. demóadat-betöltés) nem küldenek értesítést.

## Ki milyen értesítést kap

| Esemény | Vendég | Edző | Admin | Konyha |
| --- | --- | --- | --- | --- |
| Regisztráció | e-mail | | | |
| Rendelés leadva | e-mail | | belső (`uj_rendeles`) | |
| Rendelés állapota változott | e-mail | | | |
| Rendelés lemondva | e-mail | | | belső, ha már visszaigazolt volt |
| Edzői meghívó | e-mail (meghívott címre) | | | |
| Étrend közzétéve (edzői vagy MI) | e-mail | | | |
| Jelszó-visszaállítás | e-mail | | | |
| Tétel visszatartva | e-mail | | belső, ha allergia az ok (`allergen_problema`) | belső, ha a nap még előttünk van |
| Visszatartás feloldva vagy lemondva | e-mail | | | belső, ha feloldva és a nap még előttünk van |
| Ételcsere (admin) | e-mail | | | |
| Edző-hozzárendelés | e-mail | e-mail | | |
| Recept visszavonva | belső (aktív étrendben szerepel) | e-mail (érintett vendégek és étrendek) | | a gyártási listán jelölve |
| Visszatérítés lezárva | e-mail | | | |

Mindegyik e-mail az alkalmazáson belül is megjelenik. A „belső” sorból soha nem lesz e-mail.

## E-mail-integráció – mi kell a befejezéshez

Az integrációs pont kész: `src/server/notifications/transport.ts`. Ma egyetlen átvitel létezik, a `preview`, amely
semmit nem küld. Ismeretlen `NOTIFY_TRANSPORT` érték esetén sem küld: az üzenet a sorban marad, okkal.

Teendők:
1. **Szolgáltató választása.** EU-adatkezelés és adatfeldolgozói szerződés kell. Ez az AGORA döntése.
2. **Küldő domain beállítása** (SPF, DKIM, DMARC). Ez DNS-módosítás, csak az AGORA jóváhagyásával.
3. **Egy `Transport` megírása** a szolgáltató API-jához. Kötelező:
   - `delivers: true`;
   - hibánál kivételt dob, így az üzenet hibás állapotba kerül, és újraküldhető.
4. **`NOTIFY_TRANSPORT` beállítása** a környezetben, előbb csak Preview-ban, tesztcímekre.
5. **Az egyszer használatos linkek** (jelszó-visszaállítás) valódi kiküldés után a rendszer kitörli a naplóból.
   Ez már megvan.

## Tesztek

- `src/server/dal/__tests__/notifications.test.ts`:
  - kik kapják az eseményeket;
  - a postafiók elkülönítése;
  - olvasottnak jelölés.
- `src/server/notifications/templates.test.ts`: szövegek szerepkörönként.
- E2E (`e2e-e`):
  - vendég postafiók mobilon;
  - edző e-mail-értesítése visszavont receptről;
  - admin belső értesítése.
