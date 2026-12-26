# Értesítések

Állapot: 2026-12-26 (mátrix ellenőrizve, H6), migrációk 0009, 0022, 0026, 0028 és 0031. **Valódi e-mail nem megy ki.** A rendszer Preview módban van: minden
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
| Rendelés leadva | e-mail | | belső (`uj_rendeles`, minden adminnak) | |
| Rendelés állapota változott | e-mail | | | |
| Fizetési állapot változott | – | | | |
| Rendelés lemondva | e-mail | | belső, ha a vendég mondta le | belső, ha már visszaigazolt volt és a nap még előttünk van |
| Egy nap lemondva (`nap_lemondva`) | e-mail | | belső, ha a vendég mondta le | belső, ha visszaigazolt és a nap még előttünk van |
| Edzői meghívó | e-mail (a meghívott címre, fiók nélkül) | | | |
| Étrend közzétéve (edzői vagy MI) | e-mail | | | |
| Jelszó-visszaállítás | e-mail | | | |
| Tétel visszatartva | e-mail | | belső, ha allergia az ok (`allergen_problema`) | belső, ha visszaigazolt és a nap még előttünk van |
| Visszatartás feloldva | e-mail | | | belső |
| Visszatartott tétel lemondva | e-mail | | | – (a konyha nem gyártotta) |
| Ételcsere (admin) | e-mail | | | |
| Edző-hozzárendelés | e-mail | e-mail | | |
| Recept visszavonva | belső (aktív étrendben szerepel) | e-mail (érintett vendégek és étrendek) | | a gyártási listán jelölve; az érintett rendelési tételek visszatartva |
| Visszatérítés lezárva | e-mail | | | |
| Feltöltött étrend | belső (az elbírálásról) | | belső (beküldéskor) | |

A konyha üzenetében csak rövid vendégcímke van (pl. „Tóth B.”), ár, fizetési adat, e-mail-cím és teljes név nincs.
Az edző üzenetében ár, fizetési adat és elérhetőség nincs. A vendég nevét kaphatja meg: a saját vendégeit a felületén is látja.
Az admin és a konyha soha nem kap e-mailt, csak belső értesítést.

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
- `src/server/dal/__tests__/notification-matrix.test.ts` (2026-12-26, 11 teszt). Mind a 18 eseményt valódi művelettel
  váltja ki, és ellenőrzi:
  - minden sor (esemény, címzett szerepköre, csatorna) a fenti mátrixban van;
  - minden esemény előfordul;
  - a konyhai és edzői üzenetekben nincs tiltott adat;
  - minden üzenet megjeleníthető;
  - mindenki csak a sajátját látja;
  - Preview módban semmi nem megy ki.
- E2E (`e2e-e`):
  - vendég postafiók mobilon;
  - edző e-mail-értesítése visszavont receptről;
  - admin belső értesítése.
