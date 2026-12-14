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

## Szándékosan nem változott (AGORA döntése)

- **Vendégfigyelmeztetés.** A vendég nem kap új, „konyhai felmérés hiányzik” típusú figyelmeztetést a recept
  nélküli ételekre, mert ez új vendégoldali szabály lenne. A konyha és az admin látja ezt a jelzést.
- **Nyomtatott címke.** A „nincs felmérve” jelzés nem kerül a nyomtatott címkére, mert ez új címkeszöveg
  lenne. A címkén már szerepel: „Konyhánkban mind a 14 fő allergénnel dolgozunk.”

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
- **E2E (`e2e-allergen`, buildelt alkalmazáson, helyi Preview-szerű adatbázison):**
  - Az admin a felületen rögzít egy bejegyzést.
  - A konyha gyártási lapján és címkéjén megjelenik. Nyomtatási nézetben a konyhai jelzés rejtve marad.
  - Az admin rendelésnézetében és a recept oldalán is látszik.
  - Törlés után eltűnik.
  - 390 px-es mobilnézetben sincs vízszintes görgetés.
