# Allergén- és keresztszennyeződési jelzések – teljes adatút (2026-12-14)

## A hiba

A „nyomokban tartalmazhat” kockázatot eddig **csak recepthez** lehetett rögzíteni (`recipe_cross_contact`).
A recept nélküli étrend-étkezések ilyen jelzést sehol nem kaptak: sem a konyhán, sem a címkén, sem a
vendégnél, sem az admin rendelésnézetében. Ide tartozik a feltöltött minta-étrend mind a 35 étkezése is.

Reprodukálva a demóadaton:

- Az AF-2026-0412 recept nélküli hummusza a konyhán csak ennyit mutatott: „Zeller, Szezámmag”.
  Nem volt mellette sem nyomokban-sor, sem jelzés arról, hogy nincs felmérve.
- Az AF-2026-0421 receptes hummuszánál ugyanakkor megjelent a „Nyomokban: Diófélék”.

Az összetevőként tartalmazott allergének (az alapanyagok adataiból) recept nélkül is helyesek voltak. A hiba
csak a keresztszennyeződést érintette.

## Javítás rétegenként

### Adatbázis – `drizzle/0014_alapanyag_keresztszennyezodes.sql`

A migráció nem destruktív: meglévő adatot nem módosít.

- **Új tábla: `ingredient_cross_contact`.** Az alapanyag saját „nyomokban” vagy „nem azonosított” kockázatát
  tárolja forrással, indoklással, rögzítővel és időponttal; alapanyagonként és allergénenként egy sort.
  Minden étel örökli, amely az alapanyagot tartalmazza, akár recepthez kötött, akár nem.
- **Jogosultságok:**
  - FORCE RLS van a táblán.
  - Írni csak az admin (és a rendszer) tud.
  - A vendég és az edző csak a kockázatot olvashatja (`ingredient_id`, `allergen`, `risk`, `source`), az
    indoklást és a rögzítőt nem.
  - A konyhának nincs táblajoga.
- **Trigger.** A bejegyzés bármilyen változásakor:
  - visszavonódik az adott allergénre minden olyan recept súlyos allergiás kockázatértékelése, amely az
    alapanyagot tartalmazza;
  - a változás bekerül az `audit_log`-ba.

  Ez ugyanúgy működik, mint a receptszintű bejegyzésnél. A visszavont értékelés a bejegyzés törlése után sem
  éled újra.
- **Konyhai függvény.** A `kitchen_ingredients()` egy új `traces` oszlopot ad vissza. Ugyanazok a jogai:
  csak a konyha és az admin hívhatja.

A demóadatba nem kerültek kitalált beszállítói adatok. A valódi bejegyzéseket az AGORA-nak kell rögzítenie
az admin felületen, a beszállítói specifikációk alapján.

### Szerver

- **`src/server/dal/cross-contact.ts`:** egy közös forrás mindenkinek. A „nyomokban” lista a recept és az
  alapanyagok bejegyzéseinek uniója, a ténylegesen tartalmazott allergének nélkül.
- **Konyha (`kitchen.ts`):**
  - A rendelésben tárolt adag (`items_snapshot`) alapanyagai alapján dolgozik, tehát azt látja, amit valóban
    elkészít.
  - A „nyomokban” lista recepttel és recept nélkül is teljes.
  - Új jelző: `crossContactUnassessed`. Recept nélküli ételnél a konyhai folyamat keresztszennyeződését senki
    nem mérte fel.
- **Vendég (`orders.ts`):** a „Nyomokban tartalmazhat” lista és a figyelmeztetés az alapanyagok bejegyzéseit
  is tartalmazza.
- **Edző és MI-tervező (`trainer-diets.ts`, `ai-plan.ts`):** a `judge` szabály a nem súlyos allergiánál
  recepttől függetlenül figyelmeztet az alapanyag „nyomokban” bejegyzésére is. A súlyos allergia szabályai
  nem változtak:
  - recept nélküli étel soha nem adható;
  - receptes étel csak érvényes, jóváhagyott értékeléssel adható.
- **Admin rendelésnézet (`admin-orders.ts`):**
  - A tétel-figyelmeztetések a rendelésben tárolt adagot is vizsgálják, receptes tételnél a recept jelenlegi
    összetevőivel együtt. Ez szigorúbb, mint korábban.
  - Új figyelmeztetések: az alapanyag-szintű nyomok, és allergiás vendég recept nélküli ételénél a „konyhai
    keresztszennyeződés nincs felmérve”.
- **Admin MI-kínálat:** a „Nyomokban” oszlop az alapanyagoktól örökölt kockázatokat is mutatja.

### Felület

- **Konyha – Gyártás.** Az „Ételek” táblában:
  - „Nyomokban: …” a recept és az alapanyagok bejegyzéseiből;
  - recept nélküli ételnél a „nem recepthez kötött – a konyhai keresztszennyeződés nincs felmérve” jelzés.
- **Konyha – Címkék.**
  - A „Nyomokban tartalmazhat” sor az alapanyagok bejegyzéseit is tartalmazza. Ez a meglévő címkeszöveg,
    új jogi szöveg nem került rá.
  - Recept nélküli ételnél egy csak képernyőn látható konyhai jelzés jelenik meg. Nyomtatáskor nem kerül a
    vendég címkéjére.
  - A címkék fölött összesítő figyelmeztetés látszik.
- **Admin – Alapanyag oldal.** Új „Keresztszennyeződés (nyomokban tartalmazhat)” szakasz: rögzítés,
  felülírás és törlés, a recept-bejegyzéssel azonos űrlappal.
- **Admin – Recept oldal.** Megjelenik „Az összetevőktől örökölt »nyomokban«” sor.

## Frissítés 2026-12-16: a jelzés a vendégnél és a címkén, egy közös ítélet, újraellenőrzés

A 2026-12-14-i változatban a „nincs felmérve” jelzés szándékosan csak a konyhán és az adminban látszott. Az AGORA
2026-12-16-án kérte, hogy a vendégnél és a nyomtatott címkén is jelenjen meg. A szöveg egy helyen van:
`src/lib/allergen-warnings.ts`.

### A jelzés a vendégnél és a címkén
- **Vendég – rendelés.** Recept nélküli ételnél az étel részletei (`DishDetails`, `data-unassessed`) kiírják:
  „Ez az étel nem recepthez kötött, ezért a konyhai keresztszennyeződési kockázatát nem mérték fel…”. Allergiás
  vagy intoleranciás vendégnél a napi sor (`data-row-warning`) és a rendelés áttekintése
  (`data-order-warnings`) is jelzi.
- **Vendég – Hét és Ma nézet, étkezés részletei.** Ugyanez a blokk (`AllergenFacts`) jelenik meg: allergének,
  „Nyomokban tartalmazhat”, „nincs felmérve”, a vendég allergiája miatti tiltás. Az étkezéskártyán tiltott ételnél
  „Allergiád miatt nem rendelhető” sor látszik.
- **Nyomtatott címke** (`/konyha/cimkek`, `data-label-unassessed`). Nyomtatásban is látszik:
  „Keresztszennyeződési kockázat: nincs felmérve (nem recepthez kötött étel).”

### Egy közös ítélet minden felületen – `src/server/dal/meal-safety.ts`
Korábban a vendég rendelési nézete, az edző, az MI-tervező és az admin külön kódrészlettel számolta az
allergiaütközést. Most egy függvény dönt (`judge`, `mealSafety`), és ugyanazt adja:
- a vendég rendelési folyamatának (`orders.ts`);
- a vendég Hét és Ma nézetének, az edző és az admin étrendnézetének (`customer.ts` `loadDiet`);
- az edzői szerkesztőnek (`trainer-diets.ts`) és az MI-tervezőnek (`ai-plan.ts`).

A `meal-safety.test.ts` ellenőrzi, hogy a négy nézet ítélete ugyanaz, és egy alapanyag allergénváltozása mindegyikben
letiltja az ételt.

### Adatbázis-szabályok
- **`0015_allergen_ujraellenorzes.sql`** – a leadott rendelések újraellenőrzése:
  - egy alapanyag allergénjének, egy jóváhagyott recept összetevőinek vagy egy súlyos allergiás értékelésnek a
    változásakor a jövőbeli aktív tételek újra ellenőrződnek, és ütközésnél `allergia_utkozes` állapotba kerülnek
    (naplózva: `allergia_ujraellenorzes`);
  - az ütközés vizsgálata a rendelésben tárolt adag és a recept jelenlegi összetevőinek unióján fut;
  - ütköző tétel nyers SQL-lel sem állítható vissza aktívra.
- **`0016_etrend_kozzetetel_ellenorzes.sql`** – étrend csak akkor tehető közzé (`jovahagyva`), ha minden étkezése
  adható a vendégnek. Ez az edzői, az MI-s és a nyers SQL-es közzétételre egyaránt vonatkozik.
- **`0017_allergen_naplo.sql`** – naplózás: egy alapanyag allergénlistájának változása (`ingredient_allergens`) és
  egy jóváhagyott recept összetevőinek változása (`recipe_items`) az `audit_log`-ba kerül. A napló rögzíti, ki,
  milyen szerepben, mikor és mit változtatott, a régi és az új értékkel.

- **`0018_recept_visszavonas_visszatartas.sql`** (2026-12-18) – visszavont vagy módosított recept:
  - a jóváhagyott étrend étkezése nem rendelhető, ha a receptjét visszavonták vagy az étrend összeállítása óta
    megváltozott (`app_diet_meal_problem`); ilyen étrend nem tehető közzé;
  - a visszavont recept mai és későbbi aktív tételei `recept_visszavonva` állapotba kerülnek, a konyha nem gyártja
    őket (naplózva: `recept_visszavonas`);
  - minden visszatartás és döntés az `order_item_holds` táblába kerül; feloldás csak indoklással, allergiaütközésnél
    csak megszűnt ütközéssel, visszavont receptnél csak újra jóváhagyott recepttel; a leadott tétel tartalma és ára
    nem írható át.
- **`0019_visszatartas_kezeles.sql`** – az admin feloldhatósági ellenőrzése (`app_hold_release_problem`), a
  visszatartás és a döntés naplózása.
- **`0021_recept_allapot_naplo.sql`** – a recept minden állapotváltása (jóváhagyás, visszavonás, ki-be kapcsolás)
  naplózva.

### Szándékosan nem változott
- A súlyos allergia szabályai, a „nyomokban” értelmezése és a címke többi szövege.
- Recept nélküli ételhez a rendszer nem talál ki keresztszennyeződési adatot. A valódi bejegyzéseket az AGORA-nak
  kell rögzítenie a beszállítói specifikációk alapján.

## Frissítés 2026-12-22: független újraellenőrzés

Az allergénszabályokat **nem** lazítottam. Új szabályt nem vezettem be. Allergénadatot nem találtam ki.

Új, független ellenőrzések: az eredményt nem az alkalmazás saját ítéletével, hanem külön SQL-lekérdezéssel vetik
össze.

**MI-tervező** (`ai-plan-matrix.test.ts`). Minden generált, cserélt és újragenerált étel ellenőrzése:
- jóváhagyott, aktív recept az aktív MI-kínálatból;
- nincs benne a vendég allergénje (alapanyag szerint);
- nincs hiányzó allergénadatú alapanyag;
- súlyos allergiánál csak két admin által jóváhagyott felmérésű recept;
- a „nyomokban” figyelmeztetés egyezik az adatbázisban rögzített kockázattal.

**Hal és dió allergia:**
- generálás;
- minden felajánlott csere;
- halas étel cseréje (elutasítva);
- étkezés és nap újragenerálása többször.

**Súlyos mustárallergia:**
- felmérés nélkül nincs terv;
- felméréssel csak felmért recept;
- felméretlen csere elutasítva.

**Visszavont recept:** nem ajánlott, csere elutasítva, aktiválás elutasítva. Újra jóváhagyva ismét választható.

**Admin ételcsere** (`e2e-e`, `security-sweep.test.ts`):
- a jelöltlistában csak a vendégnek biztonságos étel szerepel (a mandulás zabkása Bence dióallergiája miatt
  tiltott);
- az adatbázis a cserénél újra ellenőriz.

**Konyha:** a konyhai függvény kimenetében nincs cím, elérhetőség vagy fizetési adat (teszt ellenőrzi). A lemondott
és a visszatartott sor nem kerül a gyártási listára.

**Gyorsítótár nincs.** A teljesítményjavítás az allergiákat és a kerülendőket egy lekérdezésbe vonta össze
(`guestFacts`). Ugyanazokat a sorokat adja, ugyanabban a tranzakcióban, minden kérésnél frissen.

**Az AGORA feladata:** a beszállítói allergén- és „nyomokban” adatok és a súlyos allergiára alkalmasság felmérése.
A rendszer ezeket csak kezeli, nem pótolja.

## Tesztek

- **`src/server/dal/__tests__/cross-contact.test.ts`** (12 teszt, PGlite és PostgreSQL 16). Ellenőrzi:
  - a jogosultságokat (vendég, edző, konyha, admin);
  - a naplózást;
  - a konyhai gyártási lapot és a címkét recept nélküli és receptes ételnél;
  - hogy a tartalmazott allergén nem ismétlődik nyomként;
  - a vendég figyelmeztetését;
  - az admin rendelésnézetét;
  - hogy a törlés után a jelzés eltűnik;
  - a súlyos allergia értékelésének visszavonását és az étel újbóli letiltását;
  - a `judge` és a `mealTraces` szabályait.
- **`kitchen.test.ts`:** a recept nélküli ételek „nincs felmérve” jelzője.
- **`allergen-recheck.test.ts`** (6 teszt): újraellenőrzés alapanyag-, recept- és értékelésváltozáskor; a mai sor
  is; nyers SQL-lel sem aktiválható ütköző tétel; a 0017-es naplóbejegyzések.
- **`meal-safety.test.ts`** (4 teszt): azonos ítélet a vendég, az edző és az admin nézetében; a 0016-os közzétételi
  tilalom.
- **`recipe-withdrawal.test.ts`** (3 teszt, 2026-12-18): módosított és visszavont recept a rendelésben, az
  étrendekben, a konyhán; feloldás csak indoklással és újra jóváhagyott recepttel.
- **`held-items.test.ts`** (4 teszt): a visszatartott tételek admin-listája; allergiaütközés nem oldható fel, amíg
  fennáll (nyers SQL-lel sem); lemondás indoklással; csak az admin éri el.
- **E2E (`e2e-allergen`, buildelt alkalmazáson, helyi Preview-szerű adatbázison):**
  - Az admin a felületen rögzít egy bejegyzést.
  - A konyha gyártási lapján és címkéjén megjelenik. Nyomtatási nézetben a konyhai jelzés rejtve marad.
  - Az admin rendelésnézetében és a recept oldalán is látszik.
  - Törlés után eltűnik.
  - 390 px-es mobilnézetben sincs vízszintes görgetés.
  - A vendég rendelési nézetében és a Hét nézet étkezésrészleteiben megjelenik a „nincs felmérve” jelzés; a
    nyomtatott címkén is.
