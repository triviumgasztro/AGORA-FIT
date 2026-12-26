# Üzemeltetés előkészítése – mentés, visszaállítás, állapotfigyelés, hibanapló, beállítások (H10, 2026-12-26)

Production környezetet nem érintettem. Minden alábbi eszközt helyi PostgreSQL 16-on próbáltam ki, demóadattal.

## Eszközök

| Eszköz | Hol | Mit tesz | Ír az adatbázisba? |
| --- | --- | --- | --- |
| `GET /api/health` | `src/app/api/health/route.ts`, `src/server/ops/health.ts` | Állapotjelzés egy figyelőszolgáltatásnak. 200, ha az adatbázis válaszol, minden migráció lefutott és a beállítások rendben vannak; különben 503. Csak állapotszavakat ad vissza (nincs verzió, hiba szövege vagy változónév), mert nyilvános. Nem gyorsítótárazható. 3 mp-es időkorlát. | nem |
| `npm run ops:check` | `scripts/ops.ts`, `src/server/ops/env-check.ts` | Az üzemeltetőnek: a beállítások hibái (csak a változók **neve**), az adatbázis elérhetősége, az alkalmazandó migrációk listája. Hiba esetén 1-es kilépési kóddal áll le. | nem |
| Szerverhiba-napló | `src/instrumentation.ts`, `src/server/ops/error-report.ts` | Minden szerverhibáról egy `[agora-hiba] {…}` JSON-sor kerül a szervernaplóba (Vercel). Tartalma: útvonal (lekérdezési paraméterek nélkül), módszer, fájl, hibatípus, digest és rövidített üzenet. Az e-mail-címet, a telefonszámot, a tokent és a kapcsolódási címet kitakarja. Fejlécet, sütit és kéréstörzset nem ír. | nem |
| `scripts/backup.sh` | | Logikai mentés (`pg_dump`, egyedi formátum, tömörítve). Ellenőrzi, hogy a mentés olvasható, és benne van a migrációs nyilvántartás. Meglévő fájlt nem ír felül. A fájl csak a tulajdonosnak olvasható. | nem |
| `scripts/restore.sh` | | Visszaállítás **csak üres** adatbázisba. Részletek alább. | csak az üres célba |

A mentések a `backups/` mappába kerülnek, amely a `.gitignore`-ban van.

## Mentés és visszaállítás

### Elsődleges út
Neon esetén a szolgáltató időponti visszaállítása (ág egy korábbi időpontból) az elsődleges út. Hogy hány napra
visszamenőleg érhető el, az a szolgáltatói csomagtól függ; ezt az indulás előtt ellenőrizni kell.

### Második vonal: `pg_dump` mentés
1. Mentés:
   ```bash
   DATABASE_URL=… scripts/backup.sh
   ```
2. A cél egy **új, üres** adatbázis. Lehet új Neon-ág vagy új adatbázis.
3. Visszaállítás:
   ```bash
   RESTORE_TARGET_URL=… RESTORE_CONFIRM=<cél neve> scripts/restore.sh backups/<fájl>.dump
   ```
   **Védelmek:**
   - a cél nem lehet azonos a `DATABASE_URL`-lel;
   - nem lehet nem üres;
   - a megerősítő névnek egyeznie kell.

   **Amit a szkript elvégez:**
   - létrehozza a négy NOLOGIN szerepkört, ha még nincsenek;
   - tagjává teszi a visszaállító felhasználót;
   - egy tranzakcióban állít vissza.
4. Ellenőrzés:
   ```bash
   DATABASE_URL=<cél> npm run ops:check
   ```
   Az eredmény legyen „naprakész”. Utána szúrópróba az admin felületén: rendelések, napló.
5. Csak ezután kerül a Vercel `DATABASE_URL` értéke az új adatbázisra, majd újratelepítés. A régi adatbázis
   megmarad: nem törlünk.

### Kipróbálás (2026-12-26, helyi PostgreSQL 16)
**Mentés:** a demóadatos adatbázisról, 596 KB, 53 tábla adata.

**Tiltó esetek** (mind 2-es kóddal áll le, semmit nem változtat):
- hibás megerősítés;
- a cél azonos a `DATABASE_URL`-lel;
- nem üres cél;
- második visszaállítás ugyanoda.

**Visszaállítás ugyanabba a fürtbe:** a forrással azonos ujjlenyomat.
- 932 sor, táblánként a tartalom hash-e is;
- 2189 oszlopszintű és az összes táblaszintű jog;
- 103 sorszintű szabály, 46 táblán kényszerített RLS;
- 122 függvény (103 SECURITY DEFINER) és végrehajtási jogaik;
- 53 trigger, a szekvenciák állása.

**Visszaállítás új, üres PostgreSQL-fürtbe** (a szerepkörök ott még nem léteztek): ugyanez az ujjlenyomat. A négy
szerepkör és a tagságok létrejöttek.

**Működés a visszaállított adatbázison:**
- az `ops:check` eredménye „naprakész (35 db)”;
- `/api/health` 200;
- automata bejárás 4 szerepkörrel: 218 oldal, mind 200, 0 hibás link.

### Döntést igényel (üzemeltetési és adatvédelmi)
- **Mentés gyakorisága:** pl. naponta, és minden migráció előtt (ez utóbbi kötelező).
- **Hol tároljuk:** titkosítva, EU-ban, kinek van hozzáférése.
- **Megőrzés:** meddig tartjuk meg a mentéseket. A mentés személyes és egészségügyi (allergia) adatot tartalmaz,
  ezért az adatkezelési tájékoztatóval és a törlési kérelmekkel összhangban kell lennie. Ez jogi döntés.
- **Visszaállítási próba:** negyedévente, a fenti lépésekkel, nem éles célba.

## Állapotfigyelés és hibajelzés
- **Ami kész:** a `/api/health` végpont és a maszkolt hibanapló.
- **Ami nincs bekötve:**
  - külső figyelőszolgáltatás (uptime monitor), amely a `/api/health`-et percenként hívja és riaszt;
  - hibafigyelő szolgáltatás (pl. Sentry).

  Mindkettő külső, esetleg fizetős szolgáltatás, ezért **üzleti döntés**: melyik, ki kapja a riasztást, és milyen
  adatfeldolgozói szerződés kell hozzá.
- **Bekötés, ha a döntés megvan:**
  - a hibafigyelő ugyanazt a maszkolt jelentést kapja (`errorReport`), és semmi mást;
  - nem kap fejlécet, sütit, kéréstörzset vagy felhasználói azonosítót.
- **A Next.js saját naplója:** a keretrendszer a hibát a saját formájában is kiírja a szervernaplóba. Ezért:
  - a Vercel-naplóhoz csak az admin férhessen hozzá;
  - a naplómegőrzés a Vercel-csomag szerinti.

## Beállítások ellenőrzése (`checkEnv`)

| Változó | Hiba („hiba”) | Figyelmeztetés |
| --- | --- | --- |
| `DATABASE_URL` | telepített környezetben hiányzik, pglite, vagy ismeretlen formátum | távoli adatbázis `sslmode=require` vagy `verify-full` nélkül |
| `AGORA_DEMO_SEED` | Productionben be van állítva | – |
| `DEMO_PASSWORD`, `ADMIN_PASSWORD`, `TEST_*` | – | Productionben be vannak állítva (törlendők) |
| `NOTIFY_TRANSPORT`, `PAYMENT_PROVIDER`, `INVOICE_PROVIDER` | nem jóváhagyott vagy nem bekötött szolgáltató | – |
| `INVOICE_SELLER_*` | – | csak egy részük van megadva |

A kimenet soha nem tartalmaz értéket. Ezt teszt ellenőrzi, valódinak látszó titkos kapcsolódási címmel.

## Migráció élesítéskor (a meglévő folyamat kiegészítése)
1. `npm run ops:check`: megmutatja, mely migrációk futnak majd.
2. Mentés: Neon-ág vagy `scripts/backup.sh`.
3. `npm run db:migrate`.
4. `npm run ops:check`: az eredmény legyen „naprakész”, a `/api/health` 200.

A részletes lépések a [telepites-es-migracio.md](telepites-es-migracio.md) fájlban vannak.

## Tesztek
**`src/server/ops/__tests__/ops.test.ts` (13 teszt):**
- **Beállítás-ellenőrzés:**
  - helyes Production-beállítás;
  - hiányzó vagy rossz adatbázis;
  - SSL nélküli távoli adatbázis;
  - demó- és tesztváltozók Productionben;
  - ismeretlen szolgáltatók;
  - hiányos eladói adat;
  - az érték soha nem kerül a kimenetbe.
- **Hibajelentés:** kitakarás, nincs benne lekérdezési paraméter, fejléc vagy süti; a Next.js hibahorga egy maszkolt sort ír.
- **Health:**
  - migrált adatbázis: 200;
  - migrálatlan vagy hibás beállítás: 503;
  - nincs, lefagyott vagy hibát dobó adatbázis: 503, a hiba szövege nélkül;
  - a valódi útvonal 503-at ad adatbázis nélkül, `no-store` fejléccel.
