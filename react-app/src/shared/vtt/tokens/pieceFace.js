import { classIcon } from '../../character/profile/classIcon.js';

// What a piece shows on its face — on the board (TokenSprite), in a preview
// (PiecePreview) and in the initiative strip alike: its picture while it has
// one that loads (`artwork`), else a party member's class icon (`ClassIcon`),
// else its initials (tokenInitials, drawn by the caller at its own size).
// `colourRing`: a party member's piece, or a picture uploaded onto a coloured
// piece, wears its colour as a thick ring.
export function pieceFace(token, { artwork = Boolean(token?.imageUrl) } = {}) {
  const character = Boolean(token?.characterId);
  return {
    artwork,
    ClassIcon: !artwork && character ? classIcon(token.className) : null,
    colourRing: character
      || (artwork && Boolean(token?.color) && Boolean(token?.imagePath || token?.imageFile)),
  };
}
