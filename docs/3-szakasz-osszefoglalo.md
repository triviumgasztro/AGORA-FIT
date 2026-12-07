# 3. szakasz – összefoglaló: fiókok, jogosultságok, adatvédelem

Ág: `claude/loving-hamilton-16yzzq`. A `main` ág és az éles weboldal érintetlen, élesítés nem történt.

## Röviden

Az alkalmazás két módban fut:

| | **Előnézet** (nincs `DATABASE_URL`) | **Adatbázissal** (van `DATABASE_URL`) |
| --- | --- | --- |
| Hol | a mostani Vercel-előnézet | helyben kipróbálva (PGlite); élesben még nincs adatbázis |
| Belépés | bármilyen adattal a mintafiók nyílik meg | valódi regisztráció és belépés |
| Adatok | mintaadatok, semmi sem tárolódik | a saját fiók, étrend, rendelések, szállítási beállítások |
| Felirat | „Előnézet · mintaadatokkal…” | „Fejlesztői változat · a fiókod adatai valódiak, a rendelés és a fizetés még nincs bekötve” |

A felület megjelenése nem változott; az Előnézet mód ugyanúgy működik, mint eddig (ugyanazokkal az
ellenőrzésekkel igazolva, lásd lent).

## A kért ellenőrzések

### 1. Jelszavak: sózott, visszafejthetetlen hash
- **scrypt** jelszó-hash (N = 2¹⁵, r = 8, p = 1), minden jelszóhoz külön, véletlen 16 bájtos sóval.
  Egyirányú: a jelszó nem állítható vissza belőle, csak ellenőrizhető. Titkosítás (visszafejthető tárolás) nincs.
- Tárolt formátum: `scrypt$N$r$p$só$hash` – a paraméterek később szigoríthatók a régi jelszavak elvesztése nélkül.
- Minimum 10 karakter; az összehasonlítás időzítés-biztos.
- A munkamenet-sütiben véletlen token van, az adatbázisban **csak annak SHA-256 hash-e** – egy adatbázis-mentésből
  sem lehet bejelentkezni.
- 5 hibás jelszó után 15 perc zárolás; nem létező e-mail-címre ugyanazt a választ és ugyanannyi idő alatt adja,
  így nem deríthető ki, ki regisztrált.
- Süti: `HttpOnly` (szkript nem olvashatja), `SameSite=Lax`, élesben `Secure`. „Maradjak bejelentkezve” nélkül
  a böngésző bezárásáig él; a szerveroldali munkamenet legfeljebb 30 napig.

### 2. Árrés és haszonkulcs
A kettő eddig keveredett; most az admin **kifejezetten kiválasztja**, melyiket adja meg, és egy százalékot rögzít:

- **Haszonkulcs** – az önköltségre vetítve: nettó ár = önköltség × (1 + haszonkulcs).
  1 000 Ft önköltség + 25% → **1 250 Ft**.
- **Árrés** – az eladási árra vetítve: nettó ár = önköltség ÷ (1 − árrés).
  1 000 Ft önköltség + 25% → **1 333 Ft** (a 333 Ft a nettó ár 25%-a).
- Átváltás: árrés = haszonkulcs ÷ (1 + haszonkulcs); 25% haszonkulcs = 20% árrés.

Adatbázisban: `pricing_settings.profit_mode` (`haszonkulcs` | `arres`) és `profit_rate`; az adatbázis maga
tiltja a negatív értéket és a 100%-os vagy nagyobb árrést. Az árazás verziózott, így később az admin felületen
módosítható (4. szakasz), a régi rendelések ára nem változik. Tesztek: `ingredient-pricing.test.ts`.

### 3. Jogosultság-ellenőrzés a szerveren is
- Minden személyes adatot érintő oldal és szerverművelet a szerveren azonosítja a felhasználót a sütiből –
  sosem a böngésző által küldött adatokból.
- Az adat-hozzáférési réteg (`src/server/dal/`) minden függvénye ellenőrzi a szerepkört; rossz szerepkörrel
  hibát dob. A szerverműveleteket (mentés, belépés) közvetlen kéréssel is ugyanígy ellenőrizzük.
- Gyors előszűrés (`src/proxy.ts`): munkamenet-süti nélkül a fiókoldalak meg sem nyílnak. Ez csak kényelmi
  réteg; a döntés mindig a szerveren és az adatbázisban születik.
- Az edző és az admin az ügyféloldalakra lépve a saját kezdőoldalára kerül.

### 4. Az ügyfél csak a saját adatait éri el
- Étrend, étkezések, előírt tételek, rendelések, rendelési tételek, kedvezmények, szállítási cím, személyes
  adatok: mind csak a saját.
- Más ügyfél rendelésszámát beírva „nem találjuk” oldalt kap (nem „tiltott”-at, így azt sem tudja meg, hogy létezik).
- Saját adatból csak a nevét, a telefonszámát és a szállítási beállításait módosíthatja. Az étrendet, az edzőhöz
  rendelést, a szerepkörét és a rendeléseit nem.

### 5. Az edző csak a hozzá rendelt ügyfeleket látja
- A hozzá rendelt ügyfelek nevét, elérhetőségét, étrendjét és rendeléseit látja; más ügyfélét nem.
- Az ügyfelek **szállítási címét nem** látja (nincs rá szüksége).
- Az étrendet olvashatja, de nem írhatja át. Csak a saját ajánlói kódjait látja.
- Az edzőhöz rendelés regisztrációkor az ajánlói kóddal történik; később csak az admin változtathat rajta,
  kötelező indoklással, és minden változás naplózódik.

### 6. Az adminisztrátor teljes hozzáférése
- Az admin minden ügyfelet, étrendet és rendelést lát, és kezelhet. Ügyfelet edzőhöz rendelhet (indoklással),
  fiókot letilthat (ilyenkor a fiók összes munkamenete azonnal megszűnik).
- Első admin fiók: `npm run db:create-admin -- <e-mail> <Vezetéknév> <Keresztnév>` (jelszó az `ADMIN_PASSWORD`
  változóból vagy bekérve). Admin regisztrációval nem hozható létre.

### 7. Védelem az adatbázis szerkezetében
Nem csak az alkalmazás kódja véd: maga a PostgreSQL is (`drizzle/0001_jogosultsagok.sql`).

- **Korlátozott adatbázis-szerepkörök.** Minden kérés egy tranzakció, amely beállítja, ki kérdez, majd átvált:
  ügyfél és edző → `agora_app`, admin → `agora_staff`.
- **Oszlopszintű jogok.** Az `agora_app` nem olvashatja a jelszó-hash-t, a munkameneteket, a beszerzési árakat és
  receptúrákat, az árazási paramétereket, a kedvezménykódokat és -limiteket, a belső admin-megjegyzést és a
  rendelések önköltségét. Étrendet nem írhat.
- **Sorszintű biztonság (RLS, kényszerítve)** 14 érzékeny táblán: felhasználók, munkamenetek, ügyfelek, edzőváltások
  naplója, szállítási profilok, ajánlói kódok, étrendek, étkezések, előírt tételek, rendelések, rendelési tételek,
  rendelési kedvezmények, kedvezmény-felhasználások, beszerzési ár-előzmények.
- **Alapértelmezés: tiltás.** Ha egy kérésnél a kontextus hiányzik, egyetlen sor sem látszik.
- Az egészségügyi adatok kezeléséhez a regisztrációkor külön, kifejezett hozzájárulás kell; ennek időpontja
  tárolódik.

**Ellenőrzés:** `src/server/dal/__tests__/permissions.test.ts` – 22 teszt két ügyféllel, két edzővel és egy
adminnal. Minden szabályt kétszer néz meg: az alkalmazás rétegén keresztül **és nyers SQL-lel** a felhasználó
adatbázis-kontextusában. Így igazolt, hogy egy elfelejtett szűrő esetén is az adatbázis tagadja meg a hozzáférést.

## Mi működik ténylegesen (adatbázissal)

Helyi, böngészős végponttól végpontig tartó próbával ellenőrizve:

- Regisztráció szerveroldali ellenőrzéssel: foglalt e-mail-cím, kis-nagybetűtől függetlenül; ismeretlen ajánlói
  kód; hozzájárulások. Érvényes edzői kóddal az ügyfél az edzőhöz kerül.
- Belépés, hibás jelszó, zárolás 5 hiba után, kijelentkezés (a munkamenet az adatbázisból is törlődik), hamis
  süti elutasítása.
- Szerepkör szerinti kezdőoldal: ügyfél → Ma; edző és admin → átmeneti kezelőfelület-oldal.
- **Ma** és **Hét**: a saját jóváhagyott étrend az adatbázisból; ha nincs, erről szóló üzenet.
- **Rendeléseim**: a saját rendelések (új fióknál üres lista); más rendelésszám → „nem találjuk”.
- **Fiók**: valódi név, e-mail, telefon, ügyfél-dátum, aktív étrend, szállítás.
- **Személyes adatok** mentése: név és telefon. Az e-mail-cím csak olvasható, mert a módosításához megerősítő
  e-mail kellene.
- **Szállítás** beállításainak mentése; újratöltés után is megmarad.
- **Étrend feltöltése** oldalon a saját étrendek listája az adatbázisból.

## Mi csak előnézeti vagy mintaadat

- Az **Előnézet mód** teljes egészében (a Vercel-előnézet is): minden ügyféladat, étrend és rendelés mintaadat.
- **Rendelés leadása:** adatbázissal ez a lépés még nem érhető el. A Rendelés oldal ezt nyíltan jelzi, ahelyett
  hogy látszatrendelést venne fel. A rendelési folyamat ugyanis még a minta-étrendből és a mintaárakból számol;
  az adatbázisba írás a 4. szakasz feladata.
- **Mintaárak:** az első árazási verzió a mostani étkezésárakat használja (`mintaar` mód). Az alapanyag-alapú
  árazás motorja kész és tesztelt, de beszerzési árak és ÁFA-kulcs nélkül nem kapcsolható be.
- **Következő kiszállítás** a Ma oldalon: adatbázissal üres, mert még nincs tárolt rendelés.
- **Étrend-feltöltés:** a fájl nem töltődik fel sehová; az oldal ezt jelzi. Az AI-alapú kinyerés nincs kész,
  és nem is tettetjük késznek.
- **Értékelés** („Hogy ízlett?”): csak a helye van meg.
- **Demófiókok** (`db:seed -- --demo`): csak helyi fejlesztéshez.

## Mi igényel még külső beállítást vagy döntést

| Tétel | Mi kell hozzá | Ki dönt |
| --- | --- | --- |
| Éles adatbázis | PostgreSQL-szolgáltató (pl. Neon ingyenes csomag) és a `DATABASE_URL` beállítása a Vercelen. A migráció két adatbázis-szerepkört hoz létre, ezért a kapcsolódó felhasználónak szerepkör-létrehozási jog kell (élesítés előtt ellenőrizendő a választott szolgáltatónál). | Ön – a szolgáltatót és a csomagot nem választottam ki és nem fizettem elő |
| E-mail-küldés | Szolgáltató (pl. Resend, Postmark) – elfelejtett jelszó, e-mail-cím módosítása, visszaigazolások | Ön |
| ÁFA-kulcs | Az étkezések ÁFA-kulcsa (könyvelővel egyeztetve) – addig az alapanyag-alapú árazás nem kapcsolható be | Ön / könyvelő |
| Beszerzési árak, kihozatal, munkadíj, rezsi, haszonkulcs vagy árrés | Az admin felületen (4. szakasz) adható meg | AGORA |
| Fizetés | Fizetési szolgáltató – kérésére nincs integrálva | Ön |
| Étrend-dokumentumok tárolása | Fájltároló (pl. Vercel Blob, S3) és adatkezelési döntés, mert egészségügyi adat | Ön |
| ÁSZF, adatkezelési tájékoztató | A végleges jogi szöveg | AGORA / jogász |

## Ellenőrzések ebben a szakaszban

- Típusellenőrzés, ESLint: hiba nélkül.
- Tesztek: **93/93** sikeres (ebből 22 jogosultsági és fiókteszt valódi, memóriában futó PostgreSQL-lel).
- Build: Előnézet módban és adatbázissal is sikeres.
- Előnézet: 17 oldal × 7 képernyőszélesség (320–1440 px), csökkentett mozgással és anélkül: nincs kilógás és
  nincs konzolhiba. A rendelési folyamat (naptár, kedvezmény, szerveroldali ellenőrzés) változatlanul működik.
- Adatbázissal: a fenti végponttól végpontig tartó böngészős próba 16 lépése sikeres.

## Ismert korlátok, a 4. szakaszra

- Admin felület (ügyfelek, étrendek felvitele és jóváhagyása, alapanyagárak, árazás, kedvezmények) és edzői nézet:
  az adatréteg és a jogosultságok készen állnak, a képernyők nem.
- Rendelés leadása az adatbázisba, a végleges ár szerveroldali kiszámítása az aktív árazási verzióból.
- Az étkezések összetevőinek nevei még a beépített alapanyag-katalógusból jönnek. Az admin által később felvett
  új alapanyagokhoz a felületnek az adatbázisból kell olvasnia.
- A lejárt munkamenetek időszakos törlése és IP-alapú lassítás a belépésnél (a fiókonkénti zárolás már működik).
