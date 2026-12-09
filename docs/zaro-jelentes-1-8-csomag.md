# Záró jelentés – teljes körű fejlesztési megbízás (1–8. csomag)

Ág: `claude/loving-hamilton-16yzzq`. A `main` ág, a Production környezet, az AGORA éttermi weboldal és annak
DNS-e érintetlen. Merge nem történt. Fizetés nincs bekötve, külső fizetős szolgáltatás nincs aktiválva, valódi
címre e-mail nem ment ki. Titkos kulcs, jelszó vagy adatbázis-hitelesítő adat nem került a kódba vagy a naplókba.

A három adminfiók jogosultságai nem változtak: az adminfiókok oldalán továbbra is csak olvashatók. Új kezelési
lehetőség csak a konyhai fiókoknál van.

Minden migráció (0005–0009) nem destruktív: oszlopot vagy táblát nem töröl, meglévő adatot nem ír át. Egy már
feltöltött adatbázison kipróbálva a meglévő rendelések, felhasználók és étrendek megmaradtak.

## 1. Mit építettem meg

| Csomag | Tartalom | Commit |
| --- | --- | --- |
| 1. Rendelés (4d) | Valódi rendelés PostgreSQL-be: étrendből és/vagy étlapról, étkezésenként egy étel, 2 napos határidő, 2000 Ft minimum, szerveroldali ár (DB-ből) és kedvezmény/kupon/ajánlói kód, árpillanatkép tételenként, kockázati tájékoztató elfogadása, visszaigazolás, Rendeléseim tételekkel | `aaf7299`, `92c6a66` |
| 2. Allergia | Vendég saját felülete: 14 allergén súlyossággal, kerülendő alapanyagok; csak egészségügyiadat-hozzájárulással menthető; mentés után a jövőbeli étkezések újraellenőrzése, ütközők jelölése | `307a864` |
| 3. Admin | Rendeléslista szűrőkkel, rendelésrészlet, állapotváltás (adatbázis-szinten védett átmenetekkel), lemondás okkal, kézi fizetési állapot, napló; vendégkeresés, vendégprofil, felfüggesztés; teendők az áttekintésen | `7441fdf` |
| 4. Konyha | `agora_kitchen` szerepkör táblahozzáférés nélkül; napi gyártás (csak visszaigazolt rendelés), alapanyagigény, csomagolási lista, adagonkénti címke; konyhai fiók kezelése az adminból | `2eb66b5` |
| 5. Edzői hiányosságok | A szállítási cím adatbázis-szinten is csak a vendégé (az edző SQL-ből sem olvashatja); meghívókódos regisztráció; az edzői kupon más vendégnek beválthatatlan | `a0213a7` |
| 6. Értesítések | Kimenő sor (outbox) adatbázis-triggerekkel; szolgáltatófüggetlen kézbesítés, jelenleg csak Preview mód (semmi nem megy ki); jelszó-visszaállítás; edzői meghívó e-mailben; admin értesítésnapló | `d7ec339` |
| 7. Mobil | 16 px-es mezők érintőképernyőn (iOS nem nagyít rá), 24 px alatti érintési célok megnagyobbítva a megjelenés változtatása nélkül | `919277f` |
| 8. Regresszió | Teljes vendégfolyamat e2e-teszt; a hat újabb DB-tesztfájl valódi PostgreSQL-en is fut; régi e2e-csomagok frissítése | `2901913` + ez a jelentés |

Új oldalak:
- Vendég: `/rendeles` (élő), `/rendeleseim/[szám]`, `/profil/allergiak`, `/elfelejtett-jelszo`, `/jelszo-visszaallitas`.
- Admin: `/admin/rendelesek`, `/admin/rendelesek/[id]`, `/admin/vendegek/[id]`, `/admin/fiokok`, `/admin/ertesitesek`.
- Konyha: `/konyha`, `/konyha/csomagolas`, `/konyha/cimkek`.

## 2. Mi működik ténylegesen, és mi kerül az adatbázisba

Mindent valódi PostgreSQL 16-on, Neon-szerű jogosultságokkal (tulajdonos + `agora_app` / `agora_staff` /
`agora_kitchen` szerepkörök, kényszerített RLS) böngészőből kipróbáltam.

| Funkció | Működik | Adatbázisba ment |
| --- | --- | --- |
| Regisztráció, belépés, kilépés, kötelező jelszócsere | igen | `users`, `sessions` (csak token-hash) |
| Jelszó-visszaállítás | igen (Preview: a levél csak a naplóban látszik) | `password_resets` (csak hash, 60 perc, egyszer használható), `audit_log` |
| Allergiák, intoleranciák, kerülendők | igen | `customer_allergies`, `customer_dislikes`, `consents` (hozzájárulás verzióval és időponttal) |
| Rendelés leadása | igen | `orders`, `order_items` (ár, forrás, étel pillanatképe), `order_status_history`, `risk_acknowledgements` (tájékoztató-elfogadás) |
| Admin állapotváltás, lemondás, fizetési állapot | igen | `orders`, `order_items`, csak bővíthető állapotnapló |
| Vendég felfüggesztése / újraaktiválása | igen | `users.active`, munkamenetek törlése, `audit_log` |
| Konyhai gyártás, csomagolás, címkék | igen | csak olvas (SECURITY DEFINER függvényeken át) |
| Konyhai fiók létrehozása, letiltása, új jelszó | igen | `users`, `audit_log` |
| Edzői meghívó e-mailben | igen (Preview) | `notifications` (napi 20 / címenként 1 korlát) |
| Értesítések (regisztráció, leadás, állapot, lemondás, étrend közzététele) | igen, Preview módban | `notifications` (állapot: `elfogva`, semmi nem ment ki) |
| Fizetés | **nincs** (kérésre nem készült) | csak kézi fizetési állapot |

## 3. Tesztek és eredmények

### Statikus ellenőrzés és build
- `tsc --noEmit`: hiba nélkül.
- `eslint .`: hiba nélkül.
- `next build`: sikeres.
- Előnézet mód adatbázis nélkül: a fő vendégoldalak 200-zal, mintaadatokkal betöltenek (változatlanul működik).
- Vercel Preview: a 2–7. csomag commitjainak telepítése sikeres (a GitHub-állapot szerint). A Preview-build minden telepítéskor magától
  migrálja a külön Preview-adatbázist.

### Egység- és adatbázistesztek (vitest)
- PGlite-on: **224 / 224** sikeres, 20 fájlban.
- Valódi PostgreSQL 16-on, Neon-szerű tulajdonossal, fájlonként friss adatbázison: **163 / 163** sikeres. Ez mind
  a 14 adatbázisos tesztfájl. A maradék 6 fájl tiszta logikai teszt (árazás, kedvezmény, naptár), adatbázis nélkül.

### Böngészős végponttól végpontig tesztek (Playwright, PostgreSQL 16, mindegyik friss adatbázison)

| Csomag | Mit ellenőriz | Eredmény |
| --- | --- | --- |
| Teljes rendelési folyamat | regisztrációtól a konyháig, hibás bemenetekkel és jogosulatlan hozzáféréssel (lásd lent) | **16 / 16** |
| Rendelés | étrend + étlap, határidő, kupon, áttekintés, leadás, újratöltés, súlyos allergia, más vendég rendelése | **20 / 20** |
| Allergia | mentés, újraellenőrzés, ütközők jelölése, szűrés a rendelésnél | **7 / 7** |
| Admin rendeléskezelés | lista, szűrés, állapotváltás naplóval, lemondás, fizetési állapot, felfüggesztés, konyhai fiók, mobil | **14 / 14** |
| Konyha | gyártás, csomagolás, címkék, hozzáférési határok, mobil és tablet | **9 / 9** |
| Edzői hiányosságok | meghívókód, cím elrejtése, étrend visszavonása | **5 / 5** |
| Értesítések | sor, jelszó-visszaállítás, napló, meghívó, hozzáférés, mobil | **10 / 10** |
| Demó (Preview-adatok) | mindhárom szerepkör minden fő oldala, tiltott hozzáférések | **35 / 35** |
| Admin (4b, eredeti környezetében) | alapanyag, recept, négy szem elve, kínálat, edző, árazás, tájékoztató, hamisított kérés | **21 / 21** |
| Edzői felület (4c, eredeti környezetében) | vendégeim, étrendszerkesztő élő összesítővel, másolás, közzététel, hamisított kérés | **13 / 13** |
| Vendég étele és meghívólink | később felvett alapanyag a vendégnél, meghívólink | **4 / 4** |
| **Összesen** | | **154 / 154** |

Mobilaudit: 41 oldal × 6 méret (iPhone SE, iPhone 14 Pro Max, Galaxy S8, Pixel 7, iPad, asztali) = **246 nézet,
probléma nincs**. Nincs vízszintes görgetés, nincs 24 px alatti érintési cél, és nincs olyan mező, amelyre az iOS
ránagyítana. Tájékoztatásul: 116 telefonos nézetben vannak 44 px-nél kisebb (de legalább 24 px-es) vezérlők. Ez az
Apple ajánlása, a WCAG 2.2 AA minimuma 24 px.

Böngészőhiba egyik csomagban sem volt. Kivétel a demócsomag egyetlen szándékos 404-e: az edző nem nyithatja meg más
vendégét.

Az értesítési csomag a rendelési csomag két rendelésére épül, ezért közvetlenül utána, ugyanazon az adatbázison fut.

### A kért teljes rendelési folyamat (vendégként), tényleges eredményekkel
1. **Regisztráció:**
   - hibás adatokkal elutasítva;
   - helyesekkel létrejön, és a vendég a `/vezerlopult` oldalra kerül.
2. **Belépés:**
   - rossz jelszó elutasítva;
   - helyessel belép.
3. **Allergia:** tojásallergia megadva, az adatbázisban `tojas:allergia`.
4. **Útvonal:** étrend nélkül a „Rendelés az étlapról” út nyílik; üres kosárral a Tovább gomb letiltva.
5. **Hibás dátum:** a holnapi nap (2 napon belül) nem választható.
6. **Allergénütközés:** a tojásos étel nem választható, az ok kiírva.
7. **Ételek:** 3 étel kiválasztva (reggeli, ebéd, vacsora).
8. **Kosár:** a szerver ellenőrzi; az áttekintésen a végösszeg **9 960 Ft**.
9. **Tájékoztató:**
   - elfogadás nélkül nem adható le;
   - elfogadással leadva, a rendelésszám **AF-2026-1001**.
10. **Adatbázis:**
    - állapot `leadva`, végösszeg 9960 Ft;
    - tételek árpillanatképpel: reggeli 2290, ebéd 3490, vacsora 3190 Ft, forrás: étlap;
    - a tájékoztató elfogadása rögzítve.
11. **Újratöltés után** megvan, és a Rendeléseim listában szerepel.
12. **Admin:** látja a rendelést és a vendég allergiáját, majd visszaigazolja.
13. **Konyha:**
    - 3 étel, 1 csomag „Folyamat T.” néven, 3 címke;
    - cím és ár nem látszik.
14. **Vendég:** látja az új állapotot. Három értesítés került a sorba (regisztráció, leadás, állapotváltás), mind
    `elfogva`, vagyis nem ment ki.
15. **Jogosulatlan hozzáférés:**
    - a vendég nem éri el az admin, konyha és edző oldalakat;
    - a konyha nem éri el a rendelést;
    - a másik vendég „nem található” oldalt kap;
    - kijelentkezve a fiókoldalak a belépésre visznek.
16. **Hamisított kérés:**
    - a böngészőből küldött ár vagy összeg nem számít;
    - rendelés nem jött létre;
    - az árat a szerver számolja.

## 4. Talált és javított hibák

Alkalmazáshibák:
- **Edzői adatvédelem:** az `agora_app` szerepkör (vendég és edző közös adatbázis-szerepköre) SQL-szinten olvashatta
  a rendelések szállítási címét. A felület nem mutatta, de egy hibás lekérdezés kiadhatta volna. A 0008 migráció
  elveszi az oszlopjogot; a vendég a saját címét egy ellenőrző függvényen át kapja. Teszt igazolja.
- **Konyhai fiók új jelszava:** nem került be a naplóba. Javítva: `jelszo_visszaallitas` bejegyzés, és minden
  munkamenet megszűnik.
- **Mobil:** iOS Safari ráközelített a 16 px-nél kisebb mezőkre. 24 px alatti érintési célok voltak a lépésjelzőn,
  a belépési és jelszóoldalak linkjein, a jelölőnégyzeteken, a lenyitható részeken és az étrendszerkesztőben.
  Javítva a megjelenés változtatása nélkül.

A regresszió során a régi tesztekben elavult elvárásokat találtam. Ezek nem alkalmazáshibák, a teszteket frissítettem:
- az edző a `/edzo` oldalra érkezik (régebben `/kezelofelulet`);
- a Ma oldal szövege étrend nélkül megváltozott;
- a napfüggő menü;
- a Rendeléseim dátumformátuma.

## 5. Mi maradt hátra (jóváhagyás nélkül is folytatható, de ebben a körben nem készült el)

- **Fizetés:** kérésre nem készült. Online fizetés, fizetési visszaigazolás és automatikus visszatérítés nincs; az
  admin kézzel rögzíti a fizetési állapotot.
- **Valódi e-mail-küldés:** szolgáltató nélkül nem lehetséges. A kézbesítő réteg kész, egy új transport bekötése
  kis munka.
- **Többnapos rendelés állapota:** csak rendelésszinten követhető, napi bontásban nem.
- **Vendégértékelés** („Hogy ízlett?”): a felületen „hamarosan” jelzéssel szerepel.
- **Feltöltött étrendek tárolása:** továbbra is az A/B/C tárolási döntésre vár.

## 6. Jóváhagyásodat igénylő döntések

1. **Fizetési szolgáltató kiválasztása és bekötése:** ezt külön döntésre hagytad.
2. **Előre fizetett heti kedvezmény online fizetés nélkül:** most a vendég kérheti, és a szerver a heti feltételt
   ellenőrzi. A tényleges előrefizetést azonban fizetés nélkül nem lehet ellenőrizni. Kérdés: maradjon így, vagy a
   fizetés bekötéséig legyen kikapcsolva?
3. **ÁFA-kulcsok:** ÁFA nélkül az alapanyag-alapú árazás nem aktiválható (szándékos védelem). Kérlek, add meg az
   érvényes kulcsokat, vagy hagyd jóvá a könyvelővel egyeztetett értékeket.
4. **E-mail-szolgáltató** (fizetős lehet, ezért nem aktiváltam). Addig Preview módban az admin értesítésnaplóban a
   jelszó-visszaállító link látható. Valódi küldés után ez a link automatikusan törlődik a naplóból.
5. **Jogi szövegek:**
   - ÁSZF, adatkezelési tájékoztató;
   - a kockázati tájékoztató végleges szövege (D14 f);
   - az egészségügyi hozzájárulás visszavonásának menete;
   - az étterem valódi címe az átvételhez.
6. **Konyhai szabályok:**
   - a `leadva` (még vissza nem igazolt) rendelés a gyártásban nem szerepel, csak külön jelezve;
   - a konyha rövid vendégnevet és súlyos allergént lát;
   - konyhai fiókot csak admin hoz létre.

   Ha ez így megfelel, nincs teendő.
7. **Admin állapotfolyamat:** most csak előre léphet (visszalépés nincs), lemondás okkal. Ha visszalépésre is szükség
   van, az üzleti szabály, ezért nem döntöttem róla.
8. **Főadminisztrátori szerep:** a három admin egyenrangú. Külön főadmin-jogosultság nincs bevezetve; a meglévő
   jogosultságokat nem írtam át.
9. **Több étrend egyidejű rendelése** és az **árazási kihozatal (yield)** kezelése: üzleti döntést igényel.

## 7. Hogyan próbálható ki

- **Preview:** a `claude/loving-hamilton-16yzzq` ág Vercel Preview-telepítése, külön Preview-adatbázissal.
  Demófiókok (jelszó: a Preview `DEMO_PASSWORD` értéke):

  | Szerepkör | Fiók |
  | --- | --- |
  | Admin | `admin@example.hu`, `admin2@example.hu`, `admin3@example.hu` |
  | Konyha | `konyha@example.hu` |
  | Edző | `szabo.daniel@example.hu` |
  | Vendég | `kovacs.eszter@example.hu`, `toth.bence@example.hu`, `nagy.reka@example.hu` |

- **Helyben:**
  1. `npm run db:migrate`;
  2. `npm run db:seed`;
  3. `npm run dev`.

  Adatbázis nélkül az Előnézet mód (mintaadatok) változatlanul működik.
