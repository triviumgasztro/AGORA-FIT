# Próbaüzemi forgatókönyv

Cél: valódi eszközökön, valódi (de nem éles) adatokkal végigjárni a rendszert, mielőtt vendég használná.

**Helyszín:** a Vercel Preview-környezet, külön Preview-adatbázissal. **Production és éles adatbázis nem kell
hozzá.** Valódi fizetés és valódi e-mail **nem** történik.

**Résztvevők:**
- 1 admin;
- egy második admin (a súlyos allergia jóváhagyásához);
- 1 konyhai munkatárs;
- 1 edző;
- 3 próbavendég (belső munkatársak);
- eszközök: iPhone és Android telefon, asztali gép, címkenyomtató.

Minden lépésnél jegyezni kell:
- elvárt eredmény;
- tényleges eredmény;
- eszköz;
- képernyőkép, ha eltér.

A hibákat egy közös táblázatba kell gyűjteni (súlyosság: blokkoló, fontos, kozmetikai).

---

## 0. Előkészítés (admin, asztali gép)

1. Alapanyagok felvitele a valós beszállítói adatokkal:
   - tápérték;
   - allergének;
   - „nyomokban tartalmazhat”.
2. Receptek felvitele tételekkel, majd jóváhagyás.
3. Legalább 2 receptnél súlyos allergiára alkalmasság felmérése. A második admin hagyja jóvá.
4. Kínálatok:
   - AGORA alapkínálat;
   - MI-kínálat, minden étkezéshez legalább 3 étellel, vegetáriánus ebéddel is;
   - edzői kínálat.
5. Árazás: új árverzió a valós árakkal és ÁFA-kulccsal, majd aktiválás.
6. Edzői fiók és konyhai fiók létrehozása, az ideiglenes jelszó személyes átadása.

**Elvárt:** minden mentés sikeres, SQL nélkül. A naplóban (`/admin/naplo`) minden lépés látszik.

## 1. Regisztráció (3 vendég, telefonon)

1. **A vendég:** edzői útvonal, az edző meghívókódjával.
2. **B vendég:** önálló MI-útvonal. Egy étel-allergia (pl. dió) és egy kerülendő alapanyag megadása.
3. **C vendég:** „csak rendelek”. **Súlyos** allergia megadása (pl. földimogyoró).

**Elvárt:**
- a hozzájárulások kötelezőek;
- B-t a rendszer a kérdőívre viszi;
- C a súlyos allergiánál magyarázatot lát.

## 2. Étrend

1. **Edző:**
   - A vendégnek étrendet készít, élő tápértékkel;
   - közzéteszi.
2. **B vendég:**
   - kérdőív, MI-étrend generálása;
   - egy étel cseréje;
   - egy adag módosítása;
   - egy nap újragenerálása;
   - aktiválás.

**Elvárt:**
- B étrendjében nincs dió;
- a nyomokban diót tartalmazó étel figyelmeztetéssel jelenik meg;
- a kerülendő alapanyag nem szerepel;
- a tápértékek az adatbázisból jönnek, a felület nem talál ki értéket.

## 3. Rendelés (telefonon)

1. **A vendég:** a következő hétre, részleges napokkal (nem minden étkezés), kiszállítással Tatabányára.
2. **B vendég:** két egymást követő étrendből, átvétellel.
3. **C vendég:** az alapkínálatból.

**Elvárt:**
- C csak a súlyos allergiára felmért ételeket rendelheti;
- 2 napon belüli napra nem lehet rendelni;
- 4 héten túlra nem lehet rendelni;
- 2000 Ft alatt nem lehet leadni;
- ugyanarra az étkezésre nem lehet kétszer rendelni;
- egyetlen kedvezmény érvényesül.

## 4. Admin feldolgozás

1. A rendelések visszaigazolása, a fizetési állapot kézi rögzítése.
2. A vendég egyik tételének **cseréje** másik ételre, indoklással.
3. A C vendég egyik tételének lemondása, majd **részleges visszatérítés** előkészítése és lezárása „teljesítve”
   állapotra. Pénz nem mozog, ez csak próba.
4. Egy alapanyag allergénjének módosítása. Az érintett tétel visszatartásba kerül, ezután feloldás vagy lemondás.

**Elvárt:**
- a vendégek értesítést kapnak a postafiókjukba;
- az e-mail csak az értesítési naplóban látszik;
- a rendelés végösszege nem változik.

## 5. Konyha (tableten vagy telefonon)

1. A gyártási lista a rendelés napjára.
2. A lemondott sor „Ne készítsd el” jelöléssel látszik.
3. A cserélt sor jelölve van.
4. Címkék nyomtatása **valódi nyomtatón**. Az allergén és a „nincs felmérve” felirat olvasható.
5. Csomagolási lista.

**Elvárt:** a konyha nem lát címet, telefonszámot vagy fizetési adatot.

## 6. Edző

1. Az edző a vendégeim listáján csak A-t látja.
2. A rendeléseinél nincs cím és fizetési adat.
3. Egy recept visszavonása után (admin) az edző értesítést kap.

## 6b. A 2026-12-25-i kör funkciói

1. **MI-célérték ellenőrzése:**
   - B vendég kérdőívében az aktivitási szint legyen magasabb, mint amit a válaszai alátámasztanak;
   - a vendég „szakmai ellenőrzésre vár” üzenetet lát, és nem tervezhet;
   - az admin a `/admin/mi-etrendek` oldalon látja a levezetést, és indoklással jóváhagyja vagy elutasítja;
   - az automatikusan elfogadható tartományt csak dietetikus döntése után szabad beállítani.
2. **Vendég saját lemondása:**
   - alapból ki van kapcsolva; az admin a `/admin/rendelesek` oldalon beállíthat egy **próbaszabályt**;
   - a valós határidő üzleti döntés;
   - A vendég lemond egy rendelést, az admin értesítést kap, a konyhán a sor „Ne készítsd el”.
3. **Kedvezmények:**
   - az admin a `/admin/kedvezmenyek` oldalon megnézi a kombinálhatósági mátrixot;
   - módosít egy szabályt indoklással; a napló mutatja;
   - a már leadott rendelés összege nem változik.
4. **Étrendfájl feltöltése:**
   - A vendég feltölti a külső edzője étrendjét (PDF vagy fotó);
   - az admin a `/admin/etrend-feltoltesek` oldalon letölti, „Ellenőrzés megkezdése”, majd „Feldolgozva” vagy
     „Elutasítás” indoklással;
   - a vendég látja az eredményt;
   - **Elvárt:** a feltöltésből magától nem lesz étrend, és az edző, valamint a konyha nem látja.
5. **Adatmegőrzés:**
   - az admin a `/admin/megorzes` oldalon **csak tesztként** rögzít egy szabályt, majd próbafuttatást indít;
   - **Elvárt:** adat nem törlődik;
   - a próba után a szabályt vissza kell állítani „nincs döntés”-re.

## 7. Akadálymentesség és eszközök

- Mindkét telefonon:
  - nagyított betűmérettel végig kell menni a rendelésen;
  - be kell kapcsolni a „csökkentett mozgás” beállítást. Az animációk leállnak, a haptikus visszajelzés
    kikapcsolható.
- Asztali gépen: képernyőolvasóval (VoiceOver vagy NVDA) a belépés és a rendelés.
- Gyenge hálózat (telefonon 3G-szimuláció vagy rossz térerő): betöltési állapotok és hibaüzenetek.

## 8. Lezárás

- **A hibatáblázat átnézése.** Minden blokkoló hibát javítani kell, és a lépést meg kell ismételni.
- **A próbaadatok sorsáról dönteni kell.** A Preview-adatbázis külön van, éles adatot nem érint.
- **Döntés az indulásról** a [vegso-indulas-elotti-allapot.md](vegso-indulas-elotti-allapot.md) 10. pontja alapján.
