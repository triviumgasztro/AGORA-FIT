# Push-értesítés kiszállításkor és értékelés – műszaki terv

Kiegészíti az [adatbazis-admin-terv.md](adatbazis-admin-terv.md) dokumentumot. Ugyanabban a szakaszban készül, mint
az adatbázis, a bejelentkezés és az adminfelület, mert mindhárom nélkül nem működhet valódi módon.

---

## 1. Alkalmas-e a PWA valódi push értesítésre?

Igen, a szabványos **Web Push** (Push API + Notifications API + VAPID) használatával.

| Platform | Feltétel |
| --- | --- |
| **Android** (Chrome, Edge, Samsung Internet, Firefox) | Böngészőből és telepített alkalmazásként is működik. |
| **iPhone / iPad** (iOS 16.4 vagy újabb) | **Csak a kezdőképernyőre telepített** alkalmazásban (Megosztás → „Főképernyőhöz adás”). Safariban megnyitva nem. Az engedélyt a felhasználónak egy gombnyomással kell kérnie. |
| Asztali Chrome, Edge, Firefox, Safari | Működik. |

**Kell-e fizetős szolgáltatás?** Nem.
- Az üzeneteket a böngészők saját, ingyenes push-szolgáltatásai kézbesítik: Google FCM, Apple Web Push,
  Mozilla.
- A szerver ezek felé egy aláírt kérést küld. Ehhez egy kulcspár (VAPID) kell, amit mi állítunk elő.
- Sem fiók, sem külső szerződés nem kell hozzá.

**Mi kell még?**
- **Service worker:** már van (`public/sw.js`). Kiegészül a `push` és a `notificationclick` eseménnyel.
- **Adatbázis:** ide kerülnek az eszközök feliratkozásai, a kiszállítások és az értékelések.
- **Admin bejelentkezés:** csak admin jelölhet kiszállítottnak.
- **`web-push` npm-csomag** a szerveren az aláírt küldéshez.

## 2. Adatbázis-módosítások (az adatbázisterv sémájához képest)

```
orders ── order_deliveries ── notification_log
   └──── order_ratings
users ── push_subscriptions
```

- **`order_deliveries`**: egy rendelés kiszállításai (egy heti rendelésnek több is van).
  - Mezők: order_id, dátum, idősáv, `status` (`tervezett | kiszallitva`), `delivered_at`, `delivered_by`
    (admin).
  - Egyedi kulcs: (order_id, dátum).
- **`push_subscriptions`**: user_id, endpoint (egyedi), p256dh és auth kulcs, eszköz leírása, létrehozva,
  utolsó sikeres küldés.
  - Ha a push-szolgáltatás 404-et vagy 410-et ad vissza, a feliratkozás törlődik: az eszköz leiratkozott, vagy
    törölték róla az alkalmazást.
- **`notification_log`**: delivery_id, user_id, típus (`kiszallitva`), küldés ideje, sikeres eszközök száma.
  - **Egyedi kulcs: (delivery_id, típus).** Ugyanarról a kiszállításról ezért még dupla kattintás vagy
    újrapróbálás esetén sem megy ki második értesítés.
- **`order_ratings`**:
  - Mezők: **order_id (egyedi)**, customer_id, `stars` (1–5, adatbázis-szintű ellenőrzéssel), `comment`
    (opcionális, legfeljebb 1000 karakter), létrehozva.
  - Csak akkor jöhet létre, ha a rendelésnek legalább egy kiszállítása `kiszallitva`, és a rendelés az
    értékelőé. Ezt a szerver ellenőrzi, és tranzakción belül rögzíti.
- **`customers`**: új mező, `notifications_enabled`. Az ügyfél a Profilban bármikor kikapcsolhatja; ilyenkor
  nem küldünk neki értesítést.

## 3. Folyamat

1. **Feliratkozás (az ügyfél dönt).**
   - Profil → Értesítések → „Értesítések bekapcsolása” gomb.
   - Csak erre a gombnyomásra kérjük a böngésző engedélyét. Automatikusan felugró kérés nincs.
   - iPhone-on, ha az alkalmazás nincs telepítve, a gomb helyett rövid útmutatót mutatunk a telepítéshez.
   - A feliratkozás a szerverre kerül, a bejelentkezett felhasználóhoz kötve. Kikapcsoláskor törlődik.
2. **Kiszállítás (admin).**
   - Admin → Rendelések → a napi kiszállításoknál „Kiszállítva” gomb.
   - A szerver egy tranzakcióban:
     1. `UPDATE … SET status = 'kiszallitva' WHERE status = 'tervezett'`. Ha ez nem módosított sort,
        már kiszállított volt, és nem történik semmi.
     2. Beírja a `notification_log` sort. Ha az egyedi kulcs miatt nem sikerül, értesítés már ment, és nem
        küld újat.
     3. Elküldi a push-üzenetet a felhasználó összes eszközére.
3. **Az értesítés:**
   - Cím: „Megérkezett az ételed”.
   - Szöveg: „Jó étvágyat kívánunk! Köszönjük, hogy ma is az AGORA FIT-et választottad!”
   - Ikon: az AGORA FIT alkalmazásikon.
4. **Koppintás.**
   - A service worker megnyitja vagy előtérbe hozza az alkalmazást, ezen az oldalon:
     `/rendeleseim/<rendelés>?ertekeles=1`.
   - Ott felcsúszik az értékelőlap.
5. **Értékelés.**
   - 5 csillag, opcionális szöveg, „Küldés”.
   - Elküldés után az adott rendelésnél „Köszönjük az értékelést” jelenik meg. Újra értékelni nem lehet.
   - **Push nélkül is elérhető:** a „Ma” képernyőn egy halk sor jelzi, ha van értékeletlen, kiszállított rendelés.
     Így az értékelés akkor is működik, ha valaki nem kapcsolta be az értesítéseket.
6. **Admin.**
   - Értékelések menüpont: lista (rendelés, ügyfél, csillag, szöveg, dátum).
   - Átlag összesen és az elmúlt 30 napra, csillagonkénti megoszlás.

## 4. Környezeti változók (Vercel)

| Név | Tartalom |
| --- | --- |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | nyilvános kulcs (a böngésző kapja meg) |
| `VAPID_PRIVATE_KEY` | titkos kulcs, csak a szerveren |
| `VAPID_SUBJECT` | kapcsolattartási cím, pl. `mailto:` az étterem e-mail-címével |

A kulcspárt egy paranccsal állítjuk elő (`npx web-push generate-vapid-keys`). A titkos kulcs nem kerül a repóba.

## 5. Tesztelés

- **Automatikusan (itt):**
  - egységtesztek a duplikáció-védelemre, az értékelés feltételeire és a csillagszám-határokra;
  - böngészős teszt Chromiumban: feliratkozás, a service worker `push` eseménye, koppintás → értékelőlap.
- **Valódi eszközön (tőled kell, a Preview-telepítésen):**
  - Android Chrome: engedélyezés, kiszállítás az adminból, értesítés, koppintás, értékelés.
  - iPhone (iOS 16.4+): ugyanez, a kezdőképernyőre telepítés után.
  - Ehhez lépésenkénti ellenőrzőlistát adok. Valódi telefont innen nem tudok kezelni, ezért ezt a részt nem
    jelölöm késznek, amíg nem próbáltad ki.

## 6. Döntés

**E1 – Több napos rendelésnél mikor lehessen értékelni?** Egy rendeléshez egy értékelés tartozik, de egy heti
rendelésnek több kiszállítása van. Javaslat:
- az értesítés minden kiszállításkor megy;
- értékelni az első kiszállítás után lehet, a rendelés egészére, egyszer.
