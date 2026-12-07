# AGORA FIT – látványterv 2.0 (jóváhagyásra)

Látványterv: [`latvanyterv.html`](latvanyterv.html) – böngészőben megnyitható, a Hét napválasztója, a rendelési
naptár és az étkezés-korongok koppinthatók. Képek: [`mobil.png`](mobil.png), [`asztali.png`](asztali.png).

**Állapot:** jóváhagyva és megvalósítva (Ma, Hét, Rendelés, Rendeléseim, betűk és mozgás).

## Mi marad

- A színvilág (#1A493F, #F4F2EE), a négyelemes alsó navigáció és az asztali oldalsáv.
- A képernyők felépítése és a 3 lépéses rendelés.
- A rendelési logika, az árak, a kedvezmények, a határidők és a szerveroldali ellenőrzés.

## Mi változik

### 1. Tipográfia – két betűcsalád, öt méret

| Szerep | Betű | Méret |
| --- | --- | --- |
| Képernyőcím, a következő étel neve, végösszeg | Fraunces | 34 px |
| Szakaszcím, nap neve, lap címe | Fraunces | 22 px |
| Szöveg, ételnevek a listákban | Geist | 16 px |
| Kiegészítő adat (kcal, idő, ár) | Geist | 13 px |
| Címke (NAGYBETŰS, ritkított) | Geist | 11 px |

- **Fraunces:** meleg, karakteres antikva. Az ételneveknek és a címeknek éttermi hangot ad, ez különbözteti meg egy
  átlagos fitnesz-alkalmazástól.
- **Geist:** modern, feszes groteszk, könnyen olvasható, táblázatos számokkal.
- Mindkettő ingyenes (Google Fonts), és `next/font`-tal saját tárhelyről töltődik be.
- A Manrope és az Inter helyére lép.

### 2. Ma
- A következő étkezés nagy, 30 px-es sarkú fotó. Rajta egyetlen üveghatású jelzés áll: „50 perc múlva”.
- Alatta az étel neve nagy, karakteres címként, majd egy sorban a kcal és a fehérje.
- A nap többi étkezése vízszintesen görgethető, 128 px-es fotókártyákon.
  - Az elfogyasztottak halványak, pipát kapnak.
  - A következő vékony zöld keretet kap.
- A napi kalória egy nagy szám és egy vékony vonal. A makrók három csendes sávban, a lap alján.

### 3. Hét
- A napválasztó egy lebegő fehér sáv.
- A kiválasztott napot zöld kapszula emeli ki, amely rugalmasan átúszik a következő kiválasztott napra.
- A mai napot egy apró sárgaréz pont jelzi.
- Az étkezések nagy fotóval, elválasztó vonalak nélkül, sok levegővel állnak.
- A részletek alulról felcsúszó lapon jelennek meg:
  - nagy fotó;
  - négy tápérték egy sorban;
  - az összetevők grammra.

### 4. Rendelés
- **Napok:**
  - Kerek napcellák, alattuk öt apró pont mutatja az aznapi étkezések számát.
  - Kiválasztáskor a cella zöldre „pattan”, a pontok egymás után töltődnek.
  - Az étkezések fotós korongokként kapcsolhatók.
- **A nap lapja:** az öt étkezés fotóval és árral, egy koppintással ki- és bekapcsolható.
- **Átvétel és kedvezmény:** egyetlen fehér felület. A kedvezmények keret nélküli sorok, a kiválasztott sor
  halványzöld hátteret kap.
- **Áttekintés:**
  - a végösszeg nagy, karakteres számként áll a lap tetején;
  - a napok egy-egy sorba vannak összecsukva.
- A végösszeg minden lépésnél látszik: mobilon az alsó sávban, asztali gépen a jobb oldali összesítőben.

### 5. Rendeléseim
- Felül a következő kiszállítás háromlépéses állapotjelzője: **Feldolgozás alatt → Elkészült → Kiszállítva**. Az
  aktuális lépés finoman lüktet.
- Az előzmények keret nélküli sorok, színes státuszcímkével:

  | Státusz | Szín |
  | --- | --- |
  | Feldolgozás alatt | sárgaréz |
  | Elkészült | tompa kék |
  | Kiszállítva | zöld |
  | Lemondva | szürke |

- **Az értékelés helye** („Hogy ízlett?”, 5 csillag) már a terv része. Az adatbázis-szakaszban élesedik, a
  push-értesítéssel együtt.
- **Adatok:**
  - A mintaadatokban most „folyamatban / teljesítve / lemondva” szerepel. A felület ezeket az új státuszokra képezi le.
  - A valódi, kiszállításonkénti állapot az adatbázissal érkezik.

### 6. Mozgás

| Helyzet | Mozgás | Idő |
| --- | --- | --- |
| Oldalváltás a fő menüben | áttűnés és enyhe emelkedés | 200 ms |
| Képernyő tartalma | az elemek 60 ms-onként egymás után emelkednek be | 400 ms |
| Napválasztó kapszula | rugalmas átúszás | 380 ms |
| Kiválasztás (nap, étkezés, kedvezmény) | rövid, rugalmas „pattanás” | 240–300 ms |
| Lap megnyitása | felcsúszás | 320 ms |
| Végösszeg változása | áttűnés | 200 ms |
| Kalória- és makrósávok | betöltődés | 700 ms |
| Gombnyomás | 0,97-es zsugorodás | 120 ms |

Nincs 400 ms-nál hosszabb interakciós mozgás. Bekapcsolt „Mozgás csökkentése” esetén minden mozgás kikapcsol.

## Ételfotók – ezen áll vagy bukik a hatás

A repóban nincs AGORA ételfotó. A tervben a fotók helyén egy felülnézeti tányér áll, az étel színeiben, „AGORA fotó”
jelöléssel. Ez a megvalósításban is így marad, amíg valódi fotó nem érkezik. Stock- vagy generált képet nem
használok.

Fotózási útmutató, hogy a képek egységesek legyenek:
- **Nézőpont:** felülnézet (90°) minden fogásnál. Így a tányér mindig középen áll, és a kivágások egységesek.
- **Háttér:** ugyanaz a világos, natúr felület (pl. világos len vagy kő) minden képen; tányér: fehér vagy törtfehér.
- **Fény:** természetes, oldalról érkező fény, vaku nélkül.
- **Méret:** legalább 2000 × 2000 px, a tányér a kép közepén, körülötte ~15% szabad hely. Ebből készül a
  4:5-ös nagy kép és az 1:1-es kis kép.
- **Darabszám:** étkezésenként 1 kép. A jelenlegi étrendhez ez kb. 35 fotó.

## Megvalósítás sorrendje (jóváhagyás után)

1. Betűk és alaptokenek (Fraunces + Geist, öt méret), mozgási alapok.
2. Ma.
3. Hét és az étkezés lapja.
4. Rendelés (napcellák pontokkal, étkezés-korongok, áttekintés).
5. Rendeléseim (státuszjelző, előzmények, az értékelés helye).
6. Ellenőrzés 7 képernyőszélességen, csökkentett mozgással és billentyűzettel; tesztek és build; új Preview.
