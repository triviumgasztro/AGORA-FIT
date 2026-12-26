# Üzemeltetés – napi és időszakos teendők

Állapot: 2026-12-22. A rendszer még nincs élesben. Ez a próbaüzemre és az indulás utáni időszakra szóló javaslat.
Minden lépés a felületen végezhető, SQL nélkül. Kivétel az első adminfiók és a migráció, lásd
[telepites-es-migracio.md](telepites-es-migracio.md).

## Naponta

**Konyha, reggel:**
- `/konyha`: az aznapi és a holnapi gyártási lista.
- A „Ne készítsd el” jelölésű (lemondott) sorokat nem kell elkészíteni.
- A receptváltozás-jelölésnél ellenőrizni kell, melyik receptváltozat készül.
- Súlyos allergiás tételnél a felmérés eredménye is a listán van.

**Konyha, csomagolás előtt:** `/konyha/csomagolas` és `/konyha/cimkek`. Nyomtatás előtt ellenőrizni kell, hogy a
címkén szerepel-e az allergén és a „nincs felmérve” figyelmeztetés.

**Admin:**
- `/admin/visszatartott`: allergia vagy visszavont recept miatt visszatartott tételek. Feloldás vagy lemondás.
  - Feloldani csak akkor lehet, ha az ok megszűnt. Ezt az adatbázis újra ellenőrzi.
- `/admin/rendelesek`: új rendelések visszaigazolása, fizetési állapot kézi rögzítése (amíg nincs
  fizetési szolgáltató).
- `/admin/postafiok`: új rendelések és allergénproblémák belső értesítései.

## Hetente

- **`/admin/ertesitesek`:** az értesítési napló. Preview módban semmi nem megy ki. Ha valakinek üzenet kell
  (pl. jelszó-visszaállítás), azt egyelőre személyesen vagy telefonon kell továbbítani.
- **`/admin/mi-etrendek`:** a sikertelen MI-generálások áttekintése. A gyakori ok (pl. nincs választható étel egy
  étkezéshez) a kínálat hiányát jelzi.
- **`/admin/kinalatok`:** a kínálat aktuális-e. Van-e minden étkezéshez étel a vegetáriánus és a pescetáriánus
  vendégeknek.

## Rendeléshez kötődő esetek

- **Lemondás:** a rendelés oldalán, egész rendelésre vagy tételre. Visszaigazolt rendelés lemondásakor a konyha
  belső értesítést kap.
- **Csere:** a rendelés oldalán a tétel „Csere” gombja. Csak jóváhagyott, a vendégnek biztonságos étel
  választható. Indoklás kötelező.
  - Az ár nem változik, a különbözet csak rögzítve van.
  - Az elszámolás módjáról döntés kell.
- **Visszatérítés:**
  - Csak kifizetett rendelésnél készíthető elő.
  - Az összeg nem lépheti át a rendelés végösszegét.
  - A pénzt **kézzel** kell visszautalni a bankon vagy a fizetési szolgáltatón keresztül. Utána a rendszerben
    „teljesítve” állapotra kell zárni, a mód megadásával.
  - A rendszer nem mozgat pénzt.
- **A leadott rendelés árai nem módosíthatók.** Hibás ár esetén visszatérítés vagy lemondás és új rendelés a
  megoldás.

## Recept és allergén változása

- **Alapanyag allergénjének módosítása:** az érintett jövőbeli tételek visszatartásba kerülhetnek. Ezek az admin
  visszatartott listáján jelennek meg.
- **Recept visszavonása:**
  - az MI-tervező és a csere azonnal kizárja;
  - az érintett edzők e-mail-értesítést kapnak (Preview módban a naplóban látszik);
  - a vendégek belső értesítést kapnak.
- **Súlyos allergiára alkalmasság:** két különböző admin kell hozzá (felmérés, majd jóváhagyás). Recept módosítása
  után újra kell értékelni.

## Havonta

- **`/admin/megorzes`:** a lejárt megőrzési idejű tételek jelentése. A rendszer **nem töröl** automatikusan. A
  megőrzési időkről jogi döntés kell.
- **`/admin/naplo`:** az admin-műveletek átnézése szúrópróbaszerűen.
- **Fiókok:** kilépett munkatárs konyhai vagy edzői fiókjának letiltása (`/admin/fiokok`, `/admin/edzok`).

## Ha valami nem működik

1. Az alkalmazás hibaoldalt mutat: a Vercel naplójában az `[agora-hiba]` kezdetű sorokat kell keresni (maszkolt, egy
   sor hibánként). Az állapot: `/api/health`. Külső hibafigyelő és riasztás még nincs (döntés kell, lásd
   [uzemeltetes-elokeszites.md](uzemeltetes-elokeszites.md)).
2. Adatbázis-hiba: az adatbázis-szolgáltató állapotoldalát kell nézni. Visszaállítás csak mentésből lehetséges,
   lásd [uzemeltetes-elokeszites.md](uzemeltetes-elokeszites.md) (mentés, visszaállítás üres adatbázisba) és
   [telepites-es-migracio.md](telepites-es-migracio.md).
3. Biztonsági gyanú (pl. idegen belépés): a felhasználó letiltása a felületen. Ez kilépteti minden eszközéről.
