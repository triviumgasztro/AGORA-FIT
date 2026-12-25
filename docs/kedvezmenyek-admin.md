# Kedvezményszabályok kezelése az adminban (2026-12-25, 0027)

## Mit tud

Az **Admin → Kedvezmények** oldal (`/admin/kedvezmenyek`):

- **Minden szabályt listáz**, az edzői kuponokat is. Látszik a típus, a mérték, a kód, az edző, az érvényesség, a feltételek,
  a felhasználás (hány nem lemondott rendelésen szerepel), és az, hogy kombinálható-e.
- **„Mi mivel kombinálható” táblázat**: a négy kedvezménytípus párosával, a most érvényes állapot szerint. A rendelés
  leadásakor a rendszer ugyanígy dönt.
- **Módosítás**: megnevezés, mérték, érvényesség, sorrend, felhasználási korlátok, feltételek (legkisebb kosár; heti
  napok száma az előre fizetett kedvezménynél; napi étkezések száma a napi kedvezménynél), kombinálhatóság, bekapcsolás és
  kikapcsolás. **Az indoklás kötelező.**
- **Új kedvezmény**: általános kupon (kóddal, minden vendégnek) vagy napi kedvezmény (kód nélkül, automatikus).
  Alapértelmezés szerint **kikapcsolva** jön létre. Edzői kupon továbbra is az edző oldalán készül.
- **Változásnapló**: ki, mikor, mit változtatott (régi → új érték), milyen indoklással. A teljes napló a Napló oldalon
  is látszik (szűrő: „Szabályok, beállítások”).

## Kombinálhatóság – D8 marad

A **D8 döntés** (induláskor nincs halmozás) **nem változott**:

- Ha egy rendelésre több kedvezmény is járna, csak a vendégnek legkedvezőbb érvényesül. A pénztár a többinél jelzi, hogy
  „nem vonható össze”. Ezt a leadáskor az adatbázis is betartja (0005).
- A halmozás bekapcsolását **az adatbázis is elutasítja** az admin számára (0027, `discount_settings_d8`). Megváltoztatni
  csak külön üzleti döntés után, migrációval lehet.
- Szabályonként rögzíthető, hogy mely típusokkal **lenne** kombinálható. Ez csak akkor lép életbe, ha a halmozás
  engedélyezett, és mindkét szabály engedi a másik típusát. A felület ezt kiírja: amíg a D8 él, minden pár „nem
  kombinálható”.

## A leadott rendelések ára nem változik

- A szabály módosítása **csak az ezután leadott rendelésekre** hat.
- A leadott rendelések tételárai és kedvezménysorai 2026-12-22 óta adatbázis-szinten rögzítettek (0023). Ezt az E2E és
  a DB-teszt is ellenőrzi: a 10%-os kupon 15%-ra módosítása után a vele leadott AF-2026-0412 kedvezménye (3405 Ft) és
  végösszege változatlan.

## Védelem az adatbázisban (0027)

| Szabály | Hogyan |
| --- | --- |
| Szabály nem törölhető (a rendelések hivatkoznak rá) | `discount_rules_guard` – csak kikapcsolni lehet |
| A szabály azonosítója (kulcs, típus, hatókör, edző, létrehozó) nem módosítható | `discount_rules_guard` |
| A már felhasznált kupon kódja nem módosítható | `discount_rules_guard` |
| Minden létrehozás és módosítás naplózva, régi és új értékkel, indoklással | `discount_rules_log` → `audit_log` |
| A halmozás (D8) nem kapcsolható be | `discount_settings_d8` |
| Vendég, edző és konyha nem írhat szabályt | jogosultság és RLS (0001, 0003, 0024) |
| Edzői kupon legfeljebb 25% | a felület és a DAL (`MAX_COUPON_RATE`) |
| Összes kedvezmény legfeljebb 25%, és soha nem az alapanyagköltség alá | `discount_settings` (0000), árazómotor (D7) |

A rendszerfolyamatok (migráció, demóadat) a védelmeken kívül esnek, mert ezek nem felületről futnak.

## Tesztek

- `src/server/dal/__tests__/admin-discounts.test.ts` – 13 teszt, PGlite és PostgreSQL 16 is zöld. A tesztek lefedik:
  - jogosultság;
  - validáció;
  - napló (régi → új, indoklás);
  - változatlan leadott rendelések;
  - törlés és azonosítóváltozás tiltása;
  - felhasznált kupon kódjának védelme;
  - a D8 adatbázis-szintű védelme;
  - közvetlen írás tiltása vendégként, edzőként és konyhaként;
  - új kupon és napi kedvezmény.
- E2E (`e2e-discounts`, 7 ellenőrzés): oldal, D8 jelzés, mátrix, 25%-os korlát, módosítás és napló, változatlan rendelés,
  új kupon kikapcsolva, menüpont, mobilnézet, vendég és edző kizárva.

A tesztekben használt mértékek és kódok **tesztadatok**, nem üzleti döntések.

## Döntést igényel

- Legyenek-e általános (nem edzői) kuponok és napi kedvezmények az induláskor, és milyen mértékkel. A felület kész, de
  a demóban nincs ilyen szabály, és nem is hoztam létre.
- A halmozás (D8) későbbi engedélyezése, és ha igen, mely típusok kombinálhatók.
