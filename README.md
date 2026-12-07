# AGORA FIT

Fitnesz étkezésrendelő platform az **AGORA Étterem és Kávézó** számára. Az ügyfelek feltöltik a személyi edzőjük által
összeállított étrendet, az étterem pedig pontosan az abban előírt ételeket és mennyiségeket készíti el, heti rendeléssel.

> **1. fejlesztési fázis:** ügyféloldali felület (frontend). Mintaadatokkal működik; a hitelesítés, az adatbázis, a
> fájlfeltöltés, az AI-alapú étrend-feldolgozás és a fizetés **még nincs bekötve**, és a felület ezt nem is állítja.

## Technológia

- Next.js 16 (App Router) · React 19 · TypeScript
- Tailwind CSS 4 (design tokenek: `src/app/globals.css`)
- Betűk: Cormorant Garamond (címek), Manrope (szöveg) – `next/font`, saját hosztolás
- Ikonok: lucide-react

## Indítás

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # éles build
npm run lint
npm run typecheck
```

## Oldalak

| Útvonal | Tartalom |
| --- | --- |
| `/` | Nyitóoldal |
| `/belepes`, `/regisztracio` | Belépés, regisztráció (kliensoldali validációval) |
| `/vezerlopult` | Ügyfél-áttekintés: következő szállítás, mai tápérték, heti rendelés, mai étkezések |
| `/etrend` | Heti étrend (7 nap × 5 étkezés), napi összesítéssel |
| `/etrend/[nap]` | Napi étkezések pontos összetevőkkel, mennyiségekkel és tápértékkel |
| `/etrend-feltoltes` | Étrend feltöltése (drag & drop, fájlellenőrzés, feldolgozási folyamat) |
| `/rendeles` | Heti rendelés 4 lépésben: hét és étkezések → átvétel → kedvezmény → összesítés |
| `/szallitas` | Alapértelmezett szállítási/átvételi beállítások |

## Mappaszerkezet

```
src/
  app/                 oldalak (App Router); (auth) és (fiok) route-csoportok
  components/
    ui/                újrahasznosítható alapelemek (Button, Card, Field, ChoiceCard, Stepper, Notice…)
    layout/            logó, navigáció, előnézeti sáv
    meals/             MealCard, WeekGrid, DayTabs, tápérték-komponensek, MealImage
    diet/              étrend-feltöltő űrlap
    order/             rendelési folyamat, szállítási beállítások, kedvezményválasztó, összesítő
    auth/              belépés és regisztráció űrlapjai
  data/                mintaadatok és konfiguráció (élelmiszer-katalógus, étrend, árak, idősávok)
  lib/                 típusok, tápérték- és árkalkuláció, magyar formázás
```

## Üzleti szabályok a kódban

- **Az előírt ételek és mennyiségek nem módosíthatók.** Az étrend tételei (`PrescribedItem`) csak megjeleníthetők; a
  rendelésnél az ügyfél csak napokat és étkezéseket választ ki, az összetevőket nem.
- **Tápérték** a pontos mennyiségekből számolódik (`src/lib/nutrition.ts`) a 100 g-os referenciaértékek alapján.
- **Kedvezmények:** 10% előre fizetett heti rendelésre, 10% személyi edzői ajánlásra. **Nem vonhatók össze** – a
  rendelés típusa (`discount: DiscountId`) és a felület (rádiógomb-csoport) is csak egyet enged. A kedvezmény az
  ételek árára vonatkozik (`src/lib/pricing.ts`).
- **Szállítás:** kiszállítás vagy személyes átvétel, idősáv, gyakoriság (naponta / kétnaponta / hetente kétszer) és
  csomagolás választható.

## Teendők a megrendelő részéről

- Az eredeti **AGORA logó** (SVG) → `public/brand/`, majd a `src/components/layout/Logo.tsx` frissítése.
- **Valódi ételfotók** az étterem saját fogásairól → `public/images/meals/`, és a `Meal.image` mező kitöltése.
  Stock- vagy generált képeket szándékosan nem használunk.
- Végleges árak, szállítási díj, idősávok, rendelési határidő és az étterem címe (`src/data/ordering.ts`,
  `src/data/customer.ts`).

A következő fázis tervezett integrációit lásd: [`docs/integracios-terv.md`](docs/integracios-terv.md).
