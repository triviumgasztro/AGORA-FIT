# Végleges technikai ellenőrzőlista (2026-12-25)

## Mire vonatkozik

- **Kód:** a `claude/loving-hamilton-16yzzq` ág, a `8ad97f2` utáni állapot.
- **Ellenőrzések:** az eredményeket a [regresszio-2026-12-25.md](regresszio-2026-12-25.md) írja le.
- **Adatok:** minden ellenőrzés helyi, demó- és tesztadatos adatbázison futott.
  - Valódi eszközön, nyomtatón és éles infrastruktúrán nem próbáltam.
  - A Preview Vercel-belépés mögött van, innen nem nyitható meg.

Jelölések:

- ✅ kész és teszttel ellenőrizve;
- 🟡 kész, de üzleti, jogi vagy adatdöntés kell hozzá;
- ⛔ hiányzik, ezért nem indulhat élesben.

## A. Elkülönített próbaüzemre alkalmas

A feltételek:

- külön Preview-adatbázis;
- belső próbafelhasználók;
- nincs valódi fizetés és valódi e-mail.

| Terület | Állapot | Megjegyzés |
| --- | --- | --- |
| Regisztráció, belépés, kötelező jelszócsere, munkamenetek | ✅ | |
| Vendég: allergia, intolerancia, kerülendő alapanyag | ✅ | Az allergén-adatút adatbázis-szinten végig ellenőrizve: rendelés, konyha, címke. |
| Vendég: rendelés | ✅ | Az elfogadott szabályok változatlanok és tesztelve vannak: 2 naptári nap határidő, 2000 Ft minimum, 4 hét, részleges napok, több egymást követő étrend, egyetlen kedvezmény (D8). |
| Leadott rendelés ára rögzítve | ✅ | 0023: utólag nem módosítható, a kedvezménysorok sem. Kedvezményszabály módosítása sem hat rá (teszt). |
| Edző: vendégeim, étrend-szerkesztő, rendelések | ✅ | A fizetési állapotot, a címet és a vendég MI-kérdőívét **adatbázis-szinten** sem látja (0024, közvetlen SQL-teszt). |
| MI-étrendtervező | 🟡 | Csak jóváhagyott ételekből tervez, és a tápérték az adatbázisból jön. A napi kalóriacél **soha nem automatikusan elfogadott**, amíg nincs szakmailag rögzített tartomány: admin-ellenőrzésre vár (0025). Lásd: C. 1. |
| Admin: alapanyag, recept, kínálat, árazás, rendelések, csere, visszatartás, részleges visszatérítés (kézi), napló | ✅ | Pénz nem mozog: a visszatérítés csak nyilvántartás. |
| Admin: kedvezményszabályok | ✅ | Felület, kombinálhatósági mátrix, napló. A halmozást (D8) a felületről nem lehet bekapcsolni (adatbázis-trigger). |
| Vendég saját lemondása | 🟡 | Kész, **alapból kikapcsolva**. A határidőt az admin állítja be; értéket nem adtam meg. Lásd: C. 2. |
| Étrendfájl feltöltése | 🟡 | Feltöltés, típusellenőrzés a tartalom alapján, admin-ellenőrzési sor. **Soha nem automatikus jóváhagyás**, és MI-kinyerés nincs. Lásd: C. 5. |
| Adatmegőrzés | 🟡 | Szabályok, tervezet → jóváhagyás, próbafuttatás. **Automatikus törlés nincs.** Lásd: C. 4. |
| Konyha: gyártási lista, címke, csomagolás | ✅ | Cím, telefon és fizetési adat nélkül. Valódi nyomtatón próbálni kell (próbaüzem). |
| Értesítések (fiókon belül) | ✅ | E-mail csak az értesítési naplóba kerül (Preview mód). Valódi e-mail nem megy ki. |
| Jogosultságok (4 szerepkör + rendszer) | ✅ | Kettős zár: alkalmazásszintű szerepkör-ellenőrzés (szerkezeti őrteszt) és sorszintű biztonság (FORCE RLS) minden táblán. |
| Content Security Policy | ✅ | Nonce-alapú script-CSP minden oldalon. A feltöltött fájlok letöltésénél `default-src 'none'; sandbox`. Az `unsafe-inline` a stílusnál tudatos kivétel (`docs/csp.md`). |
| Akadálymentesség | ✅ | axe WCAG 2.2 AA: 0 hiba a bejárt oldalakon. Csökkentett mozgás és haptikus visszajelzés megmaradt. Képernyőolvasóval valódi eszközön próbálni kell. |
| Migrációk | ✅ | 31 migráció. Üres és meglévő adatbázison ellenőrizve, a második futtatás nem változtat semmin, adatot nem törölnek. |

**Próbaüzem feltételei** (lépések: [probauzem-forgatokonyv.md](probauzem-forgatokonyv.md)):

1. Külön Preview-adatbázis, a demóadatok helyett vagy mellett a próbához szánt adatokkal. Éles adat nem kell.
2. A „Fejlesztői változat” sáv látható marad. Fizetés nincs bekötve, e-mail nem megy ki.
3. A próbához használt beállításokat (lemondási próbaszabály, megőrzési tesztszabály, MI-tartomány) a próba után
   vissza kell állítani, vagy dokumentálni kell őket.

## B. Az éles indulást akadályozza (⛔)

| # | Akadály | Kié a döntés vagy a munka | Mi van előkészítve |
| --- | --- | --- | --- |
| 1 | **Fizetés:** szolgáltató vagy kizárólag átvételkori fizetés | AGORA (üzleti) | A fizetési állapot kézzel rögzíthető. Szolgáltatót nem integráltam (`docs/integracios-terv.md`). |
| 2 | **Számlázás, NAV online számla, ÁFA-kulcs** | AGORA, könyvelő | Az ÁFA-kulcs mező üres; nem töltöttem ki. |
| 3 | **E-mail-szolgáltató**, vagy írásos döntés, hogy nincs e-mail | AGORA | `Transport` csatlakozási pont, Preview mód (`docs/ertesitesek.md`). |
| 4 | **Éles adatbázis** EU-régióban, mentéssel és visszaállítási próbával | AGORA, üzemeltetés | `docs/telepites-es-migracio.md`, `docs/uzemeltetes.md`. |
| 5 | **Valós adatok:** árak, receptek, tápértékek, allergének, beszállítói „nyomokban” adatok, MI-kínálat | AGORA | Admin-felületek. A demóadat nem valós adat. |
| 6 | **Jogi szövegek:** ÁSZF, adatkezelési tájékoztató, egészségügyi adat hozzájárulási szövegei (a feltöltött étrendfájlé is) | AGORA, jogász | A mostani oldalak helyőrzők. |
| 7 | **Megőrzési idők** adatkörönként, a művelettel (törlés vagy anonimizálás) együtt | AGORA, jogász, könyvelő | `/admin/megorzes`, tervezet → jóváhagyás, próbafuttatás. Törlő futtatás **nincs**. Csak a döntés után, külön fejlesztéssel és jóváhagyással vezethető be. |
| 8 | **Adatfeldolgozói szerződések:** hosting, adatbázis, majd e-mail és fizetés | AGORA, jogász | – |
| 9 | **Próbaüzem valódi eszközökön** (iPhone, Android, nyomtató, képernyőolvasó) | AGORA + fejlesztés | Forgatókönyv kész. |
| 10 | **Hibafigyelés** élesben | AGORA, üzemeltetés | – |
| 11 | **Az érintettek kérései** (adatkikérés, törlés kérésre) | AGORA, jogász | Felület nincs. Most kézzel kell intézni. |

## C. Döntést igényel (nem találtam ki szabályt)

1. **MI-kalóriacél:** ki és milyen szakmai alapon rögzíti az automatikusan elfogadható napi energiatartományt?
   - Javasolt, hogy dietetikus.
   - Amíg nincs ilyen döntés, minden MI-cél admin-jóváhagyásra vár.
   - A képleteket és a szorzókat nem módosítottam (`docs/ai-etrendtervezes.md`, a 6880 kcal-os eset levezetése).
2. **Vendég saját lemondása:** határidő, mely rendelési állapotokban lehet, és mi lesz a fizetett rendeléssel
   (`docs/vendeg-lemondas.md`).
3. **Kedvezmények:**
   - legyenek-e induláskor általános kuponok vagy napi kedvezmények;
   - mikor engedélyezhető a halmozás (D8);
   - az ételcsere árkülönbözetének elszámolása.
4. **Megőrzés:**
   - a négy szem elve a jóváhagyásnál;
   - az „inaktív fiók” fogalma (`docs/adatmegorzes.md`).
5. **Étrendfájl:**
   - lássa-e a vendég AGORA-edzője;
   - ki rögzíti a külső étrendet;
   - kell-e víruskeresés (fizetős vagy külső szolgáltatás);
   - adatbázis vagy objektumtároló nagyobb forgalomnál;
   - a 4 MB-os korlát: a jóváhagyott felületen korábban 15 MB volt, ezt a Vercel 4,5 MB-os kéréskorlátja miatt
     csökkentettem (`docs/etrend-feltoltes.md`).
6. **Automatikus (MI-alapú) kinyerés** a feltöltött étrendből: külső LLM-szolgáltatás lenne, ezért csak külön
   jóváhagyással.

## D. Ismert korlátok (nem hibák)

- **Valódi eszközök és terhelés:**
  - valódi eszközön, nyomtatón és éles hálózaton nem próbáltam;
  - terhelési teszt nincs (a párhuzamos beküldést teszt ellenőrzi).
- **Preview:** Vercel-belépés mögött van.
  - Az új commitok mind sikeresen települtek (Vercel-állapot: success).
  - Az oldalakat és a fejléceket innen nem tudtam megnyitni; a kérés a Vercel belépőoldalára irányít.
  - A CSP-t és a többi fejlécet helyben, production builddel (`next build` + `next start`) ellenőriztem.
- **Demóadat:**
  - A Preview-adatbázisban Kovács Eszter régi, rögzített dátumú étrendje maradt. Nem töröltem, mert adatot nem
    törlök. A próbaüzem előtt új Preview-adatbázist érdemes használni.
  - A demó MI-kínálatban nincs vegetáriánus ebéd, és a szinten tartási célhoz túl sok a fehérje. Valós kínálattal
    újra kell ellenőrizni.
- **GDPR:** a technikai tesztek alapján **nem állítom**, hogy a rendszer jogilag GDPR-kompatibilis. Ehhez jogi
  átvilágítás kell.
