import { classIcon } from '../../character/profile/classIcon.js';
import { VTT_COLORS, vttAlpha } from '../colors.js';
import { OPACITY } from '../../ui/colors.js';

// What a piece shows on its face — on the board (TokenSprite), in a preview
// (PiecePreview) and in the initiative strip alike. `artwork`: it has a picture
// that loads; without one, a party member shows their class icon
// (`ClassIcon`), anything else its initials (tokenInitials, drawn by the
// caller at its own size). `fill`: the disc behind the face — none behind a
// picture (it would show through a bestiary token's transparent corners),
// else the piece's colour. `ringColor`: a party member's piece, or a picture
// uploaded onto a coloured piece, wears its colour as a thick ring; null
// without one.
export function pieceFace(token, { artwork = Boolean(token?.imageUrl) } = {}) {
  const character = Boolean(token?.characterId);
  const ring = character
    || (artwork && Boolean(token?.color) && Boolean(token?.imagePath || token?.imageFile));
  return {
    ClassIcon: !artwork && character ? classIcon(token.className) : null,
    fill: artwork ? 'transparent' : (token?.color || 'secondary.main'),
    ringColor: ring ? (token?.color || vttAlpha(VTT_COLORS.black, OPACITY.strong)) : null,
  };
}
