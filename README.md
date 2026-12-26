# Leporelo

Webová appka (PWA) pro iPhone na tvorbu navazujících carouselů na Instagram.
Fotky skládáš na jeden dlouhý pás a appka ho uloží po jednotlivých snímcích.
Běží celá v telefonu: žádný server, žádné přihlášení, funguje i offline.

## Co umí

- **víc fotek na jeden snímek:** 1–16 fotek v 87 rozvrženích, nebo automaticky podle poměru stran; mezery, okraj, rohy
- **stránky:** 1–20 snímků, přidat vlevo i vpravo, duplikovat, přesunout, smazat
- **formáty:** 3:4, 9:16, 4:5 a 1:1, na výšku i na šířku
- **nastavení fotky:** výměna, výřez s narovnáním a zrcadlením, filtry, jas, kontrast, stíny, světla, sytost, teplota,
  vinětace, rámeček, rohy, stín, krytí
- volné fotky, text a tvary přes hrany snímků, vrstvy, zpět a znovu
- náhled s přejížděním, export do JPG přes sdílení nebo stažení

## Ovládání

| Gesto | Co udělá |
| --- | --- |
| tah jedním prstem | listuje pásem; vybranou vrstvu posouvá, u fotky v rozvržení hýbe výřezem |
| dva prsty | přiblíží plátno; vybranou vrstvu zvětší a otočí |
| podržení fotky a tah | prohodí ji s jinou, i mezi snímky |
| tah za čáru mezi fotkami | změní velikost polí |
| klepnutí na vybranou | u fotky výřez, u textu úprava |
| záložka pod snímkem | klepnutí otevře nabídku, tažení snímek přesune |

## Vývoj

```sh
npm ci
npm run dev          # místní server
npm test             # jednotkové testy
npm run build        # kontrola typů a sestavení do dist/
npm run e2e          # průchod sestavenou appkou v Chromiu (nejdřív build)
npm run e2e:webkit   # volitelně totéž jádro ve WebKitu, viz hlavička souboru
npm run icons        # znovu vyrobí ikony
```

Pro `e2e` a `icons` je potřeba prohlížeč: `npx playwright install chromium`.

## Nasazení na GitHub Pages

1. Nahraj projekt do repozitáře, větev `main`.
2. V repozitáři otevři **Settings → Pages** a jako **Source** zvol **GitHub Actions**.
3. Workflow `.github/workflows/pages.yml` appku otestuje, sestaví a zveřejní.
   Pokud první běh skončil chybou dřív, než byly Pages zapnuté, spusť ho znovu
   v záložce **Actions**.

Adresa bude `https://<jméno>.github.io/<repozitář>/`. Cesty jsou relativní,
takže na názvu repozitáře nezáleží. S účtem zdarma musí být repozitář veřejný.

## Jak je to uvnitř

| Soubor | Úloha |
| --- | --- |
| `src/model.ts` | datový model a úpravy; stav se nemění na místě |
| `src/stage.ts`, `src/geometry.ts` | plátno editoru, gesta, přichytávání |
| `src/render.ts` | jediné místo, které kreslí obsah pro editor, náhled i export |
| `src/export.ts` | export: každý snímek zvlášť na jedno malé plátno |
| `src/assets.ts` | načtení fotek, náhledy a plné rozlišení |
| `src/store.ts` | IndexedDB |
| `src/grid.ts` | rozvržení fotek jako strom řádků a sloupců, automatický výběr |
| `src/ops.ts` | snímky, vkládání fotek, změna formátu |
| `src/adjust.ts` | barevné úpravy po pixelech (Safari neumí `ctx.filter`) |
| `src/sw.js`, `vite.config.ts` | offline režim a seznam souborů k uložení |

**Limity iOS.** Plátno v Safari smí mít nejvýš 16,7 Mpx. Fotky se proto ukládají
do 12,5 Mpx (fotka 12 Mpx projde beze změny), editor kreslí náhledy do 1,5 Mpx
a při exportu jsou v paměti nejvýš dvě fotky v plném rozlišení. Potřeba je iOS 16.4
nebo novější.

**Kde jsou data.** Projekty i fotky jsou jen v úložišti appky v telefonu. Smazáním
ikony z plochy se smažou taky.

Písma jsou pod licencí SIL OFL, viz `public/licence-pisem.txt`.
