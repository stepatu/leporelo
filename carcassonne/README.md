# Počítadlo Carcassonne

Webová appka na počítání bodů při hře Carcassonne. Nezhasíná displej, funguje bez internetu
a všechno si ukládá jen v telefonu.

- cesty, města s erby, kláštery a zahrady, louky, dokončené i nedokončené
- rozšíření Hostince a katedrály, Kupci a stavitelé, starší pravidlo pro město ze 2 dílků
- průběh hry v grafu, body podle staveb, dohrané partie a výhry

## Nasazení

Nic se nesestavuje. V repozitáři **Settings → Pages**, **Deploy from a branch**, větev `main`, složka `/ (root)`.

## Soubory

| Soubor | Úloha |
| --- | --- |
| `index.html` | celá appka: vzhled, pravidla, ukládání do `localStorage` |
| `sw.js` | offline režim; při změně ikon nebo písem zvyš číslo v `CACHE` |
| `manifest.webmanifest`, `ikona*` | ikona a název na ploše |
| `pisma/` | Archivo, licence SIL OFL 1.1 |

Displej drží Screen Wake Lock. Na iPhonu z ikony na ploše funguje od iOS 18.4, v Safari od 16.4.
