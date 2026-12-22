# Jogosultságok

Állapot: 2026-12-22. A szabályokat három réteg védi:
1. **oldal:** szerepkör-ellenőrzés, átirányítás;
2. **adatfüggvény:** minden exportált függvény ellenőrzi a szerepkört, ezt statikus teszt kényszeríti ki
   (`guards.test.ts`);
3. **adatbázis:** sorszintű jogosultság (RLS, kényszerítve), oszlopjogok, SECURITY DEFINER függvények.

Ha az első kettő hibázna, a harmadik akkor is megállít.

## Ki mit lát és mit tehet

| Adat vagy művelet | Vendég | Edző | Admin | Konyha |
| --- | --- | --- | --- | --- |
| Saját profil, cím, allergia | olvas, ír | – | olvas, ír | – |
| Más vendég adatai | – | csak a saját vendégei: név, allergia, étrend, rendelt étkezések | mind | csak a gyártáshoz szükséges: név vagy címke, allergia, étkezés |
| Szállítási cím | saját | **nem** | mind | **nem** |
| Fizetési állapot és mód | saját | **nem** (2026-12-22 óta a felület sem adja) | mind, kézzel állítja | **nem** |
| Rendelés leadása | saját | – | – | – |
| Leadott rendelés árai | olvas | – | olvas, **nem módosít** (0023) | – |
| Rendelés állapota, lemondás | olvas | olvas | ír | olvas (gyártási lista) |
| Tételcsere, visszatérítés | értesítést kap | – | előkészít, lezár | a csere a listán látszik |
| Alapanyag, recept, kínálat, árazás | – | kínálat olvasása | ír | recept olvasása függvényen át |
| Súlyos allergiára alkalmasság | – | – | felmér; **másik** admin hagyja jóvá | eredmény a listán |
| Étrend | saját (MI) | saját vendégeinek szerkeszt, közzétesz | olvas | – |
| Értesítések | saját | saját | saját és a napló | saját |
| Napló (audit log), megőrzés | – | – | olvas, beállít | – |
| Adminfiók létrehozása | – | – | csak parancssorból | – |

## Adatbázis-szerepkörök

- **`agora_app`** (vendég és edző):
  - sorszintű szabályok: a vendég a saját sorait látja, az edző a hozzárendelt vendégekét;
  - oszlopjogok.
- **`agora_staff`** (admin és rendszer):
  - az alapértelmezett jogok miatt **új táblánál külön vissza kell vonni a jogot**, és sorszintű szabályt kell
    írni. A 0022-es táblák így készültek;
  - a 0023 óta a leadott rendelés árai triggerrel védettek.
- **`agora_kitchen`:** egyetlen táblához sincs közvetlen joga, csak függvényeken át olvas. A konyhai függvények
  kimenetében nincs cím, elérhetőség vagy fizetési adat (teszt ellenőrzi).

## Ismert korlát

Az `agora_app` oszlopjoga közös a vendégnek és az edzőnek. Ezért az edző adatbázis-szinten technikailag
olvashatná a `orders.payment_status` oszlopot. Az edzői adatfüggvények és felületek ezt nem adják ki (teszt
bizonyítja). A teljes elzáráshoz külön edzői adatbázis-szerepkör kellene. Ez a sorszintű szabályok átírásával
járna, ezért nem tettem bele ebbe a körbe.

## Tesztek

- `src/server/dal/__tests__/security-sweep.test.ts`:
  - párhuzamos rendelés, visszatérítés és csere;
  - kedvezményhalmozás;
  - rögzített árak;
  - szerepkörönként tiltott táblák;
  - konyhai és edzői adatszivárgás.
- `trainer-privacy.test.ts`, `guards.test.ts`, `auth.test.ts`, `kitchen.test.ts`, `notifications.test.ts` és a
  szerepkörönkénti E2E-csomagok.
