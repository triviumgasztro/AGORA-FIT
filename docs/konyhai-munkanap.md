# Konyhai munkanap – mit gyárt a konyha, és mit nem (H5, 2026-12-26)

A konyha a `/konyha` felületen dolgozik. Ott három nézet van:
- a napi gyártási lista: ételek, adagváltozatok, alapanyagigény, súlyos allergiás adagok;
- a csomagolási lista: vendégenként, átvételi mód és idősáv szerint;
- a címkék: adagonként egy címke.

A konyha semmit nem módosíthat. Rendelést, tételt, visszatartást és állapotot az admin kezel.

## Szabály: a konyha csak azt készíti el, amit a rendszer enged

| Tétel | Gyártási lista | Címke | Csomagolás | Hol látszik |
| --- | --- | --- | --- | --- |
| Visszaigazolt rendelés aktív tétele | igen | igen | igen | – |
| Leadott, még nem visszaigazolt rendelés | nem | nem | nem | „várakozó” szám a napi összesítőben |
| Allergiaütközés miatt visszatartott tétel | nem | nem | nem | „Visszatartva – ne készítsd el” lista, oka: allergiaütközés |
| Visszavont recept miatt visszatartott tétel | nem | nem | nem | ugyanott, oka: a receptet visszavonták |
| Lemondott rendelés, lemondott nap vagy kicserélt tétel (visszaigazolás után) | nem | nem | nem | „Lemondva” lista |
| Rendelés után módosult recept | igen, **a rendeléskor tárolt adaggal** | igen, a tárolt adag súlyával | igen | az ételnél jelölve: „a recept a rendelés óta változott” |

Visszatartott tétel csak az admin döntésével kerülhet vissza a gyártásba. Az admin akkor oldhatja fel, ha az ok
megszűnt: a recept újra jóváhagyott, illetve az allergiaütközés már nem áll fenn. Indoklás kötelező.
Ha a rendelés állapota közben továbblép (előkészítés, elkészült), a visszatartott tétel attól még nem kerül gyártásba.

## Tesztek – `src/server/dal/__tests__/kitchen-workday.test.ts` (7 teszt)

Két vendég két napra rendel a demóadatokon, az admin visszaigazolja. Ezután:
- visszavonnak egy receptet;
- az admin lemond egy napot (a vendég naponkénti lemondása alapból ki van kapcsolva);
- egy recept mennyisége változik;
- az admin továbblépteti a rendelést.

Minden lépés után ugyanaz az egyezőségi ellenőrzés fut:
- az ételek adagszáma, az adagváltozatok, a címkék száma, a csomagolt tételek és az étkezésenkénti összesítő megegyezik
  az adatbázisban gyártandó (aktív, gyártási állapotú) tételek számával;
- visszatartott vagy lemondott tétel nincs sem a címkék, sem a csomagolási lista között.

A teszt azt is ellenőrzi, hogy:
- a konyha közvetlen SQL-lel sem írhat a rendelésekbe, tételekbe vagy visszatartásokba;
- a konyha a DAL-on keresztül sem léptetheti a rendelést, és nem oldhat fel visszatartást.

A meglévő `kitchen.test.ts`, `held-items.test.ts` és `open-tasks.test.ts` ezt kiegészíti:
- láthatóság, adatminimalizálás;
- allergiaütközés, súlyos allergia;
- csere.

Futtatva PGlite-on és PostgreSQL 16-on (valós dátum), valamint PGlite-on rögzített dátumokkal (2026-12-26, 2027-01-02, 2027-03-28).

### Dátumfüggés: vizsgálat és javítás
Rögzített dátummal (`TEST_TODAY`) a „recept a rendelés óta változott” jelzés tesztje elbukott.

Ok: a tesztóra megállított `Date`-et használt, a PGlite pedig ebből számolja a `now()` értékét. Így a rendelés és a
receptmódosítás időpontja ugyanaz lett.

A termék működését ez nem érinti: éles rendszerben az óra halad. Javítás a teszt-segédben (`test-clock.ts`): az óra a
megadott nap 10:00-ától valós ütemben halad. Mind a 19 dátumrögzítést használó tesztfájl zöld három dátumon (188 teszt).
