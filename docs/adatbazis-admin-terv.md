# Adatbázis, ügyfélkezelés és adminfelület – architektúra és ütemterv

Ez a dokumentum a 3. fejlesztési szakasz terve. A korábbi döntések (D1–D8, lásd
[rendeles-arazas-kedvezmeny-terv.md](rendeles-arazas-kedvezmeny-terv.md)) változatlanul érvényesek. Az
[integracios-terv.md](integracios-terv.md) adatbázisról szóló részét ez a dokumentum váltja fel.

---

## 1. Szolgáltatói lehetőségek (döntés szükséges)

A rendszer **szabványos PostgreSQL** adatbázist használ. A kód nincs egy szolgáltatóhoz kötve: az éles
kapcsolatot egyetlen környezeti változó adja meg (`DATABASE_URL`). Fejlesztéshez és a tesztekhez egy beágyazott,
valódi Postgres motor fut a gépen (PGlite), külső szolgáltatás nélkül.

### Éles adatbázis

| Lehetőség | Ingyenes keret | Előny | Hátrány |
| --- | --- | --- | --- |
| **Neon** (Frankfurt, EU) | Van, kis forgalomra elég | Serverless Postgres, Vercelből egy kattintással; ágankénti adatbázis az előnézetekhez | Ingyenes szinten inaktivitás után „elalszik” (első kérés lassabb) |
| **Supabase** (Frankfurt, EU) | Van; inaktív projektet 1 hét után szüneteltet | Adatbázis + fájltár egy helyen (étrendfájlokhoz később hasznos) | Több saját szolgáltatás, amit nem használnánk |
| **Vercel Postgres / Marketplace** | A Neon ingyenes kerete | A Vercel-projektben kezelhető | Valójában Neon, csak Vercelen keresztül számlázva |
| **Saját vagy tárhelyszolgáltatói Postgres** | — | Teljes kontroll | Mentés, frissítés, biztonság a mi feladatunk |

**Javaslat:** Neon, EU (Frankfurt) régióban, ingyenes szinten indulva. Fizetős csomagot nem rendelek; a
projektet és a kapcsolati adatot az étteremnek kell létrehoznia (lásd 9. pont).

### Bejelentkezés

| Lehetőség | Megjegyzés |
| --- | --- |
| **Saját, adatbázis-alapú munkamenet** (javasolt) | Jelszó scrypt-hash-sel, munkamenet-token HTTP-only sütiben, a token hash-e az adatbázisban. Nincs külső szolgáltató, nincs havidíj. A Next.js hivatalos útmutatójának mintáját követi. |
| Auth.js / Better Auth | Könyvtár ugyanerre; később közösségi belépéshez hasznos lehet. |
| Clerk, Supabase Auth | Külső szolgáltatás, személyes adatok harmadik félnél, havidíj nagyobb létszámnál. |

### E-mail (később, külön döntés)

Az e-mail-cím megerősítéséhez és az elfelejtett jelszóhoz levélküldő szolgáltatás kell (pl. Brevo, Resend,
Postmark). Amíg ez nincs bekötve, a regisztráció e-mail-megerősítés nélkül működik, az „Elfelejtett jelszó”
oldal pedig kiírja, hogy a funkció még nem érhető el.

---

## 2. Szerepkörök és jogosultságok

| Szerepkör | Mit lát, mit tehet |
| --- | --- |
| **Ügyfél** | Kizárólag a saját profilját, szállítási adatait, étrendjét és rendeléseit. Rendelést ad le. Az étrend tételeit nem szerkesztheti. |
| **Edző** | A hozzá rendelt ügyfelek listáját, étrendjét és rendeléseit (csak olvasás), a saját ajánlókódjait. |
| **Admin** | Mindent: ügyfelek, edzők, étrendek, alapanyagok, receptúrák, árazás, kedvezmények, rendelések. |

**Megvalósítás:**
- Minden adatlekérés egy szerveroldali adatelérési rétegen (`src/server/dal/…`) megy át.
- Ez a réteg a munkamenetből azonosítja a felhasználót, és a lekérdezésbe beleteszi a tulajdonos-szűrést.
  Például ügyfél esetén `WHERE customer_id = <saját id>`, edzőnél `WHERE customers.trainer_id = <saját id>`.
- Kliensoldalról soha nem jön felhasználói azonosító. Más ügyfél adata URL-átírással sem kérhető le.
- A `proxy.ts` csak gyors előszűrést végez a süti alapján (bejelentkezés nélkül → belépés). A tényleges
  jogosultság-ellenőrzés minden szerveroldali műveletben megtörténik.

---

## 3. Adatbázisséma

```
users ─┬─ customers ── customer_trainer_history
       │      │  └── delivery_profiles
       │      ├── diets ── diet_meals ── diet_meal_items ── ingredients
       │      └── orders ── order_items
       │                └─ order_discounts
       └─ trainers ── trainer_codes

ingredients ── ingredient_price_history
recipes ── recipe_items ── ingredients
pricing_settings (verziózott)      discount_rules · discount_settings · discount_redemptions
sessions
```

### Felhasználók
- **`users`**: id, e-mail (egyedi, kisbetűs), jelszó-hash, szerepkör (`admin | ugyfel | edzo`), név, aktív,
  létrehozva, utolsó belépés.
- **`sessions`**: a token SHA-256 hash-e (a nyers token csak a sütiben van), user_id, lejárat, létrehozva.
- **`customers`**: user_id, telefon, hozzájárulások időbélyeggel (ÁSZF, adatkezelés, egészségügyi adat),
  `trainer_id` (tartós kapcsolat, D6), a kapcsolat forrása (kód / admin), dátum.
- **`customer_trainer_history`**: minden edzőváltás – ki, mikor, mire, miért (admin módosításnál kötelező
  indoklás).
- **`delivery_profiles`**: ügyfelenként a mentett szállítási beállítások (mód, cím, idősáv, gyakoriság,
  csomagolás).
- **`trainers`**: user_id, megjelenített név, titulus, aktív.
- **`trainer_codes`**: kód (egyedi), trainer_id, mérték felülírása (opcionális), aktív, érvényesség.

### Étrend
- **`diets`**: customer_id, trainer_id, cím, érvényesség (tól–ig), napi célértékek, státusz
  (`feldolgozasra_var | ellenorzes_alatt | jovahagyva | lejart`), ki és mikor hagyta jóvá.
- **`diet_meals`**: diet_id, nap (hétfő…vasárnap), étkezés (reggeli…vacsora), megnevezés, opcionális
  receptúra-hivatkozás.
- **`diet_meal_items`**: meal_id, ingredient_id, **pontos előírt mennyiség** (g/ml), darab, elkészítési
  megjegyzés. Ez a kötelező érvényű előírás: az árat is ebből számoljuk.

### Alapanyagok és receptúrák
- **`ingredients`**:
  - név, mértékegység (g/ml), tápérték 100 g-ra, darabtömeg;
  - **beszerzési nettó ár / kg (vagy l)**, kihozatal (0–1+), aktív;
  - az ár utolsó módosításának ideje.
- **`ingredient_price_history`**: minden árváltozás (régi és új ár, ki, mikor). A rendelések nem erre
  hivatkoznak, hanem saját pillanatképet tárolnak.
- **`recipes`** és **`recipe_items`**: receptúra (megnevezés, étkezéstípus, elkészítés) és az alapanyagai
  adagra vetített mennyiséggel. Az admin ebből tölti fel gyorsan az étrend étkezéseit. Az étrendben rögzített
  mennyiség azonban mindig az edző előírása, és az árat is az határozza meg.

### Árazás
**`pricing_settings`**: verziózott, egyszerre egy aktív sor.
- Árazási mód:
  - `mintaar`: a mostani rögzített étkezésenkénti árak;
  - `alapanyag`: kalkulált ár. Csak akkor kapcsolható be, ha az ÁFA-kulcs meg van adva, és minden használt
    alapanyagnak van ára.
- Étkezéstípusonként: munkadíj (Ft/adag), minimális eladási ár.
- Rezsi:
  - Ft/adag;
  - vagy az anyagköltség %-a.
- Árrés:
  - szorzó;
  - vagy célzott anyagköltség-arány.
- Csomagolás:
  - díj csomagolástípusonként, adagonként;
  - külön tételként szerepel, kedvezmény nem vonatkozik rá.
- Kerekítés: pl. felfelé 10 Ft-ra.
- **ÁFA-kulcs: üres = beállítandó (D3).**
- Kiszállítási díj alkalmanként; minimális kosárérték (D2).

Képlet (étkezésenként, szerveroldalon):

```
anyagköltség = Σ (előírt mennyiség ÷ kihozatal) × nettó egységár
önköltség    = anyagköltség + munkadíj(étkezéstípus) + rezsi
nettó ár     = haszonkulcs módban:  önköltség × (1 + haszonkulcs)
               árrés módban:        önköltség ÷ (1 − árrés)        (árrés < 100%)
bruttó ár    = kerekítés( nettó ár × (1 + ÁFA) ),  legalább az étkezéstípus minimális ára
```

**Haszonkulcs vs. árrés (3. szakaszban pontosítva).** A kettő nem ugyanaz, ezért az admin kifejezetten
kiválasztja, melyiket adja meg (`pricing_settings.profit_mode`), és egyetlen százalékot rögzít
(`profit_rate`):

- **Haszonkulcs** – a haszon az *önköltség* százalékában. 1 000 Ft önköltség, 25% haszonkulcs → 1 250 Ft nettó.
- **Árrés** – a haszon a *nettó eladási ár* százalékában. 1 000 Ft önköltség, 25% árrés → 1 333 Ft nettó
  (a 333 Ft a nettó ár 25%-a).
- Átváltás: árrés = haszonkulcs ÷ (1 + haszonkulcs); haszonkulcs = árrés ÷ (1 − árrés). Az admin felület mindkettőt
  kiírja, hogy ne legyen félreértés.

### Rendelések
- **`orders`**:
  - customer_id, rendelésszám, leadva, státusz (`leadva | visszaigazolva | teljesitve | lemondva`);
  - fizetési státusz (`fizetesre_var | fizetve | visszateritve`). Fizetés nincs bekötve, ezért induláskor
    minden rendelés „fizetésre vár”.
  - mód, **cím- és idősáv-pillanatkép**, gyakoriság, csomagolás;
  - részösszegek, kedvezmény, végösszeg, a használt `pricing_settings` verzió.
- **`order_items`**: dátum, étkezés, megnevezés, **az előírt tételek pillanatképe** (JSON), anyagköltség,
  eladási ár. Utólag nem számoljuk újra: a későbbi ár- vagy étrendváltozás nem érinti.
- **`order_discounts`**: az alkalmazott kedvezmények pillanatképe (szabály, mérték, alap, összeg).

### Kedvezmények
- **`discount_rules`**:
  - a mostani motor (`DiscountRule`) mezői;
  - kód, felhasználási korlát (összesen / ügyfelenként), létrehozta, aktív.
- **`discount_settings`**:
  - összevonás (induláskor ki, D8);
  - max. összkedvezmény (25%);
  - anyagköltség-padló (D7).
- **`discount_redemptions`**: ki, melyik rendelésnél, melyik kupont használta (a korlátokhoz).
- **Az edzői kedvezmény menete:**
  1. Az ügyfél a regisztrációnál vagy a profiljában megadja az edző kódját.
  2. Ezzel tartósan az edzőhöz kapcsolódik (D6).
  3. Minden rendelésére automatikusan jár a 10% (vagy a kódhoz rendelt mérték).
  4. Ha jobb kedvezmény is jár, összevonás nélkül a vevőnek kedvezőbb érvényesül.

---

## 4. Adminfelület (`/admin`)

| Menüpont | Funkciók |
| --- | --- |
| Áttekintés | Mai és holnapi rendelések, fizetésre váró rendelések, árazatlan alapanyagok |
| Ügyfelek | Keresés, adatlap (profil, szállítás, étrend, rendelések), edző hozzárendelése / módosítása indoklással, aktiválás |
| Rendelések | Szűrés dátum és státusz szerint, rendelés részletei a pillanatképpel, státusz és fizetési státusz kezelése (kézi rögzítés, amíg nincs online fizetés) |
| Konyhai összesítő | Egy adott napra: étkezésenként hány adag, mely alapanyagból mennyi kell |
| Étrendek | Ügyfelenkénti étrend: érvényesség, státusz; étkezések és tételek felvétele receptúrából vagy kézzel; jóváhagyás |
| Alapanyagok | Lista, új / szerkesztés: tápérték, beszerzési ár, kihozatal; árváltozás-történet |
| Receptúrák | Receptúra összeállítása alapanyagokból, kalkulált anyagköltség és ár azonnal |
| Árazás | Munkadíj, rezsi, árrés, csomagolás, kerekítés, ÁFA, kiszállítási díj, minimum; mentéskor új verzió; előnézet: mintaétkezések régi és új ára |
| Kedvezmények | Előrefizetés és napi szabályok, kuponok létrehozása (kód, mérték, érvényesség, korlátok), összevonási beállítások |
| Edzők | Edző felvétele (felhasználói fiókkal), ajánlókódok kiadása és tiltása, hozzá tartozó ügyfelek száma |

**Edzői felület** (`/edzo`): saját ügyfelek, ügyfelenként az étrend és a rendelések (csak olvasás), saját kódok.

---

## 5. Előnézeti mód és éles mód

- Ha nincs adatbázis beállítva (pl. a jelenlegi Vercel-előnézet), az alkalmazás a mostani mintaadatokkal
  „Előnézet” módban fut, ahogy eddig. Ez nem rögzít semmit, és ki is írja ezt.
- Ha van adatbázis, a belépés, a regisztráció és minden ügyféladat az adatbázisból jön, és a mintaadat nem
  jelenik meg.

---

## 6. Biztonság és adatvédelem

- Jelszó: scrypt (Node beépített), egyedi sóval. Munkamenet-süti: `HttpOnly`, `Secure`, `SameSite=Lax`,
  30 nap. Kilépéskor a munkamenet törlődik az adatbázisból is.
- Belépési próbálkozások korlátozása e-mail-címenként.
- Az étrend egészségügyi adat: csak az ügyfél, a hozzárendelt edző és az admin látja. Hozzájárulás időbélyeggel.
- Minden árat és kedvezményt a szerver számol. A böngésző csak előnézetet mutat.

---

## 7. Ütemezés

1. Adatbázisréteg, séma, migrációk, kezdőadatok (a mostani mintaadatokból).
2. Alapanyag-alapú árkalkuláció motorja, tesztekkel.
3. Regisztráció, belépés, munkamenet, szerepkörök, adatelérési réteg tulajdonos-szűréssel.
4. Rendelés rögzítése az adatbázisba árpillanatképpel (fizetés nélkül, „fizetésre vár”).
5. Adminfelület, edzői felület.

Minden szakasz után: egységtesztek, típusellenőrzés, lint, build, böngészős próba.

---

## 8. Ami külső integrációt igényel (nem része ennek a szakasznak)

- Éles adatbázis létrehozása (1. pont) és a `DATABASE_URL` beállítása Vercelen.
- E-mail-küldés: megerősítés, elfelejtett jelszó, rendelés-visszaigazolás.
- Online fizetés (előrefizetés), számlázás.
- Étrendfájl-tárolás és AI-alapú kinyerés.

## 9. Teendő az éles adatbázishoz (az étterem részéről)

1. Neon-fiók létrehozása (ingyenes), projekt EU Central (Frankfurt) régióban.
2. A kapcsolati URL beállítása a Vercel-projektben `DATABASE_URL` néven (Production és Preview).
3. `npm run db:migrate` – a séma létrehozása.
4. Az első admin fiók létrehozása: `npm run db:create-admin`.


## Jogosultságok – megvalósítva a 3. szakaszban

Két, egymástól független zár védi az adatokat:

1. **Alkalmazás (adat-hozzáférési réteg, `src/server/dal/`).** Minden függvény ellenőrzi a szerepkört
   (`ugyfel`, `edzo`, `admin`), és kifejezetten a bejelentkezett felhasználóhoz szűr. Az edzőnél minden ügyfél-
   lekérdezés előtt ellenőrzi, hogy az ügyfél hozzá van-e rendelve.
2. **Adatbázis (PostgreSQL szerepkörök és sorszintű biztonság, `drizzle/0001_jogosultsagok.sql`).**
   - Minden kérés egy tranzakció, amely beállítja a kontextust (szerepkör, felhasználó, ügyfél / edző azonosító),
     és átvált egy korlátozott adatbázis-szerepkörre: ügyfél és edző → `agora_app`, admin → `agora_staff`.
   - `agora_app` csak a szükséges oszlopokat olvashatja: nem fér hozzá a jelszó-hash-hez, a munkamenetekhez,
     a beszerzési árakhoz, az árazási paraméterekhez, a kedvezménykódokhoz és a belső admin-megjegyzésekhez.
     Étrendet nem írhat.
   - Sorszintű szabályok (RLS, FORCE): az ügyfél csak a saját sorait, az edző csak a hozzá rendelt ügyfelek
     étrendjét és rendeléseit látja; szállítási címet az edző nem lát. Kontextus nélkül semmi sem látszik.
   - Az admin (`agora_staff`) mindent lát és kezel.

Ha az alkalmazásban egy szűrő hibásan maradna ki, az adatbázis akkor sem adja ki más adatait – ezt a
`src/server/dal/__tests__/permissions.test.ts` nyers SQL-lel is ellenőrzi.
