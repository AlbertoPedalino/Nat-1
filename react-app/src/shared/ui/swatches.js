// The colours offered wherever someone picks one for a person or a piece:
// player colours, combat labels, imported tokens, icon colours. One set, so a
// player, their label and their token can match, and every list starts from
// the same hues. Bright enough to read on the dark board, far enough apart to
// tell twelve combatants apart. Colours already saved stay as they were.
export const SWATCH_COLORS = Object.freeze([
  '#d4574e', // red
  '#4f8fd6', // blue
  '#55b06d', // green
  '#d9b24c', // gold
  '#9d6fd0', // purple
  '#3fb8ad', // teal
  '#e07f3c', // orange
  '#d65f9e', // pink
  '#4cc0dc', // cyan
  '#9cc24a', // lime
  '#a87a4f', // brown
  '#8f9aa8', // slate
]);

// A swatch of its own for each name, the same every time: a creature keeps its
// colour across imports, and one typed in by hand starts from it.
export function colorForName(name) {
  const text = String(name || '');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 100000;
  }
  return SWATCH_COLORS[hash % SWATCH_COLORS.length];
}
