# Új vendég regisztrációja és a személyre szabott étrend indítása

Ág: `claude/loving-hamilton-16yzzq`. A main ág, a Production, a DNS és az AGORA weboldala nem változott.

A meglévő rendszerekre épül, párhuzamos rendszer nincs:
- MI-étrendtervező és kérdőív (`docs/ai-etrendtervezes.md`);
- vendégprofil;
- allergia-kezelés;
- edzői meghívó;
- adatbázis-jogosultságok.

## 1. Mi volt a hiba

A helyi, Preview-szerű adatbázison végigjártam a folyamatot (390 px széles mobilnézet). Ha a vendég a saját étrendet választotta, a regisztráció után megnyílt a kérdőív, de több hiba volt:

- **A kérdőív megkerülhető volt.**
  - Az alsó menüvel (Ma, Hét, Rendelés) azonnal el lehetett hagyni.
  - Utána a vendég nem került vissza a kérdőívre.
  - A Céljaim oldal csak egy „Kérdőív kitöltése” gombot mutatott, magát a kérdőívet nem.
  - Ugyanez történt, ha a vendég belépéskor vagy utólagos útválasztáskor választotta a saját étrendet.
- **A regisztráció nem kérte, amit a három út megkövetel.**
  - Saját étrendnél nem kérdezte a célt.
  - Edzős útnál nem kérte az edző nevét, viszont kötelezővé tette a kódot. Az edző meghívója kód nélkül nem kapcsolta össze a vendéget az edzővel.
- **A kérdőívből hiányoztak kért kérdések:**
  - álló munka;
  - milyen sportot végez;
  - milyen ételeket nem szeret;
  - allergiák, intoleranciák, kerülendő alapanyagok (eddig csak egy link vezetett egy másik oldalra).
- **Mellékhiba:** a „Csak rendelni szeretnék” út a kezdőoldalra vitt, nem a rendelésre.

## 2. A három regisztrációs út

**A) „Van személyi edzőm”** – az edzőtől kapott étrend alapján szeretne étkezni.
- **Kötelező mező:** a személyi edző neve.
- **Nem kötelező:** az ajánlói vagy meghívókód („ha kaptál”). A meghívó link kitölti, és előre kijelöli ezt az utat.
- **Összekapcsolás az edzővel:**
  - **Érvényes kód esetén:** a kód gazdájával, a korábbi módon (D6).
  - **Kód nélkül, ha az edző e-mailes meghívót küldött erre a címre:**
    - Egy aktív, érvényes kódú meghívó edző esetén vele.
    - Több meghívó edző esetén azzal, akinek a nevét a vendég megadta. A nevet kis- és nagybetűtől, ékezettől és szórendtől függetlenül vetjük össze.
    - Az előzményben ez áll: „Regisztráció edzői meghívó alapján”.
  - **Egyébként nincs automatikus összekapcsolás.**
    - Név alapján soha nem kapcsolunk össze, így senki sem fér hozzá más edző vendégeihez.
    - A megadott nevet feljegyezzük. Az admin a vendéglistában és az adatlapon látja („Megadott edző: …”), és a meglévő módon hozzárendeli az edzőt.
    - A vendég a Ma és a Hét oldalon tájékoztatást kap: „Még nem kapcsoltunk össze az edződdel…”.
- Az edző csak a hozzá kapcsolt vendéget látja; ezt az adatbázis sorszintű szabálya biztosítja, és a tesztek ellenőrzik.
- Összekapcsolás után a vendég az edző jóváhagyott étrendjét látja, a meglévő módon.

**B) „Nincs személyi edzőm, saját étrendet szeretnék”**
- **Regisztrációkor kötelező:**
  - a cél: Fogyás, Testsúly megtartása vagy Izomtömeg-növelés;
  - az automatikus tervezési hozzájárulás.
- **Utána egyenesen a kérdőívre visz.** A regisztrációkor választott cél ott már ki van jelölve.
- **A kérdőív kötelező: nem kerülhető meg.**
  - Amíg nincs kitöltve, ezek az oldalak a kérdőívre irányítanak:
    - Ma (`/vezerlopult`);
    - Hét (`/etrend`, `/etrend/[nap]`);
    - Rendelés;
    - Étrend és feltöltés;
    - Céljaim.
  - A rendelés leadását a szerver is elutasítja.
  - **Elérhető marad:**
    - a Fiók;
    - az Allergiák;
    - a Szállítás;
    - a Rendeléseim.
  - Ha a vendég meggondolja magát, a kérdőív alján a „Csak ételt szeretnék rendelni” gombbal átválthat. Ez valódi útváltás, utána az étlapról rendel.
- Ugyanez a kapu érvényes, ha egy meglévő vendég utólag választja a saját étrendet: a hozzájárulás után egyenesen a kérdőívre kerül.

**C) „Csak ételt szeretnék rendelni”**
- Nincs kérdőív és nincs MI-hozzájárulás.
- Regisztráció után egyenesen a rendelésre visz.

## 3. A kérdőív (hat lépés, mobilbarát)

1. **Alapadatok:** nem (a képlet használja), életkor, magasság (cm), jelenlegi testsúly (kg).
2. **Cél:**
   - fogyás, testsúly megtartása vagy izomtömeg-növelés;
   - fogyásnál a tempó;
   - célsúly (kg), ha releváns.
3. **Mozgás:**
   - **a munka jellege:** ülő, **álló (új)**, fizikai vagy vegyes;
   - heti edzésszám;
   - az edzés típusa;
   - **„Milyen sportot végzel?” (új, szabad szöveg)**;
   - napi aktivitás.
4. **Étkezés:**
   - napi étkezésszám;
   - étrendi irány;
   - milyen ételeket szeret;
   - **milyen ételeket nem szeret (új).** A jóváhagyott AGORA-ételek közül lehet választani; a tervező ezeket soha nem választja, és csereként sem kínálja.
5. **Allergiák (új lépés):**
   - a 14 allergén, mindegyiknél választható súlyosság: nincs, intolerancia, allergia vagy súlyos;
   - kerülendő alapanyagok.
   - Ugyanazok a vezérlők és ugyanazok a szabályok, mint az Allergiák oldalon. A mentés a leadott, jövőbeli rendeléseket is újraellenőrzi.
6. **Egészség:** hat igen/nem kérdés. A válaszokat továbbra sem tároljuk.

**Mentés:**
- A profil és az allergiák **egy tranzakcióban** mentődnek: ha bármi hibás (például anafilaxia után nincs súlyosként jelölt allergia), semmi sem mentődik.
- A kérdőív később a Céljaim → „Adataim módosítása” oldalon szerkeszthető; a mentett válaszok visszatöltődnek.

**Ami nem változott (jóváhagyott szabályok):**
- a képletek és tűréshatárok;
- a 2 napos határidő;
- a 2000 Ft-os minimum;
- az allergén- és biztonsági szabályok;
- az étrend mentése nem hoz létre rendelést;
- ha nem állítható össze megfelelő étrend, tájékoztatunk, és pontatlan étrendet nem adunk ki.

Az étrend a megadott adatokból készül. Ezt az E2E teszt ellenőrzi:
- az étrend célértékei megegyeznek a kérdőívből számolt értékekkel;
- a nem kedvelt étel nem kerül bele.

A kérdőív verziója `mi-kerdoiv-2026-12-v2` lett. A képlet verziója nem változott: az álló munka csak az aktivitási javaslatot érinti (ugyanúgy számít, mint a vegyes munka), az energiaszámítást nem.

## 4. Adatbázis: `drizzle/0012_regisztracio_kerdoiv.sql` (csak bővít)

**`customers` tábla – két új, üresen induló oszlop, ellenőrzéssel:**
- `requested_trainer_name`: a megadott edzőnév, csak feljegyzés;
- `ai_goal`: a regisztrációkor választott cél.

**`ai_profiles` tábla:**
- a munka jellegénél megengedett lett az `allo` érték;
- új oszlop: `sports` (legfeljebb 200 karakter);
- új oszlop: `disliked_recipes` (legfeljebb 50 elem).
- A vendég a saját sorában ezeket a mezőket is írhatja (oszlopszintű jog).

**Új függvény: `app_planner_dishes()`**
- Csak az MI-kínálat jóváhagyott ételeinek azonosítóját, nevét és étkezését adja vissza – receptet, mennyiséget és árat nem.
- Csak a saját étrendet választó, edző nélküli, hozzájárult vendégnek. Így a „nem szeretem” lista már az első kitöltéskor látható.
- Az MI-kínálat látási szabálya változatlan.

**Biztonság:**
- Meglévő adat nem módosul és nem törlődik.
- A régi vendégeknél az új oszlopok üresek.
- A Preview-adatbázis a buildkor (`scripts/preview-db.ts`) migrál.

## 5. Fő fájlok

**Új fájlok:**
- `src/server/dal/onboarding.ts`: a vendég útja, és hogy kell-e még kérdőív.
- `src/components/account/HealthFields.tsx`: az Allergiák oldal vezérlői, kiemelve, közösen használva.

**Módosított fájlok:**
- `src/server/auth/session.ts`: `liveGuest()`, a kérdőív-kapu.
- `src/server/auth/core.ts`: a regisztráció.
  - edzőnév;
  - cél;
  - meghívó alapú összekapcsolás.
- `src/app/actions/auth.ts`: továbbítás az utak szerint.
- `src/components/auth/RegisterForm.tsx`: az utak, az edzőmezők és a célválasztás.
- `src/components/ai/ProfileWizard.tsx`: hat lépés, új kérdések.
- `src/app/(fiok)/etrend-tervezo/kerdoiv/page.tsx`: a kérdőív oldal.
- `src/app/actions/ai.ts`: mentés az allergiákkal együtt; utak.
- `src/server/dal/ai-plan.ts`: profilmentés; a nem kedvelt ételek kizárása.
- `src/server/dal/allergies.ts`: `applyHealthInput`, közös a két felületnek.
- A Céljaim oldal, és `AiForms.tsx`: `OrderOnlyForm`.
- A Ma és a Hét oldal, illetve `NoDiet`: a függő edzői tájékoztatás.
- Az admin vendéglista és vendég-adatlap: a megadott edző.
- A rendelés leadása: a kérdőív-kapu a szerveren.

## 6. Tesztek

| Ellenőrzés | Eredmény |
| --- | --- |
| TypeScript (`tsc --noEmit`) | hibátlan |
| ESLint (teljes) | hibátlan |
| Vitest, PGlite (teljes csomag) | 279/279 (23 fájl) |
| Vitest, PostgreSQL 16, Neon-szerű jogosultságok (`pg-all.sh`) | mind a 16 DB-tesztfájl sikeres (201 teszt) |
| `next build` | sikeres |
| E2E `e2e-reg` (új; A1 név, A2 meghívó, A3 kód, B kapu és kilépés, C csak rendelés, D utólagos választás) | 6/6 |
| E2E `e2e-ai` (B út: regisztráció → kapu → 6 lépéses kérdőív → étrend → szerkesztés → rendelés → admin) | 16/16, konzolhiba nélkül |
| E2E regresszió (13 csomag, 207 ellenőrzés) | mind sikeres, részletek a 7. pontban |

**Új DB-tesztek** (`src/server/dal/__tests__/ai-plan.test.ts`):
- **A három út külön-külön:**
  - kötelező mezők;
  - a cél rögzül;
  - a kapu.
- **Edzői összekapcsolás:**
  - név alapján nincs;
  - kóddal van;
  - egy meghívó edzővel van;
  - két meghívó edző közül a megnevezettel;
  - más úton a meghívó nem kapcsol össze;
  - a másik edző nem látja a vendéget.
- **Az új kérdések mentése:**
  - álló munka, sport, nem kedvelt étel és allergiák, egy tranzakcióban;
  - hibánál teljes visszagörgetés;
  - az adatbázis elutasítja a hibás munkatípust.
- **A nem kedvelt étel** nem kerül a tervbe, és csereként sem jelenik meg.
- **Az ételnév-lista** csak a saját étrendes vendégnek érhető el.

## 7. Regresszió és Preview

Minden csomag a saját, frissen feltöltött helyi PostgreSQL-adatbázisán futott, nem Production-adatbázison.

| E2E-csomag | Mit fed le | Eredmény |
| --- | --- | --- |
| e2e-full-flow | Vendég teljes útja | 16/16 |
| e2e-order | Rendelés, 2000 Ft-os minimum, kétnapos határidő | 20/20 |
| e2e-allergy | Allergiák, intoleranciák, kerülendők | 7/7 |
| e2e-admin-orders | Admin rendeléskezelés | 14/14 |
| e2e-kitchen | Konyhai gyártás | 9/9 |
| e2e-trainer5 | Edzői funkciók, ismeretlen kód elutasítása | 5/5 |
| e2e-notify | Értesítések (Preview: semmi nem megy ki) | 10/10 (az e2e-order után, ugyanazon az adatbázison, ahogy eddig) |
| e2e-demo | Demóadatok, mindhárom szerepkör | 35/35 |
| e2e-ai | B út végig | 16/16 |
| e2e-reg | A, B, C és D út | 6/6 |
| e2e-admin (3301) | Alapanyag, recept, négy szem elv, kínálat, edző | 21/21 |
| e2e-edzo (3301) | Edzői felület, étrend-szerkesztő | 13/13 |
| e2e-guestfood (3301) | Edzői étrend a vendégnél, meghívó linkkel | 4/4 |

Megjegyzés: az e2e-guestfood egyik lépése 13:00 és 16:00 között a „Következő” kártya címére kattintott, ami nem gomb. A teszt most a napi lista elemére kattint. Az alkalmazás viselkedése nem változott.

**Vercel Preview:** a `d874113` commit buildje sikeres (Vercel: success). A Preview-build futtatja a 0012-es migrációt is.

## 8. Kipróbálás Preview-ban

**A) Edzői út**
1. A **Regisztráció** oldalon válaszd a **„Van személyi edzőm”** utat.
2. Add meg az edző nevét, kód nélkül.
3. A Ma oldalon megjelenik a „Még nem kapcsoltunk össze az edződdel” tájékoztatás.
4. Az admin (**Vendégek**) látja a megadott nevet, és hozzárendelheti az edzőt.

**A) Edzői út meghívóval**
1. Az edző (pl. `szabo.daniel@example.hu`) a **Vendégeim** oldalon meghívót küld egy új címre. Preview-ban valódi levél nem megy ki.
2. Ezzel a címmel regisztrálj az edzői úton, kód nélkül.
3. A vendég az edzőhöz kapcsolódik, és az edző Vendégeim listájában megjelenik.

**B) Saját étrend**
1. Válaszd a **„Nincs személyi edzőm, saját étrendet szeretnék”** utat, egy célt, és fogadd el a hozzájárulást.
2. A kérdőív megnyílik. Az alsó menü (Ma, Hét, Rendelés) is ide vezet vissza, amíg ki nem töltöd.
3. A hat lépés után következnek a célértékek, majd az étrend készítése.

**C) Csak rendelés**
1. Válaszd a **„Csak ételt szeretnék rendelni”** utat.
2. Regisztráció után egyenesen a Rendelés oldalra jutsz.
