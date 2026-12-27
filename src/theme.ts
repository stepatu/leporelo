/** Barvy, které se kreslí do plátna. Stejné hodnoty má `:root` ve style.css. */
export const INK = '#3A3350';
/** linky výběru a drobné značky */
export const ACCENT = '#C8664F';
/** plochy tlačítek, píše se na ně tmavě */
export const SOFT = '#F1C3B4';
export const PAPER = '#FDFCFE';
export const ink = (a: number): string => `rgba(58,51,80,${a})`;
/** poloprůhledný podklad, kterým se tlumí neaktivní části */
export const veil = (a: number): string => `rgba(240,238,242,${a})`;
/** odstíny polí v nabídce rozvržení: skoro šedé, liší se jen světlostí */
export const SHADES = ['#C3BECD', '#DBD7E2', '#CDC9D6', '#E4E1E9', '#D3CFDB'];
/** prázdná pole na snímku */
export const TINTS = ['#D5D1DE', '#CAC5D5', '#DFDCE6', '#C6C1D1', '#D9D5E1', '#CFCBD9'];
