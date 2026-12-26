# Recept-, alapanyag- és árazási audit (H3–H4, 2026-12-26)

Ez a dokumentum a recept- és alapanyagkezelés, valamint az árazás átvizsgálását rögzíti, a talált hiányokat és a pótlásukat.
Valós receptet, árat, allergénadatot vagy ÁFA-kulcsot a munka során nem rögzítettünk, és ilyet nem is találtunk ki.
A tesztekben szereplő árak, kihozatalok, munkadíjak és ÁFA-kulcsok (0,2) **tesztértékek**: csak a képletet ellenőrzik, nem az étterem számai.

## 1. Mit találtunk (állapot a munka előtt)

| Terület | Állapot | Hiány |
| --- | --- | --- |
| Alapanyagok: név, mértékegység (g/ml), kategória, tápérték 100 g-ra, darabsúly, allergének | megvolt, adminból kezelhető | – |
| Nettó beszerzési ár (Ft/kg vagy Ft/l), árváltozás-napló | megvolt (`ingredient_price_history`) | – |
| Kihozatal (yield) | megvolt | csak egy szám; a belőle adódó Ft/g ár és a veszteség % nem látszott |
| Súlyalap (kész/nyers gramm) | megvolt | – |
| Recept: összetevők, alap-, min.- és max.-mennyiség | megvolt | – |
| Adagméret | a tápérték látszott | **az adag súlya (g/ml) nem látszott** |
| Allergének, nyomokban (keresztszennyeződés), súlyos allergiás értékelés | megvolt | – |
| Receptverziók | csak a `content_changed_at` időbélyeg | **nem volt visszakereshető, mi változott és mikor** |
| Receptkalkuláció (önköltség, ár) az adminban | nem volt | **nem látszott, mennyibe kerül egy adag** |
| Árazási verziók (fix ár / alapanyag-alapú), haszonkulcs/árrés, kerekítés, minimumár | megvolt (`admin-arak.ts`, `ingredient-pricing.ts`) | **az alapanyag-alapú módra nem volt adatbázis-szintű teszt** |
| ÁFA | `null` (beállítandó, D3) | az alapanyag-alapú mód ÁFA nélkül nem léptethető érvénybe: helyes, megtartva |
| Árazási oldal szövege | – | elavult utalás a „4d” fejlesztési szakaszra |

## 2. Mit pótoltunk

### Receptverziók (migráció `0032_recept_verziok`)
- Új tábla: `recipe_versions` (recept, verziószám, ok, teljes állapot JSON-ban, ki, milyen szerepben, mikor).
- **Új verzió** jóváhagyáskor, majd a jóváhagyott recept minden tartalmi változásakor:
  - összetevő hozzáadása, törlése vagy mennyiség/tartomány módosítása;
  - név, étkezés, leírás, elkészítés, eltarthatóság, tárolás, étrendcímkék;
  - keresztszennyeződési bejegyzés.
- **Nincs új verzió:**
  - piszkozatnál;
  - puszta státuszváltásnál (archiválás, újbóli jóváhagyás változatlan tartalommal);
  - ugyanazon adatok újramentésénél;
  - a belső időbélyegek frissítésénél.
- Visszamenőleg minden már jóváhagyott recept kapott egy 1. verziót („Kiinduló állapot …”).
- Jogosultság:
  - csak admin olvassa (vendég, edző, konyha: nincs jogosultság);
  - közvetlenül senki nem írja és nem törli, az admin sem; csak a triggerek bővítik;
  - a már leadott rendelések adagjai ettől függetlenül a rendeléskor tárolt értékek maradnak.
- Admin felület: a recept oldalán a **Verziók** szakasz. Verziónként: ok, dátum, ki, a változás szövegesen (pl. „Teszt alapanyag A: 150 → 160 g”), és az adott verzió összetevői.

### Receptkalkuláció (admin, csak olvasás)
- A recept oldalán új **Kalkuláció – egy adag** szakasz, soronként:
  - az adagban lévő mennyiség és a súlyalap;
  - a kihozatal (veszteség % vagy súlynövekedés);
  - beszerzendő mennyiség = adag ÷ kihozatal;
  - nettó ár;
  - Ft/g az adagban = nettó ár ÷ 1000 ÷ kihozatal;
  - költség.
- Összesítés:
  - adagsúly;
  - alapanyagköltség;
  - a jelenlegi ár (fix ár vagy alapanyag-alapú);
  - a kínálatok saját árai;
  - az alapanyagköltség aránya a bruttó árban.
- Alapanyag-alapú módban lépésenként: alapanyagköltség, munkadíj, rezsi, önköltség, haszon, nettó, ÁFA, kerekített bruttó, és hogy érvényesült-e a minimumár.
- Ha hiányzik egy beszerzési ár vagy az ÁFA-kulcs, **megnevezi**, és nem számol helyette feltételezett értékkel.
- Az „Összetevők egy alapadagra” összesítőben megjelent az adag súlya (g, ill. ml).

### Alapanyag oldal
- Származtatott értékek: Ft/g (ml) az adagban, a veszteség % vagy súlynövekedés, és a receptgrammok súlyalapja.
- A kihozatal mezőjének magyarázata pontosabb lett: „1 kg (l) beszerzésből ennyi kerül az adagba …”.

### Árazási oldal
- Az elavult „4d” utalás helyére a két mód rövid magyarázata került, és hogy ÁFA nélkül az alapanyag-alapú mód nem léptethető érvénybe.

## 3. Tesztek – `src/server/dal/__tests__/recipe-pricing.test.ts` (15 teszt)

| Terület | Ellenőrzés |
| --- | --- |
| Verziók | minden jóváhagyott demóreceptnek van 1. verziója; piszkozatnak nincs |
| Verziók | jóváhagyás → v1; mennyiségváltozás → v2 a különbséggel; elkészítés → v3; azonos újramentés → nincs új; keresztszennyeződés → v4; archiválás és újbóli jóváhagyás → nincs új; a v1 változatlan |
| Különbség-szöveg | új és törölt összetevő, tartomány, eltarthatóság |
| Jogosultság | vendég, edző, konyha nem olvashatja; admin nem írhat, nem módosíthat és nem törölhet; a konyha a DAL-on át sem éri el |
| Kalkuláció, fix áras (demó) mód | adagsúly 360 g; beszerzendő 200 g és 80 g; költség 800 + 80 Ft; Ft/g 5,0; ÁFA hiányában a teljes ár nem számolható, és ez ki van írva |
| ÁFA nélkül | alapanyag-alapú verzió nem léptethető érvénybe, sem létrehozáskor, sem utólag |
| Négy árazási forgatókönyv | haszonkulcs 50%; árrés 30%; 50 Ft-os kerekítés és magasabb munkadíj; 1 Ft-os kerekítés rezsiarány nélkül. A kalkuláció, egy kézzel újraírt képlet és a vendég ára (`priceDish`) mindháromban ugyanaz, és a kínálat saját ára elsőbbséget kap |
| Minimumár | érvényesül, és ez látszik |
| Hiányzó beszerzési ár | nincs ár, nincs becslés; a vendég ára sem számolható; az árváltozás-napló minden lépést rögzít |
| Leadott rendelés | új árazási verzió és kétszeres alapanyagár után is ugyanaz a végösszeg, egységár és árazási verzió |
| Visszaállítás | a kiinduló fix áras verzió újra érvénybe léptethető |

Futtatva: PGlite és PostgreSQL 16, 15/15.
A recepttel és a jogosultsággal érintkező meglévő tesztek (guards, security-sweep, trainer-db-role, admin, recipe-withdrawal, allergen-recheck, cross-contact, kitchen, trainer, audit-log, meal-safety, open-tasks) is lefutottak: 106/106.
Migrációs ellenőrzés meglévő adatbázison (`5f358f6` → 0032):
- 12 jóváhagyott recept kapott 1. verziót, egy sem maradt ki;
- `agora_app` nem olvashat;
- `agora_staff` olvashat, de nem írhat.

## 4. Döntést igénylő kérdések (nem találtunk ki rájuk szabályt)
1. **ÁFA-kulcs(ok)** (D3, könyvelő): amíg nincs beállítva, csak a fix áras mód használható. Az alapanyag-alapú kalkuláció az alapanyagköltséget így is mutatja.
2. **Valós beszerzési árak és kihozatalok:** a demóadatok mintaértékek. Éles indulás előtt az étteremnek kell rögzítenie őket (beszállítói árlista, mért tisztítási és főzési veszteség).
3. **Munkadíj, rezsi, haszonkulcs vagy árrés, minimumár, kerekítés:** üzleti döntés. A demóban nulla, illetve fix ár van.
4. **Valódi receptek és adagsúlyok:** a demóreceptek mintaadatok; a konyhavezetőnek kell jóváhagynia őket.
