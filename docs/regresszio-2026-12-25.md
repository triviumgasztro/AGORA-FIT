# Teljes regressziós ellenőrzés – 2026-12-25

## A vizsgált állapot

- **Kód:** a `claude/loving-hamilton-16yzzq` ág `8ad97f2` commitja. Ehhez a dokumentumhoz csak dokumentáció
  változott utána.
- **Migrációk:** 31 (0000–0030).
- **Környezet:** helyi PGlite és PostgreSQL 16 (Neon-szerű tulajdonos és szerepkörök), production build
  (`next build` + `next start`), Chromium (Playwright).
- **Adatok:** minden adat demó- vagy tesztadat. Éles adatbázist, valódi fizetést és valódi e-mailt nem érintettem.

## Összesítés

| Ellenőrzés | Eredmény |
| --- | --- |
| TypeScript (`tsc --noEmit`) | hibátlan |
| ESLint (teljes projekt) | 0 hiba, 0 figyelmeztetés |
| Vitest, PGlite, minden tesztfájl | **48 fájl, 456/456** |
| Vitest dátumrögzítéssel (`TEST_TODAY`): 2026-12-28, 12-29, 12-30, 12-31, 2027-01-01, 01-02, 01-03, 01-04, 01-11 | mind a 9 napon **48 fájl, 456/456** |
| PostgreSQL 16, minden adatbázisos tesztfájl, mindegyik friss adatbázison | **32 fájl, 331/331** |
| Production build | sikeres |
| E2E (Playwright, 21 csomag, mindegyik frissen feltöltött demó-adatbázison, production buildön) | **240 OK, 0 FAIL**, nincs oldalhiba |
| Teljes oldalbejárás: 7 fiók (vendégként be nem lépve, admin, 3 vendég, edző, konyha), mobil és asztali nézet, axe WCAG 2.x A/AA + 2.2 AA | **214 oldal**: 0 axe-hiba, 0 vízszintes kilógás, 0 konzolhiba, 0 hibás belső link, minden oldal 200 |
| Ugyanez csökkentett mozgással (`prefers-reduced-motion: reduce`) | 214 oldal: 0 axe-hiba, 0 kilógás, 0 konzolhiba, 0 hibás link |
| Migráció üres adatbázisra | 31 migráció, sikeres (minden adatbázisos teszt így indul) |
| Migráció meglévő adatbázisra, 0023 → 0030 egyben (az előző kör végéről, demóadattal) | sikeres. Változatlan: rendelések (4, 111 335 Ft), tételek (43, 110 570 Ft), kedvezménysorok, kedvezményszabályok, napló. A második futtatás nem változtat semmin. |
| Migráció meglévő adatbázisra, lépésenként (0026, 0027, 0028, 0029, 0030) | mind sikeres, az adatok változatlanok. A 0029 a 0022 óta rögzített megőrzési időt „tervezet” állapotba tette. |

## Ebben a körben készült új tesztek

| Tesztfájl vagy E2E | Témakör | PGlite | PG16 |
| --- | --- | --- | --- |
| `trainer-db-role.test.ts` | 1. Az edző adatbázis-szerepköre: a fizetési állapot közvetlen SQL-lel is tiltott | 10/10 | 10/10 |
| `ai-target-review.test.ts` | 2. MI-kalóriacél: a 6880 kcal-os eset, képlet, nincs automatikus jóváhagyás | 10/10 | 10/10 |
| `csp.test.ts` + `e2e-csp` | 3. Nonce-alapú script-CSP, befecskendezett script nem fut | 4/4 | – |
| `guest-cancel.test.ts` + `e2e-cancel` | 4. Vendég saját lemondása admin-szabály szerint | 10/10 | 10/10 |
| `admin-discounts.test.ts` + `e2e-discounts` | 5. Kedvezményszabályok adminfelülete, kombinálhatóság | 13/13 | 13/13 |
| `diet-uploads.test.ts` + `e2e-upload` | 6. Étrendfájl feltöltése és ellenőrzése | 13/13 | 13/13 |
| `retention.test.ts` + `e2e-retention` | 7. Megőrzési szabályok, törlés nélkül | 5/5 | 5/5 |

| E2E-csomag | OK |
| --- | --- |
| e2e-csp | 6 |
| e2e-cancel | 6 |
| e2e-discounts | 7 |
| e2e-upload | 10 |
| e2e-retention | 6 |

## A teljes csomag által talált hibák (javítva)

A teljes Vitest első futása **2 hibát** jelzett (454/456). Mindkettő szerkezeti őrteszt volt, és mindkettő a 0028-as
feltöltési funkcióban talált valós konvenciósértést. Egyik sem volt tesztsorrendből vagy dátumból eredő hiba.

1. **`trainer-db-role`:** a 0024-es konvenció szerint minden sorszintű szabálynak, amely a vendég szerepkörére
   vonatkozik, az edzőére is vonatkoznia kell; a tiltást a jogosultság adja. A 0028 két szabálya ezt kihagyta.
   - Javítás: új, 0030-as migráció (`ALTER POLICY … TO agora_app, agora_trainer`).
   - A 0028-at nem módosítottam, mert a Preview-adatbázison már lefutott.
   - Az edző továbbra sem lát semmit: nincs táblajoga, és a feltétel csak a vendég saját sorait engedi. Teszt és
     migrációellenőrzés igazolja.
2. **`guards`:** a vendég burkolója `guestWrite` néven futott, ezt a szerkezeti ellenőrzés nem ismerte fel. A
   szerepkör-ellenőrzés benne volt; a burkolót a modulok közös `write` nevére neveztem át.

A javítás után: 456/456, a fenti táblázat szerint.

## A korábban jelzett dátumfüggő hiba vizsgálata

**Az előző jelzés:** egy korábbi `TEST_TODAY`-futás 2027-01-02-től 21 hibát mutatott az `ai-plan` és az
`ai-plan-matrix` tesztekben. 2026-12-28 és 2027-01-01 között minden zöld volt.

**Vizsgálat:**

- **A mostani kód:** a teljes csomag mind a 9 napon zöld (456/456), a 2027-01-02, 01-03, 01-04 és 01-11 is.
- **A G1-es commit (`6926d8e`)** külön munkakönyvtárban, `TEST_TODAY=2027-01-02`-vel: az `ai-plan` 31/31.
- **Az ok:** az előző futás a háttérben, a munkakönyvtárból futott.
  - A 2027-01-02-i lépésnél a munkakönyvtárban már élt a G2 0025-ös migrációja („szakmai ellenőrzésre vár”, nincs
    automatikus jóváhagyás).
  - A két MI-tesztfájl igazítása még nem volt kész. A `527a052` commit pontosan ezt a két fájlt módosította.
  - A hibák mind ebből a két fájlból jöttek, és a dátumtól függetlenül azonos számban (21) jelentkeztek.

**Következtetés:** nem dátumfüggő hiba volt, hanem félkész munkakönyvtáron futott teszt. A teszteket nem
kapcsoltam ki és nem lazítottam. A dátumrögzítéses futtatás most a commitolt állapoton, minden dátumra lefutott.

## Szándékosan módosított régi tesztelvárások

- **`open-tasks.test.ts` (megőrzés, 0022):**
  - az elvárt adatkörlista 6-ról 10-re bővült (0029: feltöltött étrendfájlok, rendelések, MI-profilok, inaktív
    fiókok);
  - a „nem létező adatkör” ellenőrzése `orders` helyett `nincs_ilyen` névvel fut, mert az `orders` most valódi
    adatkör.
  - A tesztben megjegyzés magyarázza. Tesztet nem töröltem.
- A korábbi körök szándékos változásait (pl. `e2e-demo` összeg, MI-tesztek 0025) az adott commitok írják le.

## Preview (Vercel)

| Commit | Tartalom | Vercel-állapot |
| --- | --- | --- |
| `6926d8e` | 1. Edzői adatbázis-szerepkör (0024) | success |
| `527a052` | 2. MI-célérték szakmai ellenőrzése (0025) | success |
| `580d9b0` | 3. Nonce-alapú script-CSP | success |
| `c418cde` | 4. Vendég saját lemondása (0026) | success |
| `d027f75` | 5. Kedvezményszabályok adminfelülete (0027) | success |
| `6839136` | 6. Étrendfájl feltöltése (0028) | success |
| `6f408a4` | 7. Megőrzési szabályok (0029) | success |
| `8ad97f2` | Regressziós javítás (0030) | success |

- **Korlát:** a Preview Vercel-belépés (SSO) mögött van.
  - Innen minden kérés 302-vel a `vercel.com/sso-api` oldalra irányít.
  - Ezért a Preview oldalait, fejléceit (köztük a CSP-t) és a Preview-adatbázist nem tudtam közvetlenül ellenőrizni.
  - A sikeres telepítés azt jelenti, hogy a build és a Preview-adatbázis migrációja lefutott.
- **Helyettesítő ellenőrzés:** ugyanazt a production buildet futtattam helyben (`next start`). Ezen futott minden
  E2E és a bejárás, a CSP-fejlécekkel együtt (`e2e-csp`).
- **Javaslat a Preview kézi ellenőrzésére** (belépett böngészőben):
  - a fejlesztői eszközök Network fülén egy oldal `Content-Security-Policy` fejléce `nonce-…` és `strict-dynamic`
    értéket tartalmaz;
  - a Console fülön nincs CSP-sértés;
  - egy feltöltött fájl letöltésekor a fejléc `default-src 'none'; sandbox`.
- **Preview-adatbázis:** Kovács Eszter régi, rögzített dátumú étrendje megmaradt (adatot nem törlök). A próbaüzem
  előtt új Preview-adatbázist érdemes használni.

## Korlátok

- **Valódi eszközök és terhelés:** valódi telefonon, nyomtatón, képernyőolvasóval és terhelés alatt nem mértem.
- **Bejárás:** a bejárás és az E2E Chromiumban futott, mobilnézetben emulálva.
- **Adatok:** minden eredmény demó- és tesztadatra vonatkozik. Valós árak, receptek és allergénadatok nélkül az
  üzleti helyesség nem ellenőrizhető.
- **Az éles indulás:** feltételei és akadályai: [technikai-ellenorzolista.md](technikai-ellenorzolista.md).
