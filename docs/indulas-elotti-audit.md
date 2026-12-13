# AGORA FIT – indulás előtti rendszerellenőrzés (audit)

Dátum: 2026-12-13. Kiinduló állapot: `claude/loving-hamilton-16yzzq`, `d9627fb`. Ebben a körben kódot nem módosítottam.

**Röviden:** a rendszer funkcionálisan sok mindent tud, és Preview-szerű környezetben tesztelve stabil:
- rendelés;
- edzői és önálló étrend;
- admin, konyha;
- allergénvédelem.

**Valódi éttermi indulásra viszont még nem kész.** Hiányzik:
- fizetés;
- számlázás és NAV-adatszolgáltatás;
- valódi e-mail-küldés;
- érvényes ÁFA, valós árak, valós étel- és receptadatok;
- jogi szövegek (ÁSZF, adatkezelés);
- éles adatbázis, mentés, hibafigyelés.

A rendszer szinte minden funkcióját csak demó- és tesztadatokkal ellenőriztem, valódi vendégekkel, valódi eszközökön és éles infrastruktúrán még nem.

## Mire épül ez a jelentés
- A kód és az adatbázisséma átnézése: 40 tábla, migrációk 0000–0013, jogosultsági (RLS) függvények.
- A korábbi záró jelentések: `zaro-jelentes-1-8-csomag.md`, `zaro-jelentes-teljesitmeny-es-funkcionalis.md`, `rendeles-arazas-kedvezmeny-terv.md`, `integracios-terv.md`.
- A legutóbbi teljes tesztkör, 2026-12-12, ugyanezen a kódon (`d9627fb`):

| Ellenőrzés | Eredmény |
| --- | --- |
| TypeScript, ESLint | hibátlan |
| Vitest (PGlite) | 283/283 |
| PostgreSQL 16 | 201/201 |
| E2E, 15 csomag | 190/190 |
| Build és Vercel Preview | sikeres |

**Fontos korlát:** minden teszt helyi, frissen feltöltött, demóadatos adatbázison fut. A Preview URL Vercel-belépés mögött van, böngészőből innen nem nyitható meg. Valódi telefonon (iPhone, Android) nem próbáltam. Productionben semmi nem fut.

Jelölések: **[kész]** működik és tesztelt (tesztadatokkal) · **[demó]** csak demóadattal működik · **[hiány]** nincs megvalósítva · **[élesben nem ellenőrzött]**.

---

## 1. Vendégregisztráció és belépés
- **Működik [kész]:**
  - regisztráció három úton (edzői, saját étrend, csak rendelés);
  - kötelező feltételek és hozzájárulások (ÁSZF, egészségügyi adat, MI-tervezés);
  - belépés, munkamenet;
  - elfelejtett jelszó, egyszer használható visszaállító linkkel;
  - kötelező jelszócsere ideiglenes jelszónál;
  - fiókzárolás 5 hibás próbálkozás után 15 percre;
  - jelszó-tárolás scrypttel.
- **Hiányzik:**
  - e-mail-cím megerősítése regisztrációkor;
  - e-mail-cím módosítása (szándékosan zárolt, megerősítő levél nélkül nem engedélyezett);
  - fióktörlés és adatkikérés a vendégnek (lásd 17.).
- **Élesben nem ellenőrzött:** a jelszó-visszaállító levél valódi kézbesítése. Szolgáltató nincs, Preview-ban a link az admin értesítésnaplójában jelenik meg.
- **Kockázat:** e-mail-megerősítés nélkül bárki regisztrálhat más címével. A meghívó alapú edzői összekapcsolás az e-mail-címre épül, így ez az összekapcsolás biztonságát is érinti.
- **Élesítéshez:** e-mail-szolgáltató, e-mail-megerősítés.

## 2. Személyi edzői rendszer és vendég-hozzárendelés
- **Működik [kész]:**
  - edzői kód;
  - e-mailes meghívó (naponta legfeljebb 20);
  - név alapján nincs automatikus összekapcsolás;
  - admin-hozzárendelés indokkal, előzménnyel;
  - az edző csak a saját vendégeit látja (RLS, külön tesztek);
  - étrend-szerkesztő élő tápértékkel, másolás;
  - edzői kupon (legfeljebb 25%).
- **Csak demóval:** két demó edző és demó vendégek. Valódi edzőfiók nincs.
- **Élesben nem ellenőrzött:** a meghívó levél kézbesítése, valódi edzői munkafolyamat.
- **Kockázat:** a meghívó e-mail-cím alapján kapcsol össze, e-mail-megerősítés nélkül (lásd 1.).
- **Élesítéshez:** valódi edzőfiókok, e-mail-szolgáltató, e-mail-megerősítés.

## 3. Önálló MI-étrendtervezés
- **Működik [kész]:**
  - szabályalapú, külső MI-szolgáltatás nélkül;
  - kötelező kérdőív;
  - egészségügyi szűrés, kockázat esetén nincs automatikus étrend;
  - Mifflin–St Jeor célértékek;
  - 1–4 hét, csak admin által jóváhagyott MI-ételekből;
  - csere, adagmódosítás, újragenerálás, mentés; a mentés nem hoz létre rendelést.
- **Csak demóval:**
  - **12 demó MI-étel** (reggeli 2, tízórai 2, ebéd 3, uzsonna 2, vacsora 3). Valódi, jóváhagyott étel egy sincs.
  - Kevés ételnél a tervező ismétel, vagy nem tud tervet készíteni, és ezt jelzi is.
- **Kockázat:**
  - **Az egészségügyi küszöbök és szövegek szakmai (dietetikusi) jóváhagyása nem történt meg.** A tervben rögzített értékeket használja.
  - Kevés étellel a vendég monoton étrendet kap.
- **Élesítéshez:**
  - legalább étkezésenként 6–10 valódi, tápértékkel és allergénadattal felvett, jóváhagyott étel;
  - dietetikusi átnézés.

## 4. Étrendek szerkesztése, mentése és aktiválása
- **Működik [kész]:**
  - edzői étrend: piszkozat → közzététel, átfedés tiltva;
  - MI-étrend: piszkozat → aktiválás;
  - admin-étrend;
  - feltöltött étrend: csak olvasható;
  - változásnapló (`diet_changes`);
  - lejárat.
- **Hiányzik:**
  - **a feltöltött étrendek tárolása:** a korábbi jelentés szerint ez az A/B/C döntésre vár;
  - több egyidejű étrend rendelése: üzleti döntést igényel.
- **Élesítéshez:** a feltöltési tárolás eldöntése.

## 5. Ételek, receptúrák és alapanyagok
- **Működik [kész]:**
  - alapanyagok tápértékkel, allergénekkel, beszerzési árral és árelőzménnyel;
  - receptek tételsorral, adagolási tartománnyal;
  - négy szem elv a súlyos allergiás értékelésnél;
  - kínálatok (általános, MI, étlap), edzőhöz rendelés;
  - keresztszennyeződés rögzítése.
- **Csak demóval:** **minden étel, recept és alapanyag demóadat.** A valódi AGORA-receptúrák nincsenek felvéve, a fotók helyett helyettesítő kép látszik.
- **Hiányzik:**
  - **receptúra-szintű kihozatal és főzési veszteség.** Csak alapanyagszintű `yield_factor` van, a „kész” vagy „nyers” mennyiségi alappal. Erről döntés kell (lásd „Nyitott kérdések”);
  - ételfotók feltöltése.
- **Élesítéshez:** a valódi receptúrák felvétele bevizsgált tápértékkel és allergénnel; a kihozatal szabályának eldöntése.

## 6. Kalória-, makró- és árkalkuláció
- **Működik [kész]:**
  - tápérték az alapanyagokból, adagszorzóval;
  - árazás két módban (`mintaar`: rögzített étkezésár; `alapanyag`: önköltség + munka + rezsi + árrés);
  - árpadló az anyagköltségnél;
  - árrögzítés rendeléskor: a korábbi rendelések ára nem változik.
- **Hiányzik vagy nincs beállítva:**
  - **ÁFA-kulcs: nincs megadva (`vat_rate` üres).** Az alapanyag-alapú árazás ezért szándékosan nem kapcsolható be.
  - Élesben jelenleg a `mintaar` mód futna, az 1. fázis rögzített étkezésáraival és a 990 Ft-os szállítási díjjal. **Azt nem tudom igazolni, hogy ezek az AGORA valós árai.**
- **Kockázat:** a tápérték annyira pontos, amennyire a felvett alapanyagadat; nincs mögötte laborvizsgálat, és jelenleg demó.
- **Élesítéshez:** az ÁFA (könyvelő), valós árak és díjak, valós beszerzési árak.

## 7. Allergének és élelmiszer-biztonság
- **Működik [kész]:**
  - mind a 14 EU-allergén, súlyossággal;
  - kizárás a tervből és a rendelésből;
  - keresztszennyeződés;
  - súlyos allergiánál csak négy szem elvével jóváhagyott recept;
  - kötelező kockázati tájékoztató elfogadása, naplózva;
  - utólagos allergiánál a jövőbeli tételek megjelölése;
  - a konyha látja a súlyos allergént.
- **Hiányzik:**
  - **a kockázati tájékoztató végleges szövege** (jogi és élelmiszer-biztonsági jóváhagyás);
  - HACCP-dokumentáció kapcsolata (a rendszeren kívül).
- **Élesben nem ellenőrzött:** valódi receptek allergénadatai.
- **Élesítéshez:** a tájékoztató végleges szövege; az allergénadatok felvétele és ellenőrzése a valódi receptekre.

## 8. Rendelésfelvétel és rendelésleadás
- **Működik [kész]:**
  - 4 héten belüli napok, napon belül tetszőleges étkezés (részleges nap);
  - kétnapos határidő;
  - 2000 Ft-os minimum;
  - étrendből vagy étlapról;
  - a végleges árat a szerver számolja; árváltozásnál újra jóvá kell hagyni;
  - visszaigazolás rendelésszámmal;
  - lemondás okkal;
  - a cím hibajelzése javítva (12-12).
- **Hiányzik:**
  - **a többhetes rendelés állapota csak rendelésszinten követhető,** napi vagy szállításonkénti bontásban nem (lásd „Nyitott kérdések”);
  - módosítás leadás után (csak lemondás van);
  - vendégértékelés („Értékelés – hamarosan” helyőrző).
- **Élesben nem ellenőrzött:** párhuzamos terhelés, valódi forgalom.
- **Élesítéshez:** a többhetes állapotkezelés eldöntése és megvalósítása; terheléses próba.

## 9. Szállítási és átvételi címek
- **Működik [kész]:**
  - profilcím és rendelési cím külön;
  - alapérték: Tatabánya, 2800, szerkeszthető;
  - idősávok, gyakoriság, csomagolás.
- **Hiba vagy hiány:**
  - **Az átvételi hely címe helyőrző: „1052 Budapest, Minta utca 1.” (`src/data/ordering.ts`).** Indulás előtt a valós címre kell cserélni.
  - Nincs szállítási zóna vagy körzet, címellenőrzés és távolság alapú díj: bármely 4 számjegyű irányítószám elfogadott.
  - Az idősávok kapacitása rögzített adat, nem admin-beállítás.
- **Élesítéshez:**
  - a valódi átvételi cím és nyitvatartás;
  - a kiszállítási terület eldöntése (pl. csak Tatabánya és környéke).

## 10. Adminisztráció és jogosultságok
- **Működik [kész]:**
  - négy szerepkör (admin, vendég, edző, konyha), adatbázis-szintű sorvédelemmel (FORCE RLS) és külön DB-szerepkörökkel;
  - hamisított szerverhívások elutasítva (tesztelve);
  - audit napló;
  - konyhai fiókok kezelése;
  - kötelező jelszócsere;
  - négy szem elv.
- **Hiányzik:**
  - **főadminisztrátor:** a 3 admin egyenrangú;
  - adminfiókot csak szerveren futtatott parancs hoz létre, a felületen nem kezelhető;
  - kétlépcsős azonosítás (2FA) az adminoknak.
- **Csak demóval:** admin@, admin2@, admin3@example.hu.
- **Élesítéshez:** a három valódi adminfiók létrehozása; a főadmin-kérdés eldöntése; 2FA (javasolt).

## 11. Konyhai felület és napi termelés
- **Működik [kész]:**
  - napi gyártási nézet ételenként;
  - csomagolási lista, címkék (cím és ár nélkül);
  - súlyos allergén jelölése;
  - a még vissza nem igazolt rendelés külön jelölve.
- **Élesben nem ellenőrzött:** címkenyomtató, valódi napi mennyiség, konyhai tablet.
- **Hiányzik:** nyomtató-integráció (most böngészős nyomtatás), alapanyag-szükséglet összesítő (lásd 12.).

## 12. Készletkezelés
- **[hiány] Nincs készletkezelés:** nincs raktárkészlet, bevételezés, fogyás vagy beszerzési lista. Az adatbázisban nincs hozzá tábla.
- Az alapanyagok beszerzési ára és előzménye megvan. Erre később építhető napi alapanyag-szükséglet a rendelésekből.
- **Élesítéshez:** nem feltétlenül kell, ha a konyha eddigi rendszerét használja. Döntés kérdése (B csoport).

## 13. Kedvezmények és kuponok
- **Működik [kész]:**
  - edzői ajánlás (csak a saját edző kódjával);
  - kupon;
  - az összevonás motorja kész (mátrix, felső határ 25%, árpadló), **induláskor kikapcsolva** (D8);
  - beváltási napló.
- **Kikapcsolva:** az **előre fizetett heti kedvezmény** online fizetés nélkül nem választható.
- **Hiányzik:** az általános kedvezményszabályok (előre fizetett %, ajánlás %, napi kedvezmény, összevonás) admin-felülete. Ezeket most csak a kezdő adatbetöltés állítja.

## 14. Értesítések és e-mailek
- **Működik [kész]:**
  - szolgáltatófüggetlen kimenő sor (outbox) 7 eseménnyel: regisztráció, rendelés, állapotváltás, lemondás, meghívó, étrend, jelszó;
  - Preview-ban semmi nem megy ki, minden „elfogva”;
  - admin értesítésnapló.
- **Hiányzik:**
  - **valódi e-mail-szolgáltató;**
  - feladó-domain hitelesítés (SPF, DKIM, DMARC; DNS-hez nem nyúltam);
  - push-értesítés (csak terv: `push-ertekeles-terv.md`);
  - leiratkozás.
- **Élesítéshez:** szolgáltató kiválasztása és bekötése, domain-hitelesítés, valódi kézbesítési próba.

## 15. Fizetési rendszer
- **[hiány] Nincs online fizetés.** Az admin kézzel állítja a fizetési állapotot: fizetésre vár, fizetve, visszatérítésre vár, visszatérítve.
- Nincs fizetési visszaigazolás, automatikus visszatérítés és pénzügyi egyeztetés.
- **Élesítéshez:** dönteni kell, hogy induláskor elég-e az átvételkori vagy átutalásos fizetés kézi rögzítéssel. Ha online fizetés kell, a szolgáltatót (pl. Barion, SimplePay, Stripe) külön jóváhagyással kell bekötni.

## 16. Mobilos és asztali használhatóság
- **Működik [kész]:**
  - PWA, telepíthető, offline oldal;
  - 390 px-es mobilnézet minden vendégoldalon;
  - nincs vízszintes görgetés (E2E-ellenőrzés);
  - érintési célok;
  - asztali admin, edzői és konyhai nézet.
- **Élesben nem ellenőrzött:** valódi iPhone (Safari) és Android (Chrome), lassú mobilnet, képernyőolvasó.
- **Élesítéshez:** eszközös próba valódi felhasználókkal.

## 17. Adatvédelem és adatbiztonság
- **Működik [kész]:**
  - adatbázis-szintű sorvédelem és szerepkörök;
  - jelszó-tárolás scrypttel; zárolás;
  - hozzájárulások naplózva;
  - az egészségügyi szűrés válaszait nem tároljuk, csak a kockázati jelzést;
  - nincs külső MI-szolgáltató, vendégadat nem megy ki;
  - biztonsági fejlécek (nosniff, referrer-policy);
  - audit napló.
- **Hiányzik:**
  - **ÁSZF és adatkezelési tájékoztató:** csak helyőrző oldal, témalistával;
  - **adatvédelmi hatásvizsgálat (DPIA):** az allergia és az egészségügyi adat különleges adat;
  - a hozzájárulás visszavonásának és a fiók törlésének folyamata a vendégnek;
  - adatkikérés (hordozhatóság);
  - megőrzési idők;
  - szigorú tartalombiztonsági szabályzat (CSP) az alkalmazásra (csak a service workerre van);
  - adminoknak 2FA.
- **Élesítéshez:** jogi szövegek (jogász), DPIA, törlés és adatkikérés, adatfeldolgozói szerződések (Vercel, Neon, e-mail-szolgáltató).

## 18. NTAK, számlázás és magyarországi integrációk
- **[hiány] Egyik sincs meg:**
  - számlázás (pl. Számlázz.hu vagy Billingo);
  - NAV Online Számla adatszolgáltatás;
  - NTAK-adatküldés;
  - online pénztárgép / nyugta.
- **Ellenőrizni kell (könyvelő, jogász):**
  - kell-e NTAK-adatszolgáltatás erre az értékesítésre (vendéglátó üzlet, kiszállítás);
  - hogyan kapcsolódik ez az étterem meglévő NTAK- és pénztárrendszeréhez;
  - kötelező-e a számla vagy nyugta, és milyen ÁFA-kulccsal.

  A szabályokat nem találom ki, ezért itt nem állítok semmit.
- **Élesítéshez:** könyvelői és jogi döntés; utána a számlázó-integráció (A csoport, ha a fizetés a rendszeren keresztül megy).

---

## Külön vizsgált nyitott kérdések

| Kérdés | Jelenlegi állapot | Mi kell |
| --- | --- | --- |
| Három adminfiók, főadmin | 3 egyenrangú admin (Preview-ban demó). Létrehozás csak szerverparanccsal; a felület csak megjeleníti őket. Főadmin-jogosultság nincs. | Döntés: kell-e főadmin, és mit kezel (adminfiókok létrehozása és letiltása, árak, kedvezmények?). Utána a 3 valódi fiók létrehozása. |
| Kedvezmények kombinálhatósága | A motor kész (mátrix, legfeljebb 25%, egymás utáni számítás, árpadló), induláskor kikapcsolva (D8). Admin-felület nincs. | Döntés a párokról, a számítás módjáról és a felső határról; admin-felület. |
| Online fizetés | Nincs. Kézi fizetési állapot. Az előre fizetett kedvezmény ki van kapcsolva. | Szolgáltató kiválasztása, szerződés, külön jóváhagyás; utána integráció és visszatérítés. |
| ÁFA | `vat_rate` üres, az alapanyag-alapú árazás ezért nem aktiválható. | A könyvelő adja meg a kulcsot vagy kulcsokat (étel, szállítás, csomagolás eltérhet). |
| E-mail-szolgáltató | Nincs. A kimenő sor kész, egy új küldő bekötése kis munka. | Szolgáltató (lehet fizetős), feladó-domain, SPF, DKIM, DMARC (DNS-módosítás az AGORA engedélyével). |
| Többhetes rendelések állapota | Egy rendelés legfeljebb 4 hétre szólhat, az állapota egy közös érték. Napi vagy szállításonkénti állapot nincs, a tételnek csak aktív, lemondott vagy allergiaütközés állapota van. | Döntés: kell-e napi vagy szállításonkénti állapot (elkészült, átadva). Ha igen, ez adatmodell-bővítés. |
| Receptúrák kihozatala, főzési veszteség | Csak alapanyagszintű `yield_factor` (beszerzett → felhasználható) és „kész” vagy „nyers” mennyiségi alap. Receptúraszintű főzési veszteség nincs. | Döntés: a tápértéket és az árat nyers vagy kész tömegre számoljuk; kell-e receptenkénti főzési veszteségi tényező. |
| Elegendő valódi jóváhagyott étel az MI-hez | 12 demó MI-étel, valódi egy sincs. | Étkezésenként legalább 6–10 valódi étel, tápérték- és allergénadattal, jóváhagyva. |

---

## Prioritási csoportok

### A. Kötelező az indulás előtt
1. **Jogi alapok:**
   - ÁSZF, adatkezelési tájékoztató, a kockázati tájékoztató végleges szövege (jogász);
   - DPIA az egészségügyi és allergiaadatokra;
   - adatfeldolgozói szerződések.
2. **Pénzügy és adó:**
   - ÁFA-kulcsok;
   - a számla és nyugta kérdése; NTAK-kötelezettség tisztázása (könyvelő);
   - a fizetési mód döntése. Induláshoz legalább kézi vagy átvételkori fizetés, egyértelmű folyamattal.
3. **Valós adatok:**
   - valódi receptúrák tápértékkel és allergénnel, jóváhagyva;
   - valós árak és díjak;
   - az átvételi cím (most „Minta utca 1.” helyőrző), a nyitvatartás és a kiszállítási terület.
4. **E-mail:** szolgáltató és domain-hitelesítés; e-mail-cím megerősítése regisztrációkor (a jelszó-visszaállítás és a meghívó is erre épül).
5. **Éles infrastruktúra:**
   - Production-adatbázis Frankfurtban, fizetős csomaggal;
   - mentés és visszaállítási próba;
   - Production környezeti változók;
   - hibafigyelés és naplózás.
6. **Valódi adminfiókok és migráció:**
   - a 3 admin létrehozása; a főadmin-döntés;
   - a demóadat Productionbe nem kerülhet: a build-szkript csak Preview-ban (`VERCEL_ENV=preview`) és csak `AGORA_DEMO_SEED=1` mellett tölti be;
   - **a build-szkript Productionben a migrációt sem futtatja.** Production-migrációhoz külön, ellenőrzött lépés kell, mentéssel előtte.
7. **Vendégjogok:** a fiók törlése és a hozzájárulás visszavonása a felületen (GDPR).
8. **Próba:**
   - valódi eszközökön (iPhone, Android) és valódi felhasználókkal, Preview-n;
   - terheléses próba;
   - a konyha egy teljes napot végigjátszik valódi receptekkel.

### B. Fontos, de az indulás után is fejleszthető
1. Online fizetés (Barion, SimplePay vagy Stripe) visszatérítéssel; utána az előre fizetett kedvezmény bekapcsolása.
2. Számlázó-integráció és NAV-adatszolgáltatás, ha a számlát a rendszer állítja ki.
3. Többhetes rendelés napi vagy szállításonkénti állapota.
4. A kedvezményszabályok és az összevonás admin-felülete.
5. Főadmin-szerep, admin-2FA, adminfiók-kezelés a felületen.
6. Receptúra-szintű kihozatal és főzési veszteség.
7. Szállítási zónák és címellenőrzés; idősáv-kapacitás az adminban.
8. Alapanyag-szükséglet összesítő a konyhának; rendelés módosítása leadás után.
9. Ételfotók feltöltése; a feltöltött étrendek tárolása (A/B/C döntés).
10. Szigorú CSP az egész alkalmazásra.

### C. Későbbi prémium funkciók
1. Készletkezelés (bevételezés, fogyás, beszerzési lista).
2. Push-értesítés kiszállításkor; vendégértékelés („Hogy ízlett?”).
3. Előfizetéses vagy ismétlődő heti rendelés.
4. Edzői statisztikák és vendéghaladás (súlykövetés).
5. Prémium interakciók és haptika (külön kérésre ebben a körben készül; lásd a következő commitot).
6. Hűségprogram, ajánlói program.

---

## Sorrendbe rendezett fejlesztési terv

| # | Lépés | Ki dönt vagy ad adatot | Fejlesztés |
| --- | --- | --- | --- |
| 1 | Döntések: ÁFA, számla/nyugta/NTAK, fizetési mód, e-mail-szolgáltató, főadmin, kiszállítási terület, többhetes állapot, kihozatal | tulajdonos, könyvelő, jogász | – |
| 2 | Jogi szövegek és kockázati tájékoztató beillesztése; fióktörlés és visszavonás a felületen | jogász (szöveg) | kicsi–közepes |
| 3 | E-mail-szolgáltató bekötése, regisztrációs e-mail-megerősítés, domain-hitelesítés (DNS az AGORA engedélyével) | tulajdonos (szolgáltató, DNS) | kicsi–közepes |
| 4 | Valós alapadatok: átvételi cím, nyitvatartás, árak, díjak, ÁFA; valódi receptúrák felvétele és jóváhagyása (étkezésenként 6–10 MI-étel) | AGORA konyha és admin | adatfelvitel |
| 5 | Production-infrastruktúra: adatbázis Frankfurtban, mentés, környezeti változók, hibafigyelés; a demóadat kizárása | tulajdonos (Neon, Vercel csomag) | kicsi |
| 6 | Főadmin és 2FA (ha döntés születik); a 3 valódi adminfiók | tulajdonos | közepes |
| 7 | Próbaüzem: valódi eszközök, néhány valódi vendég és edző, egy konyhai nap; terheléses próba | AGORA csapat | hibajavítás |
| 8 | Indulás (a main ágba olvasztás és a Production a te külön jóváhagyásoddal) | tulajdonos | – |
| 9 | Online fizetés és számlázó-integráció (ha az 1. pont így dönt) | tulajdonos, könyvelő | közepes–nagy |
| 10 | B csoport a fenti sorrendben, majd a C csoport | – | – |

**Őszintén:** a 2–7. pont nélkül nem javaslom a valódi indulást. Kódban a legnagyobb hiányok a fizetés, a számlázás és az e-mail. Ezekhez és a valós adatokhoz előbb döntések kellenek, nem fejlesztés.
