# Švenk

Webová appka (PWA) pro iPhone na tvorbu navazujících carouselů na Instagram.
Fotky skládáš na jeden dlouhý pás a appka ho uloží po jednotlivých snímcích.
Běží celá v telefonu: žádný server, žádné přihlášení, funguje i offline.

## Co umí

- **fotky i videa v jednom rozvržení:** 1–16 záběrů v 87 rozvrženích, nebo automaticky podle poměru stran; mezery, okraj, rohy
- **video:** střih, zvuk, stejné úpravy a efekty jako u fotky; snímek s videem se uloží jako MP4, ostatní jako JPG
- **Reel:** všechny snímky za sebou v jednom videu 9:16, přechod švenkem, prolnutím nebo střihem
- **šablony:** osm hotových carouselů a stories, vlastní projekt jde uložit jako šablonu bez fotek
- **rámečky k fotkám:** okraje filmu s perforací i bez ní, krémové a bílé okraje, instantní fotky, diapozitiv, datum a čas vyfocení
- **kopírování vzhledu:** filtr, úpravy, efekty a rámeček jedné fotky se klepnutím přenesou na další, i do jiného projektu
- **okraj kolem fotek:** každé rozvržení jde do kraje, s okrajem, vzdušně, nebo s řádkem na popisek
- **text:** píše se přímo na snímku, 26 písem v pěti skupinách, podklad a barevný stín
- **tvary:** srdce, hvězdičky, kresby od ruky a moderní tvary
- **náhled Story a Reelu** ukazuje, kde obraz zakryje ovládání Instagramu
- **stránky:** 1–20 snímků, přidat vlevo i vpravo, duplikovat, přesunout, smazat
- **formáty:** 3:4, 9:16, 4:5 a 1:1, na výšku i na šířku
- **filtry s intenzitou:** filmové (35 mm, Zlatý, Portrét, Chrom, Negativ, Noc 800, Analog, Vintage…), čisté a černobílé
- **úpravy a efekty:** jas, kontrast, stíny, světla, sytost, teplota, vyblednutí; rozmazání, zrno, škrábance, prach, prosvícení, vinětace
- výměna, výřez s narovnáním a zrcadlením, rámeček, rohy, stín, krytí
- volné fotky, text a tvary přes hrany snímků, vrstvy, zpět a znovu
- náhled s přejížděním; export v šířce 720, 1080 nebo 2160 px přes sdílení nebo stažení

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
npm run e2e          # průchod sestavenou appkou v Chromiu (nejdřív build); s CHROME=cesta i video v H.264
                     # jen část: npm run e2e -- core editing layouts analog vp9 h264 reel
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
| `src/adjust.ts` | filtry a barevné úpravy po pixelech (Safari neumí `ctx.filter`) |
| `src/develop.ts`, `src/effects.ts` | rozmazání, zrno, škrábance, prach, prosvícení |
| `src/frames.ts`, `src/templates.ts`, `src/edges.ts` | rámečky k fotkám, šablony a okraj kolem rozvržení |
| `src/video.ts` | čtení videa a výroba MP4 přes WebCodecs (knihovna Mediabunny), načítá se až s prvním videem |
| `src/players.ts` | živé přehrávání videí v editoru a náhledu |
| `src/sw.js`, `vite.config.ts` | offline režim a seznam souborů k uložení |

**Limity iOS.** Plátno v Safari smí mít nejvýš 16,7 Mpx. Fotky se proto ukládají
do 12,5 Mpx (fotka 12 Mpx projde beze změny), editor kreslí náhledy do 1,5 Mpx
a při exportu jsou v paměti nejvýš dvě fotky v plném rozlišení. Potřeba je iOS 16.4
nebo novější.

**Video.** Skládá se v telefonu, potřebuje iOS 16.4 (převod jiného zvuku než AAC iOS 26). Jeden klip má nejvýš
60 sekund, delší Instagram v carouselu nevezme. Zvuk má na snímku jedno video.
Z náročných záznamů (4K, 60 fps, HDR) si appka na pozadí vyrobí kopii ve Full HD (`src/light.ts`): přehrává se
plynule a export z ní čte, kdykoli na snímek stačí. Když skládání selže, zopakuje se úsporněji.

**Kde jsou data.** Projekty i fotky jsou jen v úložišti appky v telefonu. Smazáním
ikony z plochy se smažou taky, proto má úvodní obrazovka zálohu do souboru
(`src/backup.ts`): obyčejný ZIP s fotkami, videi a `svenk.json`, velké zálohy po částech.

**Počítadlo Carcassonne.** Ve složce `public/carcassonne` je samostatná appka na počítání bodů, na webu
pod `…/<repozitář>/carcassonne/`. Nezhasíná displej a má vlastní offline režim, se Švenkem nic nesdílí.

Písma jsou pod licencí SIL OFL, Mediabunny pod MPL 2.0, viz `public/licence-pisem.txt`.
