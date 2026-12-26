# Telepítés és adatbázis-migráció

Állapot: 2026-12-22, migrációk 0000–0023. Production telepítés **nem történt**. Ez a leírás a jövőbeli telepítéshez
készült, és a felelős üzemeltetőnek szól.

## Környezeti változók

| Változó | Hol | Mire |
| --- | --- | --- |
| `DATABASE_URL` | Preview, Production | PostgreSQL-kapcsolat (EU-régió, pl. Neon Frankfurt). Üresen az alkalmazás előnézeti módban fut, mintaadatokkal, és nem ment semmit. |
| `DATABASE_URL_UNPOOLED` | Preview (Neon-integráció) | A Preview-build migrációja ezt használja, ha van. |
| `VERCEL_ENV` | Vercel állítja | Csak `preview` értéknél fut a build előtti adatbázis-előkészítés. |
| `AGORA_DEMO_SEED=1` | **csak Preview** | Demóadat betöltése. Kell mellé `DEMO_PASSWORD` (legalább 10 karakter). |
| `NOTIFY_TRANSPORT` | mind | Üres vagy `preview`: semmi nem megy ki. Más érték jóváhagyott szolgáltató nélkül nem küld, az üzenet a sorban marad. |
| `ADMIN_PASSWORD` | csak a `db:create-admin` futtatásakor | Az első admin jelszava. Ne tárold a projektben. |
| `PAYMENT_PROVIDER`, `INVOICE_PROVIDER`, `INVOICE_SELLER_*` | még egyik sem | Fizetési szolgáltató és számlázó – nincs bekötve, lásd [fizetes-szamlazas-elokeszites.md](fizetes-szamlazas-elokeszites.md). |

A beállításokat a `npm run ops:check` ellenőrzi (csak a változók nevét írja ki, értéket soha); az élő állapotot a
`GET /api/health` mutatja. Lásd [uzemeltetes-elokeszites.md](uzemeltetes-elokeszites.md).

Titkos értékeket (jelszó, kapcsolati karakterlánc) soha ne írj a tárolóba, dokumentumba vagy naplóba.

## Preview

A Vercel Preview-build (`npm run build`) előtt a `scripts/preview-db.ts` fut. Csak `VERCEL_ENV=preview` esetén:
1. lefuttatja a hiányzó migrációkat;
2. betölti a referenciaadatokat: alapanyagok, első árverzió, kedvezmények;
3. `AGORA_DEMO_SEED=1` esetén a demóadatot is.

Production és helyi build esetén nem csinál semmit.

## Production (még nem történt meg)

1. **Külön** Production adatbázis. A Preview-adatbázist ne használd újra.
2. Migráció kézzel, felelős személy által:

   ```bash
   DATABASE_URL=… npm run db:migrate
   ```

   A Production build **nem** migrál automatikusan.
3. Referenciaadatok: `npm run db:seed`. **Demóadat nélkül.**
4. Első admin:

   ```bash
   ADMIN_PASSWORD=… npm run db:create-admin -- <e-mail> <Vezetéknév> <Keresztnév>
   ```

   A további admin-, edzői és konyhai fiókokat a felületen kell kezelni.
5. A valós adatokat az admin felületen kell felvinni (alapanyagok, receptek, árak, ÁFA), és két embernek kell
   ellenőriznie.

## Hogyan működnek a migrációk

- Kézzel írt SQL-fájlok a `drizzle/` mappában. Napló: `drizzle/meta/_journal.json`.
- A Drizzle egyetlen tranzakcióban futtatja az összes függő migrációt. Ha bármelyik elbukik, egyik sem marad
  érvényben.
- Lefelé (visszaállító) migráció **nincs**. Visszaállítás csak mentésből.
- **Adatbázis-szerepkörök.** A 0001 és a 0007 hozza létre őket (`NOLOGIN`, `NOBYPASSRLS`):
  - `agora_app`: vendég;
  - `agora_trainer`: edző (a 0024 hozza létre, a vendég jogainak szűkített másolata, fizetési állapot, cím és a
    vendég saját kérdőívtáblái nélkül);
  - `agora_staff`: admin és rendszer;
  - `agora_kitchen`: konyha.

  A migrációt futtató tulajdonosnak `BYPASSRLS` joga van. Az alkalmazás a kérés szerepkörére vált.

## Ellenőrzés új migráció előtt (kötelező)

1. Mentés az éles adatbázisról (Neon: ág vagy pillanatkép; egyébként `scripts/backup.sh`).
2. Visszatöltés egy **külön, üres tesztadatbázisba** (`scripts/restore.sh` – üres célon kívül nem állít vissza).
3. `npm run db:migrate` a tesztadatbázison.
4. Ellenőrzés:
   - rendelések száma és végösszege;
   - kedvezmények száma;
   - új triggerek és indexek megléte.
5. Csak ezután élesben; előtte és utána `npm run ops:check` (utána: „naprakész”, és a `/api/health` 200).

### Így ellenőriztem a 0022-t és a 0023-at (2026-12-22, helyi PostgreSQL 16)

**Meglévő adatbázison:** a demó-rendelési adatbázis 0022-es állapotú mentését töltöttem vissza. A migráció után:
- 23 helyett 24 migráció;
- 4 rendelés, végösszegük változatlan (111 335 Ft);
- 1 kedvezmény, változatlan;
- mindkét új trigger megvan.

**Meglévő, régebbi adatbázison:** a 0022 előtti kóddal (0021-es séma) feltöltött demó-adatbázison a jelenlegi kód
migrációja után:
- 22 helyett 24 migráció;
- 4 rendelés, végösszegük változatlan (111 335 Ft);
- 43 tétel, összegük változatlan (110 570 Ft);
- 1 kedvezmény, változatlan (3405 Ft);
- 4 állapotnapló-sor, változatlan;
- a 2 árrögzítő trigger és a 3 új tábla létrejött.

**Üres adatbázison:** 24 migráció, a triggerek megvannak.

**Adatbázisos tesztek:** mind a 26 tesztfájl zöld PostgreSQL 16-on, mindegyik friss adatbázison.

## A 0022 és a 0023 hatása meglévő adatra

- **0022:**
  - **új táblák:** értesítések, cserék, visszatérítések, megőrzési szabályok;
  - **egyedi index** (`order_items_uq`): napon és étkezésen belül legfeljebb egy élő tétel. Ha egy meglévő
    adatbázisban már van ilyen ütközés, a migráció elbukik, és semmi nem változik. Ilyenkor az ütközést előbb kézzel
    kell feloldani.
- **0023:**
  - leadott rendelés árai és kedvezményei nem módosíthatók (rendszer-szerepkör kivételével);
  - meglévő adatot nem módosít.

## Visszaállítás

Hibás telepítés esetén:
1. az előző alkalmazásverzió visszaállítása (Vercel: korábbi deployment előléptetése);
2. az adatbázis visszaállítása a migráció előtti mentésből.

A kettő együtt kell, mert a régi kód az új sémával is futhat ugyan, de visszafelé nincs migráció.
