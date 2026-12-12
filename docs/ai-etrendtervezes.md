# MI-étrendtervezés – megvalósítás és záró jelentés

Branch: `claude/loving-hamilton-16yzzq` · nem került a `main` ágba, és Productionbe sem.
Tervezési alap: `docs/4-szakasz-terv.md`, 4.1–4.5. fejezet (képletek, tűrések, kemény szűrési szabályok).

## 1. Röviden

Egy edző nélküli vendég önállóan végigmehet a teljes úton:

1. regisztráció;
2. útválasztás;
3. kérdőív;
4. napi célértékek;
5. heti étrend generálása az AGORA jóváhagyott ételeiből;
6. szerkesztés;
7. mentés (aktiválás);
8. rendelés a meglévő rendelési rendszerben;
9. az admin látja és kezeli a rendelést.

Az „MI” egy **saját, szabályalapú tervező**: az AGORA szerverén fut. Nincs benne külső nyelvi modell, fizetős API, és személyes adat sem kerül ki a rendszerből.

## 2. Funkciók

### Vendég

**Három út a regisztrációnál** (`/regisztracio`), mindhárom kötelező választás. A 2026-12-12-i javítás óta (részletek: [regisztracio-kerdoiv.md](regisztracio-kerdoiv.md)):
- **„Van személyi edzőm”**
  - Az edző neve kötelező; az ajánlói kód csak „ha kaptál”.
  - Kóddal, vagy az edző e-mailes meghívója alapján összekapcsoljuk; név alapján soha – kód és meghívó nélkül az admin kapcsol.
  - A meghívó link automatikusan ezt az utat választja.
- **„Nincs személyi edzőm, saját étrendet szeretnék”**
  - Cél (fogyás / testsúly megtartása / izomtömeg-növelés) és külön hozzájárulás kell.
  - Regisztráció után a kérdőívre visz, amely **kötelező**: amíg nincs kitöltve, a vendégoldalak oda irányítanak.
- **„Csak ételt szeretnék rendelni”**
  - Egyenesen a rendelésre visz; később bármikor átválthat az önálló útra.

A meglévő, útvonal nélküli vendégek a Céljaim oldalon választhatnak utat. Edző automatikusan nem rendelődik senkihez, és edzőhöz csak a meglévő módon (kód, illetve admin) lehet kapcsolódni.

**Kérdőív** (`/etrend-tervezo/kerdoiv`), hat rövid, mobilbarát lépésben (2026-12-12 óta; az alábbi lista az eredeti öt lépést írja le, az újakat lásd: [regisztracio-kerdoiv.md](regisztracio-kerdoiv.md)):
- Alapadatok: nem, életkor, magasság, testsúly.
- Cél:
  - fogyás, tartás vagy izomépítés;
  - a fogyás tempója;
  - célsúly.
- Mozgás:
  - munka jellege;
  - heti edzésszám és edzéstípus;
  - aktivitási szint (a munka és az edzések alapján javaslatot ad).
- Étkezés:
  - napi 3, 4 vagy 5 étkezés;
  - étrendi irány: mindenevő, pescetáriánus vagy vegetáriánus;
  - kedvelt kategóriák.
  - Az allergiákat és a kerülendőket 2026-12-12 óta a kérdőív külön „Allergiák” lépése kérdezi (ugyanazokkal a szabályokkal menti, mint az Allergiák oldal).
- Egészség: hat igen/nem kérdés.
  - A válaszokat **nem tároljuk**, csak azt, hogy volt-e kockázati jelzés.

A kérdőív bármikor módosítható. A módosítás a már leadott rendelést nem érinti.

**Kockázati jelzés** esetén nincs automatikus étrend, és a vendég tájékoztatást kap. Jelzést ad:
- várandósság vagy szoptatás;
- krónikus betegség;
- evészavar;
- orvosi diéta;
- friss műtét;
- 18 év alatti életkor;
- 18,5 alatti vagy legalább 40-es BMI;
- 18,5 alatti cél-BMI;
- ha a célsúly a jelenlegi 80%-a alatt van (a testsúly ötödénél nagyobb fogyás);
- ha a célértékekből számolt heti fogyási ütem több a testsúly 1%-ánál.

Minden ok a saját számait is megmutatja, pl. „A testtömegindexed (BMI 40,4) 40 vagy több…”, „A kitűzött fogyás a jelenlegi testsúlyod 25%-a (100 → 75 kg)…”.

**A fogyási cél nem önmagában a kilogrammokon múlik.** A döntés a teljes profilból jön: BMI, cél-BMI, a fogyás aránya, az ütem, az életkor és a szűrőkérdések. Például 85 → 75 kg (11,8%) 150 és 200 cm között, 18–65 évesen, bármely tempóval és aktivitással nem ad jelzést; ugyanez 145 cm-en a BMI (40,4) miatt, 205 cm-en a cél-BMI (17,8) miatt jelez. A heti ütemet a képlet korlátozza (napi hiány legfeljebb 500 kcal, kb. heti 0,45 kg), ezért a nagyobb cél csak hosszabb időt jelent. A „Céljaim” rész mutatja a várható ütemet és a célsúlyig becsült heteket (tájékoztató érték, 1 kg ≈ 7700 kcal).

Ilyenkor:
- a vendég meglévő MI-étrendjei lezárulnak, a leadott rendelések változatlanok maradnak;
- új étrend nem tervezhető.

Anafilaxiás előzménynél előbb az allergiát súlyosként kell rögzíteni.

**Céljaim** (`/etrend-tervezo`):
- napi kcal-, fehérje-, szénhidrát- és zsírcél, alapanyagcsere és energiaigény (magyarázattal; „nem orvosi ajánlás”);
- saját étrendek (aktív, piszkozat);
- új étrend készítése 1–4 hétre;
- a hozzájárulás visszavonása.

Elérhető innen:
- a Fiók menüből;
- az oldalsávból („Céljaim és saját étrend”);
- a „Még nincs étrended” képernyőről.

**Étrend-szerkesztő** (`/etrend-tervezo/[id]`):
- Napi nézet: napfülek, étkezéskártyák. Kártyánként:
  - kcal, fehérje, szénhidrát, zsír;
  - ár;
  - allergének, „nyomokban” jelzés, figyelmeztetések;
  - összetevők grammal.
- Heti nézet: napi bontás táblázatban, heti összesen és átlag, heti ár.
- **Csere**: csak a vendég számára választható, jóváhagyott MI-ételek közül; a szerver a grammokat a nap többi étkezéséhez igazítja.
- **Adag**: 0,5×–3× között.
- **Új javaslat** egy étkezésre; **nap újratervezése**.
- **Mentés és aktiválás**:
  - A mentés nem rendelés.
  - Az aktív étrend megjelenik a Ma és a Hét nézetben „AGORA MI-tervező” szerzővel, és a Hét nézetből „Étrend szerkesztése” link vezet vissza.
- Lezárás vagy piszkozat elvetése.

**Rendelés**: a meglévő `/rendeles` folyamat az aktív MI-étrendből rendel („Étrend” tételek). Változatlanul érvényes:
- részleges napok és étkezések;
- 2 napos határidő;
- 4 hetes horizont;
- 2000 Ft minimum;
- díjak és kedvezmények;
- pontos végösszeg leadás előtt;
- kockázati tájékoztató elfogadása;
- kifejezett jóváhagyás.

A rendelés `diet_id`-t kap, `trainer_id` = nincs. Előre fizetett kedvezmény továbbra sincs, mert online előrefizetés nincs.

### Admin

**MI-étrendek** (`/admin/mi-etrendek`, új menüpont) három részből áll.

1. **MI-étrendes vendégek.** Soronként:
   - útvonal;
   - hozzájárulás;
   - cél, célkalória, étkezésszám;
   - „tervezés szünetel” jelzés;
   - aktív étrend vagy piszkozat;
   - utolsó tervezés (sikeres vagy sikertelen);
   - rendelések száma, ebből MI-étrendből;
   - utolsó rendelés linkkel.

   A kérdőív egészségügyi válaszai nem jelennek meg (nincsenek is tárolva).
2. **Sikertelen tervezések**: időpont, vendég, művelet és ok. Például: „fehérje +25% (megengedett ±10%)”.
3. **MI-kínálat ellenőrzése**:
   - ételenként a tápérték alapadagra, az allergének és a „nyomokban” jelzés;
   - hány MI-étrend használja;
   - hibajelzések:
     - nincs jóváhagyva vagy inaktív;
     - hiányzó allergénadat;
     - inaktív összetevő;
     - nincs grammtartomány;
   - étkezésenként a tervezhető ételek száma;
   - link a kínálat kezeléséhez.

**Az MI által használható ételek** kezelése a meglévő **Kínálatok és étlap → MI-kínálat** oldalon történik (recept hozzáadása vagy eltávolítása). A tápérték és az allergénadat a meglévő recept- és alapanyagoldalakon módosítható. Ehhez nem kellett új jogosultság.

A vendégadatlapon az „Önálló (MI)” útvonal mellett link mutat az MI-étrendekre; a „Csak rendelés” útvonal felirata is megjelenik.

## 3. Hogyan működik a tervező

1. **Célszámítás** (`src/lib/ai-planner/targets.ts`, `FORMULA_VERSION`): a 4.2 fejezet rögzített képletei.
   - Mifflin–St Jeor-alapanyagcsere, aktivitási szorzó 1,2–1,9.
   - Energiacél:
     - fogyás −15% (lassú) vagy −20% (közepes), legfeljebb −500 kcal;
     - izomépítés +10%, legfeljebb +300 kcal;
     - alsó határ: nő 1200, férfi 1500, nem megadott 1350 kcal, és soha nem az alapanyagcsere alatt.
   - Fehérje 1,8 / 1,4 / 2,0 g/ttkg; 30 feletti BMI-nél korrigált testsúllyal; legfeljebb 2,2 g/ttkg.
   - Zsír az energia 27,5%-a, legalább 0,6 g/ttkg.
   - Szénhidrát a maradék, legalább 100 g.
2. **Szűrés** (`loadPool`, `src/server/dal/ai-plan.ts`) – kemény szabályok:
   - csak az aktív MI-kínálat **jóváhagyott, aktív** receptjei;
   - minden összetevőnek van allergénadata, és minden összetevő aktív;
   - összetevőként nem tartalmazza a vendég allergénjét, intoleranciáját vagy kerülendő alapanyagát (ugyanaz a `judge` szabály, amit az edzői szerkesztő használ);
   - súlyos allergiánál csak négy szem elvével jóváhagyott, érvényes kockázatértékelésű recept (`app_recipe_severe_ok`);
   - étrendi irány.
3. **Összeállítás** (`src/lib/ai-planner/plan.ts`): determinisztikus keresés.
   - Ugyanarra a bemenetre ugyanaz az eredmény.
   - Változatosság:
     - ugyanaz az étel nem kerül egymást követő napra;
     - heti korlát;
     - a kedvelt kategóriák előnyben.
   - A grammokat a recept min–max tartományán belül hangolja, a meglévő adagszorzókkal.
4. **Független ellenőrzés** (`validateDay`) és az adatbázis halasztott ellenőrzése (`app_check_diet_meal`). Ellenőrzött tételek:
   - MI-kínálat;
   - jóváhagyott recept;
   - grammtartomány;
   - allergénütközés.

   Hibás eredményt az adatbázis sem enged menteni.
5. **Tűrés**: kalória ±5%, fehérje ±10%, szénhidrát és zsír ±15% naponta. Ha nem érhető el, **nincs mentés**: a vendég tájékoztatást kap, az admin a „Sikertelen tervezések” listában látja.
6. **Ár**: a meglévő árazási motor (`priceDish`), ugyanúgy, mint bárkinél.
7. **Időszak**: a heti sablon a legkorábban rendelhető naptól (ma + 2) indul, 1–4 hétig ismétlődik, legfeljebb a rendelési horizont végéig.

Minden generálás naplózódik (`ai_generations`): művelet, siker, ok, képletverzió. Egészségügyi válasz nem kerül a naplóba.

## 4. Adatbázis-változás (biztonságos, nem romboló migráció)

`drizzle/0011_ai_etrend.sql`. Csak hozzáad; meglévő adatot nem töröl és nem módosít.
- `customer_path` enum: új érték `rendeles` (`ADD VALUE IF NOT EXISTS`).
- Új táblák:
  - `ai_profiles`: kérdőív, célértékek, kockázati jelzés, verziók; értékhatár-ellenőrzésekkel;
  - `ai_generations`: napló.
- Új index: `diets_customer_source_idx`.
- Új, SECURITY DEFINER függvények:
  - `app_ai_planning_allowed()`: vendég, nincs edző, önálló út, nincs kockázat, aktív hozzájárulás;
  - `app_set_my_path(p)`.
- RLS:
  - a vendég csak a saját profilját, naplóját és MI-étrendjét látja és írja, csak ha a tervezés engedélyezett (lezárni mindig lezárhatja);
  - az MI-kínálatot csak engedélyezett vendég látja;
  - edző, más vendég és konyha nem fér hozzá.
- Oszlopszintű jogok: a vendég csak a megnevezett oszlopokat írhatja.
- `trg_notify_diet_published`: MI-étrendnél nem küld „edző közzétette” értesítést.

A Preview build (`scripts/preview-db.ts`) a migrációt automatikusan lefuttatja. A demó MI-kínálat egyszeri bővítése (`ensureDemoMiCatalog`) is ott fut:
- csak demó-adatbázisban, és csak ha az MI-kínálat még az eredeti demóállapotban van;
- csak hozzáad, az admin módosításait nem írja felül.

## 5. Fájlok

**Új:**

| Terület | Fájlok |
| --- | --- |
| Tervező | `src/lib/ai-planner/targets.ts`, `src/lib/ai-planner/plan.ts`, `src/lib/ai-planner/labels.ts` |
| Adatelérés | `src/server/dal/ai-plan.ts` (vendég), `src/server/dal/admin-ai.ts` (admin) |
| Szerverműveletek | `src/app/actions/ai.ts` |
| Vendégoldalak | `src/app/(fiok)/etrend-tervezo/page.tsx`, `src/app/(fiok)/etrend-tervezo/kerdoiv/page.tsx`, `src/app/(fiok)/etrend-tervezo/[id]/page.tsx` |
| Komponensek | `src/components/ai/AiForms.tsx`, `src/components/ai/ProfileWizard.tsx`, `src/components/ai/PlanEditor.tsx` |
| Admin | `src/app/admin/mi-etrendek/page.tsx` |
| Adatbázis | `drizzle/0011_ai_etrend.sql` (+ snapshot) |
| Tesztek | `src/lib/__tests__/ai-planner.test.ts`, `src/server/dal/__tests__/ai-plan.test.ts` |

**Módosított:**

| Terület | Fájl | Változás |
| --- | --- | --- |
| Regisztráció | `src/server/auth/core.ts`, `src/app/actions/auth.ts`, `src/components/auth/RegisterForm.tsx` | útvonal és hozzájárulás |
| Megjelenítés | `src/server/dal/customer.ts`, `src/server/dal/orders.ts` | MI-étrend szerzője; az árazófüggvények exportja |
| Navigáció | `src/components/layout/nav-items.ts`, `src/proxy.ts` | új menüpont, védett útvonal |
| Belépési pontok | `src/app/(fiok)/profil/page.tsx`, `src/components/meals/NoDiet.tsx`, `src/components/week/WeekView.tsx`, `src/lib/types.ts` | Céljaim elérése, „Étrend szerkesztése” link |
| Admin | `src/components/admin/AdminNav.tsx`, `src/app/admin/vendegek/page.tsx`, `src/app/admin/vendegek/[id]/page.tsx` | menüpont, útvonal-felirat |
| Adatbázis | `src/server/db/schema.ts`, `src/server/db/demo.ts`, `scripts/preview-db.ts` | séma, demó MI-kínálat |

A meglévő megjelenés nem változott. Az új képernyők a meglévő komponenseket használják.

## 6. Tesztek

**Eredmények (helyi futtatás, Production adatbázis nélkül):**

| Ellenőrzés | Eredmény |
| --- | --- |
| `tsc --noEmit` | hibátlan |
| `eslint` (teljes) | hibátlan |
| `vitest` teljes, PGlite | 23 fájl, 274/274 |
| DB-tesztek PostgreSQL 16-on (Neon-szerű jogosultságokkal) | 16 fájl, 196/196 |
| `next build` (helyi, production) | sikeres; az új útvonalak: `/etrend-tervezo`, `/etrend-tervezo/kerdoiv`, `/etrend-tervezo/[id]`, `/admin/mi-etrendek` |
| **E2E `e2e-ai`** (új; regisztráció → kérdőív → generálás → szerkesztés → aktiválás → rendelés → admin; kockázat; elkülönítés; csak rendelés út) | **16/16**, konzolhiba nélkül |
| E2E regresszió: teljes folyamat, rendelés, allergia, admin-rendelések, konyha, edző, értesítések, demó | 16 + 20 + 7 + 14 + 9 + 5 + 10 + 35 lépés, mind sikeres |
| E2E regresszió: régi admin, edzői felület, vendég-ételválasztás | 21 + 13 + 4 lépés, mind sikeres |
| Vercel Preview build (`510a602`) | sikeres. A build első lépése a Preview-adatbázis migrációja (`scripts/preview-db.ts`), így a 0011-es migráció is lefutott. |

Az E2E-szkriptek közül négyet az új, kötelező útválasztáshoz kellett igazítani. A régi szkriptek nem választottak utat, a regisztrációs űrlap pedig most megköveteli.
- Az `e2e-notify` az `e2e-order` után fut, mert annak rendeléseit ellenőrzi.
- A Preview-cím Vercel-bejelentkezéssel védett, ezért innen nem nyitható meg; a kipróbálás lépései a 10. pontban vannak.

A konyhai DB-teszt (`kitchen.test.ts`) korábbi, dátumfüggő hibája szombaton és vasárnap jött elő: a „ma + 2” a demóadatok következő heti rendelésére esett. A teszt referencianapját javítottuk; a teszt nem lett kihagyva.

**A 16 kért folyamat** lefedése:
- adatbázisszinten: `src/server/dal/__tests__/ai-plan.test.ts`, PGlite-on és PostgreSQL 16-on;
- böngészőben: `e2e-ai` szkript, élő szerveren, a helyi Preview-szerű PostgreSQL 16 adatbázison.

| # | Folyamat | Hol |
| --- | --- | --- |
| 1 | Regisztráció a három úton (kötelező útválasztás, MI-hozzájárulás) | DB-teszt 1., E2E 1. és 16. |
| 2 | Profil / kérdőív, hiányzó válasz elutasítva, kockázatszűrés | DB-teszt 2., E2E 2. és 15. |
| 3 | MI-étrend generálása csak jóváhagyott MI-ételekből | DB-teszt 3., E2E 3. |
| 4 | Mentés, újratöltés, visszatérés; a mentés nem rendel | DB-teszt 4., E2E 9–10. |
| 5 | Csere (rossz étkezés vagy nem MI-étel elutasítva; admin kiveszi → nem választható) | DB-teszt 5., E2E 4. |
| 6 | Adagmódosítás | DB-teszt 6., E2E 5. |
| 7 | Étkezés és nap újratervezése | DB-teszt 7., E2E 6–7. |
| 8 | Allergénütköző étel tiltása (szerver és nyers SQL) | DB-teszt 8. |
| 9 | Más vendég adatai (RLS), edző sem látja | DB-teszt 9., E2E 14. |
| 10 | 2 napos határidő | DB-teszt 10., E2E 11. |
| 11 | 2000 Ft minimum | DB-teszt 11. |
| 12 | Részleges napok rendelése | DB-teszt 12., E2E 11. |
| 13 | A rendelés megjelenik az adminban | DB-teszt 13., E2E 12. |
| 14 | Állapotváltás; később módosított étrend nem írja át a leadott rendelést | DB-teszt 14., E2E 12–13. |
| 15 | Edzői folyamat változatlan | DB-teszt 15., a meglévő edzői E2E csomagok |
| 16 | Csak rendelés út | DB-teszt 16., E2E 16. |

**További DB-tesztek:**
- hozzájárulás visszavonása, lezárás;
- kockázat meglévő étrendnél (lezárás);
- admin-lista, adatvédelem (nincs kérdőív-válasz), csak admin éri el;
- sikertelen tervezés naplója;
- MI-kínálat ellenőrzése;
- az adatbázis maga tiltja az allergénadat törlését jóváhagyott receptnél;
- a Preview-bővítés egyszeri és admin-tiszteletben tartó.

**Tervező-egységtesztek** (18):
- képletek és határok;
- determinizmus;
- csak a megadott ételek;
- változatosság;
- heti korlát;
- tűrés;
- grammtartományok;
- független ellenőrző;
- csere-illesztés.

A tesztek nem használták a Production adatbázist: csak memóriabeli PGlite-ot és helyi PostgreSQL 16-ot.

## 7. Ismert korlát (fontos)

**A demó MI-kínálat szűk, ezért a „testsúly tartása” cél jelenleg nem tervezhető.**

A 12 demóétel közül az ebéd és a vacsora energiájának kb. 40%-a fehérje. A tartás fehérjecélja (1,4 g/ttkg) az energiának csak kb. 18%-a. Így a napi fehérje a ±10%-os tűrésen kívül, +16–40%-kal túllő.

A 72 profilos próbán (nő/férfi × 55–100 kg × 3 cél × 3–5 étkezés):
- fogyás: 22/24 sikeres;
- izomépítés: 16/24 sikeres;
- tartás: 0/24 sikeres.

A sikertelen izomépítős esetek főleg az alacsony testsúlyú, 3–4 étkezéses profilok.

A tervező ilyenkor helyesen **nem ad ki pontatlan tervet** (4.3/4.):
- a vendég tájékoztatást kap, és rendelhet az étlapról;
- az admin a „Sikertelen tervezések” listában látja az okot.

**Megoldás:** a jóváhagyott, szénhidrát-hangsúlyosabb vagy kisebb fehérjetartalmú ételek felvétele az MI-kínálatba (pl. köret-hangsúlyos, vegetáriánus fogások). Ehhez nem kell fejlesztés, az admin a meglévő felületen megteheti. Új ételt vagy tápértéket nem találtunk ki; a tűréseket és a képleteket nem módosítottuk, mert jóváhagyott üzleti szabályok.

**További korlátok:**
- A heti étrend sablon: a hét napjai az időszak minden hetében ismétlődnek. Ez a meglévő étrend-adatmodell; az edzői étrend is így működik.
- A kérdőív egészségügyi válaszai szándékosan nem tárolódnak, ezért az admin nem látja, miért szünetel egy vendég tervezése.
- Nincs havi újragenerálási keret (D19 előfizetés nincs még a rendszerben).

## 8. Javított hibák a munka közben

- Az MI-étrendnél üres volt a szerző a Hét és a Rendelés nézetben → „AGORA MI-tervező”.
- A Drizzle `insert` minden oszlopot felsorolt, és a vendég szerepkör oszlopszintű jogai ezt elutasították. A vendég kontextusú beszúrások ezért név szerinti oszlopokkal mennek.
- Kockázati jelzés után a korábbi aktív MI-étrend aktív maradt → most lezárul.
- A régi Preview-demóadatban az MI-kínálat bővítése nem érvényesült volna → egyszeri, biztonságos bővítés.

## 9. Ami hátravan, illetve döntést igényel

- **Az MI-kínálat bővítése** valódi, jóváhagyott receptekkel (a tartás célhoz különösen). Ez AGORA-döntés és adatfeladat.
- Ha az AGORA a jövőben külső MI-szolgáltatót szeretne, az új döntés, külön adatvédelmi felülvizsgálattal.
- Online előrefizetés és előre fizetett kedvezmény: változatlanul nincs; külön jóváhagyást igényel.

## 10. Kipróbálás Preview-ban

**Vendégként:**
1. Nyisd meg a branch Preview-címét, és lépj a **Regisztráció** oldalra.
2. Töltsd ki az adatokat, és válaszd a **„Nincs személyi edzőm, saját étrendet szeretnék”** utat és a célt. Fogadd el a feltételeket és az automatikus tervezési hozzájárulást.
3. A kérdőív hat lépése. Javasolt próbaprofil:
   - nő, 32 év, 168 cm, 72 kg;
   - fogyás, lassú tempó, célsúly 65 kg;
   - ülőmunka, heti 3 erősítő edzés, mérsékelten aktív;
   - 4 étkezés, mindenevő;
   - minden egészségügyi kérdésre „Nem”.
4. **Céljaim:** nézd meg a célértékeket → Időszak (pl. 2 hét) → **Étrend készítése**.
5. A szerkesztőben próbáld ki:
   - Csere;
   - Adag;
   - Új javaslat;
   - Nap újratervezése;
   - Heti nézet.

   Ezután **Étrend mentése és aktiválása**.
6. **Rendelés ebből az étrendből:** jelölj ki néhány napot (legkorábban 2 nap múlva) → átvétel → áttekintés (pontos végösszeg) → tájékoztató elfogadása → **Leadás**.

**Adminként:**
1. Lépj be az `admin@example.hu` fiókkal (demó jelszó).
2. A rendelés a **Rendelések** menüpontban látható.
3. Az **MI-étrendek** menüpontban látod:
   - a vendéget és a rendelését;
   - a sikertelen tervezéseket;
   - az MI-kínálat ellenőrzését.
4. Az MI által használható ételeket a **Kínálatok és étlap → MI-kínálat** oldalon szerkesztheted.

**A sikertelen tervezés kipróbálása:** a kérdőívben a „Testsúly megtartása” célt választva a jelenlegi demókínálattal a tervezés tájékoztatással elutasul, és az admin listájában megjelenik.
