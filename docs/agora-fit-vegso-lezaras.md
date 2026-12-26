# AGORA FIT – végső lezárás (2026-12-26)

- **Ág:** `claude/loving-hamilton-16yzzq`.
- **Lezárt állapot:** a termékkód a `3250bec` óta változatlan. Azóta csak tesztek és dokumentáció kerültek be (`16ca079`, `6cf940d`, `6d9765f` és ez a dokumentum).
- **Nem módosult:** a `main` ág (utolsó commitja: `c9d1f7b`, 2026-12-07), a Production környezet, az étterem
  weboldala és DNS-e, valamint az éles adatbázis.
- **A tesztek környezete:** minden teszt helyi, elkülönített adatbázison futott (PGlite és PostgreSQL 16).
- **Ami nem történt:** valódi fizetés nem indult, valódi e-mail nem ment ki, valódi vendégadatot nem használtunk.

## 1. Mi lett javítva

**Ebben a lezáró körben termékhibát nem találtunk, ezért termékkódot sem módosítottunk.**
- **Új teszt:** `e2e/lezaras-teljes-folyamat.mjs`.
  - Tíz új, egymástól elkülönített tesztvendég a valódi felületen, a regisztrációtól a csomagolásig.
  - Minden lépés után az adatbázist is ellenőrzi.
  - Egyetlen hibát, adatszivárgást vagy rossz összeget sem talált.
- **A tesztszkript saját hibái (nem termékhibák), javítva:**
  - Súlyos allergiánál az étel csak külön megerősítés után kerül a kosárba. Ez helyes viselkedés; a szkript
    eleinte nem jelölte be a megerősítést.
  - A tejes ételek a reggeli fogásnál vannak, ezért a tejallergiás vendég próbájába a reggelit is fel kellett venni.
  - A visszaigazolás naplója az `order_status_history` táblában van, nem az `audit_log`-ban. Mind a 9
    visszaigazolás naplózva van: ki, mikor, milyen állapotból.
  - Az edző a saját vendégének nevét, e-mail-címét és telefonszámát látja. Ez a jóváhagyott szabály
    (`docs/3-szakasz-osszefoglalo.md`). A címet és a fizetési állapotot nem látja, idegen vendéget egyáltalán nem.
    A teszt ezt ellenőrzi.

**Ugyanezen a napon, az előző munkacsomagban javítva** (részletek: `docs/regresszio-2026-12-26.md`):
- **Személyes oldalak a gyorsítótárban:** a telefon és a böngésző kapcsolat nélkül, kilépés után is megmutatta őket.
  Javítva; a már telepített eszközökről is törlődnek.
- **Adatbázis-függvények PUBLIC joggal:** néhányat bárki meghívhatott. A jogot elvettük (0034-es migráció).
- **Egy dátumfüggő teszt túl tág tűrése:** a teszt most a pontos kerekítési szabályt ellenőrzi.

## 2. Mely teljes folyamatok lettek tesztelve

Az alábbiak a buildelt alkalmazáson futottak (`next build` + `next start`), friss, demóadatos PostgreSQL 16-adatbázison.
Eszközök: iPhone 15, Pixel 7 és tablet emulációban, valamint asztali böngésző.

### Tesztvendégek

| Vendég | Út és eszköz | Mi történt vele |
| --- | --- | --- |
| G01 | csak rendelés, iPhone | Profilcím mentése, 3 étel egy napra. A rendelés a profilcímet tölti be. |
| G02 | csak rendelés, asztali | Tejallergia. A tejes ételek le vannak tiltva. 4 étel két napra; az adatbázis szerint egyikben sincs tej. |
| G03 | MI-étrend, Android | Kérdőív, admin-jóváhagyás, egyhetes terv, ételcsere, 1,25-ös adag, aktiválás. Rendelés 2 napra a tervből. |
| G04 | MI-étrend, asztali | Kéthetes terv. Rendelés két különböző hétre. Az előre fizetett kedvezmény nem választható (nincs online fizetés). |
| G05 | edzői, kóddal (meghívó link), iPhone | Szabó Dániel vendége lett. Edzői ajánlói kedvezmény: egy kedvezménysor, 10%. |
| G06 | edzői, Molnár Kata meghívójával, Android | Kata vendége lett. Idegen edzői kód, Szabó kuponja és nem létező kupon: mindhármat elutasította. Kedvezmény nélkül leadva. |
| G07 | edzői, csak az edző nevével, asztali | Függő edzői kérés. A holnapi és a 29. nap nem választható, a 28. igen. Minimum alatt nem enged tovább. |
| G08 | csak rendelés, iPhone | 2 nap. Az admin visszaigazolta, a vendég a határidő előtt lemondta. Az ár nem változott; naplózva; az admin értesítést kapott. |
| G09 | csak rendelés, Android | Visszaigazolás után glutén-allergiát adott meg. Mindkét érintett tétel automatikusan visszatartva; az admin lemondta. |
| G10 | csak rendelés, asztali, súlyos földimogyoró-allergia | Csak a felmért étel rendelhető, külön megerősítéssel. A konyhán a „külön eljárás” blokkban jelenik meg. |
| Eszter (demó) | határidő után | A vendég már nem mondhatja le. Az admin indoklással lemondta a napot. |

### A kért 15 folyamat

| # | Folyamat | Eredmény | Ellenőrzés az adatbázisban |
| --- | --- | --- | --- |
| 1 | Regisztráció mindhárom úton | ✅ | útvonal, edző, függő edzőnév, ÁSZF- és MI-hozzájárulás |
| 2 | Profil és cím | ✅ | `delivery_profiles`; a rendelés címpillanatképe |
| 3 | MI-étrend | ✅ | célérték felülvizsgálatra vár, majd naplózott jóváhagyás; a terv csak jóváhagyott MI-ételekből áll |
| 4 | Edzői link és meghívókód | ✅ | `customers.trainer_id`, meghívó-értesítés |
| 5 | Ételcsere, adagmódosítás | ✅ | `diet_meals.recipe_id`, `portion_factor` = 1,25 |
| 6 | Több nap, több hét | ✅ | a tételek napjai és hetei, étrendhez kötve |
| 7 | Kosár, minimum, határidő | ✅ | ételösszeg ≥ 2000 Ft; első nap ≥ ma + 2; utolsó nap ≤ ma + 28 |
| 8 | Kedvezmény, kupon, kombinálhatóság | ✅ | legfeljebb egy kedvezménysor; összege = a rendelés kedvezménye; végösszeg tételesen |
| 9 | Lemondás határidő előtt és után | ✅ | `order_cancellations` (ki, mit, milyen hatókörrel); a végösszeg nem változik |
| 10 | Admin és rendeléskezelés | ✅ | állapot, megerősítés ideje, állapotnapló |
| 11 | Konyhai gyártási lista | ✅ | ételenkénti adag = az adatbázisból számolt igény (csak visszaigazolt, aktív tétel) |
| 12 | Csomagolás és címkenyomtatás | ✅ | csomag és címke csak aktív tételre; A4 és 100×150 mm-es nyomtatási kép |
| 13 | Allergénütközés, visszatartott rendelés | ✅ | `allergia_utkozes`, nyitott `order_item_holds`, döntés után `lemondva` |
| 14 | Értesítések és jogosultságok | ✅ | 10 regisztráció, 10 leadás, 9 állapotváltás, meghívó, visszatartás; egy sem `elkuldve` |
| 15 | Mobil és asztali nézet | ✅ | nincs vízszintes görgetés a vizsgált oldalakon (iPhone, Android, tablet, asztali, admin 390 px) |

### Szerepkörök

- **Vendég:**
  - admin-, konyhai és edzői oldalra nem jut be;
  - más vendég rendelése „nem található”;
  - kijelentkezve a fiókoldalak a belépésre visznek.
- **Edző:**
  - csak a saját vendégeit és azok rendeléseit látja;
  - címet és fizetési állapotot nem lát, idegen kupont sem;
  - admin- és konyhai oldalra nem jut be.
- **Konyha:**
  - admin-, vendég- és edzői oldalra nem jut be;
  - a konyhai oldalakon nincs e-mail-cím, telefonszám, cím vagy ár.
- **Admin:** a 12 fő admin oldal és a konyhai nézet elérhető.
- **Főadminisztrátor:** **nincs ilyen szerepkör.** Az adatbázisban négy szerepkör van: `admin`, `ugyfel`, `edzo`,
  `konyha`. A négy szem elve két admin között működik.

### Konyhai próbanap (D1 = 2026-12-28)

- **Gyártás:** 7 étel, 18 adag. Pontosan annyi, amennyit az adatbázis a visszaigazolt, aktív tételekből ad.
- **„Ne készítsd el”:**
  - visszatartva: G09 (allergénütközés);
  - lemondva: G08 teljes rendelése és Eszter lemondott napja;
  - a visszaigazolásra váró G07 rendelése külön jelzéssel látszik, a gyártásban nincs benne.
- **Súlyos allergia:** G10 a „külön eljárás” blokkban, a kockázatértékelés intézkedésével.
- **Csomagolás:** 7 csomag, cím és ár nélkül.
- **Címkék:**
  - 18 címke = 18 adag;
  - A4-es nyomtatási kép: 3 oldal;
  - 100×150 mm-es címkenyomtató-mód: 18 oldal, adagonként egy;
  - G02 címkéin nincs „Tej”.
- **Az árak:** a visszaigazolás, a lemondások, a visszatartás és a döntés után a 10 rendelés végösszege változatlan.

## 3. Hány teszt futott

Mind a jelenlegi állapoton futott, 2026-12-26 este. Egyetlen tesztet sem töröltünk, kapcsoltunk ki vagy lazítottunk.

| Ellenőrzés | Eredmény |
| --- | --- |
| TypeScript (`tsc --noEmit`) | hibátlan |
| ESLint (teljes projekt) | hibátlan |
| Vitest, teljes (PGlite) | 56 fájl, **562/562** |
| Vitest, dátumrögzítve: 2027-01-02 (szombat), 2027-01-04 (hétfő), 2027-02-28 (hónapvég), 2027-12-30 (évvége) | mind a négy napon **562/562** |
| PostgreSQL 16, minden adatbázis-teszt külön friss adatbázison | 39 fájl, **424/424** |
| Production build (`next build`) | sikeres, 58 statikus oldal, TypeScript rendben |
| E2E, a meglévő 23 csomag, mindegyik friss adatbázison | **251 OK, 0 FAIL** |
| E2E, új lezáró teljes folyamat (10 vendég, minden szerepkör, konyhai nap) | **39 OK, 0 FAIL**, böngészőhiba nincs. A végleges változat kétszer futott, mindkétszer friss adatbázison, és mindkétszer zöld volt. |
| Migráció meglévő adatbázisra (demóadat a `8871d53` állapotban, 33 migráció → 35) | az adatok változatlanok: 4 rendelés, 93 395 Ft, 37 tétel, 1 kedvezménysor, 74 naplósor. Az újrafuttatás nem változtat semmin. |
| Jogosultsági ellenőrzés a migrált adatbázison | PUBLIC-ból hívható SECURITY DEFINER függvény: 0. A 4 alkalmazás-szerepkör egyike sem tud belépni vagy RLS-t megkerülni. FORCE RLS nélkül csak a 6 referenciatábla van: `discount_settings`, `ingredients`, `pricing_settings`, `restaurants`, `risk_notices`, `trainers`. |
| Jogosultsági tesztek (PG16-csomag része) | az adatbázis teljes jogleltára, edző, konyha és vendég elválasztása: zöld |
| Oldalbejárás (218 oldal × normál és csökkentett mozgás) | a `3250bec`-en futott: 0 hiba. Azóta a termékkód nem változott. |

**Összesen:**
- 562 Vitest-teszt, valamint 4 × 562 dátumrögzített futás;
- 424 PostgreSQL 16-teszt;
- 290 E2E-ellenőrzés (251 + 39);
- tsc, ESLint, build, migráció.

## 4. Talált hibák

- **Kritikus vagy magas súlyosságú termékhiba:** nem volt. A fenti négy eltérés a tesztszkript hibája volt.
- **Kisebb esztétikai és kényelmi észrevételek.** Most nem dolgoztunk rajtuk:
  1. **A kosár elvész oldal-újratöltéskor.** Csak a böngésző memóriájában van, nem mentjük el. A mentés
     személyes és allergénadat tárolását jelentené a böngészőben, amit a szabályok tiltanak. Ha kell, üzleti és
     adatvédelmi döntés.
  2. **Súlyos allergiás vendégnek a demó étlapon naponta egyetlen étel rendelhető.** Csak egy kockázatértékelés van
     rögzítve. Adathiány, nem hiba; lásd a 8. pontot.
  3. **Az edzői kedvezményhez a kapcsolt vendégnek is be kell írnia az edző kódját.** Jóváhagyott szabály; az
     automatikus kedvezmény üzleti döntés.
  4. **Az adagméret újraválasztása visszaállítja az alapadag × szorzót,** és a tervező hangolt grammjai elvesznek.
     UX-döntés (`docs/probauzem-szimulacio.md`).

## 5. Maradó hibák

- **Ismert kritikus vagy magas súlyosságú hiba:** nincs.
- **Ismert, nem javított gyenge pont:** az `ai-plan.test.ts` „6. adagváltás” tesztje `toBeCloseTo(…, 1)` tűréssel
  ellenőriz. Ma minden vizsgált napon zöld. A kód szerinti kerekítési szabály mellett egy jövőbeli adat elbukhat
  rajta, ezért dokumentáltuk, és nem lazítottuk.
- **A fenti 4 kényelmi észrevétel.**

## 6. Mi működik valóban

Csak **tesztadatokkal és emulált eszközökön** ellenőriztük, valódi telefonon, nyomtatón és éles hálózaton nem. Ezen
belül a következők a valódi felületen és adatbázisban, végig működnek:
- mindhárom regisztrációs út;
- profil, cím és allergiák;
- MI-étrend: kérdőív, admin-jóváhagyás, terv, csere, adag;
- rendelés étlapról és étrendből, több napra és több hétre, minimummal és határidővel;
- kedvezmény és kupon, jogosultság-ellenőrzéssel, halmozás nélkül;
- lemondás: vendég a határidő előtt, admin utána, napokra is;
- utólagos allergénütközés: automatikus visszatartás, értesítés, admin-döntés;
- konyhai gyártás, csomagolás és címke: csak a ténylegesen elkészítendő adagokkal;
- szerepkörök elválasztása a felületen és az adatbázisban (sorszintű biztonság).

A leadott rendelés ára semmilyen későbbi műveletre nem változik. Valódi e-mail nem megy ki: az értesítések
`elfogva` vagy `belso` állapotban maradnak.

## 7. Mit lehet telefonon tesztelni

**A Preview-t innen nem tudtam megnyitni.** Vercel-belépés (Vercel Authentication) védi, minden kérés a Vercel
belépőoldalára irányít, az `/api/health` is. **Ezért kézi Preview-ellenőrzés nem történt, és nem is tekintem
sikeresnek.**

- **A Preview címe:** <https://agora-fit-git-claude-loving-hamilton-16yzzq-agora-a76d.vercel.app>.
  - Ez az ág mindig a legutolsó telepítésére mutat.
  - A `6d9765f` telepítésének Vercel-állapota: **success** (2026-12-26 20:12 UTC, a GitHub-állapot szerint).
  - A dokumentum commitja is automatikusan települ.

### Amit nektek kell megnyitni és ellenőrizni

1. **Belépés a Preview-ba.**
   - Vagy a próbázók a csapathoz tartozó Vercel-fiókkal lépnek be.
   - Vagy a Vercelben a telepítés oldalán a megosztás gombbal megosztható linket készítetek. A
     Deployment Protection beállítás a ti döntésetek; én nem módosítottam.
2. **Állapot:** a `/api/health` oldalnak 200-at kell adnia. Ha nem, az adatbázis-kapcsolatot ellenőrizzétek a
   Vercel Preview `DATABASE_URL` változójában.
3. **Adatbázis-elkülönítés** (Vercel → Settings → Environment Variables):
   - a Preview `DATABASE_URL` értéke más adatbázisra mutasson, mint a Productioné;
   - az `AGORA_DEMO_SEED=1` csak Preview-ban legyen beállítva.
   - Innen nem látom a változók értékét, és nem is kérem el.
4. **Belépés a demófiókokkal.** A jelszó a Vercel Preview `DEMO_PASSWORD` értéke; itt nem írom le.
   - `admin@example.hu`;
   - `konyha@example.hu`;
   - `szabo.daniel@example.hu`, `molnar.kata@example.hu`;
   - `kovacs.eszter@example.hu`, `toth.bence@example.hu`, `nagy.reka@example.hu`.
   - A demórendelések dátumai a Preview-adatbázis első feltöltésének napjához igazodnak, ezért lehet, hogy már
     múltbeliek. **Próbához regisztráljatok új, kitalált vendégeket** (pl. `proba01@pelda.hu`); valódi adatot ne
     adjatok meg.
5. **Telefonon, iPhone-on és Androidon is:**
   - regisztráció mindhárom úton;
   - rendelés 2 napra a minimum fölött;
   - lemondás;
   - allergia megadása után a tiltott ételek szürkék;
   - „Hozzáadás a kezdőképernyőhöz”, majd újraindítás;
   - kilépés után, repülő üzemmódban a személyes oldalak nem jelenhetnek meg.
6. **A konyhai tableten** a `/konyha?nap=<D1>`, a `/konyha/csomagolas` és a `/konyha/cimkek` oldal. Nyomtatás A4-re
   és a választott címkenyomtatóra (`?elrendezes=egyenkent`).
7. **A tesztadatok törlése:**
   - Az admin a tesztvendéget letilthatja (`/admin/vendegek`).
   - Fióktörlés a felületen szándékosan nincs, és mi nem törlünk adatot.
   - Tiszta újrakezdéshez új Preview-adatbázist (például új Neon-ágat) kell beállítani; a régit nem kell törölni. A
     következő Preview-build a migrációt és a demóadatot automatikusan felviszi (`scripts/preview-db.ts`).
   - Helyben ellenőriztük, hogy üres adatbázison ez hibátlanul lefut.

## 8. Mi hiányzik a belső próbaüzemhez

A szoftver oldaláról nincs technikai akadály. **Az AGORA-nak kell biztosítania** (ezek egyikét sem találtuk ki):
1. **Hozzáférés a Preview-hoz** a próbázóknak (7. pont, 1. lépés).
2. **Valós törzsadatok**, ha a próbában valódi étel készül. Két ember ellenőrzésével, az admin felületén:
   - receptek és összetevők, adagsúllyal;
   - alapanyagok tápértékkel és beszerzési árral, a beszállítói specifikáció alapján;
   - allergének és a „nyomokban tartalmazhat” adatok;
   - súlyos allergiás kockázatértékelések ételenként.
3. **Valós eladási árak,** vagy a próbára szánt, egyértelműen jelölt mintaárak.
4. **Ideiglenes adatkezelési tájékoztató és próbaüzemi feltételek** (jogász), mielőtt valódi ember egészségügyi
   adatot ad meg. **A kockázati tájékoztató jóváhagyott szövege** (élelmiszer-biztonsági felelős, jogász). A
   mostani demószöveg nem használható.
5. **Az MI-kalóriatartomány:** dietetikusi jóváhagyás, vagy döntés, hogy minden MI-célt kézzel jóváhagy az admin.
   Addig minden cél admin-jóváhagyásra vár; ez működik, csak munka.
6. **A címke mérete és a címkenyomtató:** 62 mm-es tekercs vagy legalább 100×150 mm. 62×100 mm-re a címke nem fér
   rá. A tárolási és fogyaszthatósági sort kézzel kell kitölteni, amíg nincs jóváhagyott szöveg.
7. **Eszközök:** egy iPhone, egy Android, egy konyhai tablet és a nyomtató a kézi próbához
   (`docs/eszkozteszt-lista.md`).

## 9. Mi hiányzik az élesítéshez

A teljes lista: `docs/technikai-ellenorzolista.md` B és C része, `docs/jogi-dokumentumlista.md`,
`docs/agora-fit-probauzem-terv.md` 8. pontja.

| # | Hiányzik | Mit kell tenni |
| --- | --- | --- |
| 1 | Fizetés | Döntés: átvételkori fizetés vagy szolgáltató. Szolgáltató esetén szerződés és külön jóváhagyás a bekötésre. |
| 2 | ÁFA, számla, NAV | A könyvelő megadja az ÁFA-kulcsokat tételtípusonként, és dönt a számla vagy nyugta és a számlázó program kérdésében. |
| 3 | E-mail | Szolgáltató kiválasztása és adatfeldolgozói szerződés, vagy írásos döntés, hogy nincs e-mail. |
| 4 | Jogi dokumentumok | ÁSZF, adatkezelési tájékoztató, hozzájárulások, kockázati tájékoztató, címke, lemondás. Jogász és élelmiszer-biztonsági felelős jóváhagyásával. |
| 5 | Valós adatok | A 8. pont 2–3. tétele, kettős ellenőrzéssel. Demóadat élesben nem lehet. |
| 6 | Production környezet | Külön EU-régiós adatbázis, kézi migráció, mentés és visszaállítási próba, `ops:check` „naprakész”. Első admin létrehozása után az `ADMIN_PASSWORD` törlése. |
| 7 | Hibafigyelés | Külső figyelő- és hibafigyelő szolgáltatás kiválasztása. |
| 8 | Megőrzési idők, érintetti kérések | Jogász és könyvelő döntése adatkörönként. A fióktörlés és az adatkikérés addig kézi. |
| 9 | Próbaüzem | A próbaüzemi terv S1–S10 sikerkritériuma valódi eszközökön teljesüljön. |

A jogszabályi megfelelést (GDPR, élelmiszerjog) nem a technikai tesztek igazolják. Erről a szakemberek
jóváhagyása dönt.

## Döntés

### GO – a belső Preview-próbaüzem indulhat

**Ami a GO-t alátámasztja:**
- A szoftver technikailag kész a belső próbaüzemre.
- A 15 kért folyamat a valódi felületen és adatbázisban végigfut.
- A konyha pontosan azt látja, amit el kell készíteni.
- Lemondott vagy visszatartott tétel nem kerül gyártásba, csomagba vagy címkére.
- A szerepkörök el vannak választva.
- A leadott árak nem változnak.
- Kritikus vagy magas súlyosságú hiba nincs.
- A Preview sikeresen települt.

**Ezt nem állítom késznek:** csak teszt- és demóadattal, emulált eszközön ellenőriztük. Valódi telefonon, nyomtatón és
a Preview-n kézzel nem.

**Külső blokkolók.** A szoftverben nincs blokkoló; ezek hozzáférés, adat vagy döntés:

| Blokkoló | Mit akadályoz | Pontosan mit kell tenni |
| --- | --- | --- |
| **B1. Preview-hozzáférés (Vercel SSO)** | Minden kézi próbát. Innen sem tudtam megnyitni. | A tulajdonos belép a Vercelbe, vagy megosztható linket készít a telepítéshez (7. pont, 1. lépés). Utána a 7. pont 2–6. lépése. |
| **B2. Valós törzsadat** | Valódi étel gyártását a próbavendégeknek | Az AGORA kettős ellenőrzéssel felviszi az adminban a 8. pont 2–3. tételét: recept, alapanyag, beszerzési ár, allergén, „nyomokban”, súlyos allergiás kockázatértékelés, eladási ár. |
| **B3. Ideiglenes adatkezelési tájékoztató és kockázati tájékoztató** | Hogy valódi munkatárs a saját egészségügyi adatát adja meg | A jogász és az élelmiszer-biztonsági felelős jóváhagyja a szöveget; az admin felületén rögzítjük. |

**Indulás:**
1. **Az 1. fázis (száraz próba)** – belső munkatársak, kitalált adatok, valódi étel nélkül – **a B1 után azonnal
   indulhat:** <https://agora-fit-git-claude-loving-hamilton-16yzzq-agora-a76d.vercel.app>.
2. **A 2. fázis (valódi étel próbavendégeknek)** a B2 és a B3 után indulhat.

**Élesítésre NO-GO,** a 9. pontban felsorolt döntések és munkák miatt.
