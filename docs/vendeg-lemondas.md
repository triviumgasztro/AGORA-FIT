# A vendég saját rendelésének lemondása – 2026-12-25 (migráció 0026)

## Kiinduló állapot

Eddig csak az admin mondhatott le rendelést (`/admin/rendelesek/[id]`, 0006). A vendég a saját rendelését nem tudta lemondani, csak az ügyfélszolgálaton keresztül.

## Mit készítettünk elő

A vendég a **Rendeléseim → rendelés** oldalon lemondhatja a saját rendelését. Ez csak akkor lehetséges, ha az admin a funkciót **bekapcsolta**, és a rendelés megfelel a rögzített szabálynak.

### A szabály (admin: `/admin/rendelesek`, „Vendég általi lemondás”)

| Beállítás | Alapérték | Megjegyzés |
|---|---|---|
| Bekapcsolva | **nem** | Bekapcsolni csak határidővel lehet. |
| Határidő: legalább ennyi nappal az első kiszállítási nap előtt | **nincs megadva** | 0–60 nap. A rendszer **nem javasol** értéket; az ÁSZF szerint kell megadni. |
| Visszaigazolt rendelésnél is | nem | |
| Kifizetett rendelésnél is | nem | Ha engedélyezett, a rendelés „visszatérítésre vár”. Pénz nem mozdul. |
| A szabály alapja | kötelező | Pl. „ÁSZF 5.2 pont”. |

Minden módosítás naplózódik (`audit_log`, `lemondasi_szabaly`): a régi és az új érték, valamint az indoklás.

### Technikai korlátok

Ezek biztonsági keretek, nem üzleti értékek:
- Csak a **még el nem kezdett** rendelés mondható le: „leadva”, illetve engedéllyel „visszaigazolva” állapotban. Az előkészítés alatt álló, elkészült, átadásra váró vagy teljesített rendelést a vendég nem mondhatja le.
- A határidőt az **első még élő tétel** napjától számoljuk. A határidő utolsó napja: első nap − beállított napok. Részben kiszállított rendelés így nem mondható le.
- A lemondás az **egész rendelésre** vonatkozik.

### Mi történik lemondáskor

Mind a meglévő úton történik:
1. A rendelés állapota „lemondva”. Az állapotnaplóba a vendég szerepköre és az ok kerül („Vendég lemondta: …”).
2. A tételek „lemondva” állapotba kerülnek, így a konyhai listákon nem szerepelnek.
3. **Az árak nem változnak.** A 0023-as rögzítés érvényes; a teszt tételenként ellenőrzi.
4. Kifizetett rendelésnél (ha engedélyezett) a rendelés „visszatérítésre vár”, és megjelenik az admin visszatérítési teendői között. Pénz nem mozdul.
5. Értesítések:
   - a vendég értesítést kap (`rendeles_lemondva`). Ez valódi e-mail-szolgáltató nélkül nem megy ki;
   - az **adminok** belső értesítést kapnak (új: „A vendég lemondta: …”);
   - visszaigazolt rendelésnél a **konyha** is („ne készítsd el”).
6. Naplóbejegyzés: `audit_log`, `rendeles_lemondva_vendeg`, benne a rendelésszám, az ok, a fizetési állapot és az alkalmazott szabály.

### Védelem

- A döntést az adatbázis hozza:
  - `app_my_order_cancel_check` és `app_my_order_cancel`, SECURITY DEFINER;
  - a lemondás zárolás alatt újra ellenőrzi a szabályt.
- Más vendég rendelése „nincs ilyen rendelésed”, közvetlen SQL-hívással is.
- A függvényeket csak a vendég szerepkör (`agora_app`) hívhatja; az edző és a konyha „permission denied”.
- A szabályt csak admin állíthatja (`app_guest_cancel_settings_set`). A táblát vendég, edző és konyha nem olvashatja és nem írhatja.
- A vendég továbbra sem módosíthatja közvetlenül a rendelés állapotát, fizetését vagy árait.

## Szükséges üzleti döntés

1. **Engedélyezzük-e a vendég általi lemondást?** Ha igen, **mekkora a határidő?** Ez az ÁSZF része; a rendszer nem talál ki értéket.
2. Visszaigazolt, illetve kifizetett rendelés lemondható-e a vendég által?
3. Kell-e **részleges** (egy-egy napra szóló) lemondás? Ez most nincs: árazási és kedvezményhatással jár (pl. a 2000 Ft-os minimum, a heti kedvezmény), ezért külön döntést igényel.
4. Lemondási díj: nincs, és nem is vezettük be.

## Tesztek

- `src/server/dal/__tests__/guest-cancel.test.ts`: 10 teszt, PGlite és PostgreSQL 16.
  - alapállapotban kikapcsolva, közvetlen hívással sem mondható le;
  - határidő és indoklás nélkül nem kapcsolható be;
  - csak admin állíthatja be a szabályt;
  - más vendég rendelése nem érhető el;
  - visszaigazolt, konyhán lévő, illetve határidőn belüli rendelés nem mondható le;
  - a határidő pontos napja;
  - sikeres lemondás: ár változatlan, tételek, napló, értesítések;
  - kifizetett rendelésnél visszatérítésre vár;
  - visszakapcsolás.
- `src/server/notifications/templates.test.ts`: az admin értesítés szövege.
- E2E: `e2e-cancel.mjs`, 6/6, a buildelt alkalmazáson, böngészőben, mindkét szerepkörrel.
- A tesztekben használt 3 napos határidő **tesztadat**, nem javaslat.
