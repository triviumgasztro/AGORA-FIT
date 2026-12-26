# Jogi és indulási dokumentumlista (H11, 2026-12-26)

> **Ez a lista nem jogi vélemény, és nem állítja, hogy a rendszer bármely jogszabálynak megfelel** (GDPR,
> fogyasztóvédelem, élelmiszerjog, számvitel). A technikai tesztek csak azt mutatják, hogy a rendszer úgy működik, ahogy
> leírtuk. Hogy ez elég-e, és mit kell a szövegekben vállalni, azt jogász, könyvelő és élelmiszer-biztonsági szakember
> dönti el. Szöveget nem írtam és nem találtam ki: a meglévő jogi oldalak helyőrzők.

Jelölések:
- **J** – jogász;
- **K** – könyvelő;
- **É** – élelmiszer-biztonsági szakember (HACCP-felelős);
- **T** – tulajdonos vagy üzemeltető (üzleti döntés).

## Összesítő

| # | Dokumentum | Ki | Állapot az alkalmazásban | Élesítés előtt kötelező? |
| --- | --- | --- | --- | --- |
| 1 | Általános Szerződési Feltételek (ÁSZF) | J, T | `/aszf`: helyőrző, témalistával. Regisztrációkor elfogadás, verzióval naplózva (`consents`, `aszf`, `2026-12`) | igen |
| 2 | Adatkezelési tájékoztató | J | `/adatkezeles`: helyőrző, témalistával. Elfogadás naplózva (`adatkezeles`) | igen |
| 3 | Hozzájárulás egészségügyi adat kezeléséhez | J | elfogadás naplózva (`egeszsegugyi`); a szöveget a tájékoztató adja | igen |
| 4 | Hozzájárulás az edzővel való megosztáshoz | J | naplózva (`edzoi_megosztas`), edzőhöz kötött vendégnél | igen, ha van edzői csatorna |
| 5 | Hozzájárulás automatikus étrendtervezéshez | J | naplózva és visszavonható (`mi_tervezes`) | igen, ha az MI-tervező elérhető |
| 6 | Süti- és helyi tárolási tájékoztató | J | nincs külön oldal; a tényeket lásd lent | a jogász dönti el |
| 7 | Allergén- és keresztszennyeződési tájékoztató (kockázati tájékoztató) | É, J | `risk_notices`: verziózott, elfogadása naplózott; **ma DEMÓ szöveg** | igen |
| 8 | Ételcímke tartalma | É, J | a címke csak rögzített adatot nyomtat; a tárolási és fogyaszthatósági sor kézzel kitöltendő | igen |
| 9 | Lemondási és visszatérítési feltételek | J, T | szabály a rendszerben: előző nap 12:00-ig; a vendég napi lemondása alapból ki van kapcsolva; a visszatérítés kézi | igen (az ÁSZF része) |
| 10 | Fizetési feltételek | J, K, T | online fizetés nincs; a fizetést az admin rögzíti; az előrefizetéses kedvezmény ki van kapcsolva | igen (az ÁSZF része) |
| 11 | Számlázási rend, ÁFA, nyugta | K | ÁFA-kulcs nincs rögzítve; számlázó nincs bekötve (`docs/fizetes-szamlazas-elokeszites.md`) | igen |
| 12 | Adatmegőrzési szabályzat | J, K | `/admin/megorzes`: konfigurálható, automatikus törlés nélkül; minden szabály döntésre vár (`docs/adatmegorzes.md`) | igen |
| 13 | Adatfeldolgozói szerződések | J, T | lásd lent | igen |
| 14 | Adatvédelmi hatásvizsgálat (DPIA) | J | nincs | a jogász dönti el; egészségügyi adat miatt valószínű |
| 15 | Adatvédelmi incidens kezelési rendje | J, T | technikai rész kész: napló, hibanapló, mentés (`docs/uzemeltetes-elokeszites.md`) | igen |
| 16 | Érintetti kérelmek rendje (hozzáférés, helyesbítés, törlés, adathordozhatóság) | J, T | a vendég a profilját szerkeszti; **fióktörlés és adatexport nincs a felületen** | igen |
| 17 | Edzői együttműködési megállapodás | J, T | edzői fiók, kód, kupon működik; a jogi viszony nincs rögzítve | igen, ha van edzői csatorna |
| 18 | Belső üzemeltetési dokumentáció | T | kész: `uzemeltetes.md`, `uzemeltetes-elokeszites.md`, `telepites-es-migracio.md`, `eszkozteszt-lista.md`, `konyhai-munkanap.md` | igen |

## Részletek és nyitott kérdések

### 1. ÁSZF – J, T
**A rendszerben már működő, az ÁSZF-ben leírandó szabályok** (ezeket a szöveg nem írhatja felül, csak leírja):
- 2 naptári napos rendelési határidő;
- 2000 Ft minimális rendelési érték;
- 4 hetes rendelési ablak;
- részleges napok és több egymást követő étrend rendelhető;
- kedvezmények nem vonhatók össze (D8).

**Nyitott kérdések:**
- A szolgáltató adatai.
- Kiszállítási terület és idősávok.
- A visszaváltható csomagolás feltételei.
- A panaszkezelés rendje.
- **Fogyasztói elállási jog:** romlandó, adott napra készülő étel esetén ennek kezelése jogi kérdés. A rendszerben a
  lemondási határidő a rögzített szabály.

**Verziókezelés:** ha a szöveg változik, a `CONSENT_VERSION` értékét emelni kell. Az új verzió elfogadása a következő
belépéskor nincs kikényszerítve; ez külön döntés.

### 2–5. Adatkezelési tájékoztató és hozzájárulások – J
**A rendszer által kezelt adatkörök** (tények, a tájékoztató alapjául):
- **Személyes adatok:**
  - azonosítás és elérhetőség: név, e-mail, telefon;
  - szállítási cím;
  - rendelések, fizetési állapot (nem kártyaadat);
  - edzői kapcsolat;
  - értesítések;
  - admin-napló.
- **Egészségügyi adatnak minősülhet** (ezt a jogász minősíti):
  - allergiák, intoleranciák, súlyos allergia felmérése;
  - kerülendő ételek;
  - az MI-kérdőív testadatai és céljai (magasság, testsúly, célsúly, aktivitás);
  - feltöltött étrendfájlok.

**Megjegyzések:**
- **Az edző mit lát:** a saját vendégei nevét, allergiáit, étrendjét és rendeléseit. Fizetési adatot nem lát
  (adatbázis-szinten tiltva).
- **Automatikus étrendtervezés:** szabályalapú, a rendszeren belül fut. Külső MI-szolgáltatás nincs. A tájékoztatónak
  ezt kell leírnia; az automatizált döntéshozatal kérdését a jogász ítéli meg.

### 6. Sütik és helyi tárolás – J
A tények (2026-12-26):

| Hol | Mi | Mire | Lejárat |
| --- | --- | --- | --- |
| Süti `agora_session` | véletlen munkamenet-azonosító; az adatbázisban csak a hash-e van | belépve maradás | böngésző bezárásáig; „emlékezz rám” esetén 30 nap. HttpOnly, Secure (élesben), SameSite=Lax |
| `localStorage` | a rezgés be- vagy kikapcsolt állapota | felhasználói beállítás | törlésig |
| Cache Storage (service worker) | statikus fájlok (kód, ikonok, ételképek) és az offline oldal; **személyes oldal nem** (2026-12-26-i javítás) | gyorsabb betöltés, offline oldal | verzióváltásig |

**Ami nincs:** követő, analitikai vagy hirdetési süti, harmadik féltől betöltött szkript vagy betűtípus.

**Jogi kérdés:** kell-e süti-hozzájárulás vagy -sáv. A fentiek alapján csak működéshez szükséges tárolás van, de ezt a
jogász dönti el.

### 7–8. Allergén-, keresztszennyeződési tájékoztató és címke – É, J
- A **kockázati tájékoztató** szövege verziózott (`risk_notices`), elfogadását a rendszer naplózza. A mostani szöveg
  **demó**. A végleges szöveget az AGORA és a jogász adja, az élelmiszer-biztonsági felelőssel egyeztetve.
- **A címkén:**
  - az összetevők és allergének csak rögzített alapanyagadatból;
  - „nyomokban” csak rögzített kockázatnál;
  - „Keresztszennyezési kockázat: nincs felmérve” recept nélküli ételnél (az AGORA kérése, 2026-12-16);
  - „Konyhánkban mind a 14 fő allergénnel dolgozunk.”

  **Döntés kell:**
  - a tárolási és fogyaszthatósági adat (ma kézzel kitöltendő sor);
  - a kötelező címkeelemek köre a nem előre csomagolt vagy előre csomagolt minősítés szerint (É, J);
  - a címkenyomtató és a címkeméret (`docs/eszkozteszt-lista.md`).
- **Valós adat:** az allergénadatokat és a recepteket az AGORA rögzíti és ketten ellenőrzik. A rendszer nem talál ki
  ilyen adatot.

### 9–11. Lemondás, fizetés, számlázás – J, K, T
- **Lemondás:**
  - a vendég az előző nap 12:00-ig mondhat le;
  - utána csak az admin módosíthat;
  - minden lemondás naplózott;
  - a visszatérítés kézi.

  Ezt az ÁSZF-nek szó szerint kell tartalmaznia. Hogy a vendég egy-egy napot lemondhat-e, azt adminbeállítás dönti
  el (ma ki van kapcsolva).
- **Fizetés:** a döntéseket a `docs/fizetes-szamlazas-elokeszites.md` sorolja fel:
  - szolgáltató;
  - mikor fizet a vendég;
  - előrefizetés és a kedvezmény;
  - visszatérítés.
- **Könyvelőhöz** tartozó kérdések:
  - ÁFA-kulcs tételtípusonként (étel, csomagolás, kiszállítás);
  - számla vagy nyugta;
  - NAV Online Számla;
  - a kedvezmény megjelenése;
  - sztornó;
  - NTAK-kötelezettség tisztázása.

### 12. Adatmegőrzés – J, K
- Adatkörönként kell megőrzési idő és jogalap.
- A számviteli bizonylatokhoz kapcsolódó adatok megőrzéséről a könyvelő dönt.
- A mentések megőrzési ideje is ide tartozik (`docs/uzemeltetes-elokeszites.md`).
- A rendszer csak jelent, automatikusan nem töröl.

### 13. Adatfeldolgozók – J, T

| Szolgáltatás | Állapot | Megjegyzés |
| --- | --- | --- |
| Vercel (alkalmazás, napló) | használatban (Preview) | régió, naplómegőrzés, DPA |
| Neon (adatbázis) | használatban (Preview) | EU-régió, időponti visszaállítás, DPA |
| E-mail-küldő | nincs kiválasztva | DPA, EU-s feldolgozás |
| Fizetési szolgáltató | nincs kiválasztva | DPA; a kártyaadat nem érinti a rendszert |
| Számlázó | nincs kiválasztva | NAV-adatszolgáltatás |
| Hibafigyelő, állapotfigyelő | nincs kiválasztva | csak maszkolt hibajelentést kapna |

### 14–16. DPIA, incidenskezelés, érintetti jogok – J, T
- **Incidenskezelés technikai alapjai:**
  - admin-napló (`/admin/naplo`);
  - maszkolt szerverhiba-napló;
  - mentés és visszaállítás;
  - felhasználó letiltása, amely minden eszközről kiléptet.

  **Hiányzik:**
  - a felelősök kijelölése;
  - a bejelentési határidők és a kommunikáció rendje (J).
- **Érintetti jogok:** fióktörlés és adatexport a felületen **nincs**. A tényleges törlés a megőrzési és számviteli
  szabályoktól függ. **Döntés kell (J):** kézi ügyintézés a próbaüzemben, vagy felületi funkció az élesítésig.

### 17. Edzői megállapodás – J, T
**Rögzítendő:**
- az edző szerepe a vendég adataival kapcsolatban (adatfeldolgozó, önálló vagy közös adatkezelő; a jogász minősíti);
- titoktartás;
- a kupon és a jutalék feltételei;
- az étrendfeltöltés felelőssége.

## Mi kell a próbaüzemhez és mi az élesítéshez
- **Próbaüzem** (meghívott, tájékoztatott tesztvendégekkel):
  - legalább ideiglenes adatkezelési tájékoztató és a próbaüzem feltételei (J);
  - a végleges kockázati tájékoztató vagy egy szakember által jóváhagyott ideiglenes szöveg (É, J);
  - ÁFA- és számlázási döntés, ha a próbaüzemben valódi pénz mozog (K);
  - a valós allergén- és receptadatok rögzítése és kettős ellenőrzése (T, É).
- **Élesítés:** a fenti táblázat minden „igen” sora.
