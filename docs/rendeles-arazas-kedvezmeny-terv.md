# Szabad étkezésválasztás, alapanyag-alapú árazás és kedvezményrendszer

**Terv, jóváhagyásra.** A meglévő rendelési és árkalkulációs kód ennek a dokumentumnak a jóváhagyásáig nem
változik. A jelölt döntési pontokat (**D1–D8**) az étteremnek kell eldöntenie.

---

## 0. Kiindulópont – mit tud most a rendszer

| Terület | Jelenlegi állapot | Eltérés az új igénytől |
| --- | --- | --- |
| Napok | Heti mód: egy naptári hét tetszőleges napjai. Napi mód: pontosan egy nap. | Nem lehet pl. két nem szomszédos hét napjait, vagy két tetszőleges napot egy rendelésben kérni. |
| Étkezések | Étkezéstípusok minden napra közösen, a kosárban egyenként kivehetők. | Egy étkezés már most is rendelhető, de a kezelés napról napra nehézkes. |
| Minimum | 2 000 Ft rendelésenként, az ételek kedvezmény előtti árán. | Tízórai vagy uzsonna (1 190 Ft) önmagában nem rendelhető (lásd **D2**). |
| Ár | Étkezéstípusonként rögzített mintaár (`MEAL_PRICES`). | Nem az alapanyagokból számolódik. |
| Kedvezmény | Egyetlen kedvezmény (`DiscountId`), típusszinten kizárva az összevonás. Előre fizetett csak heti rendelésnél. Az edzői kódnak csak a formátumát ellenőrizzük. | Nincs kupon, nincs napi kedvezmény, nincs admin, nincs összevonás. |

A korábbi integrációs terv szerint „a kedvezmény egyetlen mező a rendelésen”. Ezt a jóváhagyás után az
5. pontban leírt modellre kell cserélni.

---

## 1. Szabad választás: a rendelés tételek listája

**A rendelés = (dátum, étkezés) párok listája.** Bármely nyitott napra, a rendelési horizonton belül (most 4
hét). A napoknak nem kell egymás után következniük vagy egy hétbe esniük, és naponként bármelyik étkezés
kérhető – akár egyetlen étkezés is.

- **Felület:** négyhetes naptár. Egy napra koppintva megjelenik az 5 étkezés kapcsolóval, az étrend szerinti
  étellel és az árral. A „teljes nap”, „hétköznapok”, „teljes hét” gombok csak gyorsítások, nem kötelezőek.
- **A „napi” és a „heti” nem a vásárló választása**, hanem a kosárból számolt jellemző, és csak a
  kedvezményfeltételekhez kell (pl. „a tételek egy naptári hétbe esnek, legalább 5 napra”).
- **Határidő tételenként** marad: minden nap legkésőbb 2 nappal előtte 23:59-ig. A lezárult nap tételei
  automatikusan kikerülnek, ahogy most is.
- **Szállítás:** a kosárban szereplő napok alapján. A gyakoriság (naponta / kétnaponta / hetente kétszer) csak
  akkor kérdés, ha több nap van a kosárban.
- **Ételek és mennyiségek** továbbra sem módosíthatók: a vásárló csak azt választja ki, *mely* előírt étkezést
  kéri.

**D1 –** Lehet-e egy rendelés több hétre szóló? (Javaslat: igen, a 4 hetes horizonton belül.)

**D2 – Minimum rendelési érték egyetlen étkezésnél.** Lehetőségek:
1. Marad a 2 000 Ft rendelésenként. Ekkor egy ebéd vagy egy vacsora önmagában rendelhető, egy tízórai vagy egy
   uzsonna nem.
2. Minimum kiszállításonként, személyes átvételnél nincs minimum.
3. Nincs minimum, helyette kis tételnél kiszolgálási díj.

Javaslat: a minimum értéke és hatóköre (rendelés / kiszállítás) **admin-beállítás** legyen; induló
beállításként a mostani 2 000 Ft rendelésenként.

---

## 2. Eladási ár az alapanyagokból

A kedvezmény alapja mindig az **alapanyagokból kalkulált eladási ár** (az ételek bruttó részösszege). A
csomagolás és a kiszállítás díja nem része a kedvezményalapnak.

### Képlet (étkezésenként)

```
anyagköltség   = Σ  (előírt mennyiség ÷ kihozatal) × alapanyag nettó egységára
nettó ár       = anyagköltség × árrés-szorzó  +  fix előállítási díj (étkezéstípusonként)
bruttó ár      = nettó ár × (1 + ÁFA-kulcs), kerekítve (pl. 10 Ft-ra felfelé)
eladási ár     = max(bruttó ár, étkezéstípus minimális ára)
```

- **Kihozatal (yield):** a tisztítási és főzési veszteség. Például ha 150 g főtt csirkemell kell, és a kihozatal
  0,75, akkor 200 g nyers húst számolunk.
- **Árrés-szorzó** vagy célzott anyagköltség-arány (pl. 30% → szorzó 3,33): admin-beállítás.
- **Fix előállítási díj:** a munka, az energia és az alapcsomagolás átalánya, étkezéstípusonként.
- **ÁFA-kulcs:** a könyvelővel egyeztetendő (**D3**). Az ÁFA-kulcsot nem a kód „találja ki”, hanem beállítás.

### Példa (kitalált számokkal, csak a módszer szemléltetésére)

Hétfői ebéd: 150 g csirkemell, 150 g barna rizs, 150 g brokkoli, 5 g olívaolaj.

| Alapanyag | Előírt | Kihozatal | Nyers mennyiség | Egységár (példa) | Költség |
| --- | --- | --- | --- | --- | --- |
| Csirkemell | 150 g | 0,75 | 200 g | 3 200 Ft/kg | 640 Ft |
| Barna rizs (főtt) | 150 g | 2,50 | 60 g | 1 400 Ft/kg | 84 Ft |
| Brokkoli | 150 g | 0,90 | 167 g | 1 600 Ft/kg | 267 Ft |
| Olívaolaj | 5 g | 1,00 | 5 g | 5 000 Ft/kg | 25 Ft |
| **Anyagköltség** | | | | | **1 016 Ft** |

Árrés-szorzó 2,5, fix díj 600 Ft, és a példában 27% ÁFA-val számolva:
(1 016 × 2,5 + 600) × 1,27 ≈ 3 990 Ft. Mivel minden vásárló étrendje más, az ár étkezésenként eltér, de
mindig ugyanabból a képletből jön.

### Árrögzítés

A rendelés leadásakor tételenként elmentjük:
- az anyagköltséget;
- az eladási árat;
- az árszabály verzióját és az alapanyagárak dátumát.

Így egy későbbi árváltozás nem írja át a már leadott rendelést.

**D4 –** Mi az árrés-modell: szorzó vagy célzott anyagköltség-arány? Van-e étkezéstípusonkénti minimális ár?
Mekkora a fix díj?

---

## 3. Kedvezménytípusok

Minden kedvezmény egy **kedvezményszabály**. Közös mezői, amelyeket az admin állít:

| Mező | Jelentés |
| --- | --- |
| Név, típus | Előre fizetett heti / napi / edzői ajánlás / kupon |
| Mérték | Százalék vagy fix összeg (Ft) |
| Érvényesség | Mettől, meddig (dátum és idő), aktív vagy inaktív |
| Feltételek | Min. kosárérték; min. napok, étkezések vagy étkezés/nap száma; csak bizonyos étkezésekre vagy a hét napjaira; csak első rendelés; csak kiszállítás vagy csak átvétel |
| Felhasználási korlát | Összesen, illetve vásárlónként (pl. kupon egyszer) |
| Összevonhatóság | Lásd a 4. pontot |
| Prioritás | Sorrend a számításban, illetve döntetlennél |

**Típusok és induló beállításaik:**

1. **Heti előrefizetés – 10%.**
   - Feltétel: a tételek egy naptári hétbe esnek, legalább *N* napra szólnak (admin, pl. 5), és a vásárló online
     előre fizet.
   - A feltételt a fizetés bekötése után lehet ténylegesen ellenőrizni. **Addig a kedvezmény nem választható**
     (`src/lib/ordering/prepayment.ts`): a felület kiszürkítve, indoklással mutatja, a szerver pedig elutasítja.
     Fizetésre váró rendelés nem kaphatja meg. A korábban így rögzült rendeléseket az admin rendelésnézet
     megjelöli; az áruk nem változik automatikusan.
2. **Napi kedvezmény – mértékét és feltételét az admin adja meg** (**D5**). Példák:
   - „legalább 3 étkezés egy napon → 5%”;
   - „hétvégi napokra 10%”;
   - „egy napon mind az 5 étkezés → 8%”.

   Vonatkozhat csak az adott nap tételeire is (tételszintű kedvezmény).
3. **Edzői ajánlókód – 10% (edzőnként felülírható).**
   - Kódtábla: kód, edző, mérték, érvényesség, aktív.
   - **D6:** a kód csak az első rendelésre él, vagy az első használat után tartósan az ügyfélhez kötődik
     (minden rendelésére)?
4. **Kupon – admin által beállított mérték.**
   - Százalék vagy fix Ft; kódonként érvényesség, min. kosárérték és felhasználási korlát.
   - Lehet egyedi (egy vásárlónak) vagy kampánykód.

Fix összegű kupon nem viheti az étkezések árát 0 Ft alá. Opcionálisan az anyagköltség alá sem (admin
„árpadló”, **D7**).

---

## 4. Összevonás – az admin szabályozza

- **Összevonhatósági mátrix** kedvezménytípusok között. Az admin egy táblázatban jelöli, mely párok vonhatók
  össze (pl. edzői kód + kupon: igen; heti előrefizetés + edzői kód: nem).
- Kuponoknál kódonként felülírható: „ez a kupon semmivel nem vonható össze”.
- **Induló beállítás = a mai szabály:** semmi nem vonható össze. A bevezetéskor tehát nem változik az
  ügyfelek által látott ár.
- **Ha több kedvezmény jár, de nem vonhatók össze:** a rendszer automatikusan a vásárlónak legkedvezőbb
  megengedett kombinációt választja, és a pénztárban megmutatja, melyiket alkalmazta és miért nem a másikat.
- **Számítás összevonásnál** (admin-beállítás, **D8**):
  - *egymás után* (10% + 10% → 19%, a javaslat), vagy *összeadva* (10% + 10% → 20%);
  - mindkét esetben van **felső korlát** (pl. legfeljebb 25% összesen);
  - a százalékos kedvezmények előbb, a fix összegűek utoljára;
  - minden lépés után forintra kerekítünk.

### A számítás sorrendje (szerveren)

1. A tételek eladási árának összege = **kedvezményalap** (alapanyag-alapú ár, csomagolás és szállítás nélkül).
2. A minimum ellenőrzése (a beállított hatókörrel).
3. A jogosult kedvezmények kiválasztása: érvényes, a feltétele teljesül, a kódot megadták, és a korlát nincs
   kimerítve.
4. A legkedvezőbb megengedett kombináció kiválasztása a mátrix alapján.
5. Az alkalmazás a fenti sorrendben, a felső korláttal és az árpadlóval.
6. Hozzáadjuk a csomagolást és a szállítást, így kapjuk a végösszeget.
7. A rendeléshez elmentjük az **alkalmazott kedvezmények listáját**: típus, kód, mérték, összeg, a szabály
   verziója.

A böngésző ugyanezt csak előnézetként mutatja. A végleges árat mindig a szerver számolja.

---

## 5. Adminfelület

Külön, szerepkörös admin terület (`/admin`), saját belépéssel. Szerepkörök: tulajdonos, konyha,
ügyfélszolgálat.

| Képernyő | Tartalom |
| --- | --- |
| Kedvezmények | Lista, létrehozás, szerkesztés, aktiválás/leállítás, érvényesség, feltételek |
| Edzői kódok | Edzők és kódjaik, mérték, érvényesség, felhasználási statisztika |
| Kuponok | Kódgenerálás, korlátok, felhasználások |
| Összevonás | Mátrix, számítási mód, felső korlát, árpadló |
| Árazás | Alapanyagárak (dátummal), kihozatal, árrés, fix díjak, ÁFA, kerekítés, minimum ár |
| Rendelési szabályok | Minimum érték és hatóköre, határidő (most 2 nap, 23:59), horizont |
| Próbakosár | Egy kitalált kosárra megmutatja az árat és a kedvezményeket, mielőtt egy módosítás élesedik |

- Minden módosítás **csak az új rendelésekre** hat; a leadott rendelések a mentett pillanatképet tartják.
- **Naplózás:** ki, mikor, mit módosított (előtte–utána).
- Időzített élesítés: egy szabály „érvényes ettől” időponttal előre beállítható.

---

## 6. Adatmodell (a 2. fázis adatbázisához)

- `ingredients` – alapanyag, egység, kihozatal
- `ingredient_prices` – alapanyag, nettó egységár, érvényes ettől (előzménnyel)
- `pricing_settings` – árrés, fix díjak étkezéstípusonként, ÁFA, kerekítés, minimum ár (verziózva)
- `discount_rules` – típus, mérték (százalék vagy fix), érvényesség, feltételek (JSON, sémával ellenőrizve),
  prioritás, aktív, verzió
- `discount_compatibility` – szabálytípus-párok: összevonható-e
- `discount_settings` – számítási mód, felső korlát, árpadló
- `trainer_codes` – kód, edző, mérték-felülírás, érvényesség, korlát; `customer_trainer_links` (ha **D6** = tartós)
- `coupons` – kód, szabály, korlátok; `coupon_redemptions` – ki, mikor, melyik rendelésen
- `orders` – rendelés; `order_items` – dátum, étkezés, a mentett étel és mennyiségek, anyagköltség, eladási ár
- `order_discounts` – rendelés, szabály, kód, mérték, összeg, szabályverzió
- `admin_audit_log` – módosításnapló

---

## 7. Mi változik a meglévő kódban (csak jóváhagyás után)

1. **`src/lib/pricing.ts` → árkalkulációs motor.** Tiszta függvény:
   `quote(tételek, árbeállítások, kedvezményszabályok, megadott kódok, most)`. A mostani viselkedés lesz az
   alapértelmezett konfiguráció, így a bevezetéskor az árak nem ugranak. Táblázatos egységtesztek az összes
   szabályra (határidő, minimum, összevonás, korlát, kerekítés).
2. **`OrderInput`:** a `dates × slots − excluded` helyett közvetlenül a tételek listája. A mostani
   (napok + étkezéstípusok + kivételek) bevitel erre fordítható le, így semmi nem vész el.
3. **Rendelési felület:** naptáras, naponkénti étkezésválasztás. A „Napi/Heti” választó helyett a kosárból
   számolt jellemző jelenik meg.
4. **Kedvezmény lépés:** a rádiógombok helyett **kódmező** (edzői kód, kupon) és az automatikusan alkalmazott
   kedvezmények listája, magyarázattal.
5. **Szerveroldali ellenőrzés** (`checkOrder`): ugyanaz a motor, a szerver órájával, a szerveren tárolt
   szabályokkal és kódokkal.
6. **Integrációs terv:** az „egy kedvezmény mező” elv helyett a fenti `order_discounts` modell.

**Javasolt sorrend:**
1. Árkalkulációs motor és tesztek (a mai szabályokkal, változatlan árakkal).
2. Szabad választás a felületen.
3. Adatbázis és admin.
4. Kuponok, edzői kódtábla és napi kedvezmények.
5. Előrefizetés a fizetési szolgáltatóval.

Az 1–2. lépés adatbázis nélkül is elkészíthető, mintakonfigurációval.

---

## 8. Döntések (az étterem válaszai alapján)

| | Kérdés | Döntés |
| --- | --- | --- |
| D1 | Lehet-e egy rendelés több hétre? | Igen, 4 héten belül |
| D2 | Minimum rendelési érték | 2 000 Ft kosárértékenként (a teljes kosárra, nem étkezésenként) |
| D3 | ÁFA-kulcs | Könyvelővel egyeztetendő |
| D4 | Árrés-modell, fix díj, minimum ár | Később, a valós alapanyagárak alapján; addig a mostani étkezéstípusonkénti árak maradnak |
| D5 | Napi kedvezmény | Induláskor nincs automatikus napi kedvezmény (a motor támogatja, de nincs aktív szabály) |
| D6 | Edzői kód | Tartósan kapcsolódik az ügyfélhez, admin által módosítható (az adatbázissal együtt készül el) |
| D7 | Anyagköltség alatti ár | Alapesetben nem engedjük |
| D8 | Összevonás | Induláskor nincs; később legfeljebb 25% összkedvezmény |

### Megvalósítás állapota

- **Kész (1–2. lépés):** árkalkulációs és kedvezménymotor (`src/lib/ordering/discounts.ts`,
  beállítások: `src/data/discounts.ts`) egységtesztekkel; szabad választás a rendelési felületen
  (tetszőleges napok 4 héten belül, napon belül tetszőleges étkezések).
- **Induló beállítás:** az előre fizetett heti kedvezmény azokra a naptári hetekre jár, amelyekben a rendelés
  legalább 5 napot tartalmaz (`minDaysPerWeek`, admin-beállítás lesz).
- **Hátravan:** adatbázis és admin, edzői kódtábla és tartós ügyfél–edző kapcsolat, kuponok felülete,
  alapanyagárak és árrés, előrefizetés a fizetési szolgáltatóval.

## Frissítés 2026-12-22: rögzített árak, csere, lemondás, visszatérítés

Az elfogadott üzleti szabályok **nem változtak**:
- 2 naptári napos határidő;
- 2000 Ft-os minimum;
- 4 hetes ablak;
- részleges nap rendelhető;
- több egymást követő étrend rendelhető;
- egy rendeléshez legfeljebb egy kedvezmény.

**A leadott rendelés árai rögzítettek** (0023). A leadás után senki nem módosíthatja, az admin sem:
- a végösszeget;
- a részösszegeket;
- a díjakat;
- a kedvezményt;
- az árverzió- és kuponhivatkozást;
- a dátumokat és a darabszámot.

Ez adatbázis-szintű szabály. Csak a rendszer-szerepkör kivétel (migráció, karbantartás). A fizetési állapot és a
belső megjegyzés módosítható.

**Kedvezmény:** a halmozás tiltása most az adminra is vonatkozik. A leadás után kedvezmény nem vehető fel, nem
módosítható és nem törölhető.

**Az admin által látott ár azonos a vendégével.** Mindkettő ugyanazokat a rögzített rendelési sorokat olvassa. A
felület nem számol újra.

**Lemondás:**
- az admin az egész rendelést vagy egy tételt mondhat le;
- a lemondott tétel végleges;
- a vendég saját lemondása nincs megvalósítva (döntés kell a határidőről).

**Ételcsere (admin):**
- csak jóváhagyott, a vendégnek biztonságos étel, a 2 napos határidőn belül nem;
- indoklás kötelező;
- **a rendelés ára nem változik**. A listaár-különbözet rögzítve van, az elszámolásáról üzleti döntés kell.

**Részleges visszatérítés:**
- csak kifizetett rendelésnél készíthető elő;
- a visszatérítések összege nem lépheti át a végösszeget, párhuzamos kérésnél sem (sorzár, teszt ellenőrzi);
- a lezárás kézi („teljesítve” vagy „elvetve”);
- **pénz nem mozdul**, fizetési szolgáltató nincs bekötve. A `refunds` tábla a jövőbeli szolgáltató kapcsolódási
  pontja.

**Párhuzamos beküldés:** ugyanarra az étkezésre egyszerre küldött rendelésekből pontosan egy jön létre
(vendégenkénti zár és egyedi index). Teszt: `security-sweep.test.ts`.

**Nyitott:**
- az ÁFA-kulcs nincs megadva;
- a kedvezményszabályok szerkesztéséhez nincs felület;
- az átvételi cím helyőrző.

