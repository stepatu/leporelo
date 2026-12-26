# Leporelo

Webová appka (PWA) pro iPhone na tvorbu navazujících carouselů na Instagram.
Fotky skládáš na jeden dlouhý pás a appka ho uloží po jednotlivých snímcích.
Běží celá v telefonu: žádný server, žádné přihlášení, funguje i offline.

## Co umí

- pás o 2–20 snímcích, formát 4:5 (1080 × 1350) nebo 1:1 (1080 × 1080)
- víc fotek z galerie najednou, posun, zvětšení a otočení prsty, výřez uvnitř rámečku
- fotky, text i tvary můžou přesahovat přes hrany snímků
- vrstvy dopředu, dozadu, duplikovat, smazat; zpět a znovu
- text v osmi písmech s češtinou, barva pozadí, šest šablon
- náhled s přejížděním, export do JPG přes sdílení nebo stažení

## Ovládání

| Gesto | Co udělá |
| --- | --- |
| tah jedním prstem | listuje pásem; u vybrané vrstvy ji posouvá |
| dva prsty | přiblíží plátno; vybranou vrstvu zvětší a otočí |
| klepnutí | vybere vrstvu, prázdný rámeček otevře galerii |
| další klepnutí na vybranou | u fotky výřez, u textu úprava |
| tažení po dolním přehledu | rychlý přesun po pásu |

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
| `src/templates.ts` | šablony jako funkce počtu snímků a formátu |
| `src/sw.js`, `vite.config.ts` | offline režim a seznam souborů k uložení |

**Limity iOS.** Plátno v Safari smí mít nejvýš 16,7 Mpx. Fotky se proto ukládají
do 12,5 Mpx (fotka 12 Mpx projde beze změny), editor kreslí náhledy do 1,5 Mpx
a při exportu jsou v paměti nejvýš dvě fotky v plném rozlišení. Potřeba je iOS 16.4
nebo novější.

**Kde jsou data.** Projekty i fotky jsou jen v úložišti appky v telefonu. Smazáním
ikony z plochy se smažou taky.

Písma jsou pod licencí SIL OFL, viz `public/licence-pisem.txt`.
