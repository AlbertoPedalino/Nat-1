import { Box, Button, Stack, Tooltip } from '@mui/material';
import { gridCellWord } from '../../../shared/vtt/map/hexGeometry.js';
import Caption from '../../../shared/ui/Caption.jsx';
import SpinField, { spinFieldGridSx } from '../../../shared/ui/SpinField.jsx';

// The scene panel's Play area section: the part of the scene the players
// receive; outside it is staging.

export function playAreaSummary(scene) {
  const cellPlural = gridCellWord(scene.grid.shape, { plural: true });
  return scene.playArea ? `${scene.playArea.w} × ${scene.playArea.h} ${cellPlural}` : 'Whole scene';
}

export function PlayAreaControls({ scene, busy, onPlayAreaChange, onFitPlayArea }) {
  return (
    <>
      <Caption>
        Outside it is staging: the players never receive what stands there.
      </Caption>
      {scene.playArea ? (
        <>
          {/* Two by two, where it starts over how big it is: four in a row
              ran past the panel's edge. */}
          <Box sx={spinFieldGridSx(2)}>
            {['x', 'y', 'w', 'h'].map((key) => (
              <SpinField
                key={key}
                label={key.toUpperCase()}
                value={scene.playArea[key]}
                onChange={(typed) => onPlayAreaChange({ ...scene.playArea, [key]: Number(typed) })}
              />
            ))}
          </Box>
          <Stack spacing={0.5}>
            <Button
              size="small"
              variant="outlined"
              fullWidth
              disabled={busy || scene.shownImage !== 'map'}
              onClick={onFitPlayArea}
            >
              Refit to the map
            </Button>
            <Button size="small" variant="outlined" fullWidth disabled={busy} onClick={() => onPlayAreaChange(null)}>
              Use the whole scene
            </Button>
          </Stack>
        </>
      ) : (
        // Sized from the picture on screen, so it has to be the battlemap:
        // fitted while the background is up it would take that one's shape.
        <Tooltip
          title={scene.shownImage !== 'map'
            ? 'Switch to the battlemap first — the play area is measured from the picture on screen.'
            : ''}
        >
          <span>
            <Button
              size="small"
              variant="outlined"
              fullWidth
              disabled={busy || scene.shownImage !== 'map'}
              onClick={onFitPlayArea}
            >
              Limit to the map
            </Button>
          </span>
        </Tooltip>
      )}
    </>
  );
}
