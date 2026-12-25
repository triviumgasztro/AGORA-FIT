# Tartalombiztonsági szabályzat (CSP) – 2026-12-25

## Röviden

Minden oldal szigorú, **nonce-alapú script-CSP**-vel megy ki.
- Csak az oldal saját, az adott kéréshez kiadott nonce-szal ellátott scriptjei futnak.
- Befecskendezett `<script>`, inline eseménykezelő (`onerror=…`), `javascript:` link és idegen domainről töltött script nem fut.
- A beágyazás tiltott, és minden más erőforrás is csak a saját domainről jöhet.

Forrás: a Next.js 16 saját útmutatója (`node_modules/next/dist/docs/app/guides/content-security-policy.md`).

## A szabályzat

`src/lib/csp.ts` (`contentSecurityPolicy`), a `src/proxy.ts` minden oldalkérésnél új nonce-szal teszi fel:

| Direktíva | Érték | Miért |
|---|---|---|
| `default-src` | `'self'` | Minden, amit külön nem engedünk: csak a saját domainről. |
| `script-src` | `'self' 'nonce-…' 'strict-dynamic'` | Csak a nonce-os (Next.js által jelölt) scriptek. Nincs `unsafe-inline` és nincs `unsafe-eval` (fejlesztői módban az `unsafe-eval` a React hibakereséséhez kell, élesben nincs). |
| `style-src` | `'self' 'unsafe-inline'` | **Tudatos kivétel.** A felület React `style={…}` attribútumokat használ (folyamatjelzők, animációk késleltetése); attribútumra nonce nem tehető. Befecskendezett CSS-sel kód nem futtatható; a script-szabály ettől függetlenül érvényes. |
| `img-src` | `'self' data: blob:` | Saját képek, a generált ikonok. |
| `font-src` | `'self'` | A betűket a `next/font` a saját domainről szolgálja ki. |
| `connect-src`, `manifest-src`, `worker-src` | `'self'` | Server actionök, manifest, service worker. |
| `frame-src` | `'none'` | Nem ágyazunk be semmit. |
| `frame-ancestors` | `'none'` | Minket sem ágyazhat be senki (clickjacking). |
| `object-src` | `'none'` | Nincs plugin. |
| `base-uri`, `form-action` | `'self'` | Nem téríthető el a relatív URL-ek alapja és az űrlapok célja. |
| `upgrade-insecure-requests` | csak https-en | A véletlen http-kéréseket a böngésző https-re emeli. |

A statikus fájlok (`/_next/static`, ikonok, képek, `sw.js`, manifest) nem mennek át a proxyn. Ezek a korábbi, egyszerűbb fejléceket kapják (`next.config.ts`), a `sw.js` a sajátját (`default-src 'self'; script-src 'self'`).

## Ennek ára

- **Minden oldal kérésenként renderelődik** (`src/app/layout.tsx`: `await connection()`).
  - Előtte az `/`, az `/aszf`, az `/adatkezeles`, az `/offline` és az `/elfelejtett-jelszo` statikus volt. A többi oldal eddig is dinamikus volt (bejelentkezés).
  - A Next.js útmutatója szerint nonce csak kérésenként renderelt oldalon lehet.
  - Hatás: ezek a nyilvános oldalak nem a CDN gyorsítótárából jönnek. A szerver-render kicsi, de mérhető többletterhelés.
- **`'strict-dynamic'`:** a már megbízható (nonce-os) script által létrehozott scriptek is futhatnak (így tölti be a Next.js a saját darabjait).
  - Ez a Google és a Next.js ajánlott „strict CSP” mintája.
  - Ellene akkor nem véd, ha a támadó **már futtat** kódot az oldalon. Ezt a többi védelem előzi meg: React-escapelés, nincs `dangerouslySetInnerHTML`, nincs `eval`.

## Ellenőrzés

- **Unit-teszt:** `src/lib/__tests__/csp.test.ts` (4 teszt).
  - A script-direktíva pontos alakja: nincs `unsafe-inline` és `unsafe-eval`.
  - Minden más a saját domainről.
  - Az `unsafe-eval` csak fejlesztői módban szerepel.
  - A nonce minden kéréshez új: 1000-ből 1000 különböző, 128 bit.
- **E2E:** `e2e-csp.mjs` a buildelt alkalmazáson, 6/6.
  - Fejléc 9 oldalon, köztük a belépés nélküli átirányításon: oldalanként új nonce, és minden `<script>` tag hordozza.
  - **Szimulált tárolt/visszatükrözött XSS:** a szerver válaszába nonce nélküli `<script>`, idegen script, `onerror` és `javascript:` link kerül, később `innerHTML`-lel is. Egyik sem fut; a böngésző 5 tiltást jelez; az oldal működik.
  - Vendég (telefon, 10 oldal), admin, edző és konyha (17 oldal): **nincs CSP-sértés**; a hidratálás, a service worker és a server action működik.
- **Teljes E2E-sor** az új CSP-vel: 17 csomag, 210 OK sor. Egyetlen eltérés volt: az `e2e-demo` beégetett 44 850 Ft-os összege. Ezt a G1 szándékos demójavítása avult el, nem a CSP; az ellenőrzés most az adatbázisból olvassa az összeget.

## Preview

A Preview-környezet ellenőrzését a `docs/regresszio-2026-12-25.md` írja le, a hozzáférés korlátaival együtt.
