# Vezetői jelentés – próbaüzem és éles indulás előkészítése (2026-12-26)

## Röviden
- **Próbaüzemre:** a rendszer technikailag alkalmas elkülönített próbaüzemre (Preview-környezet, külön adatbázis,
  belső próbavendégek). Előtte valós törzsadatot kell felvinni, és ideiglenes jogi és tájékoztató szövegek kellenek.
- **Élesítésre még nem:** a fizetés, a számlázás és az ÁFA, a jogi szövegek, a valós adatok, az e-mail-szolgáltató és
  a hibafigyelés döntésre vagy munkára vár. Ezeket nem találtam ki.
- **Ebben a körben:**
  - a lemondás a jóváhagyott szabály szerint működik;
  - a konyha nem kap gyártásra visszatartott tételt;
  - előkészítettük a fizetési, számlázási és üzemeltetési csatlakozási pontokat;
  - két biztonsági hiányosságot javítottunk.
- **A javított biztonsági hiányosságok:**
  - **A telefon és a böngésző elmentette a személyes oldalakat** (vendégadatok, allergiák, rendelések, admin- és
    konyhai oldalak), és kapcsolat nélkül, kilépés után is megmutatta őket. Javítva: a már telepített eszközökről is
    törlődnek.
  - **Néhány adatbázis-függvényt bárki meghívhatott.** A kockázat alacsony volt; a jogot elvettük.
- **A teljes, friss regresszió** a javítások után: lásd az „Ellenőrzés” részt.

## Mi készült el (a 13 pont szerint)

| # | Feladat | Eredmény |
| --- | --- | --- |
| 1 | Lemondás | Vendég: a rendelési napot megelőző nap 12:00-ig. Utána csak admin, napokra is, indoklással. Minden lemondás naplózva; a visszatérítés kézi. A vendég napi lemondása előkészítve, alapból kikapcsolva (üzleti döntés). |
| 2 | Valós működés szimulációja | 10 kitalált vendég a regisztrációtól a csomagolásig, automatizálva (30 ellenőrzés). Négy megállapítás döntést igényel (`probauzem-szimulacio.md`). |
| 3 | Recept és alapanyag | Receptverziók (minden változás visszakereshető), receptkalkuláció és adagsúly az adminban, alapanyagonként a tényleges egységár és a veszteség. |
| 4 | Árazás | Az árképzés lépései átnézve és tesztelve. Az ÁFA hiányát a rendszer jelzi, nem pótolja. A leadott rendelés ára nem változik. |
| 5 | Konyhai munkafolyamat | Egy teljes munkanap tesztje: visszatartott vagy lemondott tétel nem kerül gyártásba, címkére vagy csomagba; a konyha nem tud adatot módosítani. |
| 6 | Értesítések | 18 esemény × 4 szerepkör teljes mátrixa tesztelve. Az edző és a konyha nem kap pénzügyi vagy elérhetőségi adatot. Valódi e-mail nem megy ki. |
| 7 | Fizetés és számlázás | Csatlakozási pontok szolgáltató nélkül. A webhook ma elutasít. Egy fizetés csak pontos összegnél, HUF-ban, egyszer hat. Számlavázlat ÁFA, eladói és vevői adat nélkül nem készül. Sikeres fizetést sehol nem szimulál. A szükséges döntések listája: `fizetes-szamlazas-elokeszites.md`. |
| 8 | Biztonság és adatvédelem | Az adatbázis jogleltára egészében tesztelve. A PUBLIC jogok elvéve (0034). A böngésző-gyorsítótár hibája javítva. A szerepkörök elválasztása ellenőrizve: vendég–vendég, edző–saját vendég, konyha–admin, fizetési adat. |
| 9 | Eszközök | Eszköz- és megjelenítési lista valódi eszközös próbához. Címkenyomtató-mód: egy címke oldalanként, az A4-es nyomtatás változatlan. |
| 10 | Üzemeltetés | Állapotjelző végpont, beállítás-ellenőrző parancs, maszkolt hibanapló, mentés és visszaállítás (csak üres adatbázisba). A visszaállítást helyben kipróbáltuk, új szerveren is, azonos eredménnyel. |
| 11 | Jogi dokumentumlista | 18 tétel; mindegyiknél jelölve, hogy jogász, könyvelő vagy élelmiszer-biztonsági szakember dönt-e. Megfelelőséget nem állítunk. |
| 12 | Teljes regresszió | Lásd „Ellenőrzés”. |
| 13 | Próbaüzemi terv | Fázisok, 10 próbaszerep, konyhai napi ellenőrzés, címkenyomtatási próba, hibabejelentés, 10 sikerkritérium, élesítési feltételek (`agora-fit-probauzem-terv.md`). |

## Döntések, amelyekre szükség van

### A próbaüzem előtt
1. Új Preview-adatbázis, és a valós törzsadatok felvitele kettős ellenőrzéssel (AGORA): alapanyagok, allergének,
   receptek, kockázatértékelések.
2. Ideiglenes adatkezelési tájékoztató és próbaüzemi feltételek (jogász). A kockázati tájékoztató végleges szövege
   (élelmiszer-biztonsági felelős, jogász).
3. Címkenyomtató és címkeméret: 62 mm-es tekercs vagy legalább 100×150 mm. A 62×100 mm-es címkére nem fér rá a
   tartalom.
4. Az MI-kalóriatartomány: szakmai döntés, vagy minden cél kézi jóváhagyása.
5. Valódi gyártás és pénz a próbában: könyvelő és élelmiszer-biztonsági felelős.

### Az élesítés előtt
1. Fizetés: szolgáltató vagy csak átvételkori fizetés; mikor fizet a vendég; előrefizetés és az előrefizetéses kedvezmény.
2. ÁFA-kulcsok tételtípusonként, számla vagy nyugta, számlázó program, NAV-adatszolgáltatás (könyvelő).
3. E-mail-szolgáltató, vagy döntés, hogy nincs e-mail.
4. Jogi dokumentumok és adatfeldolgozói szerződések.
5. Hibafigyelés és riasztás; mentési rend; megőrzési idők.
6. Fióktörlés és adatkikérés: kézzel vagy a felületen.
7. A vendég napi lemondása; a konyhai tablet tájolása.

## Kockázatok és korlátok
- **Csak tesztadatokkal ellenőrizve:**
  - minden ellenőrzés demó- vagy tesztadaton, helyi adatbázison és böngésző-emulációban futott;
  - valódi eszközön, nyomtatón, valódi e-mail- vagy fizetési szolgáltatóval nem próbáltam;
  - ezért egyiket sem állítom „késznek” éles használatra.
- **Jogi megfelelés:** a jogszabályi megfelelést (GDPR, fogyasztóvédelem, élelmiszerjog, számvitel) a technikai
  tesztek nem igazolják. Ehhez szakemberi jóváhagyás kell.
- **Valós adatok:** a demóadat nem valós. A súlyos allergiás vendégnek ma egyetlen étel rendelhető, mert csak egy
  kockázatértékelés van rögzítve. A szabály helyes, nem lazítottuk; a valós értékeléseket az étteremnek kell rögzítenie.
- **Production:** változatlan. A main ág, az étterem weboldala és a DNS sem változott. Éles adatbázison nem dolgoztunk.

## Ellenőrzés
Friss futás, a régi eredmények nélkül. Részletek: [regresszio-2026-12-26.md](regresszio-2026-12-26.md).

| Ellenőrzés | Eredmény |
| --- | --- |
| TypeScript, ESLint | hibátlan |
| Egység- és adatbázistesztek (PGlite) | 56 fájl, 562/562 |
| Ugyanez 20 rögzített dátummal (hétvége, évforduló, óraátállítás, két teljes hét) | egy tesztelvárás bukott, javítva; utána mind 562/562 |
| PostgreSQL 16 (az élessel egyező adatbázismotor) | 39 fájl, 424/424 |
| Production build | sikeres |
| Migráció meglévő adatbázisra | rendelések, árak, napló változatlan; a második futtatás nem csinál semmit |
| Böngészős végigjátszás (E2E) | 23 csomag, 251 ellenőrzés, 0 hiba |
| Teljes bejárás: 7 fiók, mobil és asztali nézet, akadálymentességi vizsgálattal | 218 oldal kétszer (normál és csökkentett mozgás), 0 hiba |
| Mentés és visszaállítás | a visszaállított adatbázis azonos; az alkalmazás hibátlanul fut rajta |

**Ebben a körben javított hibák:**

1. **Személyes oldalak a böngésző gyorsítótárában** (régi hiba). Javítva, tesztelve.
2. **PUBLIC jog néhány adatbázis-függvényen.** Javítva (0034), a szerkezeti teszt őrzi.
3. **A mentőszkript hamis hibát jelzett.** Javítva.
4. **A tesztóra megállította az időt** (csak a tesztkörnyezetben). Javítva.
5. **Egy új teszt ,5 g-os kerekítési elvárása** (csak bizonyos dátumokon jött elő). Javítva, szigorúbb ellenőrzéssel.

Termékszabály egyik esetben sem változott.
