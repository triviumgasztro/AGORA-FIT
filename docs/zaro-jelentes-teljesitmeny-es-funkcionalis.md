# AGORA FIT – teljes kód-, funkcionális és teljesítmény-átvizsgálás: záró jelentés

- **Ág:** `claude/loving-hamilton-16yzzq`. A `main` ágat nem módosítottam, Productionbe nem telepítettem.
- **Commitok:**
  - `1f872ea`: teljesítmény;
  - `665215d`: előre fizetett kedvezmény;
  - `37f50aa`: étkezés másolása;
  - ez a jelentés.
- **Vercel Preview:** a `37f50aa` commit buildje sikeres („Deployment has completed”).
- **Dátum:** 2026-12-11.

**Jelölések a jelentésben:**

| Jel | Jelentés |
| --- | --- |
| **[DB]** | Valóban az adatbázisba ment vagy onnan olvas. |
| **[AT]** | Automata teszt ellenőrzi PGlite-on és valódi PostgreSQL 16-on, Neonhoz hasonló jogosultságokkal. |
| **[E2E]** | Böngészős végigjátszás production builden, helyi PostgreSQL 16-tal. |
| **[HIÁNY]** | Még nincs megvalósítva. |

**A mérések helye.** A Preview URL Vercel-bejelentkezés mögött van, a Vercel és a Neon hozzáféréseihez nincs jogom. Ezért a sebességet helyben mértem: egy késleltető proxy szimulálja az adatbázis-körutat. Az adatbázis-körök száma és az SQL-napló valós. A milliszekundumok a szimulált hálózati késést tartalmazzák, a Vercel hidegindítását és a Neon felébredését nem.

---

## 1. Mit vizsgáltam át

### Teljesítmény

- **Mérőkörnyezet:** késleltető proxy a Postgres elé, amely számolja az adatbázis-köröket, a kapcsolatnyitásokat és a várakozási időt, és naplózza az SQL-t. Mellé Playwright-mérés készült a kért 10 műveletre, 15 lépésben, lépésenként 3 ismétlés mediánjával.
- **Két hálózati helyzet:**
  - 90 ms körút: ez a mostani Preview, ahol a Vercel-függvény Washingtonban fut, az adatbázis Frankfurtban;
  - kb. 2 ms körút: azonos régió.
- **Átnézett területek:**
  - Vercel- és Neon-beállítás, kapcsolatkezelés;
  - lekérdezések száma és sorrendje, indexek;
  - navigáció és renderelés, kliens JS-csomagméret, betűk, képek, cache.

### Funkciók mind a négy szerepkörben

- Mind az 53 admin- és edzői űrlapművelethez van szerveroldali kezelő, amely ténylegesen ír az adatbázisba. Nincs „álmentés”.
- Mind a 101 belső link létező oldalra mutat.
- Admin, edző, vendég és konyha: a kért funkciókat végigjátszó automata és böngészős tesztek (9. pont).

### Árazás

- Az előre fizetett kedvezmény hibája.
- Kedvezmények összevonása, minimum kosárérték, csomagolási és szállítási díj.
- Az árak rögzítése a leadott rendelésben (pillanatkép).

### Jogosultság és allergénbiztonság

Semmilyen ellenőrzést nem lazítottam a gyorsítás kedvéért. A meglévő tesztek mellé újak kerültek.

---

## 2. Talált hibák

| # | Hiba | Hatás |
| --- | --- | --- |
| P1 | **Régióeltérés:** a Vercel-függvények az alapértelmezett `iad1` (Washington) régióban futnak, a Neon Preview-adatbázis Frankfurtban van. | Minden adatbázis-kör kb. 90 ms. Egy oldal vagy mentés 6–40 kör, ezért **1–4 s műveletenként**. Ez a lassúság fő oka. |
| P2 | Minden tranzakció nyitása 3–4 külön adatbázis-kör volt: `begin`, `set_config` hívások, `set local role`. | Minden kérésnél +2–3 kör. |
| P3 | Belépés: a munkamenet létrehozása után még egyszer feloldotta ugyanazt. Több külön tranzakció, összesen 43 kör. | Belépés 4,1 s (90 ms-on). |
| P4 | Az admin áttekintő 14 külön számláló-lekérdezést futtatott egymás után. | Kb. 1,3 s csak a számlálóknak. |
| P5 | Az étrend-mennyiségek mentése tételenként külön `UPDATE` volt. | Ételenként +4–8 kör. |
| P6 | 16 gyakran használt idegen kulcs mellől hiányzott az index. Példák: `customers.trainer_id`, `orders.trainer_id`, `diet_meal_items.meal_id`, `recipe_items.recipe_id` és az allergénhatás-keresések kulcsai. | Adatmennyiséggel romló lekérdezések. |
| P7 | Admin, edzői és konyhai menüben kattintás után 0,6–1 s-ig semmi nem jelzett. | „Lefagyott” érzés. |
| P8 | A `pg` kapcsolatkészletnek nem volt hibakezelője. | Egy megszakadt tétlen kapcsolat leállíthatta volna a folyamatot. Megszakadt kapcsolatnál nem volt újrapróbálás. |
| F1 | **Az előre fizetett heti 10% kedvezmény fizetésre váró rendelésen** (a bejelentett hiba). | A feltétel, az online előrefizetés, nem teljesülhetett, mert nincs fizetés. A rendszer mégis megadta: a terv szerint „a fizetéssel válik véglegessé”, de ezt semmi nem ellenőrizte. A demóadat AF-2026-0419 rendelése is így készült. |
| F2 | Edző: egyetlen étkezést nem lehetett más napokra másolni, csak egész napot vagy egész étrendet. | Hiányzó kért funkció. |
| T1 | Tesztkörnyezet: a régi, legacy E2E-környezet indítószkriptje nem állította le az előző szervert. | Egy tesztsor rossz adatbázison futott. Ez nem alkalmazáshiba, javítva. |

---

## 3. Javított hibák

### P1 – régió

A `vercel.json` kapta a `"regions": ["fra1"]` beállítást: a függvények Frankfurtban futnak, ugyanott, ahol a Neon Preview-adatbázis.

### P2 – egykörös tranzakciónyitás (`src/server/db/context.ts`)

- A `begin`, a szerepkör- és azonosító-beállítás és a `set local role` **egyetlen** körben megy le.
- Az azonosítók csak pozitív egész számok lehetnek, különben hiba. A szerepkör rögzített listából jön, így nincs SQL-befecskendezési felület.
- Ugyanaz a jogosultsági modell marad: RLS, a szerepkörönkénti adatbázis-szerep és a kontextus.

### P8 – kapcsolatkezelés (`connect.ts`)

- Hibakezelő került a kapcsolatkészletre, és bekapcsolt a `keepAlive`.
- Ha a tranzakció nyitásakor a kapcsolat megszakad (nem adatbázis-hiba), a rendszer egyszer újrapróbálja új kapcsolaton.

### P3 – `signIn`

A jelszó-ellenőrzés változatlan: zárolás, hibás próbálkozások, időzítés elleni álhash. Sikeres belépéskor **egy** tranzakció rögzíti a belépést és hozza létre a munkamenetet. Belépés: 43 helyett 13 kör.

### P4 – admin áttekintés

14 számláló egyetlen lekérdezésben, ugyanazokkal a szűrőkkel.

### P5 – mennyiségek mentése

Egy tömeges `UPDATE … FROM (VALUES …)` lekérdezés. Az ételhez tartozás feltétele benne maradt.

### P6 – indexek

- A `0010_teljesitmeny_indexek.sql` migráció kizárólag `CREATE INDEX IF NOT EXISTS` utasításokat tartalmaz, nem romboló.
- Kipróbáltam meglévő adatokkal feltöltött adatbázison: az adatok változatlanok maradtak.

### P7 – azonnali visszajelzés

- Az admin-, edzői és konyhai menüpontok, valamint a listák részletlinkjei kattintáskor azonnal jeleznek: ikonpörgés vagy halvány pulzálás (Next 16 `useLinkStatus`).
- Nem tettem be töltőoldalt (`loading.tsx`). A React legalább kb. 300 ms-ig mutatná, így a gyors oldalakat lassítaná.
- A mentőgombok eddig is azonnal „Mentés…” állapotba váltottak.

### F1 – előre fizetett kedvezmény

A szabály: a kedvezmény **csak valódi előrefizetéssel** jár. Az online fizetés nincs bekötve, ezért ma egy rendelés sem jogosult. A beállítás helye: `src/lib/ordering/prepayment.ts`.

- **Szerver:** az ajánlatkérés és a rendelésleadás is elutasítja indoklással. Teljes, 5 napos hétre is. Teszt is ellenőrzi.
- **Felület:** az opció kiszürkítve, indoklással látszik, megtakarítást nem mutat. Az adatbázis nélküli előnézet ugyanígy működik.
- **Admin:**
  - a rendelés részletein jelzés („Előre fizetett kedvezmény fizetés nélkül”) jelenik meg minden korábban így rögzült, ki nem fizetett rendelésnél, magyarázattal;
  - **a rögzített ár nem változik**, és **adatot nem töröltem, nem írtam át**: a Neon Preview-adatbázisban lévő tesztrendelés érintetlen, az admin látja rajta a jelzést.
- **Demóadat:** új betöltéskor az AF-2026-0419 rendelés kedvezmény nélkül jön létre. Meglévő adatbázist ez nem módosít.

### F2 – étkezés másolása

- Az étkezéskártyán összecsukható „Másolás más napokra” vezérlő van.
- A szerver ellenőrzi, hogy az étrend az edzőé.
- A foglalt napot nem írja felül. A mennyiségeket és az adagszorzót megtartja.

### T1 – tesztkörnyezet

Az indítószkriptet javítottam. Az összes E2E-sor a saját környezetén fut.

---

## 4. Mi működik ténylegesen

Minden alábbi funkció **[DB]**: valóban az adatbázisba ment vagy onnan olvas.

### Admin

| Funkció | Ellenőrzés |
| --- | --- |
| Alapanyagok: létrehozás, szerkesztés, inaktiválás; beszerzési ár ártörténettel; tápérték; 14 allergén („hiányzik” ≠ „nincs benne”) | [AT] [E2E] |
| Receptek: létrehozás, tételek gramm-tartománnyal, jóváhagyás (hiányos allergénadattal elutasítva), keresztszennyeződés | [AT] [E2E] |
| Súlyos allergia: értékelés négy szem elvvel (az előkészítő nem hagyhatja jóvá) | [AT] [E2E] |
| Kínálatok és étlap: recept ára, önálló alapanyagok, edzőhöz rendelés | [AT] [E2E] |
| Edzők: létrehozás egyszer mutatott ideiglenes jelszóval, kötelező jelszócsere, felfüggesztés, jelszó-visszaállítás; ajánlókódok; edzői kuponok (25% felett elutasítva) | [AT] [E2E] |
| Vendégek: edző átrendelése kötelező indokkal, felfüggesztés | [AT] [E2E] |
| Árazási verziók: minimum rendelés, **csomagolási díj típusonként, kiszállítási díj címenként – adminból állítható**, ÁFA (üresen hagyható, nem találtam ki), aktiválás | [AT] [E2E] |
| Kockázati tájékoztató verziói (szöveg csak AGORA-tól) | [AT] [E2E] |
| Rendelések: keresés és szűrés; rendelési és fizetési állapot (csak a következő lépés); lemondás indokkal; visszatérítés; állapotnapló | [AT] [E2E] |
| Konyhai fiókok | [AT] |
| Értesítésnapló (Preview-ban semmi nem megy ki) | [AT] [E2E] |
| 3 adminfiók belépése | [E2E] |

### Edző

| Funkció | Ellenőrzés |
| --- | --- |
| Csak saját vendégek; szállítási cím és beszerzési ár nélkül; más vendégének oldala 404 | [AT] [E2E] |
| Étrend: létrehozás, szerkesztés, nap másolása, **étkezés másolása (új)**, teljes étrend másolása, adagszorzó, mennyiség, élő tápérték-összesítés, közzététel és visszavonás | [AT] [E2E] |
| Csak jóváhagyott AGORA-receptekből és -alapanyagokból, a megengedett mennyiségi tartományban | [AT] |
| Meghívó (Preview-ban nem küld), ajánlókód, kupon, rendelési információ | [AT] [E2E] |

### Vendég

| Funkció | Ellenőrzés |
| --- | --- |
| Regisztráció edzői kóddal és anélkül, belépés, profil, szállítási adatok | [AT] [E2E] |
| Allergiák, intoleranciák, kerülendő alapanyagok | [AT] [E2E] |
| Ma és Hét nézet | [E2E] |
| Rendelés: edzői étrendből és nyilvános étlapról, napok és étkezések egyenként; kosár, leadás, visszaigazolás; Rendeléseim és rendelésrészlet | [AT] [E2E] |
| 2 napos határidő, 4 héten belül; 2000 Ft minimum; árpillanatkép; szerveroldali árellenőrzés (hamisított ár hatástalan) | [AT] [E2E] |
| **Új:** a leadott rendelés ára nem változik új árazási verzió vagy alapanyagár után | [AT] |

### Allergénbiztonság

Minden sor **[AT]**.

| Szabály | [E2E] is |
| --- | --- |
| 14 allergén | |
| Allergénadat nélkül nincs jóváhagyás | igen |
| Keresztszennyeződés | igen |
| Súlyos allergiánál csak érvényes, két admin által jóváhagyott értékelés | igen |
| Allergiás ütközés tiltja a rendelést (adatbázis-szinten is) | igen |
| A kockázati tájékoztató elfogadását a rendszer rögzíti; súlyos allergiánál külön megerősítés kell | |
| Utólagos allergiaváltozás a jövőbeli tételeket ütközésként jelöli | igen |

### Konyha

Gyártási lista, napi rendelések, adagok, alapanyagigény nyersen és készen, csomagolási lista, címkék allergénjelöléssel, tételállapotok. A konyha csak a szükséges adatokat látja. [AT] [E2E]

---

## 5. Mi hiányzik [HIÁNY]

- **Online fizetés:** nincs szolgáltató, külön jóváhagyás nélkül nem integráltam. Emiatt az előre fizetett kedvezmény jelenleg nem választható.
- **Általános kedvezményszabályok admin-felülete:**
  - érintett szabályok: előre fizetett %, edzői ajánlás %, napi kedvezmény, összevonási mátrix;
  - a szabályok az adatbázisban vannak, de csak a kezdő adatbetöltés állítja őket. A D5 és D8 döntés nyitott;
  - az edzői kuponok adminból kezelhetők.
- **Valódi e-mail-küldés:** az értesítések naplóba kerülnek, szolgáltató nincs bekötve.
- **Fő admin jogosultság:** nincs, a 3 admin egyenrangú. Jogosulatlan hozzáférés nélkül megvalósítható: egy, csak az adatbázisban állítható „fő admin” jelző, és csak ő kezelhetné az adminfiókokat. Ez új jogosultsági szabály, ezért döntést igényel; nem találtam ki.
- **Rendeléseim, „Értékelés – hamarosan”:** jelölt helyőrző, nincs mögötte funkció.
- **AGORA ételfotók:** helyettesítő kép jelenik meg.
- **Hiányzó tartalmak:** ÁFA-kulcs, ÁSZF és adatkezelési tájékoztató, a kockázati tájékoztató végleges szövege. AGORA-tól, illetve a könyvelőtől várom; nem találtam ki őket.
- **Kapcsolat-újrapróbálás automata tesztje:** a megszakadt kapcsolat nem reprodukálható megbízhatóan, a kódot átnézéssel ellenőriztem.

---

## 6. Teljesítményproblémák (mért ok)

- **A fő ok a régióeltérés** (P1).
  - Ugyanaz a kód 90 ms körúton 10–15-ször lassabb, mint 2 ms-on.
  - Egy oldal 6–22, egy mentés 16–41 adatbázis-kör volt; ezt szorozta a 90 ms.
- **Kisebb okok:** a többkörös tranzakciónyitás, a redundáns lekérdezések (belépés, áttekintő, mennyiségmentés) és a hiányzó visszajelzés.
- **Rendben volt:**
  - a kliens JS: a legnagyobb darab 72 KB gzip, ez a React és a Next futtatókörnyezet;
  - a betűk saját tárhelyen;
  - a statikus fájlok (444 KB);
  - nem nyílik új kapcsolat kérésenként, a készlet meleg.
- **Tudatosan meghagytam:**
  - **Munkamenet-ellenőrzés minden kérésnél, mentés és újrarajzolás külön.** Szerveroldali cache a jogosultsági ellenőrzést gyengítené.
  - **Rendelésrészlet:** a tulajdonjog-ellenőrzés és az egészségügyi adatok hozzáférési naplója.

---

## 7. Optimalizációk

1. Frankfurti futási régió (`fra1`).
2. Egykörös tranzakciónyitás, újrapróbálás és hibakezelő a kapcsolatkészleten.
3. Egytranzakciós belépés (`signIn`).
4. Egylekérdezéses admin-áttekintő.
5. Tömeges mennyiségmentés.
6. 16 index.
7. Azonnali navigációs visszajelzés a menükben és a listalinkeken.

---

## 8. Sebesség előtte és utána

Formátum: **teljes idő / első látható visszajelzés / adatbázis-körök száma**. 3 ismétlés mediánja, production build.

**A két állapot:**

- **Előtte (90 ms):** a mostani Preview helyzete, Washington ↔ Frankfurt.
- **Utána, 2 ms:** a `fra1` régióval várható helyzet.

| Művelet | Előtte (90 ms) | Utána, 90 ms | Utána, 2 ms |
| --- | --- | --- | --- |
| 1. Bejelentkezés | 4149 / 4125 / 43 | 1411 / 1380 / 13 | **220** / 198 / 13 |
| 2. Adminoldalak közötti váltás | 980 / 972 / 10 | 632 / **42** / 6 | **97** / 39 / 6 |
| 3. Rendeléslista | 1104 / 1081 / 11 | 750 / 58 / 7 | **111** / 49 / 7 |
| 4. Rendelés részletei | 1758 / 1734 / 18 | 1400 / 1373 / 14 | **141** / 115 / 14 |
| 5. Alapanyagok | 1017 / 990 / 10 | 654 / 42 / 6 | **143** / 65 / 6 |
| 6. Receptek | 1096 / 1071 / 11 | 728 / 50 / 7 | **111** / 58 / 7 |
| 7. Edzői vendéglista | 1368 / 1350 / 14 | 1014 / 62 / 10 | **118** / 51 / 10 |
| 8. Étrendszerkesztő | 2107 / 2075 / 22 | 1771 / 1737 / 18 | **145** / 114 / 18 |
| 9a. Vendég: Hét | 1237 / 88 / 12 | 899 / 92 / 8 | **432** / 92 / 8 |
| 9b. Vendég: Ma | 1256 / 98 / 17 | 878 / 97 / 11 | **423** / 92 / 11 |
| 10a. Mentés: alapanyag | 2378 / 73 / 25 | 1860 / 62 / 18 | **135** / 57 / 18 |
| 10b. Mentés: rendelésállapot | 2841 / 39 / 31 | 2335 / 37 / 25 | **223** / 39 / 25 |
| 10c. Mentés: étrend-mennyiségek | 3849 / 40 / 41 | 2851 / 45 / 31 | **214** / 34 / 31 |
| 10d. Mentés: allergiák | 1824 / 32 / 20 | 1321 / 35 / 16 | **122** / 31 / 24 |

**Megjegyzések:**

- **4. és 8. sor:** a listalinkek töltésjelzését a mérés után kötöttem be; azóta ezek is azonnal jeleznek.
- **9a és 9b (kb. 430 ms):** ez a jóváhagyott vendégvázlat (skeleton) legalább kb. 300 ms-os megjelenési ideje. A szerver kb. 80 ms alatt válaszol.
- **Ami még hozzájön a valós Preview-n:**
  - Vercel hidegindítás;
  - a Neon ingyenes csomagjánál az 5 perc tétlenség után elalvó adatbázis felébredése: az első kérés 0,5–1 s-mal több (10. pont).
- **Ellenőrzés a telepítés után:** a Vercel projekt Functions beállításánál a régiónak `fra1`-nek kell lennie.

---

## 9. Tesztek és eredmények

A tesztek ebben a körben futottak, a végső kódon.

### Egység- és adatbázistesztek

| Teszt | Eredmény |
| --- | --- |
| Vitest, PGlite: 20 fájl | **228/228** |
| PostgreSQL 16, Neonhoz hasonló tulajdonos és szerepkörök: 14 adatbázistesztfájl, mindegyik friss adatbázison | **167/167** |
| Ebből új teszt | `signIn`; előre fizetett kedvezmény elutasítása; árpillanatkép változatlansága árazás- és alapanyagár-változás után; étkezés másolása (más edző elutasítva) |

### Böngészős E2E

Production build, helyi PostgreSQL 16, minden sor friss adatbázison.

| Sor | Mit ellenőriz | Eredmény |
| --- | --- | --- |
| e2e-full-flow | Teljes folyamat, jogosulatlan hozzáférés, hamisított kérés | **16/16** |
| e2e-order | Vendégrendelés mobilon és asztalin, étrend és étlap, kupon, edzői ajánlás | **20/20** |
| e2e-allergy | Allergiák, ütközés jelölése, utólagos változás | **7/7** |
| e2e-admin-orders | Állapotok, fizetés, lemondás, mobil | **14/14** |
| e2e-kitchen | Gyártás, csomagolás, címkék, hozzáférés | **9/9** |
| e2e-trainer5 | Edzői hiányosságok, közzététel és visszavonás | **5/5** |
| e2e-notify | Értesítések, semmi nem megy ki. Az e2e-order után fut, ugyanazon az adatbázison, mert annak rendeléseit is ellenőrzi | **10/10** |
| e2e-demo | Mind a 4 szerepkör demóadattal | **35/35** |
| e2e-admin | Alapanyag, recept, négy szem elv, kínálat, edző, kupon, árazás, tájékoztató | **21/21** |
| e2e-edzo | Edzői felület | **13/13** |
| e2e-guestfood | Vendég az edzői étrenddel, meghívó | **4/4** |
| Új funkciók | Letiltott előre fizetett opció; admin jelzés (kifizetettnél nincs); menüjelzés; étkezés másolása az adatbázisba | **5/5** |

**Az e2e-demo konzolüzenete:** az egyetlen 404-es konzolüzenet szándékos. Azt ellenőrzi, hogy az edző nem nyithatja meg más edző vendégét.

### Mobil

| Ellenőrzés | Eredmény |
| --- | --- |
| Vízszintes görgetés | Nincs sehol (390 / 768 px, iPhone- és Android-méretek). |
| Vezérlők mérete | Minden legalább 24 px (WCAG 2.2 AA). Tájékoztatásul: a sűrű szerkesztőkben vannak 44 px-nél kisebb vezérlők. |

### Minőség

`eslint`: tiszta. `tsc`: tiszta. `next build`: sikeres.

---

## 10. Döntésre vár

1. **Neon csomag.** Az ingyenes csomag 5 perc tétlenség után leállítja az adatbázist, az első kérés lassabb. Fizetős csomag vagy az „always on” beállítás kell hozzá. Nem változtattam rajta.
2. **Régió Productionben.** A `vercel.json` `fra1` beállítása a `main` ágba olvasztás után Productionre is érvényes lesz. A Production-adatbázisnak is Frankfurtban kell lennie, ezt egyeztetni kell.
3. **Előre fizetett kedvezmény:**
   - Melyik fizetési szolgáltató legyen?
   - Az admin által „fizetve” állapotúra állított banki átutalás jogosít-e a kedvezményre? A terv „online előrefizetést” mond.
   - Mi legyen a Preview-ban már rögzült, megjelölt tesztrendeléssel? Az ár nem változott, a döntés az adminé.
4. **Kedvezményszabályok:**
   - legyen-e admin-felületük;
   - a napi kedvezmény (D5) és az összevonás (D8) részletei.
5. **Fő admin jogosultság:** kell-e, és pontosan mit kezelhet.
6. **Díjak:** a csomagolási és szállítási díj **tényleges összegeit** az adminban kell beállítani. A rendszer kész rá, összeget nem találtam ki.
7. **Tartalom:**
   - ÁFA-kulcs (könyvelő);
   - ÁSZF és adatkezelési tájékoztató;
   - a kockázati tájékoztató végleges szövege;
   - e-mail-szolgáltató;
   - ételfotók;
   - kell-e „Értékelés” funkció.

---

## 11. Ami a valódi induláshoz kell

1. Fizetési szolgáltató és a hozzá tartozó jogi szövegek (ÁSZF, elállás, számlázás), külön jóváhagyással.
2. E-mail-szolgáltató a feladó domain hitelesítésével (SPF, DKIM). A DNS-beállításokhoz most nem nyúltam.
3. Valódi árak, díjak és ÁFA az adminban; a kockázati tájékoztató végleges szövege.
4. Production-adatbázis Frankfurtban, fizetős Neon-csomaggal, mentéssel és visszaállítási próbával. Production környezeti változók.
5. Adatvédelem: az allergia egészségügyi adat, kifejezett hozzájárulás és adatvédelmi hatásvizsgálat kell hozzá. Hozzáférési napló van.
6. Hibafigyelés és naplózás (pl. Vercel Observability), terheléses próba.
7. Próba valódi eszközökön (iPhone, Android), valódi felhasználókkal, a Preview-n.
8. A meglévő agoraetteremeskavezo.hu weboldalt nem érintettem. A domain bekötése külön lépés, döntés után.
