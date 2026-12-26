# AGORA FIT – próbaüzemi terv (2026-12-26)

**Kapcsolódó dokumentumok:**
- lépésről lépésre: [probauzem-forgatokonyv.md](probauzem-forgatokonyv.md);
- az automatizált 10 vendéges előpróba: [probauzem-szimulacio.md](probauzem-szimulacio.md);
- eszközök: [eszkozteszt-lista.md](eszkozteszt-lista.md);
- jogi teendők: [jogi-dokumentumlista.md](jogi-dokumentumlista.md);
- a végleges állapot: [technikai-ellenorzolista.md](technikai-ellenorzolista.md).

**Alapelvek:**
- A próbaüzem **Preview-környezetben**, külön, új Preview-adatbázison fut. Production és éles adatbázis nem kell hozzá.
- Valódi e-mail nem megy ki: az értesítések a fiókon belül jelennek meg.
- Valódi online fizetés nincs: a fizetést az admin rögzíti.
- Ha a próbaüzemben valódi étel készül és valódi pénz mozog, ahhoz előbb a könyvelő és az élelmiszer-biztonsági
  felelős döntése kell (lásd 1. fázis).

## 1. Szerepek és felelősök

| Szerep | Létszám | Feladat |
| --- | --- | --- |
| Próbaüzem-vezető (T) | 1 | ütemezés, napi hibaátnézés, döntések, lezárás |
| Admin | 2 | rendelésfeldolgozás, fizetésrögzítés, lemondás, visszatartás, csere. A második admin a súlyos allergia jóváhagyásához kell (négy szem). |
| Konyha | 1–2 | napi lista, gyártás, címke, csomagolás |
| Edző | 1–2 | vendégeim, étrend-szerkesztés, kód és kupon |
| Próbavendég (belső munkatárs, tájékoztatva) | 10 | a 3. pont szerinti szerepek |
| Élelmiszer-biztonsági felelős (É) | 1 | allergénadatok, címke, keresztszennyeződés, „ne készítsd el” szabály betartása |
| Fejlesztés | 1 | hibajavítás a feature ágon; javítás csak Preview-ba |

## 2. Ütemterv

### 0. fázis – előkészítés (indulás előtt 1 héttel)
1. **Új Preview-adatbázis**, demóadat nélkül vagy mellett (T dönt).
   - A régi Preview-adatbázist nem töröljük.
   - `npm run ops:check`: az eredmény legyen „naprakész”; a `/api/health` legyen 200.
2. **Valós törzsadat** az admin felületén, két ember ellenőrzésével:
   - alapanyagok tápértékkel és allergénekkel (beszállítói specifikációból);
   - receptek, keresztszennyeződési és súlyos allergiás kockázatértékelés;
   - kínálat.

   A fejlesztés ilyen adatot nem talál ki.
3. **Árak:** valós árak, vagy a próbára szánt mintaárak, egyértelműen jelölve. ÁFA-kulcs csak a könyvelő döntése után.
4. **Fiókok:** 2 admin, konyha, 1–2 edző (kóddal), 10 próbavendég. A próbavendégek a saját munkahelyi e-mail-címükkel
   regisztrálnak.
5. **Szövegek:**
   - ideiglenes adatkezelési tájékoztató és próbaüzemi feltételek (J);
   - a kockázati tájékoztató jóváhagyott szövege (É, J). A mostani demószöveg nem használható.
6. **Eszközök:** iPhone, Android, tablet a konyhába, asztali gép, címkenyomtató. Döntés a címkeméretről (lásd
   `eszkozteszt-lista.md`).
7. **Hibanapló** és a „ne készítsd el” papíralapú tartaléklista előkészítése.
8. **Mentés:** az első valós adatfelvitel után, és egy visszaállítási próba nem éles célba (`scripts/restore.sh`).

### 1. fázis – száraz próba (1–2 nap)
- Rendelés, visszaigazolás, konyhai lista, címke és csomagolás, valódi gyártás nélkül.
- A konyha kinyomtatja a listát és a címkéket, és tételenként egyezteti az adatbázissal (5. pont).

### 2. fázis – kis próba (3–5 nap, 3–5 vendég)
- Valódi gyártás, ha a könyvelő és az É jóváhagyta; különben folytatódik a száraz próba.
- Napi menetrend:

| Mikor | Ki | Mit |
| --- | --- | --- |
| reggel | admin | új rendelések visszaigazolása; visszatartott tételek kezelése |
| reggel | konyha | a nap gyártási listája, a „ne készítsd el” lista, címkenyomtatás, csomagolás |
| 12:00 előtt | vendég | a holnapi napok lemondása még lehetséges |
| 12:00 után | admin | a holnapi lemondások csak adminon át, indoklással |
| délután | admin | fizetések rögzítése, visszatérítési teendők (kézi) |
| nap végén | próbaüzem-vezető | hibanapló átnézése, döntések |

### 3. fázis – teljes próba (5–7 nap, 10 vendég)
- A 3. pont szerinti tíz szerep, legalább egy teljes hét.
- Közben az eszközteszt-lista minden sora legalább egyszer.

### 4. fázis – lezárás (1 nap)
- Sikerkritériumok kiértékelése (6. pont).
- A próbabeállítások visszaállítása vagy dokumentálása: lemondási szabály, megőrzési tesztszabály, MI-tartomány.
- Döntés az élesítésről (7. pont).

## 3. Tesztfelhasználók és tesztrendelések

A tíz szerep az automatizált előpróbából jön (`probauzem-szimulacio.md`, V01–V10). Valódi eszközön, valódi
emberekkel kell megismételni.

| # | Szerep | Rendelés | Amit külön figyelünk |
| --- | --- | --- | --- |
| P01 | csak ételt rendel | 2 nap × 3 étkezés, kiszállítás, visszaváltható doboz | cím a profilban; fizetés kézi rögzítése |
| P02 | saját MI-étrend | kérdőív → admin jóváhagyja a célt → 1 hetes terv → 3 nap | jóváhagyás előtt nem tervezhet |
| P03 | edzői vendég | edzői kód, edzői étrend, kedvezmény | csak a saját edzője látja; egy kedvezmény (D8); az edző nem lát fizetési adatot |
| P04 | többhetes | 2 hét × 3 étkezés | 42 tétel, helyes utolsó nap |
| P05 | allergiás | tej allergia, földimogyoró súlyos | tejes nem rendelhető; súlyos allergiánál csak jóváhagyott kockázatértékelésű étel; a konyhán jelölve |
| P06 | cserél | MI-terv ebédcsere + étlapos vacsora | a forrás és a recept a rendelésben |
| P07 | adagot módosít | nagyobb ebédadag | a címke súlya és a konyhai adagváltozat |
| P08 | részleges napok | 1. nap ebéd, 2. nap reggeli | 2 napos határidő, 2000 Ft minimum változatlan |
| P09 | lemond | visszaigazolás után, előző nap 12:00 előtt; majd egy 12:00 utáni kísérlet | 12:00 előtt sikerül, utána csak admin; minden lemondás a naplóban; nincs a gyártásban |
| P10 | utólagos allergia | tojásos étel, majd tojásallergia megadása | a tétel visszatartva; admin cserél vagy lemond; **a konyha nem készíti el** |

**Admin-esetek:**
- napi lemondás indoklással;
- fizetett rendelés lemondása, ami visszatérítésre vár (kézi ügyintézés, pénz nem mozdul a rendszerből);
- recept visszavonása egy már rendelt ételnél, ami a tételt visszatartja.

## 4. Konyhai ellenőrzés (minden gyártási napon)
1. A **gyártási lista** adagszáma = a címkék száma = a csomagolási lista adagszáma. Eltérésnél azonnal jelezni.
2. A **„ne készítsd el”** blokkban szereplő tétel (visszatartott, lemondott) nem készül el, és nem kap címkét.
   Ezt a rendszer is így adja (`docs/konyhai-munkanap.md`); a konyha szemmel is ellenőrzi.
3. A **súlyos allergia** jelölésű adagok külön, a kockázatértékelés szerint készülnek.
4. A **„receptváltozás a rendelés óta”** jelölésnél a rendelt adagsúly és összetétel az irányadó. Kérdés esetén az admin dönt.
5. A **címkén** az allergének és a „nincs felmérve” sor olvasható; a tárolási és fogyaszthatósági sort kitöltik.
6. A nap végén a kinyomtatott lista lefűzve (tartalék, ha a rendszer nem érhető el).

## 5. Címkenyomtatási próba
1. Választott nyomtató és címkeméret.
   - 62 mm-es végtelenített tekercs automatikus hosszal, vagy legalább 100×150 mm.
   - 62×100 mm-re a mostani tartalom nem fér rá.
2. `/konyha/cimkek` → „Címkenyomtatóra (egy címke oldalanként)”. A nyomtatási ablakban:
   - papírméret = címkeméret;
   - margó 0;
   - fejléc és lábléc ki;
   - 100%.
3. Egy teljes nap címkéi: a darabszám egyezik a gyártási listával, nincs levágott sor, a vonalak kitölthetők.
4. Hűtőpróba: 24 óra hűtőben, páralecsapódás után is olvasható-e.
5. Tartalék: A4-es nyomtatás (alapértelmezett mód), ha a címkenyomtató nem működik.

## 6. Hibabejelentés
**Egy közös hibanapló** (táblázat). Oszlopok:
- azonosító, dátum és idő, bejelentő, szerep;
- eszköz és böngésző, oldal (cím);
- lépések, elvárt és tényleges eredmény, képernyőkép;
- súlyosság, állapot, felelős, javítás (commit), újratesztelve.

**Súlyosság:**
- **Blokkoló:**
  - allergén- vagy élelmiszer-biztonsági hiba;
  - más vendég adatának megjelenése;
  - rossz ár vagy összeg;
  - a rendelés nem adható le;
  - a konyha nem tud dolgozni.
- **Fontos:** hibás működés, de van megkerülő út.
- **Kozmetikai:** megjelenés, szöveg.

**Azonnali teendő blokkoló allergén- vagy adatvédelmi hibánál:**
1. Az érintett tétel nem készül el (az admin visszatartja vagy lemondja).
2. A próbaüzem-vezető azonnal értesítést kap.
3. Adatvédelmi gyanúnál az érintett fiók letiltása.

**Javítás:**
- csak a feature ágon, teszttel;
- Preview-ba telepítés, majd újrateszt a bejelentővel;
- a hibanaplóban lezárva.

Production és a main ág a próbaüzem alatt nem változik.

**Napi hibaátnézés:** 15 perc, a próbaüzem-vezető vezeti, és ő dönti el, mi a következő napi javítás.

## 7. Sikerkritériumok (a próbaüzem végén)

| # | Kritérium | Mérés |
| --- | --- | --- |
| S1 | Nincs nyitott blokkoló hiba | hibanapló |
| S2 | Nem készült el visszatartott vagy lemondott tétel; nem volt allergén-incidens | konyhai egyeztetés naponta, É aláírása |
| S3 | Minden gyártási napon: gyártási lista = címkék = csomagolás = adatbázis | konyhai egyeztetőlap |
| S4 | Minden lemondás a szabály szerint (előző nap 12:00) és naplózva | `/admin/lemondasok` és napló, szúrópróba |
| S5 | Minden rendelés ára a leadáskori ár; a fizetés és a visszatérítési teendő mindenhol rögzítve | admin rendeléslista, egyeztetés |
| S6 | A vendégek segítség nélkül végigvisznek egy rendelést (legalább 8 a 10-ből) | rövid visszajelző kérdőív |
| S7 | Az eszköztesztlista minden sora kipróbálva; a hibák a naplóban | `eszkozteszt-lista.md` |
| S8 | Címkenyomtatás egy teljes napra hibátlan; hűtőpróba megvan | 5. pont |
| S9 | Mentés és visszaállítási próba nem éles célba sikeres | `uzemeltetes-elokeszites.md` |
| S10 | Egyik szerepkör sem látott a jogosultságán kívüli adatot | hibanapló + a vendég, edző és konyha szúrópróbája |

## 8. Élesítési feltételek (go-live)

Mind teljesül, és a felelősök írásban jóváhagyják.
1. **Próbaüzem:** S1–S10 teljesült.
2. **Döntések megszülettek és rögzítve vannak:**
   - fizetési mód vagy szolgáltató (D9);
   - ÁFA és számlázás (K);
   - e-mail-szolgáltató, vagy döntés, hogy nincs e-mail;
   - címkenyomtató;
   - hibafigyelés és riasztás;
   - mentési rend;
   - az MI-kalóriatartomány, vagy döntés a kézi jóváhagyásról.
3. **Jogi dokumentumok:** a `jogi-dokumentumlista.md` minden „igen” sora kész, jóváhagyva (J, K, É), és a helyőrzők
   helyén szerepel.
4. **Valós adatok:** árak, receptek, tápértékek, allergének és kockázatértékelések kettős ellenőrzéssel. Demóadat
   nincs.
5. **Production környezet:**
   - külön EU-régiós adatbázis;
   - migráció kézzel; az `npm run ops:check` eredménye „naprakész”, és nem jelez „hiba” szintű problémát;
   - `/api/health` 200;
   - az első admin létrehozása után az `ADMIN_PASSWORD` törölve;
   - nincs `AGORA_DEMO_SEED`;
   - a mentés be van állítva.
6. **Adatfeldolgozói szerződések** megkötve (hosting, adatbázis és a kiválasztott szolgáltatók).
7. **Technikai ellenőrzés:** a [technikai-ellenorzolista.md](technikai-ellenorzolista.md) B része (⛔) üres; a
   telepítendő commiton a teljes regresszió friss és zöld.
8. **Jóváhagyás:** tulajdonos (T), élelmiszer-biztonsági felelős (É), jogász (J), könyvelő (K).

A jogszabályi megfelelést nem a technikai tesztek igazolják, hanem a szakemberek jóváhagyása.
