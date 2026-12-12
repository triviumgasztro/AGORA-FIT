# Rendelésleadás, alapértelmezett cím, fogyási cél – javítások és ellenőrzés

Branch: `claude/loving-hamilton-16yzzq`. A main ág, a Production, az AGORA weboldala és a DNS változatlan.

## 1. Kritikus: a rendelés nem volt véglegesíthető (javítva)

### Mi volt a hiba
1. A vendég a 2. lépésben (Átvétel és kedvezmény) a **Tovább** gombot nyomta, a cím még hiányos volt.
2. A program elmentette a hibákat („4 számjegy.”, „Add meg a pontos címet.”), és megnyitotta az Átvétel lapot.
3. A vendég beírta a helyes adatokat: 2800, Tatabánya, Szent Borbála tér 1.
4. **A hibaszövegek nem frissültek.** Csak a Tovább számolta újra őket, a gépelés nem.
5. A **Kész** gomb semmit nem ellenőrzött, csak bezárta a lapot. A piros hiba az összegzőn is megmaradt.

A vendég ezért úgy látta, hogy a helyes cím hibás, és nem jutott tovább.

A szabály maga (`src/lib/delivery-rules.ts`: négy számjegy, nem üres település és utca) helyes volt. A „Szent Borbála tér 1.” és a 2800 mindig is érvényes volt.

Reprodukálva a javítás előtti buildben, az új E2E-teszt 3. és 4. lépésében:
- a valós adatok beírása után is megmaradt: „4 számjegy. | Add meg a pontos címet.”;
- az összegzőn is ott maradt a téves hiba;
- a Kész hibás irányítószámmal (28) is bezárt.

### Javítás (`src/components/order/live/LiveOrderFlow.tsx`)
- **A kiírt címhibák követik a gépelést.** Ha már látszik címhiba, minden változásnál újraszámolódnak. A helyes mező hibája azonnal eltűnik, a még hibásé megmarad.
- **A Kész ellenőriz.**
  - Valódi hiba vagy hiányzó adat esetén nyitva marad, és megjelöli a mezőt.
  - Helyes címnél bezárul, és a vendég a rendelés 2. lépésénél folytatja.
- Címváltozáskor a korábbi szerveroldali hibalista is törlődik.
- A **Tovább** és a szerver változatlanul ugyanazzal a szabállyal újraellenőriz. A rendelés csak helyes címmel adható le.
- A profil **Szállítás** oldalán (`DeliverySettings.tsx`) ugyanígy: a már kiírt hibák gépelés közben frissülnek.

## 2. Alapértelmezett település és irányítószám; profilcím és rendelési cím

- Új cím alapértéke: **Tatabánya, 2800**. Mindkét mező szerkeszthető. Egy helyen van megadva: `DEFAULT_TOWN` a `src/lib/delivery-rules.ts`-ben.
- Ahol érvényes:
  - mentett cím nélküli vendég rendelése (`getOrderContext`);
  - a profil **Szállítás** oldala;
  - az adatbázis oszlop-alapértéke (0013-as migráció).
- **A profilcím és a rendelés címe külön van tárolva, és ez így is marad.**
  - A profilcím a `delivery_profiles` táblában van, csak a Szállítás oldal menti.
  - A rendelés címe a rendelés saját `address_snapshot` mezőjébe kerül.
  - A rendelésben módosított cím nem írja felül és nem is hozza létre a profilcímet. Ezt DB-teszt és E2E-teszt is ellenőrzi.
  - A Rendelés oldalon ez olvasható: „A mentett beállításaidat töltöttük be; itt csak erre a rendelésre módosítod.”

## 3. Regisztráció és személyre szabott étrend – ellenőrzés

A három út változatlanul működik (E2E `e2e-reg`, `e2e-ai`, DB-tesztek):

**A) Edzői út**
- Az edző neve kötelező.
- Összekapcsolás csak edzői kóddal, vagy ha az edző erre az e-mail-címre küldött meghívót.
- Név alapján nincs automatikus hozzáférés.
- Az admin a Vendégek oldalon látja a megadott nevet, és hozzárendeli az edzőt.

**B) Saját étrend**
- Cél: Fogyás, Testsúly megtartása vagy Izomtömeg-növelés.
- A kérdőív kötelező és nem kerülhető meg.
- A kérdések: életkor, nem, magasság, jelenlegi testsúly, célsúly, aktivitás, munka jellege, heti edzésszám és a sport típusa, napi étkezések száma, kedvelt és nem kedvelt ételek, allergiák és intoleranciák.
- A kérdőív később a profilból szerkeszthető.

**C) Csak rendelés**
- Nincs kérdőív, a vendég egyenesen a rendelésre jut.

## 4. Fogyási cél és biztonsági szabályok

### A jelenlegi szabály pontos működése
A jóváhagyott terv (4. szakasz, 3.5) a következőket írja elő: BMI < 18,5 vagy ≥ 40, és „irreális cél (pl. túl gyors fogyás)”.

A megvalósítás (`assessRisk`, `src/lib/ai-planner/targets.ts`) akkor nem készít automatikus étrendet, ha az alábbiak közül bármelyik teljesül:

| Feltétel | Mit néz |
| --- | --- |
| Egészségügyi szűrőkérdés „igen” | várandósság, krónikus betegség, evészavar, orvosi diéta, friss műtét |
| Életkor | 18 év alatt |
| Jelenlegi BMI | 18,5 alatt vagy legalább 40 |
| Cél-BMI | 18,5 alatt |
| A fogyás aránya | a célsúly a jelenlegi 80%-a alatt van (a testsúly ötödénél nagyobb fogyás) |
| **új:** heti ütem | a célértékekből számolt heti fogyás több a testsúly 1%-ánál |

A heti ütemet a képlet eddig is korlátozta:
- a napi energiahiány legfeljebb 500 kcal (lassú tempónál 15%, közepesnél 20%);
- a napi energia nem mehet a nemenkénti alsó határ és az alapanyagcsere alá.

Ebből a várható fogyás legfeljebb kb. heti 0,45 kg. A nagyobb cél ezért nem gyorsabb, csak tovább tart.

### Miért kérne orvosi felügyeletet 85 → 75 kg?
**Önmagában nem kér.** A 85 → 75 kg 11,8%-os fogyás. A 20%-os határ ennél jóval magasabb, a kilogrammok száma pedig nem szerepel a szabályban.

Ellenőrizve:
- **unit teszt, 792 profilkombinációval:**
  - 150–200 cm, 18–65 év, mindhárom „nem” válasz;
  - mindkét tempó, három aktivitási szint;
  - egyik sem kap jelzést;
- **E2E a valódi kérdőíven:**
  - 178 cm-es, 35 éves férfi: célértékek elkészülnek, várható ütem heti kb. 0,45 kg, kb. 23 hét;
  - 165 cm-es, 40 éves nő: célértékek elkészülnek.

Ugyanez a cél csak a profil más része miatt kap jelzést:
- **145 cm**-en a jelenlegi BMI 40,4. Ez a jóváhagyott ≥ 40-es BMI-szabály.
- **205 cm**-en a cél-BMI 17,8.
- 18 év alatt.
- Egészségügyi „igen” válasznál.

Eddig az okok nem mutattak számot. Ilyenkor úgy tűnhetett, mintha a kilogrammok döntöttek volna. A legvalószínűbb ok, ami a Preview-ban látszott:
- egy ilyen profiltényező, például alacsony testmagasság (BMI ≥ 40);
- vagy 93,75 kg feletti jelenlegi testsúly, mert ennél 75 kg már a testsúly ötödénél nagyobb fogyás.

### Mit változtattam (biztonsággal indokolható, nem lazít)
- **Minden ok megmutatja a kiváltó számokat.** Például:
  - „A testtömegindexed (BMI 40,4) 40 vagy több…”;
  - „A kitűzött fogyás a jelenlegi testsúlyod 25%-a (100 → 75 kg)…”;
  - „A célsúlyod (52 kg, BMI 18) a normál tartomány alatt van.”
- **Új, kifejezett ütem-szabály.** Ez a jóváhagyott „túl gyors fogyás” pont. Ha a célértékekből számolt heti fogyás több a testsúly 1%-ánál, nincs automatikus étrend. A mostani képlettel ez nem fordul elő, ezt unit teszt ellenőrzi. Ha a képlet valaha változik, ez a szabály véd.
- **Várható ütem és időtartam a Céljaim részben**, tájékoztató értékként (1 kg ≈ 7700 kcal): napi energiahiány, heti várható fogyás, és hány hét alatt érhető el a célsúly.
- **Nem változott:**
  - a BMI-határok (18,5 / 40), a cél-BMI-határ, a 20%-os arány, a szűrőkérdések;
  - a kalória- és makróképletek (`FORMULA_VERSION` változatlan), a toleranciák.

A ténylegesen kockázatos célok továbbra is blokkolva vannak. Az E2E ezt ellenőrzi:
- 100 → 75 kg (25%);
- 145 cm-en 85 → 75 kg (BMI 40,4);
- 60 → 52 kg (cél-BMI 18).

**Döntést igényel, ha szükséges:** a 20%-os arányt szűkebb körre lehetne cserélni, például csak 30-as BMI alatti kiindulásnál, vagy egy hosszabb időtartamhoz kötni. Ez lazítás lenne, ezért jóváhagyás nélkül nem változtattam rajta.

## 5. MI-étrendtervezés – ellenőrzés
A meglévő, szabályalapú tervező működik, nem készült párhuzamos rendszer. Ellenőrizve:
- csak admin által jóváhagyott, aktív MI-ételekből tervez;
- a tápértéket az adatbázisból számolja;
- 1–4 hetes étrendet készít; az étkezések cserélhetők, az adagok módosíthatók;
- hiányos kínálatnál nem készít pontatlan tervet;
- az allergén- és biztonsági szabályok érvényesek;
- az étrend mentése nem hoz létre rendelést.

Lefedő tesztek: DB-teszt `ai-plan.test.ts`, E2E `e2e-ai`.

## 6. Adatbázis-migráció
`drizzle/0013_cim_alapertelmezes.sql`. Csak a `delivery_profiles.postal_code` és `city` oszlop-alapértékét állítja: '2800' és 'Tatabánya'.
- Nem töröl és nem módosít tárolt adatot.
- A korábbi rendelések címe és mentett ára nem változik.
- A Preview-build a szokott módon lefuttatja.

## 7. Változott fájlok
- `src/components/order/live/LiveOrderFlow.tsx`: élő címhibák, ellenőrző Kész.
- `src/components/order/DeliverySettings.tsx`: alapérték; a hibák gépelés közben frissülnek.
- `src/lib/delivery-rules.ts`: `DEFAULT_TOWN`.
- `src/server/dal/orders.ts`: alapértelmezett rendelési cím.
- `src/server/db/schema.ts`, `drizzle/0013_*`, `drizzle/meta/*`: oszlop-alapérték.
- `src/lib/ai-planner/targets.ts`: számokkal indokolt kockázati okok, `lossOutlook`, ütem-szabály.
- `src/app/(fiok)/etrend-tervezo/page.tsx`: várható ütem a Céljaim részben.
- Tesztek:
  - `src/server/dal/__tests__/orders.test.ts`: a pontos tatabányai cím, alapérték, profilcím külön;
  - `src/lib/__tests__/ai-planner.test.ts`: 85 → 75 kg sok profillal, blokkolt kockázatos célok, ütem.
- Dokumentáció: `docs/ai-etrendtervezes.md`, ez a fájl.

## 8. Tesztek

(lásd a 9. pontot a sorrend- és dátumfüggő tesztekről)

Minden futás helyi, frissen feltöltött PostgreSQL 16-adatbázison volt (Neon-szerű jogosultságokkal), soha nem Production-adatbázison.

| Ellenőrzés | Eredmény |
| --- | --- |
| TypeScript (`tsc --noEmit`) | hibátlan |
| ESLint (teljes) | hibátlan |
| Vitest, PGlite (teljes) | **283/283** (23 fájl; +4 új teszt) |
| Vitest, PostgreSQL 16 (`pg-all.sh`) | mind a 16 DB-tesztfájl sikeres (**201** teszt) |
| Production build (`next build`) | sikeres |
| Vercel Preview build | sikeres (`02bd169`, `51c7d92`) |
| E2E, 15 csomag | **190/190**, böngészőhiba nélkül |

| E2E-csomag | Mit fed le | Eredmény |
| --- | --- | --- |
| **e2e-cim** (új) | A hiba esete pontosan a képernyőkép adataival. Tatabánya/2800 alapérték, más település kézzel, a Kész ellenőrzése, leadás és adatbázis-ellenőrzés, profilcím külön | **9/9** |
| **e2e-fogyas** (új) | 85 → 75 kg két profillal: célértékek és ütem. Tiltva: 100 → 75 kg, 145 cm-en 85 → 75 kg (BMI 40,4), 60 → 52 kg (cél-BMI 18) | **5/5** |
| e2e-full-flow | Vendég teljes útja: minimum, határidő, allergénütközés, leadás, admin, konyha | 16/16 |
| e2e-order | Rendelés: 2000 Ft-os minimum, kétnapos határidő, részleges nap, kupon, árak | 20/20 |
| e2e-notify | Értesítések (Preview: semmi nem megy ki), az e2e-order után | 10/10 |
| e2e-allergy | Allergiák, intoleranciák, kerülendők | 7/7 |
| e2e-admin-orders | Admin rendeléskezelés | 14/14 |
| e2e-kitchen | Konyhai gyártás | 9/9 |
| e2e-trainer5 | Edzői funkciók | 5/5 |
| e2e-demo | Demóadatok, minden szerepkör | 35/35 |
| e2e-ai | B út: kérdőív → 2 hetes étrend → csere, adag → mentés (nem hoz létre rendelést) → rendelés → admin; kockázat | 16/16 |
| e2e-reg | A (név / meghívó / kód), B, C, D út; edzők elkülönítése | 6/6 |
| e2e-admin (3301) | Alapanyag, recept, négy szem elv, kínálat, edző, jogosultság | 21/21 |
| e2e-edzo (3301) | Edzői felület, csak a saját vendég, hamisított hívás elutasítva | 13/13 |
| e2e-guestfood (3301) | Edzői étrend a vendégnél, meghívó linkkel | 4/4 |

**A kért 12 ellenőrzési pont lefedése**

| # | Pont | Teszt |
| --- | --- | --- |
| 1 | Regisztráció mindhárom úton | e2e-reg, e2e-ai 1., e2e-cim 1. |
| 2 | Kérdőív kitöltése és mentése | e2e-ai 2., e2e-fogyas |
| 3 | Étrend készítése és szerkesztése | e2e-ai 3–9., `ai-plan.test.ts` |
| 4 | Fogyási célok különböző profilokkal | e2e-fogyas, `ai-planner.test.ts` (792 profilkombináció) |
| 5 | Allergén- és kockázati szabályok | e2e-allergy, e2e-ai, e2e-fogyas, `kinalat-allergenek.test.ts` |
| 6 | Tatabánya és 2800 automatikus kitöltése | e2e-cim 2. és 6., `orders.test.ts` |
| 7 | Más település kézzel | e2e-cim 7. és 9. |
| 8 | A Szent Borbála tér 1. elfogadása | e2e-cim 3–5., `orders.test.ts` |
| 9 | Teljes rendelésleadás és adatbázisba mentés | e2e-cim 5. és 9., e2e-order, e2e-full-flow |
| 10 | Profilcím és rendelési cím külön | e2e-cim 6. és 9., `orders.test.ts` |
| 11 | Edzői, admin- és vendégjogosultságok | `permissions.test.ts`, `trainer-privacy.test.ts`, e2e-admin, e2e-edzo, e2e-reg |
| 12 | 2000 Ft minimum, kétnapos határidő, részleges napok | e2e-order, e2e-full-flow, `orders.test.ts` |

## 9. Sorrendtől és dátumtól függő E2E-tesztek – külön vizsgálva, egyik sincs kikapcsolva

| Teszt | Jelenség | Ok | Kezelés |
| --- | --- | --- | --- |
| `e2e-notify` | Friss adatbázison egymagában 1 ellenőrzés elbukik. | Szándékos függés: azt ellenőrzi, hogy az `e2e-order` két rendeléséről elkészült-e a visszaigazoló értesítés. | A futtató szkript most a kettőt egy adatbázison, ebben a sorrendben futtatja. Nem rejtett ismétlés. |
| `e2e-edzo` (3301) | Az admin-teszt után ugyanazon az adatbázison 9 hiba. | Az admin-teszt a „guests: reassign trainer” lépésben Kovács Esztert másik edzőhöz rendeli, így Szabó Dániel listájából eltűnik. | Saját, friss 4c-adatbázison fut: 13/13. |
| `e2e-admin` (3301) | A 4c-adatbázison 4 hiba. | A teszt egy „allergénadat hiányzik” állapotú zabpehelyre épít, a 4c-adat ezt kitölti. | A saját (régi) adatkészletén fut: 21/21. |
| `e2e-guestfood` (3301) | 13:00 és 16:00 között 1 hiba. | Napszakfüggés: ilyenkor a „Következő” kártya a „Csicsókás tál”, és a teszt annak címére kattintott, ami nem gomb. | A teszt a napi lista elemére kattint. Az alkalmazás viselkedése helyes volt, nem változott. |
| `e2e-kitchen` | Korábban hétvégén elbukott. | Dátumfüggés. | Az előző körben javítva (510a602), most hibátlan. |

## 10. Kézi ellenőrzés Preview-ban

**Rendelés címmel (a hiba esete)**
1. Regisztrálj új vendégként a **„Csak ételt szeretnék rendelni”** úton.
2. Válassz egy napot és 2–3 ételt (legalább 2000 Ft), majd **Tovább**.
3. Az Átvétel lépésben a **Tovább** megnyitja az Átvétel lapot. Az irányítószám 2800, a település Tatabánya, az utca üres.
4. Írd be: **Szent Borbála tér 1.** A piros „Add meg a pontos címet.” azonnal eltűnik.
5. Ha törlöd az irányítószámot, megjelenik a „4 számjegy.”. Ha újra beírod a 2800-at, eltűnik.
6. **Kész**: a lap bezárul, az összegzőn ez áll: „2800 Tatabánya, Szent Borbála tér 1.”.
7. **Tovább**, majd fogadd el a kockázati tájékoztatót, és **Leadás**. Megjelenik a visszaigazolás rendelésszámmal, a rendelés a Rendeléseim között van.
8. Hibás adattal (pl. 28 vagy üres utca) a Kész nyitva marad, és jelzi a hibát.

**Profilcím és rendelési cím**
1. A Fiók → **Szállítás** oldalon add meg például: 1061 Budapest, Teljes utca 8. Mentsd.
2. Új rendelésnél ez töltődik be.
3. Írd át erre a rendelésre Tatabányára, és add le.
4. A Szállítás oldalon továbbra is a budapesti cím áll.

**Fogyási cél**
1. Regisztrálj a **„Nincs személyi edzőm”** úton, cél: Fogyás.
2. Add meg: 178 cm, 85 kg, célsúly 75 kg.
3. Mentés után a Céljaim rész mutatja a célértékeket és a várható ütemet.
4. 100 → 75 kg-mal a tájékoztató a pontos okot és a számokat mutatja.

## 11. Ismert korlátok
- A várható ütem becslés (1 kg ≈ 7700 kcal), nem orvosi előrejelzés.
- A 20%-os fogyási arány szabálya a jóváhagyás szerint változatlan; lásd a 4. pont végét.
- A Preview URL Vercel-belépés mögött van, innen nem nyitható meg. A Preview-ellenőrzés helyben, Preview-szerű adatbázison (PostgreSQL 16) futott, a Vercel-build állapotát a GitHub mutatja.
