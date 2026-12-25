# AGORA FIT – végső, indulás előtti állapot

Dátum: 2026-12-22. Ág: `claude/loving-hamilton-16yzzq`. A `main`, a Production környezet, az étterem meglévő
weboldala és DNS-e változatlan. Éles adatbázison nem dolgoztam.

**Röviden:** a rendszer a négy szerepkörrel (vendég, edző, admin, konyha) végigjárható. Minden fő folyamatot
automata tesztek ellenőriznek:
- rendelés;
- MI- és edzői étrend;
- allergénvédelem;
- konyhai gyártás;
- csere;
- visszatérítés-előkészítés;
- értesítések.

Mindezt **csak tesztadatokkal, helyi PostgreSQL 16-on, böngészőben emulált eszközökön** ellenőriztem. **Valódi
indulásra még nem kész.** Hiányzik:
- fizetési szolgáltató, számlázás és NAV-kapcsolat;
- e-mail-szolgáltató;
- valós árak, ÁFA-kulcs, receptek és allergénadatok;
- jogi szövegek (ÁSZF, adatkezelési tájékoztató);
- éles infrastruktúra (adatbázis, mentés, hibafigyelés).

Ezek az AGORA döntésére vagy adatára várnak (lásd a 6–8. pontot).

Ez a dokumentum **nem állítja**, hogy a rendszer jogilag GDPR-kompatibilis. A technikai védelmeket a 4. pont
sorolja fel. A jogi megfelelést adatvédelmi szakembernek kell megítélnie.

Kapcsolódó dokumentumok:
- [próbaüzemi forgatókönyv](probauzem-forgatokonyv.md)
- [telepítés és migráció](telepites-es-migracio.md)
- [üzemeltetés](uzemeltetes.md)
- [jogosultságok](jogosultsagok.md)
- [értesítések](ertesitesek.md)
- [allergén-adatút](allergen-adatut.md)
- [rendelés, árazás, kedvezmény](rendeles-arazas-kedvezmeny-terv.md)
- [audit](indulas-elotti-audit.md)

---

## 1. Funkciótérkép

Jelölések:
- **1** – működik és teszttel ellenőrzött (tesztadatokkal);
- **2** – működik, de további ellenőrzés kell (valódi eszköz, valódi adat vagy kézi próba);
- **3** – javítandó;
- **4** – nincs megvalósítva.

A „Teszt” oszlop: DB = adatbázisos Vitest (PGlite és PostgreSQL 16); U = unit; E2E = böngészős Playwright-csomag.

### Vendég

| Funkció | Állapot | Teszt | Megjegyzés |
| --- | --- | --- | --- |
| Regisztráció három útvonallal (edzői, önálló MI, csak rendelés), hozzájárulások | 1 | DB, E2E | |
| Belépés, kilépés, munkamenet, belépési próbálkozások korlátozása | 1 | DB, E2E | |
| Kötelező jelszócsere ideiglenes jelszó után | 1 | DB, E2E | |
| Elfelejtett jelszó, visszaállítás | 2 | DB | Az e-mail nem megy ki, a link csak az admin értesítési naplójában látszik (Preview mód). |
| Profil, szállítási cím (alapértelmezés: 2800 Tatabánya) | 1 | DB, E2E | |
| Allergia, intolerancia, kerülendő alapanyag | 1 | DB, E2E | Súlyos allergia külön kezelve. |
| Kérdőív és MI-étrendtervező: generálás, csere, adag, újragenerálás, aktiválás | 1 | DB, U, E2E | Valós kínálattal újra kell próbálni (lásd 3.2). |
| Ma és Hét nézet, étel részletei, nyomokban-figyelmeztetés | 1 | DB, E2E | |
| Rendelés: naptár, 2 napos határidő, 4 hetes ablak, részleges nap, több egymást követő étrend, 2000 Ft-os minimum, csomagolás, kiszállítás vagy átvétel, kupon | 1 | DB, E2E | Az átvételi cím helyőrző (`src/data/ordering.ts`). |
| Rendeléseim, rendelés részletei | 1 | DB, E2E | |
| Vendég saját lemondása | 2 | DB, E2E | 2026-12-25 (`docs/vendeg-lemondas.md`): kész, admin-szabály szerint; alapból kikapcsolva. A határidő üzleti döntés. |
| Értesítések az alkalmazáson belül (postafiók, olvasottnak jelölés) | 1 | DB, E2E | |
| Edzői étrend feltöltése fájlból, admin-ellenőrzéssel | 2 | DB, E2E | 2026-12-25 (`docs/etrend-feltoltes.md`): feltöltés, típusellenőrzés a fájl bájtjai alapján, ellenőrzési sor; soha nem automatikus jóváhagyás. Kell: adatkezelési tájékoztató, megőrzési idő. Automatikus kinyerés (MI) nincs. |
| Online fizetés | 4 | – | Nincs szolgáltató. A fizetési állapotot az admin állítja kézzel. |
| PWA (telepíthető, offline oldal) | 2 | E2E | Valódi telefonon nem próbáltam. |
| Haptikus visszajelzés, csökkentett mozgás | 1 | U, E2E | Emulált iOS/Android. |

### Edző

| Funkció | Állapot | Teszt | Megjegyzés |
| --- | --- | --- | --- |
| Csak a saját vendégei, címadat és fizetési adat nélkül | 1 | DB, E2E | 2026-12-22: a fizetési állapot kikerült az edzői rendeléslistából. |
| Meghívókód | 1 | DB, E2E | |
| Étrendszerkesztő élő tápértékkel, közzététel | 1 | DB, E2E | |
| Vendég rendelései (étkezések, cím és fizetés nélkül) | 1 | DB | |
| Kupon | 1 | DB, E2E | |
| Értesítések (vendég-hozzárendelés, visszavont recept) | 1 | DB, E2E | |

### Admin

| Funkció | Állapot | Teszt | Megjegyzés |
| --- | --- | --- | --- |
| Alapanyagok: tápérték, allergén, nyomokban-kockázat | 1 | DB, E2E | |
| Receptek: tételek, állapot, visszavonás, változásnapló | 1 | DB, E2E | |
| Súlyos allergiára alkalmasság felmérése (két különböző admin) | 1 | DB, E2E | |
| Kínálatok (MI-kínálat, edzői kínálat), ár recept szerint | 1 | DB, E2E | |
| Árazás: mintaár vagy alapanyag-alapú, díjak, minimum rendelési érték, verziózva | 1 | DB, E2E | Az ÁFA-kulcs nincs megadva. |
| Kedvezményszabályok szerkesztése, kombinálhatóság, új kupon | 1 | DB, E2E | 2026-12-25 (`docs/kedvezmenyek-admin.md`). D8 (nincs halmozás) adatbázis-szinten is marad; minden változás naplózva. |
| Rendelések: állapot, lemondás, fizetési állapot kézzel | 1 | DB, E2E | A leadott rendelés árai 2026-12-22 óta adatbázis-szinten rögzítettek. |
| Tétel cseréje másik jóváhagyott ételre, árkülönbözet rögzítése | 1 | DB, E2E | A különbözet csak rögzítve van, nincs elszámolva. |
| Részleges visszatérítés előkészítése és lezárása | 1 | DB, E2E | Kézi folyamat, pénz nem mozdul. |
| Visszatartott tételek (allergia, visszavont recept) feloldása vagy lemondása | 1 | DB, E2E | |
| Vendégek, edzők, konyhai fiókok kezelése | 1 | DB, E2E | |
| Új adminfiók létrehozása | 2 | DB | Csak parancssorból (`npm run db:create-admin`). |
| Értesítési napló, kiküldés Preview módban | 1 | DB, E2E | Valódi e-mail nem megy ki. |
| Naplónézet (audit log), szűrhető | 1 | DB, E2E | |
| Megőrzési szabályok: 10 adatkör, időszak + művelet + alap, tervezet → jóváhagyás, naplózott próbafuttatás | 2 | DB, E2E | 2026-12-25 (`docs/adatmegorzes.md`, 0029). Automatikus törlés nincs, jóváhagyott szabállyal sem. Az időtartamokról jogi döntés kell. |
| Sikertelen MI-generálások áttekintése | 1 | DB, E2E | |

### Konyha

| Funkció | Állapot | Teszt | Megjegyzés |
| --- | --- | --- | --- |
| Napi gyártási lista (allergén, nyomokban, súlyos allergia) | 1 | DB, E2E | |
| Lemondott sorok „Ne készítsd el” jelöléssel, visszatartott sorok | 1 | DB, E2E | |
| Receptváltozás jelzése a rendelés óta | 1 | DB, E2E | |
| Címkék (allergén, „nincs felmérve”), csomagolási lista | 2 | DB, E2E | Valódi nyomtatón nem próbáltam. |
| Konyhai értesítések | 1 | DB, E2E | |

### Rendszer és külső szolgáltatások

| Funkció | Állapot | Megjegyzés |
| --- | --- | --- |
| E-mail-küldés | 4 | Az integrációs pont kész (`src/server/notifications/transport.ts`). Szolgáltató nélkül semmi nem megy ki. |
| Fizetés, számlázás, NAV online számla | 4 | Szolgáltatói döntés kell. |
| NTAK | 4 | Döntés kell, hogy érinti-e a szolgáltatást. |
| Készletkezelés | 4 | |
| Biztonsági fejlécek (clickjacking, MIME, Referrer, Permissions-Policy) | 1 | 2026-12-22. |
| Teljes, nonce-alapú script-CSP | 1 | 2026-12-25 (`docs/csp.md`). A stílusnál tudatos kivétel az `unsafe-inline`. |
| Mentés, hibafigyelés, riasztás | 4 | Éles infrastruktúra része. |

---

## 2. Ebben a körben (2026-12-22)

### 2.1 Talált és javított hibák

1. **Az admin egy leadott rendeléshez második kedvezményt is felvehetett.** Az adatbázis csak a vendégnél tiltotta a
   halmozást. Javítás: 0023-as migráció, a kedvezmények a leadás után nem módosíthatók.
2. **Az admin adatbázis-szinten átírhatta egy leadott rendelés végösszegét, részösszegét és kedvezményét.** Javítás:
   a 0023-as migráció a rendelés árait és összesítését rögzíti. A fizetési állapot és a belső megjegyzés továbbra is
   módosítható. Visszatérítést csak a külön folyamat ad.
3. **Az edző rendeléslistája tartalmazta a vendég fizetési állapotát és módját.** Javítás: az edzői nézet
   adatfüggvénye ezeket kiveszi. A teszt a javítás nélkül elbukik.
4. **Egy rendelésen belül ugyanarra a napra és étkezésre két élő tétel is lehetett** (visszatartás feloldásakor).
   Javítás: a 0022-es migráció részleges egyedi indexe és trigger-ellenőrzése.
5. **A csereoldal sikeres csere után nem mutatta az eredményt.** Javítás: a csereoldal sikeres csere után
   visszajelzést ad.
6. **Akadálymentesség:**
   - A kis betűs bronz szöveg kontrasztja 4,5:1 alatt volt. Javítás: új `--color-brass-ink` szín, 22 helyen.
   - Az elmúlt étkezés szövege halvány volt.
   - A Hét nézet gombjának hozzáférhető neve eltért a látható szövegtől (WCAG 2.5.3).
7. **Teljesítmény-visszaesés:** a vendég Hét és Ma nézete 2026-12-11 óta ~900 ms-ról ~1650 ms-ra lassult. Ok: az
   új biztonsági ellenőrzések külön adatbázis-körökben futottak. Javítva ~1270 ms-ra (lásd 2.3).

### 2.2 Új funkciók (0022)

- Szerepkör szerinti értesítések, mind a négy szerepkörnek postafiókkal. Lásd [ertesitesek.md](ertesitesek.md).
- Admin ételcsere jóváhagyott étellel, árkülönbözet rögzítésével, a vendég értesítésével.
- Részleges visszatérítés előkészítése és lezárása. Az összeg nem lépheti át a rendelés végösszegét, párhuzamos
  kérésnél sem.
- A konyhai listán a lemondott sorok „Ne készítsd el” jelölést kapnak, és látszik a recept rendelés óta történt
  változása.
- Naplómegőrzés előkészítése: időtartamok rögzítése indoklással, jelentés a lejárt tételekről. Törlés nincs.

### 2.3 Teljesítmény (mérve, nem becsülve)

Helyi PostgreSQL 16, 90 ms-os oda-vissza késleltetés (a Neonhoz hasonló), valódi böngésző, 3 ismétlés mediánja.
Nyers adatok: `docs/meresek/teljesitmeny-2026-12-22-*.json`.

| Lépés | Előtte | Utána |
| --- | --- | --- |
| Admin: rendelés részletei | 2143 ms (22 adatbázis-kör) | 1625 ms (20 kör) |
| Admin: rendelésállapot mentése | 2853 ms | 2334 ms |
| Edző: étrend mennyiségeinek mentése | 3350 ms | 2852 ms |
| Vendég: Hét nézet | 1645 ms | 1278 ms |
| Vendég: Ma nézet | 1644 ms | 1270 ms |
| Vendég: Ma, teljes betöltés | 1568 ms | 1223 ms |

A többi lépés változatlan (±1%). Gyorsítótárat **nem** vezettem be. Az allergia- és személyes adatokat minden
kérés frissen olvassa. A gyorsulást párhuzamos olvasás és összevont lekérdezések adják.

---

## 3. Nyitott hibák és ismert korlátok

### 3.1 Javítandó vagy ellenőrizendő (technikai)

- ~~Teljes script-CSP nincs.~~ **Javítva 2026-12-25:** nonce-alapú script-CSP minden oldalon (`docs/csp.md`), E2E-vel
  (befecskendezett script nem fut, a szerepkörök képernyőin nincs CSP-sértés).
- ~~Az edző adatbázis-szerepköre technikailag olvashatja a rendelés fizetési állapotát.~~ **Javítva 2026-12-25:**
  saját `agora_trainer` szerepkör (0024), közvetlen SQL-teszttel (`trainer-db-role.test.ts`).
- **Valódi eszközön nem próbáltam** (iPhone, Android, nyomtató). A próbaüzem része.
- **Terhelési teszt nincs.** A párhuzamos beküldést teszt ellenőrzi (3 egyidejű rendelés, visszatérítés, csere).
  Valós forgalommal nem mértem.

### 3.2 Üzleti vagy adatfüggő megállapítások (nem kódhiba, döntés kell)

- **A demó MI-kínálatban nincs vegetáriánus ebéd**, ezért vegetáriánus vendégnek a tervező megindokoltan nem ad
  étrendet. Valós kínálattal újra kell ellenőrizni.
- **Szinten tartás célnál** a demó ételek fehérjében túl gazdagok, a cél gyakran +11–44%-kal túllépi a fehérjét.
  Ilyenkor a tervező nem ad étrendet.
- **A képlet felső értéke:** 230 cm, 211 kg, nagyon aktív, izomépítés esetén 6880 kcal. A képletet nem módosítottam.
  **2026-12-25 (0025):** ilyen cél már nem fogadódik el automatikusan. Amíg dietetikus nem rögzít elfogadható
  tartományt, minden MI-cél admin-ellenőrzésre vár (`docs/ai-etrendtervezes.md`). A tartományról az AGORA-nak vagy
  dietetikusnak kell döntenie.
- **Az ételcsere árkülönbözete csak rögzítve van.** Elszámolás (pótdíj vagy jóváírás) üzleti döntés.

---

## 4. Biztonság és adatvédelem – technikai állapot

Ez technikai felsorolás, nem jogi megfelelőségi nyilatkozat.

### Megvan, teszttel ellenőrizve

- **Szerepkörök adatbázis-szinten:** sorszintű jogosultság minden táblán, kényszerítve. Három szerepkör:
  - vendég/edző;
  - admin;
  - konyha (csak függvényeken át).
- **A konyha nem lát** címet, elérhetőséget vagy fizetési adatot.
- **Az edző csak a saját vendégeit látja,** cím és fizetési adat nélkül.
- **Leadott rendelés:**
  - az árai nem módosíthatók;
  - kedvezmény nem halmozható;
  - párhuzamos beküldésből csak egy rendelés jön létre.
- **Munkamenet-süti:**
  - HTTP-only;
  - SameSite=Lax;
  - élesben Secure.
- **Belépés:** a próbálkozások korlátozottak. A jelszó argon2-vel hashelt.
- **Biztonsági fejlécek:**
  - `X-Frame-Options: DENY`;
  - CSP `frame-ancestors 'none'`;
  - `X-Content-Type-Options: nosniff`;
  - `Referrer-Policy`;
  - `Permissions-Policy`.
- **Admin napló:** minden admin-műveletről, csak olvasható nézettel.

### Hiány vagy döntés

- ~~teljes script-CSP~~ (kész, 2026-12-25);
- automatikus adattörlés a megőrzési idő után (szándékosan nincs; a szabályok rögzíthetők, próbafuttatás van,
  `docs/adatmegorzes.md`);
- adatkérés és adattörlés a vendég saját kérésére (felület nincs, kézzel kell);
- adatfeldolgozói szerződések (hosting, adatbázis, majd e-mail- és fizetési szolgáltató);
- adatkezelési tájékoztató.

---

## 5. Külső szolgáltatások – mi kell a befejezéshez

| Szolgáltatás | Állapot | Mi kell |
| --- | --- | --- |
| E-mail | Integrációs pont kész, Preview mód | Szolgáltató választása, szerződés, küldő domain (SPF/DKIM). Egy `Transport` megírása a `transport.ts` mintájára, `NOTIFY_TRANSPORT` beállítása. |
| Fizetés | Nincs | Szolgáltató választása (pl. Barion, SimplePay, Stripe). A fizetési állapotot csak aláírt webhook állíthatja. Visszatérítéshez a meglévő `refunds` tábla a kapcsolódási pont. |
| Számlázás, NAV | Nincs | Számlázó választása (pl. Számlázz.hu, Billingo), ÁFA-kulcsok. |
| Éles adatbázis | Nincs | EU-régiós PostgreSQL (pl. Neon Frankfurt), mentési rend, külön Production adatbázis. |
| Hibafigyelés | Nincs | Szolgáltató és értesítési rend. |

---

## 6. Az AGORA által megadandó adatok

- **Árak és díjak:**
  - valós étkezésárak vagy alapanyag-beszerzési árak;
  - **ÁFA-kulcs** (most üres);
  - csomagolási és szállítási díj.
- **Receptek** pontos tételekkel és tömegekkel.
- **Alapanyagonként:**
  - tápérték;
  - allergének;
  - beszállítói „nyomokban tartalmazhat” adatok.
- **Súlyos allergiára alkalmasság** recept szerint. Két felelős munkatárs hagyja jóvá.
- **MI-kínálat:** mely ételekből tervezhet a rendszer. Vegetáriánus ebéd és alacsonyabb fehérjetartalmú ételek
  hiányoznak.
- **Átvétel:** az átvételi pont valódi címe és nyitvatartása (most helyőrző).
- **Kiszállítás:**
  - szállítási zóna;
  - idősávok;
  - kapacitás (most rögzített).
- **Adminfiókok:** kik kapnak admin és konyhai fiókot.

## 7. Jogi és könyvelési feladatok

- ÁSZF és adatkezelési tájékoztató (a mostani oldalak helyőrzők).
- Egészségügyi adat (allergia, testadatok) kezelésének jogalapja, hozzájárulási szövegek jogi átnézése.
- Megőrzési idők (rendelés, számla, napló, egészségügyi adat).
- Lemondási és visszatérítési szabályzat (határidő, részleges lemondás, csere árkülönbözete).
- Számlázási és ÁFA-rend, NAV online számla.
- Adatfeldolgozói szerződések.

## 8. Döntést igényel (nem találtam ki szabályt)

1. Az automatikusan elfogadható napi energiatartomány az MI-tervezőben. Amíg nincs, minden cél admin-ellenőrzésre
   vár (0025); a 6880 kcal-os eset nem fogadódik el automatikusan.
2. A csere árkülönbözetének elszámolása.
3. A vendég saját lemondásának határideje és módja. A funkció kész, alapból kikapcsolva; a határidőt az admin állítja be
   (`docs/vendeg-lemondas.md`).
4. ~~A kedvezményszabályok szerkesztése felületről vagy továbbra is csak adatbázisból.~~ A felület kész (2026-12-25). Döntés kell
   arról, legyenek-e induláskor általános kuponok vagy napi kedvezmények, és a halmozás (D8) későbbi engedélyezéséről.
5. Megőrzési idők és művelet (törlés vagy anonimizálás) adatkörönként. A felület kész, a rendszer nem töröl
   (`docs/adatmegorzes.md`).
6. Fizetési, számlázó és e-mail-szolgáltató.
7. Étrendfájl-feltöltés: adatkezelési szöveg, az AGORA-edző hozzáférése, víruskeresés (`docs/etrend-feltoltes.md`).

## 9. Próbaüzem

Lépésenként: [probauzem-forgatokonyv.md](probauzem-forgatokonyv.md). Röviden:
1. Külön Preview-adatbázis valós (de nem éles) adatokkal.
2. Belső próbarendelések mind a négy szerepkörrel, valódi telefonon és nyomtatóval.
3. Hibanapló, javítás.
4. Döntés az indulásról.

## 10. Indulási feltételek

Az indulás **nem javasolt**, amíg az alábbiak nem teljesülnek:

1. Valós árak, ÁFA-kulcs, receptek és allergénadatok betöltve és két ember által ellenőrizve.
2. Fizetési folyamat eldöntve (szolgáltató vagy kizárólag átvételkori fizetés), számlázás megoldva.
3. Jogi szövegek véglegesek.
4. Éles adatbázis EU-régióban, mentéssel és visszaállítási próbával.
5. E-mail-szolgáltató bekötve, vagy írásos döntés, hogy az első időszakban nincs e-mail.
6. Sikeres próbaüzem valódi eszközökön, a forgatókönyv minden lépésével.
7. A teljes tesztcsomag zöld a kiadandó commiton.

## 11. Ellenőrzések

A 2026-12-25-i kör eredményei külön dokumentumban vannak:
- [regresszio-2026-12-25.md](regresszio-2026-12-25.md);
- végleges ellenőrzőlista (mi alkalmas próbaüzemre, és mi akadályozza az éles indulást):
  [technikai-ellenorzolista.md](technikai-ellenorzolista.md).

Az alábbi táblázat az előző kör (2026-12-22) eredménye.

### 2026-12-22, a `c6ffc1a` utáni kódon

| Ellenőrzés | Eredmény |
| --- | --- |
| TypeScript (`tsc --noEmit`) | hibátlan |
| ESLint | 0 hiba, 0 figyelmeztetés |
| Vitest (PGlite, minden tesztfájl) | 40 fájl, 383/383 |
| PostgreSQL 16 (minden adatbázisos tesztfájl, mindegyik friss adatbázison) | 26 fájl, 270/270 |
| E2E (Playwright, 16 csomag, mindegyik frissen feltöltött demó-adatbázison) | 204/204 |
| Teljes oldalbejárás (4 szerepkör + vendégként be nem lépve, mobil és asztali, axe WCAG 2.2 AA) | 210 oldal; 0 axe-hiba, 0 vízszintes túlcsordulás, 0 konzolhiba, 0 hibás belső link |
| Production build (`next build`) | sikeres |
| Migráció üres adatbázisra | 24 migráció, sikeres |
| Migráció meglévő adatbázisra (0021 → 0023, demóadattal) | sikeres, a rendelések, tételek és kedvezmények összegei változatlanok |
| Vercel Preview | a `b0077df` sikeresen települt (a biztonsági fejlécekkel). A Preview URL Vercel-belépés mögött van, böngészőből innen nem nyitható. |

**A bejárásról:** az előző körben jelzett két kontraszthiba a vezérlőpulton mérési hiba volt. Az axe a beúszó
animáció közben mérte az elhalványuló szöveget. Most a bejárás megvárja az animációk végét, és csökkentett mozgással
is lefut. Mindkét módon 0 hiba.

**Korlát:**
- minden ellenőrzés helyi, demó- és tesztadatos adatbázison futott;
- valódi telefonon, valódi nyomtatón és éles infrastruktúrán nem próbáltam.
