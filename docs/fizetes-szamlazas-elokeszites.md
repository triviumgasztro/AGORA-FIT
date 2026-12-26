# Online fizetés és számlázás – előkészítés szolgáltató nélkül (H7, 2026-12-26)

**Állapot:**
- Fizetési szolgáltató és számlázó **nincs bekötve**.
- A rendszer nem indít fizetést, nem mozgat pénzt, és nem állít ki számlát.
- Sikeres fizetést sehol nem szimulál. A termékben nincs olyan „demó” szolgáltató, amely sikert jelezne; ilyen csak a
  tesztben létezik.
- A fizetést ma az admin rögzíti kézzel a rendelés oldalán, a „Fizetési állapot” mezőben.
- A visszatérítést az admin készíti elő és zárja le (0022).
- Az előre fizetett heti kedvezmény ki van kapcsolva (`src/lib/ordering/prepayment.ts`), mert online előrefizetéshez kötött.

## Ami elkészült (integrációs pontok)

| Elem | Hol | Mit tesz ma | Mit tesz majd |
| --- | --- | --- | --- |
| Szolgáltató-felület | `src/server/payments/provider.ts` | `activePaymentProvider()` → „nincs bekötve”; ismeretlen névre sem kapcsol be semmit | a kiválasztott szolgáltató illesztője itt regisztrálódik |
| Fizetési kérés | `buildPaymentRequest()` | – | a rendelés **tárolt** végösszegét kéri, forintban. Lemondott, már fizetett vagy 0 Ft-os rendelésre nem indul. |
| Webhook | `POST /api/fizetes/webhook` | **503**, semmit nem változtat | a szolgáltató aláírását ellenőrzi; érvénytelen aláírás → 400, nincs írás |
| Esemény rögzítése | migráció `0033_fizetesi_esemenyek`, `app_payment_event()` | – | lásd lent |
| Admin nézet | rendelés oldala, „Online fizetés és számla” | kiírja, hogy nincs bekötve, és mi hiányzik a számlához | a szolgáltatói események listája |
| Számlavázlat | `src/server/invoicing/draft.ts` | nem készül: hiányzik az ÁFA-kulcs, az eladó és a vevő adata | a rendelés tárolt bruttó tételei; a nettót és az ÁFA-t a számlázó számolja |
| Számlázó-felület | `activeInvoiceIssuer()` | „nincs bekötve” | a kiválasztott számlázó illesztője |

### `app_payment_event` – a szolgáltatói esemény szabályai
- **Ki hívhatja:** csak rendszer-környezetből (a webhook-kezelő). Vendég, edző és konyha nem hívhatja. Az admin sem,
  így kézzel nem „fizettethet ki” online fizetést.
- **Egyszer hat:** ugyanaz az esemény másodszor `ismetelt`. Az azonosító: szolgáltató, a szolgáltató azonosítója és az esemény típusa.
- **„Fizetve” állapotba csak akkor lép a rendelés, ha:**
  - fizetésre vár;
  - nincs lemondva;
  - az összeg pontosan a végösszeg;
  - a pénznem HUF.
- **Minden más csak rögzítve, okkal:**
  - `osszeg_elter`;
  - `penznem_elter`;
  - `ismeretlen_rendeles`;
  - `lemondott_rendeles` (visszatérítés kell, kézzel);
  - `nem_var_fizetesre` (második fizetés);
  - `sikertelen_fizetes`;
  - `visszaterites_kezi_lezarasra_var`.
- **Naplózás:**
  - az állapotnaplóban „Fizetési szolgáltató: …, azonosító: …”, szerepkör `system`;
  - az `audit_log`-ban `fizetesi_esemeny`.
- **Az eseménytábla:** csak az admin olvassa; írni, módosítani, törölni senki nem tudja közvetlenül.

## Mi kell a szolgáltatótól a befejezéshez

**Online fizetés** (pl. Barion, SimplePay, Stripe):
- **Szerződés:**
  - kereskedői fiók;
  - díjszabás;
  - adatfeldolgozói szerződés (EU-s adatkezelés).
- **Teszt (sandbox) és éles hozzáférés.** A titkos kulcsok csak a környezeti változókban lehetnek, kódban nem:
  - `PAYMENT_PROVIDER` – a szolgáltató neve;
  - `PAYMENT_API_KEY` vagy az ennek megfelelő kulcs;
  - `PAYMENT_WEBHOOK_SECRET`.
- **A webhook (IPN) címének regisztrálása:** `https://<domain>/api/fizetes/webhook`. A visszatérési cím:
  `https://<domain>/rendeleseim`.
- **A webhook aláírásának módja**, a szolgáltató dokumentációja szerint.
- **Kártyaadat:** a kártyaadat soha nem érinti a mi szerverünket; a szolgáltató fizetőoldalát használjuk.
- **Visszatérítési API**, ha a visszatérítés automatikus lesz.

**Számlázás** (pl. Számlázz.hu, Billingo – NAV Online Számla adatszolgáltatással):
- API-kulcs: `INVOICE_PROVIDER`, `INVOICE_API_KEY`.
- Az eladó adatai: `INVOICE_SELLER_NAME`, `INVOICE_SELLER_TAX_NUMBER`, `INVOICE_SELLER_ADDRESS`. Az értékeket a tulajdonos adja meg.
- Számlatömb vagy előtag, e-számla küldése a vendég e-mail-címére.

## Döntések, amelyeket nem hoztunk meg helyette
1. **Melyik fizetési szolgáltató** (D9), és kell-e online fizetés induláskor egyáltalán. Az átvételkori és az
   átutalásos fizetés kézi rögzítéssel működik.
2. **Mikor fizet a vendég:**
   - leadáskor (visszaigazolás előtt), vagy
   - az admin visszaigazolása után.

   Mi történik, ha határidőn belül nem fizet (lemondás vagy emlékeztető)?
3. **Mely rendeléseket kell előre fizetni:**
   - mindet;
   - csak a heti előrefizetéseset;
   - választhatót.
4. **Az előre fizetett 10%-os kedvezmény bekapcsolása:** csak online fizetéssel, a fizetés beérkezése után adható meg.
5. **Visszatérítés:**
   - automatikus a szolgáltatón át, vagy kézi;
   - részleges visszatérítés egy-egy nap vagy visszatartott tétel lemondásakor.
6. **Számlázó program**, és **mikor készül a számla:**
   - fizetéskor;
   - teljesítéskor;
   - heti összesítő.
7. **ÁFA-kulcsok tételtípusonként** (étel, csomagolás, kiszállítás) a könyvelővel. Ma egyik sincs rögzítve, és a
   rendszer nem találja ki.
8. **A kedvezmény megjelenése a számlán:**
   - külön negatív tétel, vagy
   - a tételek árában.
9. **Vevői számlázási adatok:**
   - név, cím;
   - cégeseknél adószám.

   Ezt ma nem gyűjtjük. Az adatkezelési tájékoztatót is érinti (jogász).
10. **Számla utáni lemondás:** sztornó vagy helyesbítő számla folyamata (könyvelő).

## A befejezés technikai lépései (a döntések után)
1. Szolgáltató-illesztő a `PaymentProvider` felülettel:
   - `startPayment`: a szolgáltató fizetőoldala;
   - `verifyWebhook`: aláírás-ellenőrzés.
2. Regisztrálás a `PROVIDERS` listában.
3. A „Fizetés” gomb a Rendeléseim oldalon, csak `fizetesre_var` rendelésnél.
4. Tesztelés a szolgáltató sandboxában, Preview környezetben, tesztkártyával.
5. Számlázó-illesztő az `InvoiceIssuer` felülettel; számlatábla (`invoices`: rendelés, számlaszám, kiállítás ideje). Ez
   majd új migrációval készül.
6. Az előrefizetéses kedvezmény bekapcsolása (`ONLINE_PREPAYMENT_AVAILABLE`), csak a 2–4. döntés után.

## Tesztek – `src/server/dal/__tests__/payments.test.ts` (11 teszt)
- **Szolgáltató nélkül:**
  - nem indul fizetés;
  - a webhook 503-mal válaszol, a valódi útvonalon át is, és semmi nem íródik.
- **Fizetési kérés:** a tárolt végösszeg; lemondott, fizetett, 0 Ft-os rendelésre és nem https visszatérési címre nincs kérés.
- **Tesztdublőrrel:**
  - érvénytelen aláírás → 400, nincs írás;
  - eltérő összeg vagy pénznem, ismeretlen rendelés, sikertelen fizetés → csak rögzítve;
  - pontos összeg → fizetve, naplózva;
  - ismételt esemény → nem hat;
  - második fizetés → csak rögzítve;
  - lemondott rendelés → csak rögzítve.
- **Jogosultság:** vendég, edző, konyha nem hívhatja és nem olvassa; az admin nem hívhatja; olvasni olvashat, de írni nem.
- **Admin nézet:** „nincs bekötve”, az események, a számla hiányzó feltételei.
- **Számlavázlat** (tesztértékű ÁFA-kulcsokkal, amelyek nem az étterem kulcsai):
  - hiányzó adatnál nincs vázlat, a hiány megnevezve;
  - teljes adatnál a tételek a tárolt bruttó árak;
  - eltérő végösszegnél nincs vázlat.

Futtatva PGlite-on és PostgreSQL 16-on. A migrációt (0033) meglévő adatbázison is ellenőriztük `8871d53`-ról. Az
`agora_app` nem olvashatja a táblát, az `agora_staff` olvashatja, de nem írhatja. Az `app_payment_event` függvényt az
`agora_app`, az `agora_trainer` és az `agora_kitchen` nem hívhatja.
