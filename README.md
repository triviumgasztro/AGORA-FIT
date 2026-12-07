# AGORA FIT

Fitnesz étkezésrendelő platform az **AGORA Étterem és Kávézó** számára. Az ügyfelek feltöltik a személyi edzőjük által
összeállított étrendet, az étterem pedig pontosan az abban előírt ételeket és mennyiségeket készíti el, napi, heti vagy több hétre szóló rendeléssel.

> **1. fejlesztési fázis:** ügyféloldali felület (frontend). Mintaadatokkal működik; a hitelesítés, az adatbázis, a
> fájlfeltöltés, az AI-alapú étrend-feldolgozás és a fizetés **még nincs bekötve**, és a felület ezt nem is állítja.

## Technológia

- Next.js 16 (App Router) · React 19 · TypeScript
- Tailwind CSS 4 (design tokenek: `src/app/globals.css`)
- Betűk: Manrope (címek), Inter (szöveg) – `next/font`, saját hosztolás
- Ikonok: lucide-react
- Telepíthető PWA: manifest (`src/app/manifest.ts`), saját ikonok, service worker (`public/sw.js`, offline oldallal)
- Oldalátmenetek: React `<ViewTransition>`; „Mozgás csökkentése” beállításnál kikapcsolnak

## Előnézet (preview)

Követelmény: Node.js 20.9 vagy újabb (ajánlott: 22 LTS).

```bash
npm install
npm run dev
```

Ezután nyisd meg: <http://localhost:3000>. A fejlesztői mód automatikusan frissül a kód módosításakor.

Éles build előnézete (gyorsabb, a végleges működéshez hű):

```bash
npm run build
npm run start
```

Telefonon is megnézheted, ha a gép és a telefon ugyanazon a Wi-Fi-hálózaton van: `npm run dev -- -H 0.0.0.0`, majd a
telefonon `http://<a-gép-IP-címe>:3000`.

Belépés nem szükséges: az ügyfélfiók oldalai mintaadatokkal közvetlenül megnyithatók (pl. `/vezerlopult`).

### Vercel előnézet

- A Vercel projektnek ezt az ágat kell buildelnie: `claude/loving-hamilton-16yzzq`. A `main` ág jelenleg csak a
  logófájlokat tartalmazza (nincs benne `package.json`), ezért arról a build szükségszerűen sikertelen
  (pl. „Cannot read properties of undefined (reading 'fsPath')” vagy „No Next.js version detected”).
- Beállítások: Framework Preset **Next.js**, Root Directory **`./`**, build/install parancs alapértelmezett,
  környezeti változó nem kell.
- A `vercel.json` (`"framework": "nextjs"`) rögzíti a keretrendszert, így egy hibás projektbeállítás (pl. NestJS
  preset → „No entrypoint found … src/main”) sem tudja backend-alkalmazásként buildelni a projektet.
- A Node.js verziót a `package.json` `engines` mezője rögzíti (**24.x**), ez felülírja a Vercel projektbeállítást.

### Ellenőrzések

```bash
npm run typecheck   # TypeScript
npm test            # egységtesztek (határidő, minimum, árazás, kedvezmények)
npm run lint        # ESLint
npm run build       # éles build
```

## Adatbázis és fiókok

Két mód van:

- **Előnézet** – nincs `DATABASE_URL`: minden képernyő a mintaadatokkal fut, semmi sem tárolódik
  (ez fut a Vercel előnézeten).
- **Adatbázissal** – van `DATABASE_URL`: valódi regisztráció és belépés, a saját étrend, rendelések, személyes
  és szállítási adatok. A rendelés leadása, a fizetés és az edzői/admin felület még nincs bekötve
  (lásd [docs/3-szakasz-osszefoglalo.md](docs/3-szakasz-osszefoglalo.md)).

Terv: [docs/adatbazis-admin-terv.md](docs/adatbazis-admin-terv.md).

A 4a szakasztól az adatbázis maga is kikényszeríti a kínálat-, allergén-, hozzájárulás-, kupon- és étrendszabályokat
(`drizzle/0003_kinalat_jogosultsagok.sql`). Az ellenőrző függvények a migrációt futtató szerepkör jogával futnak,
ezért annak superusernek vagy `BYPASSRLS` jogúnak kell lennie (a Neon és a Supabase alapértelmezett tulajdonosa
ilyen; ha nem, a migráció hibával megáll).

Helyi kipróbálás külső szolgáltatás nélkül:

```bash
DATABASE_URL=pglite:./.data/dev npm run db:migrate
DATABASE_URL=pglite:./.data/dev DEMO_PASSWORD=valami-jelszo npm run db:seed -- --demo
DATABASE_URL=pglite:./.data/dev npm run dev
```

(A PGlite-adatbázist egyszerre csak egy folyamat nyithatja meg: a parancsokat a fejlesztői szerver előtt futtasd.)

- Séma: `src/server/db/schema.ts` (Drizzle, PostgreSQL), migrációk: `drizzle/`.
- Kapcsolat: egyetlen `DATABASE_URL` változó – `postgres://…` (pl. Neon) vagy `pglite:./.data/dev`
  (beágyazott Postgres, külső szolgáltatás nélkül). Minta: `.env.example`.
- Parancsok:
  - `npm run db:migrate` – táblák létrehozása, frissítése;
  - `npm run db:seed` – alapadatok: alapanyagok (tápértékkel, beszerzési ár nélkül), az első árazási verzió a mostani
    étkezésárakkal (ÁFA beállítandó), kedvezmények;
  - `npm run db:seed -- --demo` – csak helyben: minta edző és ügyfél az étrendjével;
  - `npm run db:create-admin -- <e-mail> <Vezetéknév> <Keresztnév>` – első admin fiók.
- Tesztek: memóriában futó Postgres-szel (`npm test`), köztük a jogosultsági tesztek.
- Biztonság: jelszó scrypt-hash-sel (egyedi sóval), munkamenet HttpOnly sütiben (az adatbázisban csak a
  token hash-e), 5 hibás próbálkozás után 15 perc zárolás, szerepkör-ellenőrzés a szerveren és
  sorszintű védelem az adatbázisban.

## Oldalak

| Útvonal | Tartalom |
| --- | --- |
| `/` | Az alkalmazás belépési pontja – a belépésre irányít |
| `/belepes`, `/regisztracio`, `/elfelejtett-jelszo` | Belépés, regisztráció (adatbázissal valódi, szerveroldali ellenőrzéssel), jelszó-visszaállítás (még nincs e-mail-küldés). Előnézetben a belépés a mintafiókot nyitja meg |
| `/kezelofelulet` | Edző és admin belépés utáni helye, amíg a saját felületük el nem készül (4. szakasz) |
| `/vezerlopult` | **Ma:** napszaknak megfelelő köszöntés, következő étkezés, a nap idővonala, kalóriagyűrű és makrósávok, szállítási és rendelési állapotsor |
| `/etrend`, `/etrend/[nap]` | **Hét:** napválasztó és a nap 5 étkezése (húzással is váltható), heti áttekintés; az étkezés részletei lapon (összetevők grammra) |
| `/rendeles` | **Rendelés 3 lépésben:** naptár a 4 hetes időszakra (napra koppintva étkezésenként szabható) → átvétel és kedvezmény → áttekintés, szerveroldali ellenőrzéssel. Mobilon rögzített alsó sáv a végösszeggel |
| `/rendeleseim`, `/rendeleseim/[azonosító]` | Rendelések listája (folyamatban / korábbi) és részletei (mintaadat) |
| `/profil` | **Fiók:** csoportosított beállításlista |
| `/profil/adatok` | Személyes adatok |
| `/szallitas` | Alapértelmezett szállítási/átvételi beállítások |
| `/etrend-feltoltes` | Étrend feltöltése (drag & drop, fájlellenőrzés, feldolgozási folyamat) |
| `/aszf`, `/adatkezeles` | Jogi dokumentumok helye (a végleges szöveget az étterem adja) |
| `/offline` | Kapcsolat nélküli tartalékoldal (service worker) |

## Telepítés telefonra (PWA)

- **iPhone (Safari):** Megosztás gomb → „Főképernyőhöz adás” → Hozzáadás. Az AGORA FIT ikonról teljes képernyős
  alkalmazásként indul.
- **Android (Chrome):** menü (⋮) → „Alkalmazás telepítése” vagy „Hozzáadás a kezdőképernyőhöz”.

## Mappaszerkezet

```
src/
  app/                 oldalak (App Router); (auth) és (fiok) route-csoportok
  components/
    app/               képernyő-keret, fejléc, alsó lap (Sheet), kalóriagyűrű és makrósávok, beállításlista
    ui/                alapelemek (Button, Field, ChoiceCard, Notice, jogi helyőrző)
    layout/            logó, alsó navigáció és oldalsáv, előnézeti sáv
    meals/             MealImage (fotó vagy helyőrző), MealSheet (étkezés részletei)
    today/, week/      a Ma és a Hét képernyő
    orders/            rendelési állapotcímkék
    diet/              étrend-feltöltő űrlap
    order/             rendelési folyamat, szállítási beállítások, kedvezményválasztó, összesítő
    auth/              belépés és regisztráció űrlapjai
  config/              márkabeállítások (logó fájl, színek)
  data/                mintaadatok és konfiguráció (élelmiszer-katalógus, étrend, árak, idősávok)
  lib/                 típusok, tápérték- és árkalkuláció, magyar formázás
```

## Üzleti szabályok a kódban

- **Az előírt ételek és mennyiségek nem módosíthatók.** Az étrend tételei (`PrescribedItem`) csak megjeleníthetők; a
  rendelésnél az ügyfél csak napokat és étkezéseket választ ki, az összetevőket nem.
- **Tápérték** a pontos mennyiségekből számolódik (`src/lib/nutrition.ts`) a 100 g-os referenciaértékek alapján.
- **Kedvezmények:** szabályalapú kedvezménymotor (`src/lib/ordering/discounts.ts`), a szabályok és a beállítások
  egyelőre a `src/data/discounts.ts` fájlban vannak (később admin-felületről). Induláskor: 10% előrefizetésre azokra
  a naptári hetekre, amelyekben a rendelés legalább 5 napot tartalmaz, és 10% személyi edzői ajánlásra.
  **Nem vonhatók össze** (D8): ha több is járna, a vevőnek kedvezőbb érvényesül. Az összevonás később bekapcsolható,
  legfeljebb 25% összkedvezménnyel. A kedvezmény csak az ételek árára vonatkozik, és alapanyagárak rögzítése után
  sem viheti az árat az anyagköltség alá (D7).
- **Szabad választás:** a mától számított 4 héten belül bármelyik nyitott nap, napon belül bármelyik étkezés
  rendelhető – akár egyetlen étkezés is, több hétre egyszerre is. Az ételek és a mennyiségek nem módosíthatók.
- **Rendelési határidő:** minden nap legkésőbb 2 naptári nappal előtte, 23:59-ig (budapesti idő) rendelhető – hétfőre
  szombatig, keddre vasárnapig. A lejárt napok automatikusan lezárulnak (a böngésző 30 másodpercenként frissíti az
  időt), a szerver pedig a saját órájával újra ellenőriz (`src/app/(fiok)/rendeles/actions.ts`).
- **Minimális rendelési érték:** 2 000 Ft az ételek kedvezmény előtti összegére számolva (csomagolás és kiszállítás
  nélkül). Alatta a felület mutatja, mennyi hiányzik, és nem enged tovább.
- **Ellenőrzés ≠ leadás:** a „Rendelés ellenőrzése” gomb a szerveren ellenőriz és újraszámol, de rendelést még nem
  rögzít és fizetést nem indít – ez az adatbázis és a fizetési szolgáltató bekötésével jön.
- **Szállítás:** kiszállítás vagy személyes átvétel, idősáv, gyakoriság (naponta / kétnaponta / hetente kétszer) és
  csomagolás választható. A szállítási alkalmakat naptári hetenként számoljuk.

## Ételfotók

A fotókat a `public/images/meals/` mappába kell tenni, és a `src/data/meal-photos.ts` fájlban az étkezés
azonosítójához (pl. `"hetfo-ebed"`) rendelni. Amíg nincs fotó, minden étkezésnél egy tompított, étkezésenként eltérő
árnyalatú helyőrző jelenik meg egy vékony ikonnal („Fotó hamarosan”) – nem stock- vagy generált kép.

## Logó

Az eredeti AGORA logó változatlanul a `public/brand/` mappában van:

- `agora-logo.png` – sötétzöld (#1A493F), világos háttérre
- `agora-logo-light.png` – fehér változat, a sötétzöld háttérre (oldalsáv, belépési panel)
- `*-trimmed.png` – ugyanezek pixelpontos kivágásai, csak az üres átlátszó margó nélkül (a felület ezeket használja)

A beállítás helye: `src/config/brand.ts`. Ha később SVG vagy új változat érkezik, elég ott az útvonalat és a méretet
átírni; a `Logo` komponens minden oldalon automatikusan átvált rá.

## Teendők a megrendelő részéről

- **Valódi ételfotók** az étterem saját fogásairól → `public/images/meals/`, és a `Meal.image` mező kitöltése.
  Stock- vagy generált képeket szándékosan nem használunk.
- Az ÁSZF és az Adatkezelési tájékoztató végleges szövege.
- Végleges árak, szállítási díj, idősávok, rendelési határidő és az étterem címe (`src/data/ordering.ts`,
  `src/data/customer.ts`).

A következő fázis tervezett integrációit lásd: [`docs/integracios-terv.md`](docs/integracios-terv.md).
A szabad étkezésválasztás, az alapanyag-alapú árazás és a kedvezményrendszer terve (jóváhagyásra):
[`docs/rendeles-arazas-kedvezmeny-terv.md`](docs/rendeles-arazas-kedvezmeny-terv.md).
