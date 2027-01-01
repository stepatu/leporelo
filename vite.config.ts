import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Po sestavení doplní do sw.js seznam všech souborů a otisk verze. */
function offline(): Plugin {
  return {
    name: 'leporelo-offline',
    apply: 'build',
    generateBundle(_, bundle) {
      const pub: string[] = [];
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (p === join('public', 'carcassonne')) continue; // samostatná appka, ukládá si soubory sama
          if (statSync(p).isDirectory()) walk(p);
          else pub.push(relative('public', p).replaceAll('\\', '/'));
        }
      };
      walk('public');
      const hash = createHash('sha256');
      for (const f of pub.sort()) hash.update(f).update(readFileSync(join('public', f)));
      for (const [name, item] of Object.entries(bundle).sort(([a], [b]) => (a < b ? -1 : 1))) {
        hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
      }
      const files = [...new Set([...Object.keys(bundle), ...pub, 'index.html'])]
        .filter((f) => !/\.(map|txt)$/.test(f) && f !== '.nojekyll').sort();
      const template = readFileSync('src/sw.js', 'utf8');
      hash.update(template);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
          .replace("['__FILES__']", JSON.stringify(files)),
      });
    },
  };
}

export default defineConfig({
  // relativní cesty: funguje na https://jmeno.github.io/cokoliv/ bez nastavování
  base: './',
  build: { target: 'es2021', assetsInlineLimit: 0 },
  plugins: [offline()],
});
