# Jogosultságok

Állapot: 2026-12-22. A szabályokat három réteg védi:
1. **oldal:** szerepkör-ellenőrzés, átirányítás;
2. **adatfüggvény:** minden exportált függvény ellenőrzi a szerepkört, ezt statikus teszt kényszeríti ki
   (`guards.test.ts`);
3. **adatbázis:** sorszintű jogosultság (RLS, kényszerítve), oszlopjogok, SECURITY DEFINER függvények.

Ha az első kettő hibázna, a harmadik akkor is megállít.

## Ki mit lát és mit tehet

| Adat vagy művelet | Vendég | Edző | Admin | Konyha |
| --- | --- | --- | --- | --- |
| Saját profil, cím, allergia | olvas, ír | – | olvas, ír | – |
| Más vendég adatai | – | csak a saját vendégei: név, allergia, étrend, rendelt étkezések | mind | csak a gyártáshoz szükséges: név vagy címke, allergia, étkezés |
| Szállítási cím | saját | **nem** | mind | **nem** |
| Fizetési állapot és mód | saját | **nem** (2026-12-22 óta a felület sem adja) | mind, kézzel állítja | **nem** |
| Rendelés leadása | saját | – | – | – |
| Leadott rendelés árai | olvas | – | olvas, **nem módosít** (0023) | – |
| Rendelés állapota, lemondás | olvas | olvas | ír | olvas (gyártási lista) |
| Tételcsere, visszatérítés | értesítést kap | – | előkészít, lezár | a csere a listán látszik |
| Alapanyag, recept, kínálat, árazás | – | kínálat olvasása | ír | recept olvasása függvényen át |
| Súlyos allergiára alkalmasság | – | – | felmér; **másik** admin hagyja jóvá | eredmény a listán |
| Étrend | saját (MI) | saját vendégeinek szerkeszt, közzétesz | olvas | – |
| Értesítések | saját | saját | saját és a napló | saját |
| Napló (audit log), megőrzés | – | – | olvas, beállít | – |
| Adminfiók létrehozása | – | – | csak parancssorból | – |

## Adatbázis-szerepkörök

- **`agora_app`** (vendég):
  - sorszintű szabályok: a vendég a saját sorait látja;
  - oszlopjogok.
- **`agora_trainer`** (edző, 2026-12-25, 0024-es migráció):
  - a vendég jogainak szűkített másolata; a sorszintű szabályok a hozzárendelt vendégekre engednek;
  - **nincs joga:** `orders.payment_status`, `delivery_profiles`, `ai_profiles`, `ai_generations`,
    `risk_acknowledgements`, `app_my_order_address`, `app_set_my_path`;
  - az előre fizetett kedvezmény sorát (`order_discounts`, `elore_fizetett`) korlátozó sorszabály rejti el;
  - **új migrációnál:** ha az `agora_app` új jogot kap, külön kell dönteni az `agora_trainer`-ről. A
    `trainer-db-role.test.ts` elbukik, ha az edző több jogot kap a vendégnél, vagy ha egy vendégre vonatkozó
    sorszabály nem vonatkozik az edzőre.
- **`agora_staff`** (admin és rendszer):
  - az alapértelmezett jogok miatt **új táblánál külön vissza kell vonni a jogot**, és sorszintű szabályt kell
    írni. A 0022-es táblák így készültek;
  - a 0023 óta a leadott rendelés árai triggerrel védettek.
- **`agora_kitchen`:** egyetlen táblához sincs közvetlen joga, csak függvényeken át olvas. A konyhai függvények
  kimenetében nincs cím, elérhetőség vagy fizetési adat (teszt ellenőrzi).

## Korábbi korlát (megszűnt 2026-12-25)

Az edző korábban a vendég szerepkörét (`agora_app`) használta, így adatbázis-szinten olvashatta volna a
`orders.payment_status` oszlopot. A 0024-es migráció óta az edző saját szerepkörben fut, amelynek ehhez nincs joga.
A `src/server/dal/__tests__/trainer-db-role.test.ts` közvetlen SQL-lel bizonyítja:

- edzői kontextusban a `select payment_status from orders`, a `select *` és a `row_to_json` is jogosultsági hibát ad;
- hamisított vendégkontextussal (`app.role = ugyfel`) is hibát ad, mert a jog a szerepkörből hiányzik;
- az edző nem látja az előre fizetett kedvezmény sorát, a vendég és az admin igen;
- a vendég továbbra is olvassa a saját fizetési állapotát;
- a régi szerepkör-hozzárendeléssel a teszt 10 esetéből 5 elbukik (ellenőrizve).

## Tesztek

- `src/server/dal/__tests__/trainer-db-role.test.ts`: az edzői adatbázis-szerepkör tiltásai közvetlen SQL-lel (10 eset).
- `src/server/dal/__tests__/security-sweep.test.ts`:
  - párhuzamos rendelés, visszatérítés és csere;
  - kedvezményhalmozás;
  - rögzített árak;
  - szerepkörönként tiltott táblák;
  - konyhai és edzői adatszivárgás.
- `trainer-privacy.test.ts`, `guards.test.ts`, `auth.test.ts`, `kitchen.test.ts`, `notifications.test.ts` és a
  szerepkörönkénti E2E-csomagok.
- `src/server/db/__tests__/db-security-structure.test.ts` (H8, 2026-12-26, 6 eset): az adatbázis védelme egészében,
  frissen migrált adatbázison:
  - minden táblán kényszerített sorszintű védelem. Kivétel a hat, személyes adatot nem tartalmazó törzsadattábla,
    amelyet a vendég és az edző csak oszloponként olvashat;
  - a SECURITY DEFINER függvényeknek rögzített `search_path`-juk van, és egyiket sem hívhatja bárki (PUBLIC);
  - nincs PUBLIC tábla- vagy szekvenciajog;
  - nincs TRUNCATE, TRIGGER vagy REFERENCES jog;
  - a négy szerepkör NOLOGIN, nem superuser, nem kerülheti meg az RLS-t;
  - a vendég és az edző teljes táblás jogai pontosan az átnézett listát adják;
  - a konyhának nincs közvetlen joga;
  - a jelszó-hash, a tokenek, a beszerzési ár, a kihozatal, a munkadíj, a rezsi és a haszon csak a személyzet
    számára olvasható, ahogy a napló, a fizetési események és a receptverziók is.

  **Új migrációnál:** ha a teszt elbukik, a változást át kell nézni. A várt listát csak ezzel együtt szabad módosítani.

## Jogosultság-szigorítás (0034, 2026-12-26)

- **`app_referral_code_ok`** (edzői ajánlókód ellenőrzése a rendelésnél): eddig a PUBLIC is hívhatta. A
  kockázata alacsony volt, mert csak a bejelentkezett vendég saját edzőjének kódjára felel igent. Mostantól csak az
  `agora_app` hívhatja.
- **A SECURITY DEFINER trigger-függvények:** elvettük róluk a PUBLIC végrehajtási jogot. Trigger-függvényt
  közvetlenül hívni nem lehet, és a triggerek működése nem változik.
- **Hatás és ellenőrzés:**
  - a migráció csak jogot vesz el; adat, tábla vagy függvénytörzs nem változik;
  - meglévő demóadatos adatbázison ellenőrizve: a séma naprakész, az adatok változatlanok;
  - a rendelési, kedvezményes és próbaüzemi tesztek zöldek PostgreSQL 16-on.

## Böngésző-gyorsítótár (service worker) – javítva 2026-12-26

**A hiba (az első PWA-verzió óta):** a service worker (`public/sw.js`, v1) minden megnyitott oldal utolsó példányát
eltárolta a böngészőben, és kapcsolat nélkül azt mutatta. Ez minden oldalt érintett: vendégprofil, rendelések,
allergiák, edzői, admin- és konyhai oldalak. Reprodukálva (`e2e-sw`, régi verzió):
- hat személyes oldal volt a gyorsítótárban;
- kapcsolat nélkül a „Rendeléseim” jelent meg;
- kilépés után, kapcsolat nélkül is olvasható volt a személyes adat.

Ez közös eszközön (konyhai tablet) adatvédelmi kockázat. Elavult allergén- és rendelési adat megjelenítése
biztonsági kockázat.

**A javítás (v2):**
- oldalt nem tárol: hálózatról tölt, kapcsolat nélkül az offline oldalt mutatja;
- csak a statikus, személyes adatot nem tartalmazó fájlokat és az offline oldalt tárolja;
- frissítéskor törli a v1 gyorsítótárát, így a már telepített eszközökről is eltűnnek a régi másolatok;
- az offline oldal szövege már nem ígér korábbi oldalakat.

**Teszt (`e2e-sw`, 5 eset):**
- régi v1 gyorsítótár személyes oldallal → frissítés után törölve;
- látogatás után csak az offline oldal és statikus fájlok vannak a gyorsítótárban;
- kapcsolat nélkül vendég-, admin- és konyhai oldalon az offline oldal jelenik meg;
- kilépés után semmi személyes nem olvasható.
