# Prémium interakciók és haptikus visszajelzés

Ág: `claude/loving-hamilton-16yzzq`. Csak vendégoldali felület; üzleti szabály, ár, adat nem változott.

## Központi réteg

| Elem | Hely | Feladat |
|---|---|---|
| `haptic(kind)` | `src/lib/interaction/haptics.ts` | Az egyetlen hely, ahol az alkalmazás rezgést kér. Fajták: `select` (6 ms), `tap` (10 ms), `success` (10-60-14 ms), `warning` (16-80-16 ms). |
| `InteractionLayer` | `src/components/app/InteractionLayer.tsx` (a gyökér-layoutban) | Egyetlen delegált `click`-figyelő: bármely `data-haptic="…"` elem lenyomása adja a megfelelő rezgést. |
| `useHaptic(kind, signal)` | `src/lib/interaction/use-haptic.ts` | Rezgés egy állapotváltozásra (pl. sikertelen mentés eredménye). |
| `SuccessMark` | `src/components/ui/SuccessMark.tsx` | Sikerállapot: zöld korong + magát kirajzoló pipa, egy `success` rezgéssel. |
| `Bump` | `src/components/ui/Bump.tsx` | Megváltozott szám (összeg, adag) egyszeri, finom „duzzanása”; első megjelenéskor nem mozdul. |
| `Skeleton` | `src/components/ui/Skeleton.tsx` | Betöltési blokk halvány fénycsíkkal. |
| `HapticsToggle` | `src/components/app/HapticsToggle.tsx` | Fiók → Beállítások: „Rezgő visszajelzés” kapcsoló (csak rezgésre képes eszközön látszik). |
| CSS | `src/app/globals.css` | `lift` (kártyák), `skeleton`, `--animate-bump`, `.success-mark`; a meglévő `press`, `pop`, `rise`, lapátmenetek változatlanok. |

### Szabályok

- **Csak szabványos API**: `navigator.vibrate`. Android (Chrome, Edge, Samsung Internet) rezeg. **iOS Safari-n nincs webes rezgés-API** – ott a hívás csendben semmit nem csinál, a vizuális visszajelzés (lenyomás, pop, pipa) marad. Asztali gépen (finom mutató) a réteg meg sem hívja az API-t. Nem használunk nem dokumentált iOS-trükköt (pl. rejtett kapcsoló-input), mert az bármikor megszűnhet vagy mellékhatást okozhat.
- **Nincs hiba**: minden hívás `try/catch`-ben; szerveroldalon (nincs `window`) is biztonságos; tiltott tárhely (privát mód) mellett is működik.
- **Nincs böngésző-figyelmeztetés**: az első érintés előtt nem kér rezgést (`navigator.userActivation`).
- **Nincs dupla rezgés**: egy gesztus = egy rezgés. 90 ms-on belül csak erősebb fajta írhatja felül a gyengébbet (pl. a hibás űrlap `warning`-ja a gomb `tap`-jét); ugyanaz a `success`/`warning` 700 ms-on belül nem ismétlődik. A gombnyomás rezgése a kattintás kezelése után indul (0 ms), így ha a kezelő maga ad erősebb választ, csak az érződik.
- **Kikapcsolható**: Fiók → Beállítások → Rezgő visszajelzés (az eszközön tárolva).
- **Csökkentett mozgás** (`prefers-reduced-motion`): minden animáció azonnal a végállapotba ugrik; a végtelen animációk (skeleton, pulzálás) egyszer futnak le, nem villognak. A rezgés ettől független, külön kapcsolható.

## Hol van bekötve

| Pont | Vizuális | Rezgés |
|---|---|---|
| Elsődleges gombok (`Button`, `ButtonLink` primary) | meglévő `press` (0,97) | `tap` |
| Választókártyák (`ChoiceCard`), napválasztó, étkezés-kijelölés, heti gyorsgombok | `press`, kijelöléskor `pop` | `select` |
| Kosárba (napi lap): „Ezt kérem”, étkezés be/ki | pipa-kör `pop`, napi részösszeg `bump`; alsó sáv és összegző végösszege `bump` | `tap` / `select` |
| Adagváltás (MI-étrend) | a kalória-/makrósor és az ár `bump` | `select`, a mentett változás után `success` |
| Mentés (személyes adatok, szállítás, allergiák, MI-célok, étrend-szerkesztés) | `success` tónusú üzenet animált pipával | `success`; hibánál `warning` |
| Rendelés leadása | a visszaigazoló dobozban animált pipa | `tap`, majd `success`; hibánál `warning` |
| Kártyák (Ma-kártya, átvételi kártya, tervező-kártya) | `lift`: egérrel 2 px emelés + mélyebb árnyék, érintésre 0,985 | – |
| Lapátmenetek | a meglévő visszafogott átmenetek (fülek: halványítás, mélyebb szint: rövid csúsztatás) | – |
| Betöltés | `Skeleton` fénycsíkkal, 120 ms késleltetéssel (gyors váltásnál nincs villanás) | – |

## Ellenőrzés

- Unit (Vitest): `src/lib/__tests__/haptics.test.ts` – 14 eset: iOS (nincs API), asztali, Android, első érintés előtt, SSR, hibát dobó/elutasító `vibrate`, dupla rezgés kiszűrése, erősebb felülírás, `success` ismétlés, kikapcsolás, tiltott tárhely.
- E2E (helyi Preview-szerű adatbázis, Chromium-emuláció): Pixel 7 (rezgés-kémmel), iPhone 15 (API eltávolítva, mint Safari-ban), asztali 1280 px, csökkentett mozgás. Ellenőrzött: a rezgések fajtája és száma minden ponton, a teljes látogatásban nincs dupla rezgés, kikapcsolva nincs rezgés, a kapcsoló csak Androidon látszik, `lift` hover, skeleton és pipa csökkentett mozgásnál, nincs oldal- vagy konzolhiba.
- **Nem ellenőrzött valódi eszközön**: a rezgés erősségét és „érzetét” valódi Android-telefonon kell kipróbálni; iOS-en valódi rezgés webről nem lehetséges.

## Regresszió (2026-12-13, vasárnap)

- Vitest (PGlite) 297/297; PostgreSQL 16: minden DB-tesztfájl zöld; ESLint, TypeScript, `next build` hibátlan.
- E2E: mind a 15 csomag zöld (közte az új `e2e-haptic`, 14/14).
- Két **dátumfüggő** tesztet találtam, egyik sem a mostani változásból ered, és egyiket sem kapcsoltam ki. Mindkettő vasárnap bukott:
  - `orders.test.ts` – árpillanatkép: a demó-étrend a jövő hét vasárnapjáig érvényes. Vasárnap a rendelési ablakban csak hat tervnap marad, ezeket a korábbi tesztek lefoglalják, így a tesztnek nem jutott második szabad tervnap. Javítás: a teszt étlapról választ; az ellenőrzött szabály ugyanaz.
  - `e2e-kitchen` (helyi szkript) – a 0421-es demórendelés hummusza a terv szerdájára esik. A teszt eddig fixen a „ma + 2” napon kereste. Javítás: a napot az adatbázisból olvassa.
- **Megfigyelés (nem javítva)**: a konyhai „nyomokban tartalmazhat” jelölés a recepthez tartozik. Ha egy étrend-étkezés nincs recepthez kötve (pl. a 0412-es demórendelés hummusza), a konyha nem látja a nyomokban jelölést. Ezt a valódi étrendek feltöltésekor érdemes ellenőrizni.
- Vercel Preview: a `bd4476b` buildje sikeres („Deployment has completed”). Az oldalt innen nem tudtam megnyitni, mert a Preview Vercel-belépéssel védett (302 → SSO).
