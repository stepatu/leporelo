/** Barvy, které se kreslí do plátna. Stejné hodnoty má `:root` ve style.css. */
export const INK = '#24134F';
export const ACCENT = '#DE3718';
export const PAPER = '#FBFAFD';
export const ink = (a: number): string => `rgba(36,19,79,${a})`;
/** poloprůhledný podklad, kterým se tlumí neaktivní části */
export const veil = (a: number): string => `rgba(219,218,223,${a})`;
/** odstíny polí v nabídce rozvržení */
export const SHADES = ['#3A1D8A', '#7C54F0', '#5B34C9', '#9C7BFA', '#BBA6FF'];
/** prázdná pole na snímku */
export const TINTS = ['#B4ABD6', '#A296CE', '#C5BDE2', '#978AC6', '#BAB1DB', '#A9A0D0'];
