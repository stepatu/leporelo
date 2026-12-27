/** Barvy, které se kreslí do plátna. Stejné hodnoty má `:root` ve style.css. */
export const INK = '#EFEBF6';
/** tmavé písmo a kresba na světlém: na snímku a na barevných tlačítkách */
export const DARK = '#1B1622';
/** lila: výběr, vodicí čáry a hlavní tlačítka */
export const ACCENT = '#C9BAEC';
export const PAPER = '#201D28';
export const ink = (a: number): string => `rgba(239,235,246,${a})`;
export const dark = (a: number): string => `rgba(27,22,34,${a})`;
/** poloprůhledný podklad, kterým se tlumí neaktivní části */
export const veil = (a: number): string => `rgba(22,20,27,${a})`;
/** odstíny polí v nabídce rozvržení, liší se jen světlostí */
export const SHADES = ['#6B6772', '#494651', '#5A5762', '#3F3C47', '#524E59'];
/** prázdná pole na snímku */
export const TINTS = ['#D5D1DE', '#CAC5D5', '#DFDCE6', '#C6C1D1', '#D9D5E1', '#CFCBD9'];
