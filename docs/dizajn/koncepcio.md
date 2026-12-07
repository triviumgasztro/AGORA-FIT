# AGORA FIT – dizájnkoncepció (jóváhagyásra)

Látványterv: [`latvanyterv.html`](latvanyterv.html) (böngészőben megnyitható, mobil képernyők).
Ez a dokumentum terv. A kódban addig semmi nem változik, amíg jóvá nem hagyod.

---

## 1. Mi a baj a mostani felülettel

- **Minden egyformán hangos.** A kezdőlapon hét bekeretezett doboz áll egymás alatt: mai étkezések, rendelések,
  tápérték, aktuális rendelés, étrend. Nincs egyetlen fő üzenet.
- **Táblázatszerű étkezések.** Minden étkezésnél ott van az összetevőlista, a kcal és a három makró. Ez
  hasznos adat, de nem első ránézésre kell.
- **A tápérték uralja a képet.** Négy színes sáv, számokkal, a kezdőlap közepén.
- **A rendelés 4 lépés,** mindegyik sok magyarázó szöveggel, mellette egy külön összesítő doboz.
- **Nincs fotó,** ezért az étel – a termék lényege – nem látszik.

## 2. Alapelvek

1. **Egy képernyő, egy fő dolog.** Kezdőlap: a következő étkezés. Hét: a kiválasztott nap. Rendelés: a
   napok.
2. **Fokozatos felfedés.** Az összetevők, a grammok és a makrók egy koppintásra vannak, nem a listában.
3. **Az étel a hős.** Nagy, élethű fotó a következő étkezésnél és az étkezés részleteinél; kis, négyzetes
   fotó a listákban.
4. **Tipográfia és térköz tagol, nem keret.** Dobozok helyett nagy címek, bő szabad tér és vékony
   elválasztó vonalak. Keretes felület csak ott marad, ahol valóban „tárgy” van: lap (sheet), gomb, fotó.
5. **Csendes adat.** A kalória egyetlen vékony gyűrű, a makrók három vékony sáv – kicsiben, a lap alján
   vagy a részletekben.
6. **Mobil az első.** Hüvelykujjal elérhető alsó navigáció és alsó akciósáv. Asztali gépen ugyanez a
   rendszer szélesebben, nem külön „admin” elrendezés.

## 3. Navigáció

**Mobilon:** alsó sáv négy elemmel. A „Fiók” a fejlécben lévő monogramból érhető el. Ennél több menüpont
nem kell a mindennapi használathoz.

| Ma | Hét | Rendelés | Rendeléseim |
| --- | --- | --- | --- |

- Az aktív elem ikonja kitöltött, alatta egy apró pont jelzi.
- Az átváltás finoman úsztatja a pontot.
- A fejléc görgetéskor összehúzódik: a nagy cím kis címmé válik.

**Asztali gépen:**
- keskeny, ikon + felirat oldalsáv bal oldalon;
- a tartalom legfeljebb ~1100 px széles, középre igazítva;
- ahol van értelme, két hasáb: pl. a heti nézetben bal oldalt a napok, jobb oldalt a kiválasztott nap.

## 4. Képernyők

### Belépés
- Felül teljes szélességű ételfotó, rajta az AGORA logó.
- Alatta csak két mező és egy gomb. A regisztráció és az elfelejtett jelszó egy-egy szöveges link.

### Ma (kezdőképernyő)
1. **Fejléc:** dátum kicsiben, „Jó reggelt, Eszter” nagyban.
2. **Következő étkezés:**
   - teljes szélességű, nagy fotó;
   - rajta az idő („10:30 · Tízórai”) és a megnevezés;
   - a fotó alatt egy sor: kcal · fehérje.
   - Koppintásra megnyílik a részletek lapja.
3. **A nap többi étkezése:** vízszintesen görgethető idővonal kis négyzetes fotókkal. Az elfogyasztott
   (elmúlt időpontú) étkezések halványabbak.
4. **Napi összkép, egy sorban:** kis kalóriagyűrű (animáltan töltődik), mellette három vékony makrósáv.
5. **Egyetlen állapotsor:** például „Holnap 6:00–8:00 között szállítunk” vagy „Szerdára még rendelhetsz –
   holnap 23:59-ig”. Az utóbbiból közvetlenül a rendelésbe visz.

Ami a kezdőlapról kikerül, máshol megmarad:
- legutóbbi rendelések → Rendeléseim;
- aktív étrend adatai → Fiók → Étrend;
- részletes tápérték → étkezés- és napnézet.

### Étkezés részletei (lap)
- Alulról felcsúszó lap (mobilon), asztali gépen jobb oldali panel.
- Nagy fotó, megnevezés, időpont.
- Egy sorban: kcal, fehérje, szénhidrát, zsír.
- Alatta az előírt összetevők grammra pontosan, vékony vonalakkal elválasztva.
- Lábléc: „Az edződ előírása szerint, csere nélkül készítjük.”

### Hét
- Felül vízszintes napválasztó (H 14 · K 15 · …). A választás alatt egy pont úszik át.
- Alatta a kiválasztott nap 5 étkezése függőleges listában: négyzetes fotó, idő, név, kcal. Nincs
  összetevőlista – az a részletekben van.
- A napok közötti váltás vízszintes húzással is működik, finom átúsztatással.
- Asztali gépen: bal hasábban a hét napjai, jobb hasábban a kiválasztott nap.

### Rendelés – 4 helyett 3 lépés
A szabályok és az árszámítás változatlanok, csak a felület egyszerűsödik.

1. **Napok.**
   - Naptár a 4 hetes rendelési időszakra, nagy, koppintható napcellákkal.
   - Egy napra koppintva felcsúszik a nap lapja: az 5 étkezés fotóval és árral, egyenként kapcsolhatók.
     Alapból mind az 5 be van jelölve.
   - Gyorsgombok: „Teljes hét”, „Hétköznapok”.
   - A lezárult napok áthúzottak, a 4 héten túliak halványak.
   - A határidő egy halk sorban jelenik meg a naptár alatt.
2. **Átvétel és kedvezmény.**
   - A mentett szállítási beállítás egyetlen összefoglaló sorként jelenik meg („Kiszállítás · Pozsonyi út 24.
     · 6:00–8:00”), mellette „Módosítás”.
   - A módosítás egy lapon nyílik.
   - Alatta a kedvezmények választólistája, a megtakarítással.
3. **Áttekintés.**
   - Napokra bontott, összecsukott lista.
   - Tételsorok: részösszeg, kiszállítás, kedvezmény, végösszeg.
   - „Rendelés ellenőrzése” gomb.

**Alsó akciósáv** (mindhárom lépésnél, mobilon rögzítve):
- balra a végösszeg és az adagszám;
- jobbra a „Tovább” gomb;
- a minimum alatt a sáv mutatja, mennyi hiányzik.

A mostani jobb oldali összesítő dobozt ez váltja ki. Asztali gépen az összesítő megmarad oldalt, letisztítva.

### Rendeléseim
- Egyszerű lista sorokkal, nem dobozokkal: időszak, adagszám, végösszeg, állapot apró címkével.
- Koppintásra megnyílnak a részletek.

### Fiók
- Csoportosított beállításlista, a mobil rendszerbeállításokhoz hasonlóan: Profil, Szállítás, Étrend és
  feltöltés, Jogi információk, Kilépés.

## 5. Vizuális rendszer

**Színek** (a márka változatlan):

| Szerep | Szín |
| --- | --- |
| Háttér | törtfehér `#F4F2EE` |
| Felület (lap, gomb) | fehér `#FFFFFF`, nagyon finom árnyékkal |
| Elsődleges | AGORA-zöld `#1A493F` |
| Szöveg | majdnem fekete zöldes árnyalattal `#18221F`; másodlagos `#6B716D` |
| Vonal | `#E3DFD7` |
| Kiegészítő (takarékosan) | meleg sárgaréz `#B08A4A` csak a kedvezményre és a figyelmeztetésre; makrók: zöld, homok, terrakotta tompított árnyalatai |

**Tipográfia:**
- Manrope: címek és számok (32 / 24 / 20 px, félkövér, enyhén szűkített betűköz).
- Inter: szöveg (16 / 15 / 13 px).
- Számok mindig tabuláris számjegyekkel.

**Térköz:** 4 px-es rács. A fő lépések 8 · 12 · 16 · 24 · 32 · 48 px. A képernyő oldalmargója mobilon
20 px, asztali gépen 40 px.

**Formák:**
- fotó 16 px sarok;
- lap felül 24 px sarok;
- gomb 14 px sarok és 52 px magas (mobilon);
- napválasztó és címkék teljesen kerek „pill” forma.
- Egyéb tartalom keret nélkül.

**Ikonok:** a mostani Lucide-készlet, 1,5-ös vonalvastagsággal, 20–22 px-en. Csak a navigációban és ahol
jelentést hordoznak, díszítésre nem.

## 6. Mozgás

React `<ViewTransition>` (a Next.js 16 beépítve támogatja), külön animációs könyvtár nélkül.

| Helyzet | Mozgás | Időtartam |
| --- | --- | --- |
| Oldalváltás a fő menüben | áttűnés + 8 px emelkedés | 200 ms |
| Előre / vissza a rendelési lépésekben | irányított csúszás (előre balra, vissza jobbra) | 220 ms |
| Étkezésfotó → részletek | a kis fotó átalakul a nagy fotóvá (közös elem) | 280 ms |
| Lap megnyitása / bezárása | felcsúszás + háttér elsötétül | 240 / 180 ms |
| Gombnyomás | 0,97-es zsugorodás | 120 ms |
| Kalóriagyűrű, makrósávok | 0-ról töltődik a megjelenéskor | 600 ms |
| Nap vagy étkezés kijelölése | pipa kirajzolódik, a cella színe átúszik | 160 ms |
| Végösszeg változása | a szám rövid átúsztatással vált | 200 ms |
| Betöltés | a végleges elrendezés halvány váza (fotóhelyek, sorok), majd áttűnés a tartalomra | — |

Görbe mindenhol `cubic-bezier(0.2, 0, 0, 1)`. Ha a készüléken be van kapcsolva a „Mozgás csökkentése”, minden
animáció kikapcsol, csak egyszerű áttűnés marad.

## 7. Ételfotók – döntés szükséges

A koncepció a fotókra épül. Lehetőségek:

1. **Saját fotók az AGORA ételeiről** (javasolt): hiteles, és a márkát erősíti.
   - Étkezésenként 1 kép, 4:3 és 1:1 kivágásban, természetes fényben.
   - Ha megvannak, bekötöm őket.
2. **Ideiglenes Unsplash-fotók.** Ezt már engedélyezted, de a letöltést a környezet automatikus
   jóváhagyása eddig letiltotta. Az „Accept edits” mód bekapcsolásával vagy a `.claude/settings.json`
   engedélyével megoldható.
3. **Fotó nélkül indulás:** egyszínű, tompított helyőrzők az étkezés kezdőbetűjével. Elegáns, de a
   koncepció ereje így elvész.

## 8. Ami nem változik

- A rendelési logika, a határidők, a minimum, az árkalkuláció, a kedvezménymotor és a szerveroldali
  ellenőrzés.
- Az adatok és az előírt mennyiségek.
- Minden mostani funkció elérhető marad, legfeljebb máshová kerül (lásd a „Ma” képernyőnél).
- Az egységtesztek (34 db) a változtatás előtt és után is lefutnak, a rendelési folyamatot böngészőben is
  végigpróbálom.

## 9. Megvalósítás sorrendje (jóváhagyás után)

1. Alaprendszer:
   - színek, tipográfia, térközök, gombok;
   - lap (sheet), alsó akciósáv, betöltési váz;
   - animációs alapok.
2. Navigáció (alsó sáv, oldalsáv), Ma képernyő, étkezés részletei.
3. Hét nézet.
4. Rendelés 3 lépésben.
5. Rendeléseim, Fiók, belépés és regisztráció.
6. Ellenőrzés:
   - 7 képernyőszélesség;
   - csökkentett mozgás;
   - billentyűzetes használat;
   - build és tesztek.

Az adatbázis- és adminfejlesztés (előző kérés) addig szünetel. A séma el van mentve, és a dizájn után
folytatom.
