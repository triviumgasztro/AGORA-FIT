# Próbaüzem-szimuláció – 10 vendég, a regisztrációtól a csomagolásig (2026-12-26)

Automatizált teszt: `src/server/dal/__tests__/trial-simulation.test.ts`, 30 lépés. Valódi adat nincs benne: a vendégek `v01…v10@proba.example` címmel, „Próba Vendég NN” névvel és `+36 30 000 00NN` telefonszámmal regisztrálnak. Az árak, receptek és allergének a demóadatból jönnek, amely tesztadat, nem üzleti érték.

## Futtatás és eredmény (2026-12-26, friss futás)

| Környezet | Eredmény |
|---|---|
| PGlite, valós dátum | 30/30 |
| PostgreSQL 16 (Neon-szerű szerepkörök) | 30/30 |
| `TEST_TODAY` 2026-12-26, 2027-01-01, 2027-01-02, 2027-01-03, 2027-02-26, 2027-03-28 | 30/30 mindegyiken |

A dátumokat azért választottuk így, hogy a próba lefedje a hétvégét, az évfordulót, a hónap végét és az óraátállítás hetét.

```
npx vitest run src/server/dal/__tests__/trial-simulation.test.ts
TEST_DATABASE_URL=postgres://… npx vitest run src/server/dal/__tests__/trial-simulation.test.ts
TEST_TODAY=2027-01-03 npx vitest run src/server/dal/__tests__/trial-simulation.test.ts
```

## A tíz vendég

| # | Szerep | Mit csinál | Mit ellenőrzünk |
|---|---|---|---|
| V01 | csak ételt rendel | Étlapról rendel 2 napra × 3 étkezést, kiszállítással Tatabányára, visszaváltható dobozban | A cím a profilban marad. A rendelés állapota „leadva / fizetésre vár”. A fizetést az admin kézzel rögzíti, valódi pénzmozgás nélkül. A konyhán kiszállítás és visszaváltható doboz jelenik meg. |
| V02 | saját MI-étrend | Kérdőívet tölt ki; az admin jóváhagyja a célértéket; a vendég 1 hetes tervet generál, aktiválja, 3 napot rendel | Jóváhagyás előtt nem tervezhet. A terv az első rendelhető naptól indul. |
| V03 | edzőtől kap étrendet | Edzői kóddal és névvel regisztrál. Az edző hétnapos étrendet készít a kínálatából, és jóváhagyja. A vendég edzői kedvezménnyel rendel. | Csak a saját edzője látja, a másik edző nem. A kedvezmény kód nélkül nem jár, és csak egy kedvezmény lehet (D8). Az edző látja a rendelést, a fizetési adatát nem. |
| V04 | többhetes étrend | 2 hetes MI-terv, 14 nap × 3 étkezés egy rendelésben | 42 tétel, a terv utolsó napja az első nap + 13. |
| V05 | allergiás | Tej: allergia; földimogyoró: **súlyos** | Tejes étel nem rendelhető. Súlyos allergiánál csak jóváhagyott kockázatértékelésű recept rendelhető, és külön megerősítés kell. A konyhán a súlyos allergia jelzés megjelenik. A címkéin nincs tej vagy földimogyoró. |
| V06 | ételt cserél | Az MI-tervben egy ebédet másik engedélyezett ételre cserél; rendeléskor egy vacsorát az étlapról választ | A cserélt étel a tervben. A rendelésben az adott sor forrása „étlap”, a választott recepttel. |
| V07 | adagot módosít | A tervben az ebédet egy fokkal nagyobb adagra állítja | Alapadag × szorzó. A rendelés pontosan a terv mennyiségét tárolja. A címke súlya ezt mutatja, és a konyhán külön adagváltozatként jelenik meg. |
| V08 | részben rendel | Első nap csak ebéd, második nap csak reggeli | A 2 napos határidő és a 2000 Ft-os minimum változatlan. A határidő után a vendég nem mondhat le. A rendelés végigmegy az állapotokon: előkészítés, elkészült, teljesítve. |
| V09 | lemondja a rendelését | A visszaigazolás után, a határidő előtt lemondja | A visszaigazolt rendelés is lemondható (jóváhagyott szabály). Napló: `rendeles/ugyfel`. A konyha értesül. Az első napon a „ne készítsd el” listán szerepel, gyártásban és csomagban nincs. |
| V10 | problémás tétel | Tojásos ételt rendel 2 napra, a visszaigazolás után tojásallergiát jelez | Mindkét tétel visszatartva („allergiaütközés”), az admin listáján. Az admin az első napit tojásmentes ételre cseréli, a vendég értesül. A második napi visszatartva marad: a konyhán listázva, de nincs gyártásban, csomagban és címkén. |

## Admin és konyha

- **Admin:**
  - mind a 10 rendelésről értesítést kap (`uj_rendeles`);
  - visszaigazol, és a vendégek értesítést kapnak az állapotváltozásról;
  - a fizetést csak kézzel rögzíti;
  - a teljesített rendelés már nem mondható le.
- **Konyha, első gyártási nap:**
  - Az összes adag megegyezik az adatbázissal (csak aktív, visszaigazolt tétel). Ugyanannyi címke készül, ahány adag.
  - A még nem visszaigazolt rendelések külön számlálón jelennek meg; ez itt a demó egyetlen ilyen rendelése.
  - Csomagolás vendégenként: V09 nincs benne, V08-nál csak az ebéd.
  - A vendég a konyhai nézetet nem éri el, a konyha az admin rendeléslistát nem.
- **Jogosultság:** a vendég nem látja más rendelését (DAL és közvetlen SQL is).

## A próba megállapításai: döntést vagy előkészítést igényelnek

1. **Súlyos allergia: a demó étlapon egyetlen étel rendelhető súlyos földimogyoró-allergiával.** Ennek oka, hogy csak egy jóváhagyott kockázatértékelés van rögzítve. A szabály helyes és szigorú; nem lazítottuk. **Teendő az indulás előtt:** az étterem a valós receptekhez rögzítse a kockázatértékeléseket az adminban (konyhai folyamat, beszállítói specifikáció). Ezt mi nem találhatjuk ki.
2. **MI-célértékek: alapból minden vendég célértéke admin-jóváhagyásra vár,** mert az automatikus kcal-tartomány nincs beállítva (0025). **Üzleti/szakmai döntés:** az automatikus tartomány (pl. dietetikus javaslata alapján), vagy minden MI-vendég kézi jóváhagyása a próbaüzemben.
3. **Edzői kedvezmény: a rendeléskor a vendégnek be kell írnia az edző kódját,** a kapcsolt edző kedvezménye sem jár automatikusan. A felület ezt egyértelműen kéri („Add meg az edződ ajánlói kódját.”). Ha a kapcsolt vendégnek kód nélkül, automatikusan kellene járnia, az **üzleti döntés**; a jelenlegi szabályt nem módosítottuk.
4. **Adagméret újraválasztása:** a tervező a célértékhez hangolva már módosíthatja az adagot. Ha a vendég ugyanazt vagy közeli méretet választja, a jóváhagyott szabály szerint az alapadag × szorzó áll vissza, és a hangolt grammok elvesznek. Ez lehet kisebb is, mint a korábbi. Nem hiba, de **UX-döntés** kérdése: elég-e a felületen jelezni, vagy az azonos méret választása ne változtasson semmit.

## Amit a szimuláció nem helyettesít

- Valódi eszközös kipróbálás: mobil, tablet, konyhai kijelző, címkenyomtató (lásd `docs/agora-fit-probauzem-terv.md`).
- Valódi e-mail-kézbesítés és valódi fizetés. Egyik sincs bekötve, és szándékosan nem szimulálunk sikeres fizetést.
- Valós receptek, árak és allergénadatok ellenőrzése: az étterem feladata.
