# Teljes regressziós ellenőrzés – 2026-12-26

## A vizsgált állapot
- **Kód:** a `claude/loving-hamilton-16yzzq` ág `3250bec` commitja. Ez tartalmazza az összes mai módosítást, köztük a
  service worker javítását.
  - Utána csak dokumentáció és egy tesztelvárás változott (4. pont).
  - Az utóbbit a teljes Vitest-csomag 15 napon újra lefedte.
- **Migrációk:** 35 (0000–0034).
- **Környezet:**
  - helyi PGlite és PostgreSQL 16 (Neon-szerű tulajdonos és szerepkörök);
  - production build (`next build` + `next start`);
  - Chromium (Playwright).
- **Adatok:** demó- és tesztadatok. Éles adatbázist, valódi fizetést és valódi e-mailt nem érintettem.
- **Friss futás:** **a korábbi eredmények nem számítanak bele.** Minden lépés ebben a körben, a fenti commiton futott,
  mindegyik friss adatbázison.
  - Az első indítást (`a703878`) leállítottam, mert közben megtaláltam a service worker hibáját.
  - A javítás után az egész kört elölről futtattam.

## Összesítés

| Ellenőrzés | Eredmény |
| --- | --- |
| TypeScript (`tsc --noEmit`) | hibátlan |
| ESLint (teljes projekt) | hibátlan |
| Vitest, PGlite, minden tesztfájl | **56 fájl, 562/562** |
| Vitest dátumrögzítéssel (`TEST_TODAY`), 20 nap | 1 dátumfüggő tesztelvárás bukott (2027-01-04). Javítás után 14 egymást követő nap és a mai nap mind 562/562. Lásd lent. |
| PostgreSQL 16, minden adatbázisos tesztfájl, mindegyik friss adatbázison | **39 fájl, 424/424** |
| Production build | sikeres |
| Migráció meglévő adatbázisra (`8871d53` demóállapotáról, 0032 → 0034 egyben) | lásd lent |
| E2E (23 csomag, mindegyik frissen feltöltött demó-adatbázison, production buildön) | **251 OK, 0 FAIL**, nincs oldalhiba |
| Teljes bejárás: 7 fiók (vendégként be nem lépve, admin, 3 vendég, edző, konyha), mobil és asztali nézet, axe WCAG 2.x A/AA + 2.2 AA | **218 oldal**, minden oldal 200. 0 axe-hiba, 0 vízszintes kilógás, 0 konzol- vagy oldalhiba, 0 hibás belső link. |
| Ugyanez csökkentett mozgással (`prefers-reduced-motion: reduce`) | **218 oldal**: ugyanígy 0 / 0 / 0 / 0 |
| Jogosultsági tesztek | a fenti futások része: `guards`, `security-sweep`, `trainer-db-role`, `db-security-structure`, `payments`, `notification-matrix`, `kitchen-workday`, `e2e-csp`, `e2e-sw` |
| Automatizálható mobilellenőrzések | bejárás érintős mobilnézetben (390×844); `e2e-haptic` (Pixel 7, iPhone 15, asztali, csökkentett mozgás) 14/14; `e2e-sw` 5/5 |

## Az E2E-csomagok

| Csomag | OK | | Csomag | OK |
| --- | --- | --- | --- | --- |
| e2e-full-flow | 16 | | e2e-haptic | 14 |
| e2e-order | 20 | | e2e-allergen | 10 |
| e2e-notify | 10 | | e2e-d | 14 |
| e2e-allergy | 7 | | e2e-e | 14 |
| e2e-admin-orders | 14 | | e2e-csp | 6 |
| e2e-kitchen | 9 | | e2e-cancel | 7 |
| e2e-trainer5 | 5 | | e2e-discounts | 7 |
| e2e-demo | 35 | | e2e-upload | 10 |
| e2e-ai | 17 | | e2e-retention | 6 |
| e2e-reg | 6 | | **e2e-labels** (új) | 5 |
| e2e-cim | 9 | | **e2e-sw** (új) | 5 |
| e2e-fogyas | 5 | | | |

## Ebben a körben készült új tesztek

| Tesztfájl vagy E2E | Témakör | PG16 |
| --- | --- | --- |
| `cancel-rule.test.ts`, `e2e-cancel` | 1. Lemondás: előző nap 12:00, admin napi lemondás, napló | 13/13 |
| `trial-simulation.test.ts` | 2. 10 vendég a regisztrációtól a csomagolásig | 30/30 |
| `recipe-pricing.test.ts` | 3–4. Receptverziók, kalkuláció, árazás | 15/15 |
| `kitchen-workday.test.ts` | 5. Konyhai munkanap, visszatartott tétel nem készül el | 7/7 |
| `notification-matrix.test.ts` | 6. 18 esemény × szerepkör, adattartalom | 11/11 |
| `payments.test.ts` | 7. Fizetési és számlázási csatlakozási pontok, szolgáltató nélkül | 11/11 |
| `db-security-structure.test.ts` | 8. Az adatbázis jogleltára egészében | 6/6 |
| `ops.test.ts` (csak PGlite) | 10. Állapotjelzés, beállítás-ellenőrzés, maszkolt hibanapló | 13/13 |
| `e2e-labels` | 9. Címkenyomtató-mód | 5/5 |
| `e2e-sw` | 8. Böngésző-gyorsítótár: nincs személyes oldal, offline oldal | 5/5 |

Ezek a teljes PGlite-futásnak is részei (56 fájl, 562/562).

## Hibák, amelyeket ez a kör talált (javítva)
1. **Service worker:** a személyes oldalak a böngésző gyorsítótárába kerültek.
   - Reprodukálva, javítva, tesztelve.
   - Részletek: `docs/jogosultsagok.md`, „Böngésző-gyorsítótár”.
2. **PUBLIC végrehajtási jog SECURITY DEFINER függvényeken** (`app_referral_code_ok` és a trigger-függvények).
   - Alacsony kockázat; a jogot elvettük (0034).
   - Az új szerkezeti teszt őrzi.
3. **A tesztóra hibája** (H5, `docs/konyhai-munkanap.md`): a dátumrögzítő tesztóra megállította az időt, ezért a
   PGlite `now()` minden hívásra ugyanazt adta vissza.
   - Tesztkörnyezeti hiba volt, nem termékhiba.
   - A teszteket nem kapcsoltam ki; az órát javítottam, és a hibát dokumentáltam.

4. **Dátumfüggő tesztelvárás:** `trial-simulation.test.ts`, V07. Csak a dátumrögzített futás hozta elő, a
   `TEST_TODAY=2027-01-04` napon.
   - **A hiba:** `expected 263 to be close to 262.5`.
   - **Az ok:**
     - Hogy melyik recept kerül az első napi ebédre, a dátumtól függ.
     - Ezen a napon egy 175 g-os tétel 1,5-szörös adagja 262,5 g.
     - A kód a jóváhagyott szabály szerint egész grammra kerekít (`plan.ts`, `fit`: „whole grams where the range
       allows, the exact bound otherwise”), így 263 g lesz belőle.
     - A teszt `toBeCloseTo(…, 0)` elvárása 0,5-nél kisebb eltérést enged, ezért pont a ,5-ös esetet nem fogadta el.
   - **Termékhiba nincs:** a kerekítési szabály nem változott.
   - **A javítás:**
     - A teszt most a pontos szabályt ellenőrzi: egész gramm, ha a recepttartományba belefér, különben a határ két
       tizedesre.
     - Ez a korábbinál **szigorúbb**: egyezést vár, nem közelítést.
     - A tesztet nem kapcsoltam ki és nem töröltem.
   - **Ellenőrzés:**
     - a 2027-01-04-es napon és 6 további dátumon zöld, PGlite-on és PostgreSQL 16-on is;
     - mutációs próba: ha a kód minden tételhez +1 g-ot ad, a teszt bukik (`expected 226 to be 225`).
   - **Ugyanez az ok, még nem bukik:** `ai-plan.test.ts`, „6. adagváltás”.
     - Elvárása `toBeCloseTo(alap × 1,5, 1)`, vagyis 0,05 g-nál kisebb eltérés.
     - A második nap első étele (reggeli) ma sehol nem ad ,5-ös grammot: az ilyen tételeknek nincs tartománya, ezért
       pontos értéket kapnak.
     - Ha a demó receptjei változnak, ez a teszt ugyanígy bukhat.
     - Nem módosítottam, mert ma nem hibázik. Ha egyszer bukik, a teendő ugyanez: a pontos szabályt ellenőrizze.

A régi tesztek elvárásait nem gyengítettem, és tesztet nem töröltem.

## Dátumfüggés (`TEST_TODAY`)
A teljes PGlite-csomag rögzített „mai” nappal:

Első sor, a javítás előtt (`3250bec`):

| Nap | Miért | Eredmény |
| --- | --- | --- |
| 2026-12-27 (vasárnap) | holnap; hétvége | 562/562 |
| 2026-12-31 | évvége, a 4 hetes ablak átnyúlik az évfordulón | 562/562 |
| 2027-01-01 | ünnepnap, év eleje | 562/562 |
| **2027-01-04 (hétfő)** | hétkezdés | **561/562**: V07 kerekítési elvárás (lásd a 4. pontot) |
| 2027-03-28 | téli–nyári óraátállítás napja | 562/562 |
| 2027-10-31 | nyári–téli óraátállítás napja | 562/562 |

Második sor, a javítás után. Két teljes hét minden napja, hogy minden hétnap és minden étrendforgás sorra kerüljön:

| Napok | Eredmény |
| --- | --- |
| 2027-01-02 … 2027-01-15 (14 egymást követő nap, szombattól két héttel későbbi péntekig) | mind a 14 napon 56 fájl, **562/562** |
| a valós mai nap (`TEST_TODAY` nélkül) | 562/562 |
| PostgreSQL 16, `trial-simulation` 2027-01-04-re és a mai napra | 30/30, 30/30 |

A javítás után TypeScript és ESLint hibátlan. A tesztsorrendtől függő hibát egyik futás sem jelzett: minden fájl a
saját, friss adatbázisán fut.

## Migráció meglévő adatbázisra
A régi kóddal (`8871d53`, 0000–0032) PostgreSQL 16-on demóadatbázist töltöttem fel, majd a mai kód migrált rá
(0033–0034, egyben). Két független futás, ugyanazzal az eredménnyel:

| Ellenőrzés | Előtte | Utána | Második futás után |
| --- | --- | --- | --- |
| Rendelések, végösszeg | 4 db, 93 395 Ft | 4 db, 93 395 Ft | ugyanaz |
| Rendelési és fizetési állapotok | teljesítve/fizetve, visszaigazolva és 2× leadva/fizetésre vár | változatlan | változatlan |
| Rendelési tételek, tételösszeg | 37 db, 92 630 Ft | ugyanaz | ugyanaz |
| Kedvezménysorok, kedvezményszabályok | 1; 3 szabály 10%-kal, aktív | ugyanaz | ugyanaz |
| Naplóbejegyzések | 74 | 74 | 74 |
| Migrációk | – | 35 | 35 („A séma naprakész.”) |

- A második futtatás semmit nem változtatott.
- A leadott rendelések ára nem változott.
- A 0034 után a PUBLIC nem futtathatja az `app_referral_code_ok`-ot (`false`).
- Az `agora_staff` nem írhat közvetlenül a `payment_events` táblába (`false`): csak a definer függvényen keresztül.

A mentés és a visszaállítás próbája külön dokumentumban: `docs/uzemeltetes-elokeszites.md`.
- 932 sor;
- azonos ujjlenyomat ugyanabba és új fürtbe;
- bejárás a visszaállított adatbázison: 218 oldal, mind 200.

## Amit ez a regresszió nem fed le
- valódi eszközök, nyomtató, képernyőolvasó (`docs/eszkozteszt-lista.md`);
- valódi e-mail- és fizetési szolgáltató (nincs bekötve);
- terhelési teszt;
- a Vercel Preview oldalai (belépés mögött vannak).
