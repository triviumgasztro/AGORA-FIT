# 4. szakasz – működési terv, 2. változat: két vendégútvonal, MI-étrend, előfizetés, központi konyha

Állapot: **jóváhagyva** (D25 után). Kód nem készült hozzá. A `main` ág és az éles oldal érintetlen.

Változás az 1. változathoz képest:
- az edzői kód nem kötelező;
- új, önálló útvonal: MI-alapú étrendtervezés havi előfizetéssel;
- egészségügyi adatfelvétel és kockázatszűrés;
- előfizetési adatmodell;
- bővített adatvédelmi fejezet.

Megmarad: az AGORA kínálatából dolgozunk, a központi konyha és az edzői kupon.

---

## 1. Az üzleti modell egy oldalon

```
                         AGORA (admin)
       alapanyagok · receptek · konyhai komponensek · árak · kínálatok
                                │
            ┌───────────────────┼───────────────────┐
            ▼                   ▼                   ▼
   1. EDZŐVEL ÉRKEZŐ     2. ÖNÁLLÓ, MI-ALAPÚ    3. ÉTLAP (mindenkinek)
   az edző állítja       a rendszer állítja     étrend nélkül: az AGORA
   össze az étrendet     össze, havi            étlapjáról, alapadagokkal,
   az edző kínálatából;  előfizetéssel          előfizetés nélkül is
   opcionális kupon      (díj ≠ ételek ára)
            │                   │                   │
            └───────────────────┼───────────────────┘
                                ▼
          a vendég étkezésenként, naponként rendel (meglévő felület)
                                ▼
          KÖZPONTI KONYHA: egy közös termelési lista, alapanyagigény, címkék
```

**Alapszabályok**

1. Étrendbe csak az AGORA által jóváhagyott alapanyag, recept vagy konyhai komponens kerülhet, akár edző,
   akár MI, akár admin állítja össze. Ezt az adatbázis is kikényszeríti.
2. A vendég allergiáját semmilyen útvonal nem írhatja felül. Olyan ételt, amelynek összetevője a vendég
   allergénje, intoleranciája vagy kerülendő alapanyaga, a rendszer nem tesz étrendbe, és nem enged megrendelni.
   A közös konyhai környezet miatti keresztszennyeződést **nem tudjuk kizárni, és nem is állítjuk**, hogy kizárt.
   Ezt a kockázatot a 3.6 szerint kezeljük.
3. Egy vendégnek egyszerre **egy aktív étrendforrása** van: edző vagy MI (vagy admin) – így mindig egyértelmű,
   ki felel az étrendért.
4. Minden rendelés ugyanabba a konyhai rendszerbe fut.
5. Az edző csak a saját vendégeit látja. Az önálló vendég senkihez sincs automatikusan rendelve.
6. **Az étlapról minden regisztrált vendég rendelhet**, előfizetés és étrend nélkül is (D7), és akkor is, ha
   kockázati jelzés miatt nem kaphat MI-étrendet (D3). Mindig a 3.6 allergén- és élelmiszer-biztonsági szabályai
   szerint.

## 2. Szereplők és felületek

| Felület | Útvonal | Ki használja | Állapot |
| --- | --- | --- | --- |
| Vendég | meglévő oldalak + új bevezető és előfizetés-oldalak | vendég (mindkét útvonal) | a jóváhagyott dizájn marad; új oldalak ugyanabban az arculatban |
| Edzői | `/edzo/…` | személyi edző | új |
| Admin | `/admin/…` | AGORA munkatárs | új |
| Konyha | `/admin/konyha/…` és nyomtatható nézetek | konyha | új |

Szerepkörök: `ugyfel` (vendég), `edzo`, `admin`; javasolt új: `konyha`. A vendég „útvonala” nem külön
szerepkör, hanem a vendég adata (`customers.path`). Így ugyanaz a vendégfelület szolgálja ki mindkét csoportot.

---

## 3. Regisztráció és első adatfelvétel

### 3.1 Regisztráció (közös)

A meglévő regisztrációs űrlap változatlan. Az edzői kód mező már most is „nem kötelező”. Új a 18 éves korhatár
nyilatkozata, valamint a hozzájárulások pontosítása (3.4).

Belépés után, amíg a vendég nem választott útvonalat, egy **bevezető oldal** jelenik meg (új oldal a meglévő
arculatban):

```
Hogyan szeretnéd az étrendedet?
  ┌──────────────────────────┐ ┌──────────────────────────────┐ ┌──────────────────────────┐
  │ Edzőm állítja össze      │ │ Személyre szabott étrend (MI)│ │ Most csak rendelnék      │
  │ Edzői kód / meghívó      │ │ Adatfelvétel → célok → terv  │ │ Az AGORA étlapjáról      │
  └──────────────────────────┘ └──────────────────────────────┘ └──────────────────────────┘
```

A választás később módosítható. Az allergia-adatfelvétel (3.3, C blokk) mindhárom esetben kötelező a rendelés
előtt.

### 3.2 Edzővel érkező vendég
A vendég háromféleképpen kapcsolódhat edzőhöz (D11):
- **edzői kóddal** regisztrációkor vagy később a Fiókban;
- **meghívó linkkel**, amelyet az edző küld a felületéről (a link tartalmazza a kódot);
- **az admin rendeli hozzá** (indoklással, naplózva).

Edzőhöz kapcsolódás nélkül a vendég fiókja él, és az étlapról (3.7) rendelhet (D7).
Az **allergia- és ételérzékenységi rész (3.3, C blokk) ennél az útvonalnál is kötelező**: az edző étrendjét a
rendszer ehhez méri, és az allergén ételt elutasítja (D18).

### 3.3 Önálló vendég – részletes adatfelvétel
Lépésenkénti kérdőív, az eddigi űrlapok stílusában. Megszakítható, folytatható; minden lépés külön mentődik.

| Blokk | Adatok | Kötelező? | Mire kell |
| --- | --- | --- | --- |
| A. Alapadatok | születési év és hónap (18+), testsúly (kg), magasság (cm), nem (férfi / nő / nem adom meg) | igen; a nem opcionális | energiaszükséglet |
| B. Életmód | aktivitási szint (5 fokozat, példákkal), heti edzésszám, munka jellege | igen | aktivitási szorzó |
| C. Allergiák, intoleranciák, kerülendők | az EU 14 allergénje egyenként, **súlyossággal** (intolerancia / allergia / súlyos allergia, 3.6); laktóz- és gluténérzékenység; kerülendő alapanyagok; egyéb (szabad szöveg csak az adminnak, kézi ellenőrzésre) | igen (a „nincs” is válasz) | kizárás, kockázatkezelés |
| D. Preferenciák | étrendtípus (mindenevő, vegetáriánus, peszketáriánus, sertéshús nélkül …), napi étkezésszám (3–5), mely étkezéseket kéri | igen | szerkezet |
| E. Nem kedvelt alapanyagok | választás az AGORA alapanyaglistájából | nem | kizárás |
| F. Cél | fogyás / súlytartás / izomépítés; fogyásnál a kívánt ütem (lassú / közepes) | igen | kalóriacél |
| G. Egészségügyi szűrés | lásd 3.5 | igen | biztonság |
| H. Hozzájárulások | lásd 3.4 | igen | jogalap |

**Nem:** az energiaszámítási képlet a nemtől függ. Ha a vendég nem adja meg, a két képlet átlagával számolunk.
Ezt a vendég látja, és bármikor módosíthatja.

### 3.4 Hozzájárulások (külön, egyenként, visszavonhatóan)
A regisztráció mostani egyetlen egészségügyi jelölőnégyzete helyett:

| Hozzájárulás | Kinél | Kötelező? |
| --- | --- | --- |
| ÁSZF, adatkezelési tájékoztató | mindenki | igen |
| Egészségügyi adatok kezelése (allergia, testadatok, cél) az étrend és a gyártás céljára | mindenki | igen, a szolgáltatáshoz |
| Adatok megosztása az edzővel | edzői vendég | igen, az edzői útvonalhoz |
| Automatizált (MI-) étrendtervezés | önálló vendég | igen, az MI-útvonalhoz |

Minden hozzájárulásnál tároljuk: mire szól, a szöveg verziója, mikor adta, mikor vonta vissza.
Visszavonás esetén a megfelelő funkció leáll, például az MI nem generál új étrendet.

### 3.5 Egészségügyi kockázatszűrés
A szolgáltatás **általános fitness célú étkezéstervezés és ételkiszállítás**, nem gyógyászati vagy terápiás étrend.
Az AGORA dietetikust nem alkalmaz, és nem végez szakmai jóváhagyást. Ezért a szűrés célja annak felismerése, hogy
egy vendégnek a személyre szabott (MI-) étrend nem megfelelő. **Részletes kórtörténetet nem kérünk:** csak
rövid, igen/nem kérdések, szabad szöveges mező és diagnózis nélkül (D3):

- várandósság, szoptatás;
- cukorbetegség, vese-, máj- vagy pajzsmirigybetegség, szív- és érrendszeri betegség;
- étkezési zavar;
- orvos által előírt diéta vagy táplálkozást befolyásoló gyógyszer;
- közelmúltbeli műtét, súlyos betegség;
- súlyos allergiás reakció (anafilaxia) a kórelőzményben – ez nem az MI-étrendet zárja ki, hanem a 3.6 szerinti
  „súlyos allergia” jelölést állítja be.

Automatikus jelzés a számolt értékekből is: BMI < 18,5 vagy ≥ 40, vagy irreális cél (pl. túl gyors fogyás).

**Adattakarékosság:** a rendszer nem tárolja, hogy melyik kérdésre adott „igen” választ. Csak annyit tárol, hogy
van-e kockázati jelzés, mikor, és melyik kérdéssor-verzió alapján. A vendég a kérdőívet bármikor újra kitöltheti.

| Eredmény | Mi történik |
| --- | --- |
| nincs kockázat | az étrend azonnal elkészül |
| kockázati jelzés (bármely „igen” a fenti egészségi kérdésekre, vagy a számolt értékekből) | **nem készül automatikus, személyre szabott MI-étkezési terv.** A vendég érthető tájékoztatást kap, hogy étrendjéről egyeztessen orvosával vagy megfelelő szakemberrel. Az AGORA nem végez szakmai felülvizsgálatot. **Ez nem tiltja az étlap (3.7) megtekintését és a rendelést:** a vendég rendelheti azokat az ételeket, amelyeket a 3.6 allergén- és élelmiszer-biztonsági szabályai megengednek. Az edzői útvonal is nyitva áll (D3) |
| súlyos allergia | kockázati figyelmeztetés; étrendbe és rendelésbe csak a 3.6 szerint engedélyezett ételek kerülhetnek. Ha egyetlen étel sem vállalható, sem étrend, sem rendelés nem készül, és a vendég erről tájékoztatást kap |

Minden képernyőn és a dokumentumokban: **az étrend nem orvosi kezelés, és nem helyettesíti az orvost vagy a
dietetikust.**

### 3.6 Allergének és keresztszennyeződési kockázat

**Alapelv:** az AGORA közös konyhájában a keresztszennyeződés teljes kizárását nem tudjuk és nem vállaljuk
garantálni. A rendszer ezért nem tagadja a kockázatot, hanem **pontos tájékoztatással, kötelező elfogadással és
egyértelmű tiltó szabályokkal kezeli**.

**1. Adatok az ételekről (admin, kötelező)**
- Minden alapanyagnál az EU 14 allergénjéből, hogy **összetevőként tartalmazza-e**. A „nem tartalmazza” is
  kitöltendő adat.
- Minden receptnél és komponensnél a teljes összetevőlista, és ebből automatikusan az allergénlista.
- **Keresztszennyeződési kockázat receptenként és allergénenként**, nem konyhaszintű általános figyelmeztetésként.
  Nincs automatikus „nyomokban tartalmazhat” minden ételnél. Egy bejegyzés tartalma:
  - kockázat: *nyomokban tartalmazhat*, vagy *nem azonosítottunk kockázatot*;
  - forrás:
    - az alapanyag dokumentációja (a beszállítói specifikáció „nyomokban tartalmazhat” adata);
    - a tényleges konyhai folyamat (közös eszköz, sütőolaj, munkafelület, sorrend, tárolás);
  - rövid indoklás, ki és mikor rögzítette.

  „Nyomokban tartalmazhat” csak ott jelenik meg a felületen és a címkén, ahol ilyen bejegyzés van.
  A „nem azonosítottunk kockázatot” bejegyzés sem jelenti, hogy a keresztszennyeződés kizárt: a közös
  tájékoztató (4. pont) ilyenkor is érvényes.
- **A rögzítés hiánya nem kockázatmentesség:** ha egy ételnél egy allergénre nincs bejegyzés, akkor az *nem
  értékelt*. Súlyos allergiánál ez tiltó ok (3. pont).
- **Súlyos allergiás vendégnek való rendelhetőség** receptenként és allergénenként, **kizárólag dokumentált,
  jóváhagyott kockázatértékelés alapján**. Nem egyszerű kapcsoló, hanem egy kitöltött és jóváhagyott értékelési
  lap:
  - **Veszélyforrások:**
    - az összetevők és a beszállítói dokumentáció ellenőrzése (csatolható specifikációkkal);
    - közös eszközök, felületek, sütőolaj;
    - az elkészítés sorrendje, tárolás, adagolás és csomagolás.
  - **Intézkedések:** pl. elkülönített eszköz és munkaterület, elkészítési sorrend, takarítás, külön csomagolás és
    jelölés. Ezeknek a konyhai munkautasításban is szerepelniük kell.
  - **Fennmaradó kockázat** és a következtetés: rendelhető-e súlyos allergiásnak.
  - **Négy szem elve:** az értékelést név szerint egy konyhai felelős (pl. konyhavezető) készíti, és egy másik
    személy, egy admin hagyja jóvá. Ugyanaz a személy nem végezheti mindkettőt.
  - **Érvényesség:** felülvizsgálati határidővel (javaslat: 12 hónap); lejáratkor automatikusan megszűnik.
  - **Automatikus visszavonás:**
    - ha a recept, egy összetevő vagy beszállító, illetve egy allergén- vagy keresztszennyeződési adat változik;
    - ilyenkor az étel súlyos allergiásnak újra nem rendelhető, amíg új értékelést nem hagynak jóvá.

  **Alapértelmezés: nem rendelhető.** Minden értékelés, jóváhagyás és visszavonás naplózódik, és visszakereshető.
- Recept nem hagyható jóvá, amíg bármely összetevőjének allergénadata hiányzik.

**2. Adatok a vendégről (vendég)**
- Allergének (EU 14) súlyossággal: **intolerancia**, **allergia**, **súlyos allergia** (anafilaxia kockázata,
  orvos által előírt sürgősségi gyógyszer).
- Intoleranciák (pl. laktóz, glutén) és **kerülendő alapanyagok** (az AGORA alapanyaglistájából).
- Bármikor módosíthatja. Változáskor a nyitott, még le nem zárt rendelési tételeket a rendszer újra ellenőrzi
  (lásd 5. pont).

**3. Szabályok (szerveroldalon és az adatbázisban is kikényszerítve)**

| Helyzet | Étrendben | Rendelés |
| --- | --- | --- |
| Az étel **összetevőként tartalmazza** a vendég allergénjét, intoleranciáját vagy kerülendő alapanyagát (bármilyen súlyosság) | nem kerülhet bele (edző, MI, admin sem teheti) | **tiltva** |
| Súlyos allergia; az étel összetevőként nem tartalmazza, de erre az allergénre **nincs érvényes, jóváhagyott kockázatértékelése** (nem értékelt, nyomokban tartalmazhat, lejárt vagy visszavont) | nem kerülhet bele | **tiltva**, indoklással |
| Súlyos allergia; az étel összetevőként nem tartalmazza, és erre az allergénre **érvényes, jóváhagyott kockázatértékelés** engedi | belekerülhet, figyelmeztetéssel | engedélyezett, a súlyos allergiára vonatkozó **külön megerősítéssel** (4. pont) |
| Allergia vagy intolerancia (nem súlyos); az étel összetevőként nem tartalmazza | belekerülhet; ha az ételnél erre az allergénre „nyomokban tartalmazhat” bejegyzés van, figyelmeztetéssel | engedélyezett, a közös kockázati tájékoztató elfogadásával |
| Nincs megadott allergia | – | engedélyezett, a közös kockázati tájékoztató elfogadásával |

Ha egy súlyos allergiás vendégnek egyetlen engedélyezett étel sem marad, nem kap étrendet, és nem rendelhet. A felület
ezt érthetően közli, és az AGORA elérhetőségét adja meg.

**4. Kötelező tájékoztatás és elfogadás**
- **Kockázati tájékoztató** (verziózott szöveg, az AGORA és a jogász adja), lényege: az ételek közös konyhában
  készülnek, ahol különböző allergéneket is feldolgozunk; a keresztszennyeződés nem zárható ki; az ételek nem garantáltan
  allergénmentesek.
- **Minden rendelés előtt el kell fogadni**: a rendelés áttekintő lépésében egy kötelező jelölőnégyzet a meglévő
  űrlapelemmel, a tájékoztató szövegére mutató linkkel. Elfogadás nélkül a szerver a rendelést nem rögzíti.
- **Súlyos allergiás vendégnél** emellett egy külön megerősítés, amely tételesen felsorolja az érintett
  allergéneket és a figyelmeztetéseket.
- Tárolódik: ki, mikor, melyik szövegverziót és melyik rendeléshez fogadta el. Új szövegverziónál az elfogadás
  újra kell.

**5. Ha a vendég allergiája változik**
A le nem zárt napok ütköző tételeit a rendszer **„allergiaütközés”** állapotba teszi. Ezeket nem gyártjuk, a
vendéget és az admint értesíti a felület, a vendég lemondhatja vagy cserélheti őket. A már lezárt napoknál az admin
kap riasztást a kézi intézkedéshez.

**6. Megfogalmazási szabályok (felület, címke, ételnév)**
- Tilos: „allergénmentes”, „gluténmentes”, „laktózmentes”, „garantáltan biztonságos”, illetve bármilyen
  „-mentes” állítás.
- Megengedett, tényszerű forma: „Összetevőként nem tartalmaz: glutént”, illetve
  „Közös konyhában készül; nyomokban tartalmazhat: …”.
- Az admin felület figyelmeztet, ha egy ételnév vagy leírás tiltott kifejezést tartalmaz.

**7. Felelősségi kör a felületeken**
- **Edző és MI:** ütköző vagy nem vállalt ételt nem választhatnak, a szerkesztő meg sem kínálja, figyelmeztetést
  mutat. Az edző a saját vendége allergiáit és súlyosságát látja.
- **Konyha:** a címkén az étel allergénjei kiemelve, a „nyomokban tartalmazhat” sorral. A vendég egészségügyi
  adata nem kerül rá (8. fejezet).

### 3.7 Étlap – rendelés személyre szabott terv nélkül (D7)

Minden regisztrált vendég rendelhet az **AGORA étlapjáról** előfizetés, edző és MI-terv nélkül is: például az
előfizetés nélküli önálló vendég, az edzőhöz még nem kapcsolt vendég, vagy a kockázati jelzés miatt MI-tervet
nem kapó vendég.

- **Mi az étlap:** egy kitüntetett kínálat (`catalogs`), amelyet az admin állít össze jóváhagyott receptekből.
  Az ételek **alapadagban** szerepelnek, az admin által rögzített grammokkal. Személyre szabott grammok nincsenek.
- **Megjelenítés:** ételenként a név, az összetevők, a tápérték, az allergének, a rögzített „nyomokban
  tartalmazhat” bejegyzések (3.6) és az ár, a meglévő étkezés-részletező lapon.
- **Rendelés:** a meglévő rendelési folyamatban, **étkezésenként és naponként külön**. Ahol a vendégnek nincs
  étrendje, a napnál és az étkezésnél az étlap adott étkezéshez tartozó ételeiből választ. Ez a meglévő naptárt
  és étkezésválasztó lapot használja új vizuális elem nélkül, ugyanazokkal a határidőkkel, minimummal és
  kedvezményszabályokkal. A pontos képernyőt a 4d előtt jóváhagyásra bemutatom.
- **Biztonság:** az étlapon is érvényes a 3.6 minden szabálya. A vendég allergénjét, intoleranciáját vagy
  kerülendő alapanyagát tartalmazó étel nem rendelhető; súlyos allergiánál csak a dokumentált
  kockázatértékeléssel engedélyezett étel rendelhető. A kockázati tájékoztatót minden rendelés előtt el kell
  fogadni. Az étlap nem állít egészségügyi hatást, és nem ajánl adagot a vendég céljaihoz.
- **Edzői és MI-tervvel rendelkező vendég (D25):** a saját étrendje az alapértelmezett nézet; az étlapot külön
  megnyithatja, és abból is rendelhet. A tételek forrása (terv vagy étlap) mindenhol egyértelműen jelölt; az árak,
  kedvezmények, határidők és a minimum egységesek.
- **Konyha:** az étlapos rendelések ugyanúgy a közös termelési listába kerülnek (8. fejezet).

---

## 4. Az MI-alapú étrendgenerálás

### 4.1 Elv: a megbízhatóság a kódé
A számokat (kalória, makró, gramm, ár) és a biztonsági szabályokat (allergia, kínálat, tartományok) **mindig
ellenőrzött program számolja, illetve ellenőrzi**, nem egy nyelvi modell. Így a vendég sosem kap kitalált ételt,
téves tápértéket vagy allergént. A „mesterséges intelligencia” szerepe a választás és a személyre szabás:
melyik ételek, milyen változatossággal, a preferenciák szerint.

Megvalósítás (**D1 eldöntve: saját, szabályalapú rendszer**):

| Réteg | Mit csinál | Mivel |
| --- | --- | --- |
| 1. Célszámítás | kalória- és makrócél | rögzített képletek (4.2), verziózva |
| 2. Szűrés | kizárja a nem megengedett ételeket | szabályok az adatbázisból |
| 3. Összeállítás | ételek kiválasztása napokra és étkezésekre, változatosan | **saját, szabályalapú optimalizáló**, külső szolgáltató és adatátadás nélkül |
| 4. Grammok | a grammok hangolása a célhoz | matematikai optimalizálás a recept min–max tartományain belül |
| 5. Független ellenőrzés | mindent újraszámol és ellenőriz | külön program; ha bármi nem felel meg, az étrend nem jelenik meg |
| 6. Magyarázat | miért ezek a célok | sablonszöveg a számolt értékekből |

Ez megfelel a korábbi kérésének is: nem tettetünk működő MI-t. Ami „MI”-ként jelenik meg, az ténylegesen
személyre szabott, ellenőrzött számításon alapul. Külső nyelvi modell nincs a rendszerben; ha később
bevezetnék, az új döntés lenne, külön adatvédelmi feltételekkel (9. fejezet).

### 4.2 Célszámítás (ellenőrzött szabályok)
A szabályok általánosan használt, publikált számítási módszerekre épülnek. Rögzítettek és verziózottak, a
dokumentációban nyilvánosak. Az AGORA (admin) hagyja jóvá a verziót, módosítani csak tesztelt fejlesztéssel lehet.
Egyedi, kézi célfelülírás nincs.
- **Alapanyagcsere** (Mifflin–St Jeor):
  - férfi: 10 × testsúly + 6,25 × magasság − 5 × életkor + 5;
  - nő: … − 161;
  - nem megadott: a kettő átlaga (− 78).
- **Napi energiaszükséglet** = alapanyagcsere × aktivitási szorzó (1,2 / 1,375 / 1,55 / 1,725 / 1,9).
- **Cél szerint:**
  - fogyás: −15% (lassú) vagy −20% (közepes), legfeljebb −500 kcal/nap;
  - súlytartás: 0;
  - izomépítés: +10%, legfeljebb +300 kcal/nap.
- **Biztonsági alsó határ:** nő 1 200, férfi 1 500, nem megadott 1 350 kcal/nap, és soha nem kevesebb a számolt
  alapanyagcserénél.
- **Fehérje:**
  - fogyás 1,8 g/ttkg, súlytartás 1,4 g/ttkg, izomépítés 2,0 g/ttkg;
  - 30 feletti BMI-nél korrigált testsúllyal;
  - legfeljebb 2,2 g/ttkg.
- **Zsír:** az energia 25–30%-a, legalább 0,6 g/ttkg.
- **Szénhidrát:** a maradék, legalább 100 g/nap. Ha ez a szabályokon belül nem jön ki, nem készül étrend, és a
  vendég tájékoztatást kap.
- **Elosztás étkezésenként:** reggeli 25%, tízórai 10%, ebéd 30%, uzsonna 10%, vacsora 25%. A kevesebb étkezést
  kérő vendégnél arányosan.
- **Tárolás:** a számítás bemenete, eredménye és a képletek verziója megmarad.

### 4.3 Összeállítás lépései
1. **Jelöltek szűrése** (kemény szabályok, kivétel nélkül):
   - az „MI-kínálat” jóváhagyott, aktív receptje vagy komponense;
   - minden összetevőjének van allergénadata;
   - összetevőként nem tartalmazza a vendég egyetlen allergénjét, intoleranciáját vagy kerülendő alapanyagát sem;
     súlyos allergiánál csak a konyha által vállalt étel jöhet szóba (3.6);
   - nincs benne nem kedvelt alapanyag;
   - illik az étrendtípushoz (címkék: vegetáriánus stb.);
   - a megfelelő étkezésre való.
2. **Választás:**
   - egy recept legfeljebb kétszer egy héten, ugyanaz az étkezés két egymást követő napon nem;
   - a kedvelt kategóriák előnyben;
   - az eredmény ugyanarra a bemenetre megismételhető.
3. **Grammok:** a hozzávalók grammjait a recept tartományán belül hangolja úgy, hogy a nap a célhoz kerüljön.
   Tűrés: kalória ±5%, fehérje ±10%, zsír és szénhidrát ±15%.
4. **Ha nem megy:** más ételekkel próbálkozik. Ha így sem éri el a tűrést, **nem ad ki pontatlan tervet**.
   A vendég tájékoztatást kap, az admin „sikertelen generálás” jelzést lát. Ennek oka jellemzően a szűk
   kínálat (pl. sok kizárás); megoldás az MI-kínálat bővítése, nem egyedi szakmai jóváhagyás.
5. **Ár:** a meglévő árazási motor számolja (mintaár, illetve alapanyag-alapú), ugyanúgy, mint bárkinél.
6. **Független ellenőrzés** (5. réteg): azonosítók, kínálat, allergének, tartományok, tápérték, ár. Csak hibátlan
   eredmény mentődik.

### 4.4 A vendég oldalán
- A **Hét** és a **Ma** a meglévő megjelenéssel mutatja az MI-étrendet, egy kis „Személyre szabott étrend” jelöléssel.
- Új, egyszerű oldal: **„Céljaim”** – a kalória- és makrócél, honnan jön (érthető magyarázat), az adatok frissítése.
- **Frissítés:**
  - testsúly vagy cél változásakor, illetve hetente újragenerálás;
  - egyes ételek cseréje egy hasonlóra a megengedett listából, a grammokat a rendszer igazítja;
  - előfizetésenként havi kerettel (D19).
- Rendelés: a meglévő folyamat, **étkezésenként, naponként külön**.

### 4.5 Amit az MI nem tehet (és az adatbázis is tiltja)
- Nem vehet fel új alapanyagot vagy ételt; csak meglévő, jóváhagyott azonosítókra hivatkozhat.
- Nem írhatja felül az allergiát vagy a kizárást.
- Nem léphet ki a recept grammtartományából és a biztonsági kalóriahatárból.
- Nem adhat orvosi tanácsot, diagnózist vagy kezelési javaslatot; betegségre szabott étrendet nem készít.
- Kockázati jelzésnél (3.5) nem készít étrendet.
- Minden generálás naplózva: bemenet, motor- és szabályverzió, eredmény, ellenőrzés kimenete.

---

## 5. Előfizetés

### 5.1 Termékek
- **Előfizetés** (pl. „AGORA FIT Személyre szabott”, havi díj – **az összeget később határozzuk meg, D6**; az admin
  a csomagnál állítja be, kódmódosítás nélkül): MI-étrendtervezés, frissítések, célkövetés, választás
  az AGORA kínálatából. **Az ételek ára külön**, rendelésenként fizetendő, az eddigi árazás szerint.
- **Előfizetés nélkül** a vendég regisztrálhat, böngészhet és az étlapról rendelhet (3.7); csak a személyre
  szabott MI-terv kötött előfizetéshez (D7).
- **Később: csomag**, amely havi díjért meghatározott számú étkezést is tartalmaz (pl. „20 ebéd / hó”). Az
  adatmodell ezt már most kezeli (5.2), felület nélkül.

### 5.2 Adatmodell

| Tábla | Tartalom |
| --- | --- |
| `subscription_plans` | név, leírás, **havi díj (bruttó)**, ÁFA-kulcs, mit tartalmaz: MI-tervezés igen/nem, frissítési keret/hó, **benne foglalt étkezések száma és típusa** (üres = nincs), aktív, verzió. Árváltozás = új verzió; a futó előfizetés a saját verzióján marad, amíg az admin át nem állítja |
| `subscriptions` | vendég, csomag-verzió, **állapot**, a mostani időszak kezdete és vége, lemondva az időszak végével, kezdés, lemondás ideje és oka, fizetési szolgáltató és a nála lévő azonosító (később) |
| `subscription_events` | állapotváltozások naplója: ki, mikor, miért (admin, rendszer, fizetési szolgáltató) |
| `payments` | szolgáltatófüggetlen fizetési rekord: mire (előfizetési időszak / rendelés), összeg, pénznem, állapot, szolgáltató, külső azonosító, számla hivatkozása. **Most üres** – a fizetés nincs bekötve |
| `meal_credits` | étkezéskeret-napló a csomagokhoz: jóváírás időszakonként, felhasználás rendelési tételenként, lejárat. Most nincs használatban |

**Állapotok:**
- `probaidoszak` (ha lesz, D6);
- `aktiv`;
- `fizetesre_var`;
- `lejart`;
- `lemondva` (az időszak végéig aktív);
- `felfuggesztve` (admin).

**Jogosultság az előfizetésből** (szerveroldalon számolva, nem a felület dönti el):
- MI-generálás és frissítés: csak `aktiv` és `probaidoszak` állapotban.
- Lejárt előfizetés után a meglévő étrend az érvényessége végéig látható és rendelhető (D8), új generálás nincs.

### 5.3 Fizetés most és később
- **Most (fizetési szolgáltató nélkül):** az admin **kézzel aktiválja** az előfizetést (pl. helyben fizetett, vagy
  próbaidőszak), megjegyzéssel. Ez valódi, nem színlelt állapot. A felület nem mutat online fizetést.
- **Később (külön szakasz):**
  - Fizetési szolgáltató: magyar piacon reális a **Stripe** (natív előfizetés, forint), a **Barion** és a
    **SimplePay** (ismétlődő fizetés kártyatokennel) (D9).
  - A szolgáltató eseményei (sikeres terhelés, sikertelen terhelés, lemondás) aláírt webhookon érkeznek. Ezek
    állítják a `subscriptions` és `payments` állapotát; a felület csak megjeleníti.
  - **Számlázás:** a magyar szabályok szerint (NAV Online Számla) számlázóprogrammal, pl. Számlázz.hu vagy
    Billingo (D9).
  - Az előfizetés és az ételrendelés **külön tételként és külön számlán vagy számlasoron** szerepel, ahogy kérte.

---

## 6. Jogosultságok

### 6.1 Mátrix

Jelölések:
- O = olvas, Í = ír, – = nem fér hozzá;
- „saját” = csak a sajátja; „saját vendégek” = a hozzá rendeltek;
- E-vendég = edzővel érkező, Ö-vendég = önálló.

| Adat | Admin | Edző | E-vendég | Ö-vendég | Konyha |
| --- | --- | --- | --- | --- | --- |
| Alapanyagok, receptek – tápérték, allergén | O/Í | O (saját kínálat) | O (étrendjében) | O (étrendjében, csereajánlatban) | O |
| Beszerzési ár, kihozatal, receptköltség | O/Í | – | – | – | O (kihozatal) |
| Kínálatok | O/Í | O (sajátja) | – | – | – |
| Edzők | O/Í | O (saját adatlap) | O (az edzője neve) | – | – |
| Vendég személyes adatai | O/Í | O (saját vendégek, cím nélkül) | O/Í (saját) | O/Í (saját) | – (címkén kód vagy név, D15) |
| Allergia, érzékenység | O/Í | O (saját vendégek) | O/Í (saját) | O/Í (saját) | csak az étel allergénjei a címkén |
| Testadatok, cél, szűrés, célszámítás | O (naplózva) | – (az edzői vendégtől nem kérjük; D18) | – | O/Í (saját) | – |
| Szállítási cím | O/Í | – | O/Í (saját) | O/Í (saját) | O (szállítási lista, ha lesz) |
| Étrend | O/Í | O/Í (saját vendégek) | O (saját) | O (saját), csere és frissítés MI-n át | – |
| MI-futások naplója | O | – | – | – | – |
| Előfizetés | O/Í | – | – | O (saját), lemondás | – |
| Rendelések | O/Í | O (saját vendégek) | O (saját), új rendelés | O (saját), új rendelés | O (visszaigazolt tételek) |
| Kuponok | O/Í | O (saját kód és felhasználás) | beváltás | beváltás (általános kupon) | – |
| Termelés, címkék | O/Í | – | – | – | O |

### 6.2 Kupon-szabályok (szerveroldali ellenőrzés)
- **Edzői kupon:** csak az a vendég válthatja be, akinek `trainer_id`-ja megegyezik a kupon edzőjével. Önálló vendég
  edzői kupont nem válthat be.
- **Általános AGORA-kupon:** bárki beválthatja, az admin feltételei szerint (érvényesség, limit, csak előfizetőknek stb.).
- **Előfizetési díjra** kupon csak akkor érvényes, ha az admin így állítja be (D13).
- Az ellenőrzés a rendelés mentésekor történik a szerveren, és az adatbázis is ellenőrzi (trigger). A felület csak
  előre jelzi.

### 6.3 Megvalósítás – két független zár, mint a 3. szakaszban

**Alkalmazásréteg.** Új modulok:
- `dal/onboarding`, `dal/health`, `dal/targets`;
- `dal/ai-plan`;
- `dal/subscription`;
- `dal/diet-editor`;
- `dal/orders`, `dal/kitchen`;
- `dal/admin/*`.

Mindegyik szerepkört és tulajdonjogot ellenőriz. Előfizetéshez kötött műveletnél az előfizetés állapotát is.

**Adatbázis:**
- `agora_app` (vendég, edző): sorszintű szabályok az új táblákra.
  - Az egészségügyi táblákat (testadatok, szűrés, célszámítás, hozzájárulás) csak a vendég maga éri el; az edző nem.
  - Az allergiát a saját edző olvashatja.
- `agora_kitchen`: csak gyártási adatok, egészségügyi adat nélkül.
- `agora_staff` (admin): minden. Egészségügyi adat olvasásakor naplóbejegyzés.
- **Triggerek:**
  - étrendbe vagy rendelésbe a vendég allergénjét, intoleranciáját vagy kerülendő alapanyagát összetevőként
    tartalmazó étel nem kerülhet; súlyos allergiánál a konyha által nem vállalt étel sem (3.6);
  - rendelés csak a kockázati tájékoztató érvényes elfogadásával rögzíthető;
  - kínálaton kívüli recept nem kerülhet;
  - a grammtartomány nem léphető át;
  - az edzői kupon csak saját vendégre érvényes;
  - MI-étrend nem tehető közzé nyitott kockázati jelzéssel.

**Tesztek:** minden szabályra az alkalmazásrétegen és nyers SQL-lel is, plusz a célszámítás és az optimalizáló
ellenőrzött példákon.

---

## 7. Adminisztrációs felület

Asztali nézet a meglévő dizájnelemekkel. Menü:

| Menüpont | Tartalom |
| --- | --- |
| **Áttekintés** | mai és holnapi adagszám, vissza nem igazolt rendelések, sikertelen MI-generálások, lejáró előfizetések, hiányzó adatok (pl. allergén nélküli alapanyag) |
| **Vendégek** | szűrők: edzői / önálló / útvonal nélküli, előfizetés állapota, kockázati jelzés, edző. Vendéglap: adatok, hozzájárulások, étrendek, rendelések, előfizetés, napló. Műveletek: edzőhöz rendelés, leválasztás, letiltás, adatexport, törlési kérelem végrehajtása |
| **Edzők** | lista, vendégszám, rendelési forgalom, kínálatok, kupon. Új edző (ideiglenes jelszó, D10), letiltás |
| **MI-étrendek** | generálások listája, állapot (közzétéve / kockázati jelzés miatt nem készült / sikertelen), a futás részletei (bemenet, célok, ellenőrzés), kézi újragenerálás |
| **Előfizetések** | csomagok és verzióik, előfizetők, állapotok, kézi aktiválás és meghosszabbítás, lemondás, események |
| **Rendelések** | minden rendelés; edző vagy önálló forrás szerint szűrhető; visszaigazolás (egyenként és naponta egyben), lemondás (tételenként is), teljesítés |
| **Kuponok** | edzői és általános kuponok, felhasználás |
| **Kínálat** | alapanyagok (tápérték, allergén, kihozatal, beszerzési ár, kész vagy nyers súly), receptek (tartományok, címkék, eltarthatóság), konyhai komponensek, kínálatok (edzőnként, illetve „MI-kínálat”) |
| **Árazás** | a meglévő verziózott ételárazás; az előfizetési díjak a csomagoknál |
| **Konyha** | 8. fejezet |
| **Napló** | ki mit módosított; egészségügyi adatok megtekintése |

## 8. Közös konyhai termelés

Forrás: **minden visszaigazolt rendelési tétel**, útvonaltól függetlenül (edzői, MI, admin). A tétel a rendeléskor
rögzíti a pontos előírást (recept, grammok, tápérték), így a konyhának mindegy, ki állította össze.

| Nézet | Tartalom |
| --- | --- |
| Napi összesítő | étkezésenként adagszám receptenként; összesen; kiszállítás vagy átvétel; (tájékoztatásul) edzői / MI megoszlás |
| Alapanyagigény | alapanyagonként az előírt összmennyiség és a **szükséges nyers mennyiség** (kész súlyból ÷ kihozatal), bontás étkezésenként, CSV |
| Adagolási lista | adagonként: címkekód, étel, minden összetevő grammja (vendégenként eltérő) |
| Címkék | adagonként; A4, 24 címke / ív (D16) |
| Napzárás | a határidő (a nap előtt 2 nappal 23:59) után a nap lezárul, a lista nem változik |

**Címke:**
- AGORA FIT; vendégkód vagy név (D15); egyedi adagkód;
- nap, étkezés; étel; nettó tömeg; kcal és makrók;
- összetevők tömeg szerint csökkenő sorrendben, allergének kiemelve;
  „Közös konyhában készül; nyomokban tartalmazhat: …” (3.6). Allergén- vagy keresztszennyeződés-mentességet nem állít;
- fogyaszthatóság, tárolás; átvételi mód és idősáv.

**Egészségügyi adat nem kerül a címkére**, a vendég allergiája sem; csak az étel saját allergénjei.

Ha az étrend a már leadott, de még le nem zárt napra módosul (edző vagy MI-frissítés): a tétel a legújabb előírást
kapja, változatlan áron. A lezárt napok nem változnak.

---

## 9. Adatvédelem és egészségügyi adatkezelés

Jogi szakember jóváhagyása szükséges. A műszaki megvalósítás ezt követi.

1. **Különleges adat.** Testadatok, allergia, egészségügyi szűrés, cél: egészségügyi adat (GDPR 9. cikk).
   - Jogalap: **kifejezett, külön hozzájárulás**, célonként, visszavonhatóan (3.4).
   - Visszavonáskor az adott funkció leáll.
2. **Adattakarékosság:**
   - csak a számításhoz szükséges adat (születési év és hónap, nem pontos dátum; a nem opcionális);
   - az edzői vendégtől nem kérünk testadatot (D18).
3. **Hozzáférés:**
   - Az edző csak a saját vendégei allergiáját és étrendjét látja, testadatot és szűrést nem.
   - A konyha semmilyen egészségügyi adatot nem lát.
   - Az admin hozzáférése naplózott.
   - Mindezt az adatbázis-szabályok is kikényszerítik (6.3).
4. **Automatizált döntés, átláthatóság:**
   - A vendég tájékoztatást kap, hogy az étrendet automatizált rendszer állítja össze, és milyen logika alapján
     (4.2 közérthetően); kérheti, hogy az AGORA munkatársa ellenőrizze a megadott adatokat és a számítás
     helyességét (nem szakmai-dietetikai felülvizsgálat).
   - A „Céljaim” oldal megmutatja a számítást.
   - Az EU MI-rendelet átláthatósági elvárásai szerint jelöljük, hogy az étrend gépi előállítású.
5. **Külső MI-szolgáltató:** a D1 döntés szerint nincs; az adatok nem hagyják el a rendszert. Ha később
   bevezetnék, ezek a feltételek kellenének:
   - adatfeldolgozói szerződés; EU-s adatkezelés vagy megfelelő garancia; a szolgáltató az adatokat nem
     használhatja tanításra;
   - **álnevesített adat**: név, e-mail, cím soha nem megy ki, csak a tervezéshez szükséges paraméterek és
     ételazonosítók.
6. **Adatvédelmi hatásvizsgálat** az indulás előtt, mert egészségügyi adatot kezelünk új technológiával, profilozással.
   Adatvédelmi tisztviselő kijelölésének szükségességét a jogász ítéli meg.
7. **Megőrzés:** az egészségügyi adatok a fiók törlésekor, illetve hosszabb inaktivitás után (javaslat: 24 hónap,
   D17) törlődnek. A rendelési és számlázási adatok a számviteli megőrzési idő szerint maradnak, egészségügyi adat
   nélkül.
8. **Érintetti jogok** az admin felületen kezelhetők: hozzáférés, adatexport (géppel olvasható), helyesbítés, törlés.
9. **Biztonság:**
   - a 3. szakasz védelmei maradnak (jelszó-hash, munkamenet, sorszintű védelem);
   - titkosított kapcsolat és tárolás a szolgáltatónál;
   - mentések; az admin-hozzáférések naplózása.
10. **Korhatár:** csak 18 éven felüliek. A szolgáltatás nem orvosi célú, ezt az ÁSZF és a felület is rögzíti.
11. Az **ÁSZF és az adatkezelési tájékoztató** frissítése szükséges (előfizetés, MI, edzői megosztás) – az AGORA és
    a jogász adja.

---

## 10. Adatbázis-módosítások összesítve

**Megmarad a 3. szakaszból:** fiókok, munkamenetek, edzők, edzői kódok, vendégek, szállítás, alapanyagok, receptek,
étrendek, árazás, kedvezmények, rendelések, a jogosultsági alap.

| Tábla | Új / módosított | Lényeg |
| --- | --- | --- |
| `restaurants` | új (1 sor: AGORA) | később több étterem |
| `ingredients` | mód. | allergének (EU 14, kötelező kitölteni), kategória, kész vagy nyers súly, önállóan használható komponens, étrendtípus-címkék |
| `recipes`, `recipe_items` | mód. | állapot (piszkozat / jóváhagyva / archivált), étrendtípus-címkék, eltarthatóság, tárolás; összetevőnként min–max gramm |
| `catalogs`, `catalog_recipes`, `catalog_ingredients`, `trainer_catalogs` | új | kínálatok; az „MI-kínálat” és az „étlap” (alapadagokkal, 3.7) kitüntetett kínálatok |
| `customers` | mód. | `path` (`edzoi` / `onallo` / üres); az edző nem kötelező |
| `consents` | új | hozzájárulások típusonként, verzióval, visszavonással (a mostani három időbélyeg helyett) |
| `customer_allergies`, `customer_dislikes` | új | allergének és intoleranciák **súlyossággal** (intolerancia / allergia / súlyos); kerülendő alapanyagok |
| `recipe_cross_contact` | új | receptenként és allergénenként a keresztszennyeződési kockázat (nyomokban tartalmazhat / nem azonosított), forrás (alapanyag-dokumentáció / konyhai folyamat), indoklás, ki és mikor |
| `severe_allergy_assessments` | új | dokumentált kockázatértékelés receptenként és allergénenként: veszélyforrások, intézkedések, fennmaradó kockázat, csatolt dokumentumok, készítő és (másik) jóváhagyó, érvényesség, visszavonás oka; alapértelmezés: nem rendelhető |
| `risk_notices`, `risk_acknowledgements` | új | a kockázati tájékoztató verziói; elfogadások (vendég, verzió, időpont, rendelés, általános vagy súlyos allergiára szóló) |
| `health_profiles` | új, verziózott | születési év és hónap, nem, magasság, aktivitás, cél, ütem, étrendtípus, étkezésszám |
| `weight_entries` | új | testsúly-előzmény |
| `health_screenings` | új | csak: van-e kockázati jelzés, mikor, kérdéssor-verzió. Az egyes válaszokat nem tároljuk (3.5) |
| `nutrition_targets` | új | kcal és makrók, képletverzió, bemenet-pillanatkép |
| `ai_plan_runs` | új | generálás: bemenet, motor- és szabályverzió, eredmény, ellenőrzés, hibák, (modell esetén) modell és költség |
| `diets` | mód. | `source` (`edzo` / `ai` / `admin` / `feltoltes`), verzió, előző verzió, közzététel, `ai_plan_run_id`, ellenőrzési állapot |
| `diet_meals`, `diet_meal_items` | mód. | recept vagy összeállított étel, adagszorzó, a recept összetevőjére hivatkozás |
| `diet_changes` | új | étrend-módosítási napló |
| `subscription_plans`, `subscriptions`, `subscription_events`, `payments`, `meal_credits` | új | 5.2 |
| `discount_rules` | mód. | `trainer_id` (edzői kupon), hatókör: étel / előfizetés, csak előfizetőknek |
| `orders`, `order_items` | mód. | visszaigazolás; kupon; gyártási és szállítási nap, recept, adagszorzó, tápérték-pillanatkép, címkekód, tételenkénti állapot |
| `production_days` | új | napzárás |
| `audit_log` | új | egészségügyi adat megtekintése, admin-műveletek |
| `role` | mód. | + `konyha` |

---

## 11. Üzleti döntések – a fejlesztés előtt szükségesek

Mindegyiknél a javaslatom; a **félkövér** tételek nélkül a megfelelő részszakasz nem indulhat.

| # | Döntés | Javaslatom |
| --- | --- | --- |
| D1 | MI-motor | **Eldöntve:** saját, szabályalapú rendszer, külső nyelvi modell nélkül |
| D2 | *(törölve)* – dietetikus bevonása nem indulási feltétel; a szolgáltatás általános fitness célú, nem gyógyászati | – |
| D3 | Kockázati jelzés következménye (3.5) | **Eldöntve:** nem készül automatikus, személyre szabott terv; tájékoztatás, hogy egyeztessen orvosával vagy szakemberrel. Az étlap megtekintése és a rendelés a 3.6 szabályai szerint továbbra is lehetséges. Részletes kórtörténetet nem kérünk, csak igen/nem kérdéseket, és csak a jelzés tényét tároljuk |
| D4 | Korhatár | 18 év |
| D5 | Ha a vendég nem adja meg a nemét | a két képlet átlaga, tájékoztatással |
| D6 | Előfizetés díja | **Eldöntve:** később határozzuk meg; az admin állítja be a csomagnál, kódmódosítás nélkül. A próbaidőszak (javaslat: 7 nap), az ÁFA és a lemondás (javaslat: az időszak végével) a díjjal együtt dől el – az indulás előtt kell |
| D7 | Előfizetés nélküli vendég | **Eldöntve:** regisztrálhat, böngészhet és az étlapról rendelhet (3.7), személyre szabott MI-terv nélkül |
| D8 | Lejárt előfizetés után | a meglévő étrend az érvényessége végéig látható és rendelhető, új generálás nincs |
| D9 | Fizetési szolgáltató és számlázó (későbbi szakasz) | Stripe vagy Barion; Számlázz.hu vagy Billingo. Most: kézi aktiválás |
| D10 | Edzőfiók létrehozása e-mail-szolgáltatás nélkül | admin, ideiglenes jelszóval, első belépéskor cserélni kell |
| D11 | Edzőhöz kapcsolás kód nélkül | edzői meghívó link + admin hozzárendelés; a kód opcionális |
| D12 | Lehet-e egy vendégnek egyszerre edzője és MI-étrendje? | Nem: egy aktív étrendforrás. Az útvonalváltást az admin vagy a vendég kezdeményezi, a korábbi étrend archiválódik |
| D13 | Kuponok: edzői kupon mértéke; vonatkozhat-e előfizetési díjra? | edzői kupon: az ételekre (mint eddig 10%); előfizetésre csak általános AGORA-kupon |
| **D14** | Allergénkockázat kezelése és a rendelés megtagadásának szabályai (3.6). A keresztszennyeződés kizárását nem vállaljuk | (a) a kockázati tájékoztató elfogadása **minden rendelésnél** kötelező; (b) összetevő-ütközésnél a rendelés mindig tiltott; (c) súlyos allergiánál csak az az étel rendelhető, amelyre az adott allergénre **dokumentált, négy szem elvével jóváhagyott, érvényes kockázatértékelés** van, **alapértelmezés: nem rendelhető**, külön megerősítéssel; (d) ha nincs ilyen étel, nincs étrend és rendelés; (e) „nyomokban tartalmazhat” csak receptenként és allergénenként rögzített kockázat alapján jelenik meg; (f) a tájékoztató szövegét az AGORA és a jogász adja |
| D15 | Címkén a vendég neve vagy kódja? | Vendégkód + keresztnév (a futár és a konyha nem lát teljes nevet) |
| D16 | Címkeformátum | A4, 24 címke / ív; címkenyomtató később |
| D17 | Egészségügyi adatok megőrzése inaktivitás után | 24 hónap, előtte értesítéssel |
| D18 | Edzői vendégtől kérünk-e testadatot? | Nem, csak allergiát és érzékenységet (kötelező) – a testadatokat az edző kezeli a saját módján |
| D19 | MI-frissítések kerete | heti 1 automatikus + 3 kézi újragenerálás és korlátlan ételcsere a megengedett listán belül |
| D20 | Rendelés visszaigazolása | admin, napi „mind visszaigazolása” |
| D21 | Grammok értelmezése | alapanyagonként állítja az admin (kész / nyers), alapértelmezés: kész |
| D22 | Edzők összeállíthatnak-e ételt komponensekből (nem csak receptből)? | Igen, az admin által „önállóan használható” komponensekből, kínálatonként szabályozva |
| D23 | Külön konyha szerepkör | igen, egészségügyi adat nélkül |
| D25 | Rendelhet-e a terves (edzői vagy MI-) vendég az étlapról is? | **Eldöntve: igen.** A saját étrend az alapértelmezett nézet; az étlap külön nyitható; a két forrás tételei egyértelműen megkülönböztetve (`order_items.source`); közös konyha; egységes ár-, kedvezmény-, határidő- és minimumszabályok. A felületi módosítást jóváhagyásra bemutatom |
| D24 | Edzői jutalék | nem a 4. szakasz része; a rendelés rögzíti az edzőt és a kupont, később kimutatható |

## 12. Ütemezés

Minden részszakasz végén teszt, build és ellenőrzés; a meglévő vendégfelület (és az Előnézet mód) változatlan.

| | Tartalom | Függ |
| --- | --- | --- |
| 4a | Adatbázis-alap: kínálatok, receptállapotok, allergének, vendég útvonala, hozzájárulások, kupon-hatókör, naplók; jogosultságok, triggerek, tesztek | – |
| 4b | Admin: kínálat (alapanyag, recept, komponens, kínálat), edzők, vendégek, kuponok | 4a |
| 4c | Edzői felület: vendégeim, meghívó, étrend-szerkesztő élő tápérték-összesítéssel, rendelések, kuponom | 4a, 4b |
| 4d | Vendég: bevezető (útvonalválasztás), allergia-adatfelvétel, **étlap (3.7)**, rendelés leadása az adatbázisba étkezésenként (tervből vagy étlapról), kupon-ellenőrzéssel | 4a; az étlapos képernyő jóváhagyása |
| 4e | Admin: rendelések visszaigazolása, lemondás; árazás | 4d |
| 4f | Konyha: összesítő, alapanyagigény nyers mennyiséggel, adagolási lista, címkék, napzárás | 4d |
| 4g | Önálló útvonal I.: teljes adatfelvétel, kockázatszűrés, célszámítás, „Céljaim” oldal | 4a |
| 4h | Önálló útvonal II.: étrendgenerálás (szabályalapú), független ellenőrzés, csere és frissítés, MI-étrendek az adminban | 4g |
| 4i | Előfizetés: csomagok (díj adminból állítható), előfizetések, állapotok, jogosultságok, kézi aktiválás (fizetés nélkül) | 4a; élesítéshez a díj (D6) |
| 4j | Teljes ellenőrzés, adatvédelmi műszaki átnézés, összefoglaló | mind |

**Nem része a 4. szakasznak:** online fizetés és számlázás, e-mail-küldés, külső nyelvi modell (D1),
push-értesítés, több étterem felülete, edzői jutalék.

Sorrend: 4a–4f (edzői útvonal, étlap, konyha), majd 4g–4i (önálló MI-útvonal, előfizetés). A fejlesztéshez szükséges
döntések megszülettek. Az előfizetés díja (D6) csak az élesítéshez kell, a fejlesztéshez nem.

## 13. Amit az AGORA-tól kérünk
- Alapanyaglista: tápérték, **allergének**, kihozatal, beszerzési ár, kész vagy nyers súly.
- Receptenként és allergénenként a keresztszennyeződési kockázat (beszállítói dokumentáció és konyhai folyamat
  alapján); a súlyos allergiásnak szánt ételek kockázatértékelése és a felelős személyek; a keresztszennyeződési kockázati tájékoztató szövege (jogásszal).
- Receptek: alapgrammok, edzőknek és MI-nek engedett tartományok, étrendtípus-címkék, eltarthatóság, tárolás.
- Az „MI-kínálat” és az edzői kínálatok összetétele.
- Az étlap ételei alapadagokkal és árakkal.
- Az előfizetés díja és feltételei (D6, élesítés előtt), ÁFA-kulcsok.
- Jogász: ÁSZF, adatkezelési tájékoztató, adatvédelmi hatásvizsgálat.
