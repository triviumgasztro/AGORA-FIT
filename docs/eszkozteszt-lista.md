# Eszköz- és megjelenítési tesztlista a próbaüzemhez (H9, 2026-12-26)

Az automata ellenőrzések Chromium-**emulációban** futnak. Valódi eszközt nem helyettesítenek. Az alábbi lista azt
mutatja meg, mit kell a próbaüzem első hetében kézzel, valódi eszközön kipróbálni, és ki a felelős. Hibát a
[próbaüzemi terv](agora-fit-probauzem-terv.md) szerinti hibajegyként kell jelenteni. A jegyben szerepeljen:
- az eszköz és a böngésző;
- a képernyőkép;
- a lépések.

## Automatikusan ellenőrzött (emuláció)

| Mit | Hogyan | Eredmény |
| --- | --- | --- |
| Minden oldal 4 szerepkörrel, mobil és asztali nézetben | bejárás 390×844 (érintős, mobil) és 1280×900 felbontáson | a H12 teljes regresszióban |
| Ugyanez csökkentett mozgással | bejárás `reducedMotion: reduce` beállítással | H12 |
| Haptika | `e2e-haptic`: Pixel 7 rezgés-kémmel, iPhone 15 (rezgő API nélkül, mint Safariban), asztali, csökkentett mozgás | H12 |
| iOS beviteli nagyítás | 16 px-es mezők érintőképernyőn (`globals.css`) | stílusszabály + bejárás |
| Címkenyomtatás | `e2e-labels`: A4 (két címke egymás mellett) és címkenyomtató-mód (egy címke oldalanként), PDF-oldalszámlálással; a mód napváltáskor megmarad | 5/5 (2026-12-26) |
| Gyorsítótár és kapcsolat nélküli működés | `e2e-sw`: a böngészőben nincs személyes oldal, kapcsolat nélkül az offline oldal jelenik meg, kilépés után semmi nem olvasható, a régi verzió gyorsítótára törlődik | 5/5 (2026-12-26) |
| PWA-jegyzék | önálló (standalone) megjelenés, kezdőlap `/vezerlopult`, álló tájolás | kódban |

## Kézi ellenőrzés valódi eszközön

Jelölés: ☐ még nincs kipróbálva. A próbaüzem alatt töltendő ki: dátum, eszköz, ki próbálta, eredmény.

### iPhone (Safari, iOS 17 vagy újabb) – vendég
- ☐ Regisztráció, belépés, kérdőív. A mezőre koppintva az oldal ne nagyítson.
- ☐ Étrend, kosár, rendelés leadása; a 2 napos határidő és a 2000 Ft-os minimum üzenete olvasható.
- ☐ Lemondás az előző nap 12:00 előtt; utána a gomb helyett a tájékoztatás jelenik meg.
- ☐ Allergiák megadása; a figyelmeztetések olvashatók a kis képernyőn is.
- ☐ „Hozzáadás a főképernyőhöz”: ikon, név, indítás teljes képernyőn, a kivágás (notch) és az alsó sáv nem takar ki gombot.
- ☐ Rezgés nincs: ez **elvárt**, mert iOS-en weboldal nem rezegtethet. A kapcsoló iPhone-on nem látszik.
- ☐ Rendszerbeállítás „Mozgás csökkentése” bekapcsolva: nincs animáció, minden működik.
- ☐ Repülőgép-üzemmódban bármely oldal: az „Nincs internetkapcsolat” oldal jelenik meg, régi rendelési vagy
  allergénadat nem (2026-12-26 óta így működik).

### Android (Chrome) – vendég
- ☐ Ugyanaz, mint iPhone-on.
- ☐ Telepítés (alkalmazásként).
- ☐ **Rezgés érzete:** koppintás, siker, figyelmeztetés. Ne legyen zavaró, ne legyen dupla. A kapcsolóval kikapcsolható.
- ☐ „Animációk eltávolítása” (akadálymentesség) bekapcsolva: nincs animáció.
- ☐ Kis képernyő (360 px széles) és nagy betűméret (rendszer-betűméret 130%): nincs levágott gomb vagy szöveg.

### Tablet – edző és konyha
- ☐ Edzői felület: vendégeim, étrend-szerkesztő élő tápértékkel, meghívó, rendelések.
- ☐ Konyhai napi lista, csomagolási lista, címkék álló és fekvő helyzetben.
- ☐ **Megfigyelés:** a telepített alkalmazás (PWA) a jegyzék szerint **álló** tájolású. Ezért fekvő tabletre telepítve
  elforgatva jelenhet meg. Böngészőfülben nincs ilyen korlát. **Döntés kell:** a konyha böngészőből használja-e, vagy
  változzon a tájolás. Ez a jóváhagyott beállítás megváltoztatása lenne, ezért nem módosítottam.

### Asztali gép (Chrome, Edge, Firefox, Safari) – admin
- ☐ Rendeléskezelés: visszaigazolás, napi lemondás, visszatartott tételek, visszatérítés előkészítése.
- ☐ Receptek, alapanyagok, kalkuláció, verziók; árazás; kedvezmények; napló; megőrzés.
- ☐ „Online fizetés és számla” blokk: azt kell mutatnia, hogy nincs bekötve, és mi hiányzik.
- ☐ Nyomtatás: csomagolási lista és címkék A4-re.

### Konyhai kijelző (monitor vagy tablet, 1–2 m távolságból)
- ☐ A napi lista olvasható: étel, adagszám, visszatartott tételek jelzése.
- ☐ A „nincs felmérve” és az allergénjelzések távolról is észrevehetők.
- ☐ Kesztyűben vagy nedves kézzel is eltalálhatók a gombok (lapozás napok között).
- ☐ A képernyő nem lép ki magától munka közben. A munkamenet hosszát a próbaüzemben kell figyelni.

### Címkenyomtató
**Két nyomtatási mód** a `/konyha/cimkek` oldalon:
- **A4** (alapértelmezett, változatlan): két címke egymás mellett, irodai nyomtatóra.
- **Címkenyomtatóra** (`?elrendezes=egyenkent`): egy címke oldalanként, margó és keret nélkül. Napváltáskor megmarad.

**Mért címkehossz** a mostani címketartalommal:
- 62 mm szélességnél kb. 95–115 mm;
- 100 mm szélességnél kb. 74–83 mm.

Ezért:
- ☐ **Döntés: címkenyomtató és címkeméret.**
  - 62 mm-es **végtelenített tekercs** automatikus hosszal: emulációban 200 mm-es lapon 5 címke = 5 oldal.
  - **100×150 mm-es** címke: emulációban 5 címke = 5 oldal.
  - **62×100 mm-es stancolt címkére a mostani tartalom nem fér rá**: 5 címkéből 9 oldal lenne.

  A betűméretet nem csökkentettem, mert a címke élelmiszer-biztonsági tájékoztatás.
- ☐ **Nyomtatóillesztő beállítása:** papírméret = címkeméret, margó 0, fejléc és lábléc ki, méretarány 100%.
- ☐ **Próbanyomat egy valódi napra:**
  - minden adagnak egy címke;
  - az allergének félkövérek;
  - a „Keresztszennyezési kockázat: nincs felmérve” sor olvasható;
  - a tárolási és fogyaszthatósági sor kitölthető.
- ☐ **Hőpapír tartóssága:** hűtőben, páralecsapódás mellett. Ha elmosódik, más címkeanyag kell.

## Nem ellenőrizhető innen
- Valódi rezgés és annak erőssége.
- Valódi nyomtató, illesztőprogram és papír.
- Hálózat nélküli viselkedés valódi mobilhálózaton.
- Képernyőolvasó (VoiceOver, TalkBack): a próbaüzem alatt legalább egy rendelés végigvitele javasolt.
