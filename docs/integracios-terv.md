# Integrációs terv – 2. fázis (javaslat, jóváhagyásra)

Ez a dokumentum javaslat. Adatbázis- és fizetési integráció csak a jóváhagyás után készül.

## 1. Adatbázis és backend

**Javaslat:** PostgreSQL (EU-régiós menedzselt szolgáltatás, pl. Neon / Supabase Frankfurt) + Prisma ORM, Next.js
Server Actions és Route Handlerek.

Fő táblák:

- `customers` – ügyfél, elérhetőség, hozzájárulások (időbélyeggel)
- `trainers` – személyi edzők, ajánlói kód
- `diets` – feltöltött étrend: eredeti fájl hivatkozása, státusz (`feltoltve → kinyerve → ellenorizve → jovahagyva`),
  érvényesség
- `diet_items` – nap, étkezés, élelmiszer, **pontos mennyiség és mértékegység**, forrás (melyik oldal/sor),
  ki és mikor ellenőrizte
- `foods` – tápérték-katalógus (100 g-ra)
- `orders`, `order_days`, `order_meals` – heti rendelés; a rendelés pillanatában **pillanatképet** mentünk az étrend
  tételeiről, így egy későbbi étrendcsere nem írja át a már leadott rendelést
- `delivery_preferences`, `payments`

Elvek: a végleges árat mindig a szerver számolja; a kedvezmény egyetlen mező a rendelésen (adatbázis-szinten sem
vonható össze); a `diet_items` sorait az ügyfél nem szerkesztheti.

## 2. Hitelesítés

Auth.js (NextAuth) e-mail + jelszó és/vagy magic link; jelszó argon2 hash-sel; munkamenet HTTP-only cookie-ban.

## 3. Étrend-feltöltés és AI-kinyerés

1. Fájl feltöltése EU-régiós objektumtárba (S3-kompatibilis), titkosítva, előre aláírt URL-lel.
2. Kinyerés: dokumentum → strukturált JSON (nap, étkezés, élelmiszer, mennyiség, egység) egy LLM-mel, szigorú sémával.
   A modell csak **kiolvas**, nem javasol és nem helyettesít.
3. Minden tétel mellé forráshivatkozás kerül; a bizonytalan tételeket megjelöljük.
4. **Kötelező emberi ellenőrzés** (étterem munkatársa), majd ügyfél-jóváhagyás. Jóváhagyás nélkül nem lehet rendelni.

Az étrend egészségügyi adat (GDPR 9. cikk): kifejezett hozzájárulás (a regisztrációs űrlapon már szerepel),
adatfeldolgozói szerződés az AI-szolgáltatóval, EU-s adattárolás, megőrzési idő meghatározása.

## 4. Fizetés

**Javaslat:** Stripe (Checkout / Payment Element) vagy magyar alternatívaként Barion / SimplePay.

- Előre fizetett heti rendelés: a teljes heti összeg kifizetése a véglegesítéskor (ezért jár a 10%).
- Egyéb esetben: fizetés átvételkor vagy heti számla – az étterem döntése szerint.
- A fizetés állapotát kizárólag a szolgáltató aláírt webhookja alapján rögzítjük.
- Számlázás: Számlázz.hu vagy Billingo API, NAV online számla megfelelés.

## 5. Nyitott kérdések az étterem felé

- Végleges árak, szállítási díj, szállítási zóna és idősávok
- Rendelési határidő, ünnepnapi zárva tartás
- Edzői ajánlói kódok kiadása és kezelése
- Fizetési szolgáltató és számlázó program választása
