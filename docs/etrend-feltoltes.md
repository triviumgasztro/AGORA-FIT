# Edzői étrend feltöltése és ellenőrzése (2026-12-25, 0028)

## Mit tud

A vendég a **Fiók → Étrend feltöltése** oldalon (`/etrend-feltoltes`) feltöltheti a külső személyi edzőjétől kapott
étrendet.

- Megadandó: az edző neve, e-mail-címe (nem kötelező), az étrend megnevezése (nem kötelező), az érvényesség kezdete,
  és egy megjegyzés (nem kötelező).
- Kötelező megerősíteni, hogy az étrendet a személyi edző készítette (ez a meglévő, jóváhagyott szöveg).
- A **Feltöltéseim** listán látszik az állapot, a fájlok letölthetők, és ott jelenik meg az admin indoklása is. A még
  nem ellenőrzött beküldést a vendég megerősítés után visszavonhatja.

Az admin a **Feltöltött étrendek** oldalon (`/admin/etrend-feltoltesek`) látja az ellenőrzési sort: elöl a
legrégebben beküldöttet, alatta a lezártakat. Egy feltöltésnél ezt teheti:

1. letölti a fájlokat (mindig letöltésként, a rendszer nem nyitja meg őket);
2. „Ellenőrzés megkezdése”;
3. „Feldolgozva”: kötelező leírni, mit rögzített, és a vendég egyik meglévő étrendjéhez kapcsolhatja;
4. vagy „Elutasítás”: kötelező indoklással, amit a vendég is lát.

## A feltöltés soha nem jóváhagyott étrend

| Állapot | Jelentés |
| --- | --- |
| `piszkozat` | A fájlok küldése folyik. Sem a vendég listáján, sem az adminnál nem látszik. |
| `feltoltve` | Beküldve, ellenőrzésre vár. Az admin értesítést kap. A vendég még visszavonhatja. |
| `ellenorzes_alatt` | Egy admin elkezdte ellenőrizni. |
| `rogzitve` | Az admin feldolgozta (indoklással). **Nem hagy jóvá étrendet:** a kapcsolt étrend állapota nem változik (teszt igazolja). |
| `elutasitva` | Nem dolgozható fel. Az indoklást a vendég látja. |
| `visszavonva` | A vendég visszavonta. |

- Az állapotváltásokat az adatbázis ellenőrzi (`app_diet_upload_review`).
- Feltöltésből étrend nem keletkezik automatikusan. Étrend csak a meglévő úton készül, és a meglévő jóváhagyáson megy
  át: edzői szerkesztő, közzététel.
- A fájlt a rendszer nem nyitja meg és nem olvassa ki: **MI sincs**, és külső szolgáltatás sem.
- A vendégoldali „Mi történik a feltöltés után?” leírás korábban automatikus (MI-alapú) kinyerést és vendégoldali
  jóváhagyást ígért. Ez nincs megvalósítva, ezért a leírást a valós folyamathoz igazítottam.

## Fájlok

- **Típus:** PDF, JPG, PNG, HEIC, DOCX. A típust a fájl **első bájtjai** döntik el, nem a név és nem a böngésző
  jelzése.
  - A szerver ellenőrzi (`src/lib/upload-types.ts`), és az adatbázis is ellenőrzi (`app_upload_magic_ok`, CHECK
    megszorítással).
  - Egy `.pdf`-re átnevezett program vagy HTML-oldal elutasításra kerül (E2E és DB-teszt is).
- **Méret:** legfeljebb 4 MB fájlonként, 10 fájl beküldésenként.
  - A jóváhagyott felület korábban 15 MB-ot írt. A Vercel függvényhívásainak 4,5 MB-os kéréskorlátja miatt 4 MB lett.
  - A fájlok egyesével mennek fel, így egy kérés sem nagyobb egy fájlnál.
  - A server action törzskorlátja ezért 4,2 MB (`next.config.ts`).
- **Korlátok:** egyszerre legfeljebb 3 nyitott feltöltés, és 24 óra alatt legfeljebb 5 indítás vendégenként (technikai
  visszaélés-védelem). Ugyanaz a fájl kétszer nem adható hozzá.
- **Fájlnév:** mappa, vezérlőkarakter és veszélyes jelek nélkül tárolódik, legfeljebb 200 karakter.
- **Tárolás:** az adatbázisban (bytea, SHA-256 kivonattal).
  - Ez kis forgalomnál megfelelő.
  - Nagyobb forgalomnál objektumtároló lenne jobb. Ez fizetős szolgáltatás, külön döntés.
- **Letöltés** (`/etrend-feltoltes/fajl/[id]`, `/admin/etrend-feltoltesek/fajl/[id]`) – a válasz fejlécei:
  - `Content-Disposition: attachment`;
  - `X-Content-Type-Options: nosniff`;
  - a tárolt típus;
  - `Cache-Control: private, no-store`;
  - `Content-Security-Policy: default-src 'none'; sandbox; frame-ancestors 'none'`.

  A proxy ezeken az útvonalakon nem írja felül a CSP-t, és a `next.config.ts` alapfejléce sem. Ezt az E2E ellenőrzi.

## Ki fér hozzá

| Ki | Feltöltés | Saját fájl olvasása | Más fájlja | Ellenőrzés |
| --- | --- | --- | --- | --- |
| Vendég | igen (függvényen át) | igen | nem (RLS) | nem |
| Admin | – | minden beküldött | – | igen (függvényen át) |
| Edző | nem | nem | nem (nincs jog a táblára) | nem |
| Konyha | nem | nem | nem (nincs jog a táblára) | nem |

- A vendég sorszintű szabályai (0030 óta) a 0024-es konvenció szerint az `agora_trainer`-re is vonatkoznak. Ettől az
  edző nem lát semmit: a táblákra nincs joga, és a feltétel csak a vendég saját sorait engedi. Ezt a
  `trainer-db-role` és a `diet-uploads` teszt is ellenőrzi.
- Közvetlen írás (INSERT, UPDATE, DELETE) **senkinek** nincs, csak a `app_diet_upload_*` függvényeken át. Törlés
  egyáltalán nincs. A megőrzés a megőrzési szabályokhoz tartozik, automatikus törlés nélkül.
- Minden lépés naplózva van (`audit_log`, entitás `diet_uploads`), a fájl tartalma nélkül.
- Az értesítések csak a fiókban jelennek meg (`etrend_feltoltes`, e-mail nélkül). Nincs bennük fájlnév, étrendtartalom
  vagy indoklás.

## Tesztek

- `src/server/dal/__tests__/diet-uploads.test.ts` – 13 teszt, PGlite és PostgreSQL 16 is zöld. Lefedi:
  - típusfelismerés és fájlnév;
  - validáció;
  - méret;
  - adatbázis-szintű bájtellenőrzés közvetlen hívásnál;
  - beküldés, értesítés, napló;
  - „semmi nem lesz étrend”;
  - korlátok;
  - más vendég, edző és konyha kizárása közvetlen SQL-lel is;
  - közvetlen írás és törlés tiltása;
  - állapotváltások;
  - a kapcsolt étrend állapota nem változik;
  - elutasítás indoklással.
- E2E (`e2e-upload`, 10 ellenőrzés), valódi kis PDF és PNG fájllal:
  - beküldés;
  - átnevezett program elutasítva;
  - 5 MB-os fájl jelezve;
  - letöltési fejlécek és bájtegyezés;
  - más vendég, edző, konyha és belépés nélküli kérés kizárva;
  - admin-ellenőrzés;
  - a vendég látja az eredményt;
  - visszavonás;
  - mobilnézet.

## Döntést igényel (nem találtam ki)

- **Adatkezelési tájékoztató és hozzájárulás** az egészségügyi adatnak minősülő étrendfájlokhoz. Jogi szöveg, az
  AGORA-nak kell megadnia. A meglévő megerősítő jelölőnégyzet nem jogi hozzájárulás.
- **Megőrzési idő** a feltöltött fájlokra (lásd a megőrzési szabályokat). Amíg nincs döntés, minden megmarad.
- Lássa-e a vendég **AGORA-edzője** a feltöltött külső étrendet. Most nem látja.
- Ki és milyen felületen rögzíti a külső étrendet. A vendéghez rendelt AGORA-edző a meglévő szerkesztőben meg tudja
  csinálni. Admin-oldali étrendszerkesztő nincs, és nem is készült.
- Kell-e víruskeresés a letöltés előtt. Ez külső vagy fizetős szolgáltatás. Most a típusellenőrzés és a kötelező
  letöltés véd: a rendszer nem nyitja meg és nem jeleníti meg a fájlt.
