# 4. szakasz – működési terv: AGORA admin · személyi edző · vendég · konyha

Állapot: **terv, jóváhagyásra vár.** Kód nem készült hozzá. A `main` ág és az éles oldal érintetlen.

## 1. Az üzleti elv

> Az AGORA adja a terméket és a konyhai hátteret, az edzők hozzák a vendégeket és az étrendeket.

- Az edző **csak az AGORA kínálatából** dolgozik: azokból a receptekből és alapanyagokból, amelyeket az AGORA
  felvett, jóváhagyott, és az adott edzőnek engedélyezett. Saját ételt vagy alapanyagot nem tud felvenni.
  Ezt az adatbázis is kikényszeríti, nem csak a felület.
- Minden rendelés egyetlen, központi konyhai rendszerbe fut, minden edző minden vendégétől.
- Minden edző saját kuponkódot kap. Ezt csak az ő vendége használhatja. A szerver ellenőrzi.

## 2. A négy felület

A meglévő, jóváhagyott vendégfelület megjelenése nem változik. Az új admin-, edzői és konyhai képernyők
ugyanazzal a dizájnrendszerrel (betűk, színek, gombok, mezők, listák) készülnek, új vizuális stílus nélkül.

| Felület | Útvonal | Kinek | Eszköz |
| --- | --- | --- | --- |
| **Vendég** (meglévő) | `/vezerlopult`, `/etrend`, `/rendeles`, `/rendeleseim`, `/profil` … | vendég | elsősorban telefon |
| **Edzői** (új) | `/edzo/…` | személyi edző | telefon és asztali gép |
| **AGORA admin** (új) | `/admin/…` | AGORA munkatárs | asztali gép |
| **Konyha** (új, az admin része) | `/admin/konyha/…`, nyomtatható nézetek | AGORA, konyha | asztali gép, nyomtató |

### 2.1 AGORA admin – mit kezel
- **Alapanyagok:** név, mértékegység, tápérték / 100 g, allergének (az EU-s 14), kihozatal, beszerzési ár (előzménnyel),
  kategória, aktív/archivált.
- **Receptek (ételek):** étkezéstípus, összetevők alapgrammal, **az edző által állítható tartomány** összetevőnként
  (min–max gramm, vagy rögzített), elkészítés, eltarthatóság és tárolás (a címkéhez), állapot:
  piszkozat → jóváhagyva → archivált.
- **Kínálatok:** névvel ellátott listák receptekből és önállóan használható alapanyagokból, pl. „AGORA alapkínálat”
  vagy „Versenyfelkészítés”. Az admin dönti el, melyik edző melyik kínálatból dolgozhat (6.1).
- **Árazás:** a meglévő verziózott beállítások: mintaár vagy alapanyag-alapú, haszonkulcs/árrés, ÁFA, csomagolás,
  kiszállítás, minimum.
- **Edzők:** fiók létrehozása, kínálatok hozzárendelése, kuponkód kiadása, letiltás.
- **Vendégek:** lista, edzőhöz rendelés vagy átrendelés indoklással (naplózva), letiltás.
- **Kuponok:** edzői kuponok (mérték, érvényesség, limitek) és általános AGORA-kuponok.
- **Rendelések:** minden rendelés; visszaigazolás, lemondás, teljesítés.
- **Konyha:** termelési lista, adagolási lista, címkék (5. fejezet).
- Az admin bármely vendégnek összeállíthat étrendet ugyanazzal a szerkesztővel, például ha az edző nem használja
  a rendszert.

### 2.2 Személyi edző – mit lát és mit tesz
- **Vendégeim:** csak a hozzá rendelt vendégek: név, elérhetőség, célok, étrendek, rendelések.
  Szállítási címet nem lát.
- **Étrend-szerkesztő** vendégenként:
  1. Célok: napi kcal, fehérje, szénhidrát, zsír; érvényesség (tól–ig).
  2. Heti rács: 7 nap × 5 étkezés (reggeli, tízórai, ebéd, uzsonna, vacsora). Bármelyik cella üresen hagyható,
     ezt az étkezést a vendég nem tudja rendelni.
  3. Cellánként: **recept választása a saját kínálatából**, adagszorzó (pl. 0,5–2,0), és összetevőnként a gramm
     az admin által engedett tartományon belül. Vagy egy **összeállított étel** az engedélyezett alapanyagokból
     (pl. grillezett csirkemell 150 g + jázmin rizs 80 g + párolt brokkoli 120 g), ha a kínálat ezt engedi (6.2).
  4. Élő összesítés étkezésenként és naponta: kcal és makrók a célhoz mérve, eltérésjelzéssel.
  5. Gyorsítások: nap másolása más napokra, étkezés másolása, korábbi étrend átvétele kiindulásnak.
  6. Mentés piszkozatként, majd **közzététel** egy kezdőnaptól.
- **Rendelések:** a vendégei rendelései (megtekintés).
- **Kuponom:** a saját kód és a felhasználása (hány rendelés, mely vendégeknél). Más edző kódját nem látja.

### 2.3 Vendég – a meglévő felületen
- Regisztráció **edzői kóddal**. Ez kapcsolja az edzőhöz (6.3).
- Ma és Hét: az edzője által közzétett étrend, a mostani megjelenéssel.
- Rendelés: a meglévő 3 lépéses folyamat. **Étkezésenként, naponként külön is rendelhető** (ez már így működik),
  és ugyanígy marad. A különbség: adatbázissal valódi étrendből, a szerver által számolt árral, ténylegesen
  rögzített rendeléssel. Kupon: az edzője kódja.
- Rendeléseim: a valódi rendelések.

## 3. Folyamatok

```
AGORA admin                       Edző                         Vendég                       Konyha
───────────                       ────                         ──────                       ──────
alapanyag felvétele
recept felvétele, jóváhagyása
kínálat összeállítása
edzőfiók + kínálat + kupon  ───▶  belép (első belépéskor
                                  jelszót cserél)
                                  átadja az edzői kódot ─────▶ regisztrál a kóddal
                                                               (az edzőhöz kapcsolódik)
                                  étrendet állít össze
                                  a kínálatából, közzéteszi ──▶ látja (Ma, Hét)
                                                               étkezésenként rendel,
                                                               kuponnal ────────────┐
rendelés beérkezik ◀───────────────────────────────────────────────────────────────┘
visszaigazolja
                    határidő (a nap előtt 2 nappal 23:59) ──────────────────────────▶ a nap listája lezárul:
                                                                                     alapanyagigény, adagok,
                                                                                     adagolási lista, címkék
kiszállítás / átvétel ─▶ teljesítve
```

**Rendelés állapotai:** `leadva` → `visszaigazolva` → `teljesitve`, vagy `lemondva`.
Fizetés nincs bekötve (kérésére), ezért a fizetési állapot „fizetésre vár”, és az admin igazol vissza.

**Az étrend módosul, amikor már van rendelés** (ajánlás, 6.4): a határidő előtti napok még nem gyártott
rendelési tételei automatikusan a legújabb előírást kapják, az ár nem változik. A határidőn túli, lezárt napok
nem változnak. Így a konyha mindig a legfrissebb, de már lezárt előírásból főz.

## 4. Adatbázis – felülvizsgálat és módosítások

### 4.1 Ami marad
Felhasználók, munkamenetek, edzők, vendégek (`customers`), edzőváltási napló, szállítási profilok, alapanyagok,
árelőzmény, árazási verziók, kedvezményszabályok, rendelések, rendelési tételek, rendelési kedvezmények,
kuponfelhasználások. A 3. szakasz jogosultsági alapja (szerepkörök, sorszintű védelem, kontextus) változatlan,
csak bővül.

### 4.2 Új és módosított táblák

| Tábla | Változás | Miért |
| --- | --- | --- |
| `restaurants` | **új**, egyetlen sor: AGORA | Később több étterem; most semmi sem látszik belőle a felületen |
| `ingredients` | + `restaurant_id`, `category`, `allergens` (EU 14, lista), `amount_basis` (`kesz` / `nyers`), `standalone` (önállóan, összeállított ételben is használható) | Allergén a címkéhez; nyers mennyiség számításához; edzői összeállításhoz |
| `recipes` | + `restaurant_id`, `status` (`piszkozat` / `jovahagyva` / `archivalt`), `approved_by/at`, `shelf_life_days`, `storage_note`, `description` | Csak jóváhagyott recept használható; címke adatai |
| `recipe_items` | + `min_amount`, `max_amount` (üres = rögzített) | Az edző mozgástere összetevőnként |
| `catalogs` | **új**: kínálat neve, leírás, aktív | Mit használhat az edző |
| `catalog_recipes`, `catalog_ingredients` | **új** kapcsolótáblák | A kínálat tartalma |
| `trainer_catalogs` | **új**: edző ↔ kínálat | Melyik edző melyik kínálatból dolgozik |
| `diets` | + `source` (`edzo` / `admin` / `feltoltes`), `version`, `supersedes_id`, `published_at`, `created_by`, `updated_by`; állapot + `piszkozat` | Verziózott közzététel |
| `diet_meals` | + `kind` (`recept` / `osszeallitott`), `portion_factor`; recept-alapúnál `recipe_id` kötelező | Recept és adag |
| `diet_meal_items` | + `recipe_item_id` (recept-alapúnál kötelező) | Az összetevőt a recepthez köti |
| `diet_changes` | **új** napló: ki, mikor, mit módosított | Egészségügyi adat, visszakövethetőség |
| `trainers` | + `must_change_password` (a felhasználón) | Admin hozza létre a fiókot |
| `trainer_codes` | marad; az edző regisztrációs kódja | Vendég kapcsolása |
| `discount_rules` | + `trainer_id` (edzői kupon), `restaurant_id` | Kupon csak az edző vendégeinek |
| `orders` | + `restaurant_id`, `confirmed_at`, `confirmed_by`, `coupon_rule_id` | Visszaigazolás, kupon |
| `order_items` | + `delivery_date`, `recipe_id`, `portion_factor`, `label_code` (egyedi), tápérték-pillanatkép, `status` (`aktiv` / `lemondva`), `updated_from_diet_at` | Termelés, címke, egyenkénti lemondás |
| `production_days` | **új**: nap, `closed_at`, lezárta | A lezárt nap listája nem változik |
| `role` felsorolás | + `konyha` (ha jóváhagyja, 6.7) | Konyhai dolgozó személyes adatok nélkül |

### 4.3 Adatkapcsolatok

```mermaid
erDiagram
  restaurants ||--o{ ingredients : ""
  restaurants ||--o{ recipes : ""
  recipes ||--o{ recipe_items : "összetevők (min–max)"
  ingredients ||--o{ recipe_items : ""
  catalogs ||--o{ catalog_recipes : ""
  catalogs ||--o{ catalog_ingredients : ""
  recipes ||--o{ catalog_recipes : ""
  ingredients ||--o{ catalog_ingredients : ""
  trainers ||--o{ trainer_catalogs : "engedélyezett kínálat"
  catalogs ||--o{ trainer_catalogs : ""
  users ||--o| trainers : ""
  users ||--o| customers : ""
  trainers ||--o{ trainer_codes : "regisztrációs kód"
  trainers ||--o{ discount_rules : "edzői kupon"
  trainers ||--o{ customers : "hozzárendelt vendégek"
  customers ||--o{ diets : ""
  diets ||--o{ diet_meals : "nap × étkezés"
  recipes ||--o{ diet_meals : ""
  diet_meals ||--o{ diet_meal_items : "grammok"
  recipe_items ||--o{ diet_meal_items : ""
  customers ||--o{ orders : ""
  orders ||--o{ order_items : "étkezésenként egy sor"
  discount_rules ||--o{ orders : "kupon"
  order_items }o--|| production_days : "a gyártási nap"
```

### 4.4 Amit az adatbázis maga kényszerít ki
Ellenőrzések és triggerek, az alkalmazás kódjától függetlenül:

1. Étrendbe csak **jóváhagyott, aktív** recept és alapanyag kerülhet.
2. Edző által írt étrendben csak olyan recept vagy alapanyag szerepelhet, amely **az edzőhöz rendelt kínálatban** van.
3. Recept-alapú étkezésben csak a recept saját összetevői szerepelhetnek, és mindegyik gramm az engedett
   min–max tartományban kell legyen. Új összetevő nem adható hozzá.
4. Összeállított ételben csak `standalone` jelölésű, a kínálatban szereplő alapanyag lehet.
5. Az edző csak a hozzá rendelt vendég étrendjét írhatja.
6. Kupon: rendeléskor `discount_rules.trainer_id` = a vendég `trainer_id`-ja. Más edző kódja elutasítva.
7. Rendelési tétel csak olyan napra és étkezésre jöhet létre, amely a vendég érvényes étrendjében szerepel.
8. Lezárt gyártási nap tételei nem módosíthatók (csak admin, naplózva).

## 5. Központi konyha

Forrás: a **visszaigazolt** rendelések aktív tételei egy napra, minden edző minden vendégétől.
A nap a határidő után lezárul. Lezárás előtt a lista tájékoztató jellegű, és jelzi a még vissza nem igazolt
rendeléseket.

| Nézet | Tartalom |
| --- | --- |
| **Napi összesítő** | Étkezésenként (reggeli … vacsora): adagszám receptenként, összesen; kiszállítás / személyes átvétel szerint |
| **Alapanyagigény** | Alapanyagonként: előírt összmennyiség, **szükséges nyers mennyiség** (kihozatallal), bontás étkezésenként; kategóriánként, CSV-be is |
| **Adagolási lista** | Adagonként: címkekód, vendég (név vagy kód), étel, minden összetevő grammja. A grammok vendégenként eltérnek, ezért ez kell a tányérozáshoz |
| **Címkék** | Adagonként egy címke, nyomtatható (6.6) |

**Nyers mennyiség:** ha az alapanyag grammja kész (főtt) súlyban van előírva, akkor nyers = előírt ÷ kihozatal;
ha nyers súlyban, akkor nyers = előírt. Az admin alapanyagonként állítja be (6.5).

**Címke tartalma:**
- AGORA FIT; a vendég neve vagy kódja; a rendelés és az adag egyedi kódja (pl. `AF-0412-1209-EBED`);
- nap, étkezés, időpont; az étel neve; nettó tömeg;
- kcal és makrók; összetevők tömeg szerint csökkenő sorrendben, **allergének kiemelve**;
- fogyaszthatósági idő és tárolás (hűtve 0–5 °C); átvételi mód és idősáv.

## 6. Döntések – az Ön jóváhagyásával

| # | Kérdés | Javaslatom |
| --- | --- | --- |
| 6.1 | Hogyan adja meg az AGORA, miből dolgozhat egy edző? | **Kínálatok** (nevesített listák), edzőnként hozzárendelve. Kezdetben egy „AGORA alapkínálat” minden edzőnek |
| 6.2 | Összeállíthat-e az edző ételt alapanyagokból is, nem csak receptből? | **Igen, de csak** az admin által „önállóan használható” jelölésű alapanyagokból (kész konyhai komponensek, pl. grillezett csirkemell, főtt jázmin rizs). Kínálatonként kikapcsolható |
| 6.3 | Kötelező-e a regisztrációhoz edzői kód? | **Igen.** A vendég étrendje az edzőtől jön. Kód nélkül nem regisztrálhat (vagy az admin rendeli edzőhöz). Csak a mező felirata változik: „Edzői kód”, a dizájn nem |
| 6.4 | Mi történik a leadott rendeléssel, ha az edző módosítja az étrendet? | A határidő előtti tételek automatikusan a legújabb előírást kapják, változatlan áron; a lezárt napok nem változnak |
| 6.5 | A grammok kész vagy nyers súlyt jelentenek? | Alapanyagonként állítja az admin (`kész` / `nyers`); alapértelmezés: kész súly |
| 6.6 | Címkeformátum | Először A4-es ív, 24 címke (70 × 37 mm), bármilyen nyomtatón. Címkenyomtató később |
| 6.7 | Legyen-e külön „konyha” szerepkör? | **Igen:** csak a gyártási nézeteket látja (címkén név vagy kód), egészségügyi célokat és elérhetőséget nem |
| 6.8 | Kupon és regisztrációs kód ugyanaz legyen-e? | **Egy kód, két szerep:** regisztrációkor az edzőhöz kapcsol, rendeléskor kedvezmény, de csak az ő vendégeinek. Mérték és érvényesség az adminnál |
| 6.9 | Ki igazolja vissza a rendeléseket? | Az admin, napi „mind visszaigazolása” gombbal. A vissza nem igazoltak nem kerülnek a konyhai listára |
| 6.10 | Edzőfiók létrehozása e-mail-szolgáltatás nélkül | Az admin hozza létre ideiglenes jelszóval, amelyet az első belépéskor cserélni kell |
| 6.11 | Az „Étrend feltöltése” oldal sorsa | Adatbázissal az oldal a vendég étrendjeit listázza a mostani megjelenéssel, a feltöltés helyén egy rövid szöveg jelzi, hogy az étrendet az edző állítja össze. Előnézetben marad, ahogy van |
| 6.12 | Recept jóváhagyása allergénadat nélkül | **Nem lehet:** minden összetevőnek legyen kitöltött allergénadata (a „nincs allergén” is adat) |
| 6.13 | Ár, ha az edző nagyobb adagot ír elő | Mintaár módban az étkezéstípus ára fix, a felső határt az admin tartománya védi. Alapanyag-alapú árazásnál az ár a grammokat követi |

Nyitott, nem a 4. szakasz része: **edzői jutalék** – ha az edzők részesedést kapnak, a rendelés már rögzíti az
edzőt és a kupont, így később kimutatható.

## 7. Jogosultságok

**Mátrix** (O = olvas, Í = ír, – = nincs; „saját” = csak a sajátja, illetve a hozzá rendelt vendégeké):

| Adat | Admin | Edző | Vendég | Konyha |
| --- | --- | --- | --- | --- |
| Alapanyagok – tápérték, allergén | O/Í | O (csak a kínálatából) | O (az étrendjében lévők) | O |
| Alapanyagok – beszerzési ár, kihozatal | O/Í | – | – | O (kihozatal) |
| Receptek, kínálatok | O/Í | O (saját kínálat, jóváhagyott) | – (az étrendjében név és összetevők) | O |
| Edzők, kínálat-hozzárendelés | O/Í | O (saját adatlap) | O (az edzője neve) | – |
| Vendégek személyes adatai | O/Í | O (saját vendégek, cím nélkül) | O/Í (saját: név, telefon) | – (címkén név vagy kód) |
| Szállítási cím | O/Í | – | O/Í (saját) | O (szállítási lista, ha lesz) |
| Étrend és célok | O/Í | O/Í (saját vendégek) | O (saját) | – |
| Rendelések | O/Í (visszaigazolás, lemondás) | O (saját vendégek) | O (saját), Í (új rendelés, saját) | O (visszaigazolt tételek) |
| Kuponok | O/Í | O (saját kód és felhasználás) | – (csak beváltás) | – |
| Árazás | O/Í | – | – (csak a végösszeg) | – |
| Termelési lista, címkék | O/Í (lezárás) | – | – | O |

**Megvalósítás** (a 3. szakasz kettős zárja bővül):

- **Alkalmazásréteg:**
  - új adat-hozzáférési modulok: `dal/catalog`, `dal/diet-editor`, `dal/orders`, `dal/kitchen`, `dal/admin-*`;
  - mindegyik szerepkört ellenőriz;
  - az edzőnél minden művelet előtt ellenőrzi, hogy a vendég hozzá van-e rendelve, illetve hogy a recept a
    kínálatában van-e.
- **Adatbázis:**
  - Az `agora_app` (vendég, edző) új, szűk jogokat kap:
    - az edző `INSERT` / `UPDATE` jogot az étrend-táblákra, csak a hozzá rendelt vendégek soraira (RLS `WITH CHECK`);
    - a vendég `INSERT` jogot a saját rendeléseire, az állapot- és ároszlopok nélkül (azokat a szerver számolja);
    - receptekre és kínálatokra csak olvasási jogot, a kínálaton keresztül szűrve.
  - Új `agora_kitchen` adatbázis-szerepkör a konyhának, csak gyártási adatokra.
  - Beszerzési árat, receptúra-költséget és más edző adatát továbbra sem látja sem az edző, sem a vendég.
  - Az admin a meglévő `agora_staff` szerepkörrel mindent kezel.
- **Tesztek:** minden szabályra kétszer, mint a 3. szakaszban (alkalmazásrétegen és nyers SQL-lel). Különösen:
  - edző nem használhat kínálaton kívüli receptet, és nem léphet ki a gramm-tartományból;
  - más edző vendégét nem írhatja, más edző kuponját nem látja;
  - a kupont más edző vendége nem válthatja be;
  - a konyha nem lát egészségügyi célt.

## 8. Ütemezés (részszakaszok, mindegyik végén teszt, build és előnézet-ellenőrzés)

| | Tartalom |
| --- | --- |
| 4a | Adatbázis-módosítások, triggerek, jogosultságok, tesztek |
| 4b | Admin: alapanyagok, receptek, kínálatok, edzők (fiók, kínálat, kupon), vendég-hozzárendelés |
| 4c | Edzői felület: vendégeim, étrend-szerkesztő élő tápérték-összesítéssel, közzététel, rendelések, kuponom |
| 4d | Vendég: rendelés leadása az adatbázisba, étkezésenként, szerveroldali árral és kupon-ellenőrzéssel; Rendeléseim valódi adatokkal; az összetevők nevei az adatbázisból |
| 4e | Admin: rendelések (visszaigazolás, lemondás), árazás, kuponok |
| 4f | Konyha: napi összesítő, alapanyagigény (nyers mennyiséggel), adagolási lista, címkék, napzárás |
| 4g | Teljes ellenőrzés, összefoglaló dokumentum |

**Nem része a 4. szakasznak:** fizetés, e-mail-küldés, AI-alapú dokumentumfeldolgozás, push-értesítés,
több étterem kezelőfelülete. A több étterem adatszinten előkészítve, a `restaurants` tábla révén.

## 9. Amit az AGORA-tól kérünk a bevezetéshez
- A valódi alapanyaglista tápértékkel, allergénekkel, kihozatallal, beszerzési árral.
- A receptek az alapgrammokkal és az edzőknek engedett tartományokkal; eltarthatóság, tárolás.
- Az első edzők adatai és a kuponjuk mértéke.
- Az ÁFA-kulcs (az alapanyag-alapú árazáshoz).
