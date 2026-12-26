# Lemondás – a jóváhagyott szabály (2026-12-26, migráció 0031)

## A jóváhagyott szabály

| Pont | Megvalósítás |
|---|---|
| A vendég a rendelési napot megelőző nap **12:00**-ig mondhatja le a rendelését | `min_days_before = 1`, `cutoff_time = 12:00`, helyi (Europe/Budapest) idő. 12:00:00-tól már nem. A teljes rendelés határideje az **első még élő nap** határideje. |
| Ezután csak adminisztrátor módosíthat | Admin: a teljes rendelés (meglévő út) és **egy-egy nap** lemondása a rendelés oldalán, bármikor a nap végéig, indoklással. Elmúlt nap nem. |
| Minden lemondás naplózódik | Új tábla: `order_cancellations` (ki, mikor, mit, miért, hány tétel, mekkora érték, a fizetési állapot akkor); emellett `audit_log` és állapotnapló. |
| A visszatérítés kézi ügyintézés | Pénz nem mozdul. A kifizetett rendelés lemondásakor a rendelés „visszatérítésre vár”; napi lemondásnál a lemondott tételek a rendelés visszatérítési jelöltjei között jelennek meg. Admin: **Lemondások** oldal, „Visszatérítési teendő” szűrő. |

A migráció a szabályt **csak akkor** állítja be, ha admin még nem módosította (ellenőrizve meglévő adatbázison: egy admin által beállított szabály változatlan marad). A beállítás `system` szerepkörrel naplózódik. Az admin a felületen bármikor módosíthatja: napok száma, időpont (üres = a nap vége), visszaigazolt / kifizetett rendelésnél is, napi lemondás.

### Egy-egy nap lemondása a vendég által – előkészítve, alapból KI

A vendég napokra bontva is lemondhat, minden napot a saját határidejéig (a jóváhagyott szabály szerint az előző nap 12:00). **Alapból ki van kapcsolva**, mert üzleti döntés kell hozzá:

- a megmaradó rendelés értéke a 2000 Ft-os minimum alá eshet;
- a kiszállítási díj alkalmanként számolódik, egy nap lemondásával egy alkalom kieshet;
- a százalékos kedvezmények (pl. heti, edzői) a teljes rendelésre számolódtak.

Az árak egyik esetben sem változnak (0023); a visszatérítendő összeget az admin dönti el kézzel. Ha a napi lemondás után nem marad élő tétel, a rendelés is lemondásra kerül (kifizetett rendelésnél „visszatérítésre vár”).

### Felületek

- **Vendég, Rendeléseim → rendelés:** „Lemondás” blokk a határidővel („A teljes rendelést december 29. 12:00-ig mondhatod le”). Ha a napi lemondás be van kapcsolva, „Egy-egy nap lemondása” lista, napi határidővel.
- **Admin, Rendelések:** a szabály összefoglalója és űrlapja (időpont, napi lemondás).
- **Admin, rendelés oldala:** „Lemondás napokra” (nap kiválasztása, kötelező indoklás, megerősítés; jelzi, hogy a vendég maga még lemondhatná-e) és a rendelés lemondási előzményei.
- **Admin, Lemondások (új oldal):** minden lemondás; szűrő: ki mondta le, visszatérítési teendő.

### Értesítések

Új esemény: `nap_lemondva`.
- **Vendég:** e-mail és belső értesítés. Ha admin mondta le, az admin indoklása **nem** kerül a vendéghez.
- **Admin:** belső értesítés, ha a vendég mondta le.
- **Konyha:** „ne készítsd el”, ha a rendelés vissza volt igazolva, és a nap ma vagy később van.

A lemondott nap visszatartott tételéről nem megy külön „tétel lemondva” értesítés, mert a nap lemondása szól róla.

### Tesztek (0031)

- `src/server/dal/__tests__/cancel-rule.test.ts`, 13 teszt, PGlite és PostgreSQL 16:
  - a jóváhagyott szabály a migráció után;
  - 11:59:59 igen, 12:00:00 nem, közvetlen SQL-lel is;
  - időpont nélkül a nap vége;
  - hibás időpont;
  - csak admin állíthatja;
  - a napi lemondás alapból tiltva, bekapcsolva csak a nap tételei, ár változatlan, kettős napló, értesítések;
  - a napi határidők;
  - az utolsó nap a rendelést is lemondja (kifizetett → visszatérítésre vár, konyha értesül, a teendő megjelenik);
  - az admin a határidő után indoklással mond le; elmúlt nap nem; más szerepkör közvetlenül sem;
  - a belső függvény senkinek sem hívható;
  - az admin teljes lemondása is naplózódik;
  - a naplót csak admin olvassa, módosítani senki sem tudja.
- `guest-cancel.test.ts` (0026): a fájl elején kikapcsolja a szabályt, mert a 0031 óta a jóváhagyott szabály az alapállapot. Az ellenőrzések változatlanok, a naplószám +2 (a migráció bejegyzése és a kikapcsolás).
- `templates.test.ts`: a `nap_lemondva` mindhárom címzettnek; az admin indoklása nem jut a vendéghez.
- E2E: `e2e-cancel.mjs`, 7/7 a buildelt alkalmazáson. Lépései:
  - alapállapot: a jóváhagyott szabály;
  - napi lemondás bekapcsolása;
  - a vendég egy napot lemond;
  - a vendég a teljes rendelést lemondja;
  - az admin egy napot lemond;
  - a Lemondások oldal szűrői;
  - kikapcsolás.

---

# Előzmény: a vendég saját rendelésének lemondása – 2026-12-25 (migráció 0026)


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
