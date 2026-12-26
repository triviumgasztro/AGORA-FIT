# Végleges technikai ellenőrzőlista (frissítve 2026-12-26)

## Mire vonatkozik

- **Kód:** a `claude/loving-hamilton-16yzzq` ág, a `3250bec` utáni állapot (35 migráció, 0000–0034).
- **Ellenőrzések:** a friss eredményeket a [regresszio-2026-12-26.md](regresszio-2026-12-26.md) írja le. A korábbi
  ([regresszio-2026-12-25.md](regresszio-2026-12-25.md)) eredményei ebbe nem számítanak bele.
- **A friss regresszió röviden:**
  - TypeScript és ESLint hibátlan;
  - Vitest 56 fájl, 562/562;
  - PostgreSQL 16: 39 fájl, 424/424;
  - build sikeres;
  - migráció meglévő adatbázisra: az adatok változatlanok;
  - E2E: 23 csomag, 251 OK, 0 FAIL;
  - bejárás: 2 × 218 oldal (normál és csökkentett mozgás), 0 hiba;
  - dátumrögzített Vitest-futások: egy, csak a tesztben lévő kerekítési elvárás bukott, javítva (lásd a regressziós
    dokumentumot).
- **Végső lezárás (2026-12-26 este):** [agora-fit-vegso-lezaras.md](agora-fit-vegso-lezaras.md).
  - Tartalma: a 10 vendéges teljes folyamat (39/39) és a lezáró regresszió eredménye.
  - Döntés: GO a belső Preview-próbaüzemre, NO-GO az élesítésre.
  - A külső blokkolók és azok pontos teendői is ott vannak.
- **Próbaüzem:** terv [agora-fit-probauzem-terv.md](agora-fit-probauzem-terv.md), jogi teendők
  [jogi-dokumentumlista.md](jogi-dokumentumlista.md), eszközök [eszkozteszt-lista.md](eszkozteszt-lista.md).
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
| Lemondás | ✅ | A jóváhagyott szabály (2026-12-26): a vendég a rendelési napot megelőző nap 12:00-ig mondhat le; utána csak admin (napokra is, indoklással); minden lemondás naplózva (`order_cancellations`); a visszatérítés kézi. A vendég **napi** lemondása előkészítve, alapból kikapcsolva (C. 2). |
| Étrendfájl feltöltése | 🟡 | Feltöltés, típusellenőrzés a tartalom alapján, admin-ellenőrzési sor. **Soha nem automatikus jóváhagyás**, és MI-kinyerés nincs. Lásd: C. 5. |
| Adatmegőrzés | 🟡 | Szabályok, tervezet → jóváhagyás, próbafuttatás. **Automatikus törlés nincs.** Lásd: C. 4. |
| Konyha: gyártási lista, címke, csomagolás | ✅ | Cím, telefon és fizetési adat nélkül. Visszatartott vagy lemondott tétel nem kerül gyártásba, címkére, csomagba (`kitchen-workday`, 7 eset). Címkenyomtató-mód (egy címke oldalanként) előkészítve; valódi nyomtatón próbálni kell. |
| Receptek és árazás | ✅ | Receptverziók (0032), kalkuláció az adminban; az ÁFA hiányát a rendszer jelzi, nem pótolja. |
| Értesítések (fiókon belül) | ✅ | E-mail csak az értesítési naplóba kerül (Preview mód). Valódi e-mail nem megy ki. 18 esemény × 4 szerepkör mátrixa tesztelve (`notification-matrix`). |
| Online fizetés és számlázás | 🟡 | Integrációs pontok szolgáltató nélkül (0033): webhook (ma 503), egyszer ható, ellenőrzött fizetési esemény, számlavázlat ÁFA nélkül nem készül. Sikeres fizetést nem szimulál. Lásd B. 1–2. |
| Jogosultságok (4 szerepkör + rendszer) | ✅ | Kettős zár: alkalmazásszintű szerepkör-ellenőrzés (szerkezeti őrteszt) és sorszintű biztonság (FORCE RLS). Az adatbázis jogleltára egészében tesztelve (`db-security-structure`); a PUBLIC végrehajtási jogok elvéve (0034). |
| Böngésző-gyorsítótár | ✅ | Javítva 2026-12-26: a service worker nem tárol személyes oldalt; kapcsolat nélkül az offline oldal jelenik meg; a régi gyorsítótár frissítéskor törlődik (`e2e-sw`). |
| Üzemeltetés | 🟡 | `/api/health`, `npm run ops:check`, maszkolt szerverhiba-napló, mentés és visszaállítás (helyben kipróbálva). Külső figyelő és riasztás döntésre vár (B. 10). |
| Content Security Policy | ✅ | Nonce-alapú script-CSP minden oldalon. A feltöltött fájlok letöltésénél `default-src 'none'; sandbox`. Az `unsafe-inline` a stílusnál tudatos kivétel (`docs/csp.md`). |
| Akadálymentesség | ✅ | axe WCAG 2.2 AA: 0 hiba a bejárt oldalakon. Csökkentett mozgás és haptikus visszajelzés megmaradt. Képernyőolvasóval valódi eszközön próbálni kell. |
| Migrációk | ✅ | 35 migráció. Üres és meglévő adatbázison ellenőrizve, a második futtatás nem változtat semmin, adatot nem törölnek. |

**Próbaüzem feltételei** (lépések: [probauzem-forgatokonyv.md](probauzem-forgatokonyv.md)):

1. Külön Preview-adatbázis, a demóadatok helyett vagy mellett a próbához szánt adatokkal. Éles adat nem kell.
2. A „Fejlesztői változat” sáv látható marad. Fizetés nincs bekötve, e-mail nem megy ki.
3. A próbához használt beállításokat (lemondási próbaszabály, megőrzési tesztszabály, MI-tartomány) a próba után
   vissza kell állítani, vagy dokumentálni kell őket.

## B. Az éles indulást akadályozza (⛔)

| # | Akadály | Kié a döntés vagy a munka | Mi van előkészítve |
| --- | --- | --- | --- |
| 1 | **Fizetés:** szolgáltató vagy kizárólag átvételkori fizetés | AGORA (üzleti) | A fizetési állapot kézzel rögzíthető. Szolgáltató-felület, webhook és eseménynapló kész, szolgáltató nélkül (`docs/fizetes-szamlazas-elokeszites.md`). |
| 2 | **Számlázás, NAV online számla, ÁFA-kulcs** | AGORA, könyvelő | Az ÁFA-kulcs mező üres; nem töltöttem ki. Számlavázlat és számlázó-felület kész; ÁFA, eladói és vevői adat nélkül nem készül számla. |
| 3 | **E-mail-szolgáltató**, vagy írásos döntés, hogy nincs e-mail | AGORA | `Transport` csatlakozási pont, Preview mód (`docs/ertesitesek.md`). |
| 4 | **Éles adatbázis** EU-régióban, mentéssel és visszaállítási próbával | AGORA, üzemeltetés | `scripts/backup.sh`, `scripts/restore.sh` (csak üres célba), helyben ugyanabba és új fürtbe is kipróbálva; `docs/uzemeltetes-elokeszites.md`. A mentési rend döntésre vár. |
| 5 | **Valós adatok:** árak, receptek, tápértékek, allergének, beszállítói „nyomokban” adatok, MI-kínálat | AGORA | Admin-felületek. A demóadat nem valós adat. |
| 6 | **Jogi szövegek:** ÁSZF, adatkezelési tájékoztató, egészségügyi adat hozzájárulási szövegei (a feltöltött étrendfájlé is), kockázati tájékoztató, címke | AGORA, jogász, élelmiszer-biztonsági felelős | A mostani oldalak helyőrzők; a kockázati tájékoztató demószöveg. Teljes lista: `docs/jogi-dokumentumlista.md`. |
| 7 | **Megőrzési idők** adatkörönként, a művelettel (törlés vagy anonimizálás) együtt | AGORA, jogász, könyvelő | `/admin/megorzes`, tervezet → jóváhagyás, próbafuttatás. Törlő futtatás **nincs**. Csak a döntés után, külön fejlesztéssel és jóváhagyással vezethető be. |
| 8 | **Adatfeldolgozói szerződések:** hosting, adatbázis, majd e-mail és fizetés | AGORA, jogász | – |
| 9 | **Próbaüzem valódi eszközökön** (iPhone, Android, nyomtató, képernyőolvasó) | AGORA + fejlesztés | Terv, sikerkritériumok és élesítési feltételek: `docs/agora-fit-probauzem-terv.md`; eszközlista: `docs/eszkozteszt-lista.md`. |
| 10 | **Hibafigyelés** élesben | AGORA, üzemeltetés | `/api/health` és maszkolt hibanapló kész; a külső figyelő- és hibafigyelő szolgáltatás kiválasztása döntés. |
| 11 | **Az érintettek kérései** (adatkikérés, törlés kérésre) | AGORA, jogász | Felület nincs. Most kézzel kell intézni. |

## C. Döntést igényel (nem találtam ki szabályt)

1. **MI-kalóriacél:** ki és milyen szakmai alapon rögzíti az automatikusan elfogadható napi energiatartományt?
   - Javasolt, hogy dietetikus.
   - Amíg nincs ilyen döntés, minden MI-cél admin-jóváhagyásra vár.
   - A képleteket és a szorzókat nem módosítottam (`docs/ai-etrendtervezes.md`, a 6880 kcal-os eset levezetése).
2. **Vendég napi lemondása:** a határidő eldőlt (előző nap 12:00), de hogy a vendég egy-egy napot maga lemondhat-e,
   az nyitott: a 2000 Ft-os minimum, a kiszállítási díj és a százalékos kedvezmények miatt üzleti döntés
   (`docs/vendeg-lemondas.md`). Addig az admin mondja le napokra.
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
7. **Fizetés és számlázás részletei** (`docs/fizetes-szamlazas-elokeszites.md`): mikor fizet a vendég, mely rendelést
   kell előre fizetni, az előrefizetéses kedvezmény bekapcsolása, automatikus vagy kézi visszatérítés, a számla
   időpontja, a kedvezmény megjelenése, vevői számlázási adatok, sztornó.
8. **Címkenyomtató és címkeméret:** 62×100 mm-re a mostani címke nem fér rá; 62 mm-es tekercs vagy legalább
   100×150 mm (`docs/eszkozteszt-lista.md`).
9. **Konyhai tablet tájolása:** a telepített alkalmazás álló tájolású (jóváhagyott beállítás); böngészőből fekvő is
   működik.
10. **Mentési rend:** gyakoriság, tárolási hely, megőrzés, visszaállítási próba rendje.
11. **Süti-tájékoztatás:** csak működéshez szükséges tárolás van; kell-e külön hozzájárulás (jogász).
12. **Fióktörlés és adatkikérés:** kézi ügyintézés a próbaüzemben, vagy felületi funkció az élesítésig.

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
