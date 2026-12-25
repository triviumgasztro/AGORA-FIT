# Konfigurálható adatmegőrzési szabályok (2026-12-25, 0022 + 0029)

## Mit tud

Az **Admin → Adatmegőrzés** oldalon (`/admin/megorzes`) adatkörönként rögzíthető:

- **időszak**: 1–240 hónap, vagy üresen „nincs döntés – minden megmarad”;
- **művelet**: mi történne az időszaknál régebbi adatokkal (törlés vagy anonimizálás), vagy „nincs eldöntve”;
- **a döntés alapja** (kötelező): például az adatkezelési tájékoztató pontja, jogi vélemény vagy jogszabályhely.

| Adatkör | Mitől számol a próbafuttatás |
| --- | --- |
| Műveleti napló | a bejegyzés ideje |
| Rendelések állapottörténete | az állapotváltás ideje |
| Értesítések | az értesítés ideje |
| Bejelentkezések (munkamenetek) | a bejelentkezés ideje |
| Jelszó-visszaállítási kérések | a kérés ideje |
| MI-étrendgenerálások | a generálás ideje |
| Feltöltött étrendfájlok (0029) | a beküldés ideje |
| Rendelések – számviteli adatok (0029) | a rendelés leadása (a számviteli kezdőnapot a döntésnél pontosítani kell) |
| MI-profilok – testméretek, célok (0029) | a profil utolsó módosítása |
| Inaktív vendégfiókok (0029) | az utolsó belépés, ennek hiányában a regisztráció |

## Állapotok

| Állapot | Mikor |
| --- | --- |
| `nincs_dontes` | Nincs időszak (és így művelet sem). Alapállapot. |
| `tervezet` | Rögzítettek időszakot. A művelet még lehet nyitott. |
| `jovahagyva` | Teljes tervezetet (időszak, művelet, alap) egy admin jóváhagyott. |

- **Minden módosítás** visszaállítja a szabályt `tervezet` állapotba, vagy `nincs_dontes`-be, ha az időszakot
  kiürítették. A korábbi jóváhagyás ilyenkor elvész.
- Az adatbázis megszorítással tartja egységesen az állapotot. Jóváhagyott szabály csak időszakkal, művelettel,
  alappal és jóváhagyási idővel létezhet, a tulajdonos szerepkörnél is.
- Minden rögzítés, jóváhagyás és próbafuttatás naplózva van (`audit_log`, entitás `retention_policies`). Az
  Admin → Napló oldalon a „Szabályok, beállítások” szűrővel látszik.
- A 0022 óta rögzített időszakok a migrációkor `tervezet` állapotba kerültek. Meglévő adatbázison ellenőriztem.

## Próbafuttatás

A „Próbafuttatás (törlés nélkül)” gomb a következőt teszi:

- megszámolja adatkörönként, hány bejegyzés régebbi a rögzített időszaknál;
- naplózza az eredményt (`megorzes_probafuttatas`, `deleted: 0`);
- az utolsó próbafuttatás ideje és végrehajtója az oldalon látszik.

Semmit nem töröl és nem módosít. A teszt adatkörönként összeveti a sorok számát előtte és utána.

## Automatikus törlés: nincs

- A rendszerben **nincs törlő vagy anonimizáló futtatás**. Jóváhagyott szabály és lejárt adat mellett sem töröl
  semmit (teszt igazolja). A megőrzési függvények listáját is teszt rögzíti:
  - `app_retention_set`;
  - `app_retention_set_rule`;
  - `app_retention_approve`;
  - `app_retention_report`;
  - `app_retention_dry_run`.
- Törlő futtatás csak az alábbiak **után** vezethető be:
  - a jogi megőrzési idők meghatározása;
  - külön fejlesztés, amely csak `jovahagyva` szabályra és csak a jóváhagyott művelettel fut;
  - tesztelés másolat adatbázison;
  - külön jóváhagyás.

## Ki fér hozzá

- Csak az admin olvassa és rögzíti a szabályokat, és csak ő indíthat próbafuttatást.
- A vendég, az edző és a konyha egyiket sem teheti, közvetlen SQL-lel sem.
- A táblát közvetlenül senki nem írja (UPDATE, INSERT, DELETE), az admin sem. Írni csak a függvényeken át lehet.

## Tesztek

- `src/server/dal/__tests__/retention.test.ts`: 5 teszt, PGlite és PostgreSQL 16 is zöld.
- `open-tasks.test.ts` megőrzési része (0022): az elvárt adatkörlista a 0029-cel szándékosan bővült (+4 adatkör).
  A „nem létező adatkör” ellenőrzés `orders` helyett `nincs_ilyen` névvel fut, mert az `orders` most már valódi
  adatkör. A tesztben megjegyzés magyarázza.
- E2E (`e2e-retention`, 6 ellenőrzés), amely lefedi:
  - 10 adatkör;
  - tervezet, jóváhagyás megerősítéssel;
  - próbafuttatás, amely naplózva van és nem töröl;
  - módosítás után a jóváhagyás elvész;
  - a naplóbejegyzések;
  - mobilnézet.
- Meglévő adatbázison végzett migrációellenőrzés (0028 → 0029):
  - rendelések, összegek és kedvezmények változatlanok;
  - a régi 24 hónapos döntés `tervezet` lett;
  - a második migrálás nem változtat semmin.

## Döntést igényel (nem találtam ki)

- **Megőrzési idők** adatkörönként. Jogi döntés (adatkezelési tájékoztató, számviteli és adójogi szabályok).
- **Művelet** adatkörönként: törlés vagy anonimizálás. A rendeléseknél például a számviteli adat megmaradhat, a
  személyes adat anonimizálható. Ez jogi döntés.
- **Négy szem elve**: jóváhagyhatja-e ugyanaz az admin, aki rögzítette. Most bármelyik admin jóváhagyhatja; az oldal
  és a napló mutatja, ki rögzítette és ki hagyta jóvá. Kötelező négy szem elv egy sorral bevezethető, ha kérik.
- **Inaktív fiók** fogalma: elég-e az utolsó belépés, vagy a rendelés is számít.
- A törlő vagy anonimizáló futtatás **ütemezése** és értesítése, ha egyszer bevezetik.
