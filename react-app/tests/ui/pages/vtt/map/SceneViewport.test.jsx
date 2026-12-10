import { useState } from 'react';
import { ThemeProvider } from '@mui/material';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, vi } from 'vitest';
import SceneViewport from '../../../../../src/pages/vtt/map/SceneViewport.jsx';
import TokenMenu from '../../../../../src/pages/vtt/tokens/TokenMenu.jsx';
import { theme } from '../../../../../src/app/theme.js';
import { PIECE_POINTER_DRAG_EVENT } from '../../../../../src/pages/vtt/tokens/PiecePreview.jsx';
import HexGrid from '../../../../../src/pages/vtt/map/HexGrid.jsx';
import SquareGrid from '../../../../../src/pages/vtt/map/SquareGrid.jsx';
import { createFog } from '../../../../../src/shared/vtt/map/fog.js';

beforeAll(() => {
  // jsdom does not ship PointerEvent, while the real browser does. Using its
  // mouse-event shape gives pointer handlers the button coordinates they read.
  window.PointerEvent = MouseEvent;
});

function renderLaserViewport(onLaser) {
  const rendered = render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      paintMode="laser"
      onLaser={onLaser}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );

  return {
    ...rendered,
    viewport: screen.getByText('Upload a map image to start building this scene.').parentElement,
  };
}

test('the space around a battlemap is the same black as covered fog', () => {
  const { viewport } = renderLaserViewport(vi.fn());

  expect(viewport).toHaveStyle({ backgroundColor: '#000000' });
});

test.each([false, true])('all party pieces paint above fog while monsters stay hidden (projector: %s)', (projector) => {
  const { container } = render(<SceneViewport
    scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
    tokens={[
      { id: 'mine', label: 'My hero', characterId: 'hero', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 },
      { id: 'other', label: 'Other hero', characterId: 'other', layer: 'tokens', x: 2, y: 1, w: 1, h: 1 },
      { id: 'monster', label: 'Goblin', layer: 'tokens', x: 3, y: 1, w: 1, h: 1 },
    ]}
    canMove={(token) => !projector && token.id === 'mine'}
    canSeeThroughFog={projector ? undefined : (token) => token.id === 'mine'}
    cameraLocked={projector}
    fog={createFog(6, 5, 1)}
    fogOnTop
    fogOpacity={1}
  />);
  const fog = container.querySelector('[data-fog-layer="public"]');
  expect(screen.queryByRole('button', { name: 'Goblin' })).not.toBeInTheDocument();
  for (const name of ['My hero', 'Other hero']) {
    const piece = screen.getByRole('button', { name }).parentElement;
    expect(Number(getComputedStyle(piece).zIndex)).toBeGreaterThanOrEqual(Number(getComputedStyle(fog).zIndex));
    expect(fog.compareDocumentPosition(piece) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
});

test.each([false, true])('public atmosphere stays above fog and below the laser (camera locked: %s)', async (cameraLocked) => {
  // Exercise the static fallback too: it must have the same stacking behavior
  // as the WebGL surface on machines without GPU rendering.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const { container } = render(
    <SceneViewport
      scene={{ grid: { size: 40, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      canMove={() => false}
      fog={createFog(40, 40)}
      fogOnTop
      fogOpacity={1}
      cameraLocked={cameraLocked}
      atmosphere={{ type: 'rain', intensity: 0.8 }}
      drawings={[]}
      lasers={[{ id: 'gm-laser', x: 1, y: 1, label: 'GM' }]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const fog = container.querySelector('[data-fog-layer="public"]');
  const weather = container.querySelector('[data-atmosphere-overlay="rain"]');
  const laser = container.querySelector('[data-remote-laser="true"]').parentElement;
  await waitFor(() => expect(weather.tagName).toBe('DIV'));

  const paintsAbove = (front, back) => {
    const frontLayer = Number(getComputedStyle(front).zIndex) || 0;
    const backLayer = Number(getComputedStyle(back).zIndex) || 0;
    return frontLayer > backLayer || (frontLayer === backLayer
      && Boolean(back.compareDocumentPosition(front) & Node.DOCUMENT_POSITION_FOLLOWING));
  };
  expect(paintsAbove(weather, fog)).toBe(true);
  expect(paintsAbove(laser, weather)).toBe(true);
  expect(weather).toHaveStyle({ pointerEvents: 'none' });
  expect(screen.getByRole('button', { name: 'Fullscreen map' })).toBeEnabled();
});

test.each(['reveal', 'hide'])('the %s brush joins fast diagonal moves and resets between strokes', (paintMode) => {
  const onPaint = vi.fn();
  const onPaintEnd = vi.fn();
  render(
    <SceneViewport
      scene={{ grid: { size: 40, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      canMove={() => false}
      fog={createFog(40, 40)}
      paintMode={paintMode}
      brushSize={1}
      onPaint={onPaint}
      onPaintEnd={onPaintEnd}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  fireEvent.pointerDown(viewport, { button: 0, clientX: 25, clientY: 25 });
  fireEvent.pointerMove(viewport, { clientX: 185, clientY: 185 });
  const [cells, revealed] = onPaint.mock.calls.at(-1);
  expect(revealed).toBe(paintMode === 'reveal');
  for (let index = 2; index <= 18; index += 1) {
    expect(cells).toContainEqual({ col: index, row: index });
  }
  fireEvent.pointerUp(viewport, { clientX: 185, clientY: 185 });
  expect(onPaintEnd).toHaveBeenCalledOnce();
  fireEvent.pointerDown(viewport, { button: 0, clientX: 325, clientY: 25 });
  const [newStroke] = onPaint.mock.calls.at(-1);
  expect(newStroke).toContainEqual({ col: 32, row: 2 });
  expect(newStroke).not.toContainEqual({ col: 25, row: 10 });
});

test.each(['reveal', 'hide'])('fractional %s brushes shrink both the preview and the painted area', (paintMode) => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const onPaint = vi.fn();
  const props = {
    scene: { grid: { size: 40, offsetX: 0, offsetY: 0, visible: false }, playArea: null },
    imageUrl: null,
    tokens: [],
    canMove: () => false,
    fog: createFog(40, 40),
    paintMode,
    onPaint,
    drawings: [],
    lasers: [],
    rollBubbles: [],
    diceThrows: [],
  };
  const { container, rerender } = render(<SceneViewport {...props} brushSize={1} />);
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const painted = [];
  for (const [brushSize, diameter, cellCount] of [[1, 40, 13], [0.5, 20, 5], [0.25, 10, 1]]) {
    rerender(<SceneViewport {...props} brushSize={brushSize} />);
    fireEvent.pointerMove(viewport, { clientX: 25, clientY: 25 });
    expect(container.querySelector('[data-brush-preview]')).toHaveStyle({ width: `${diameter}px`, height: `${diameter}px` });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 25, clientY: 25 });
    const [cells, revealed] = onPaint.mock.calls.at(-1);
    expect(revealed).toBe(paintMode === 'reveal');
    expect(cells).toHaveLength(cellCount);
    expect(cells).toContainEqual({ col: 2, row: 2 });
    painted.push(cells);
    fireEvent.pointerUp(viewport, { clientX: 25, clientY: 25 });
  }
  expect(painted[0]).toEqual(expect.arrayContaining(painted[1]));
  expect(painted[1]).toEqual(expect.arrayContaining(painted[2]));

  // Old one-cell-per-square fog cannot paint a fraction of its stored cell.
  rerender(<SceneViewport {...props} fog={createFog(10, 10, 1)} brushSize={0.5} />);
  expect(container.querySelector('[data-brush-preview]')).toHaveStyle({ width: '40px', height: '40px' });
});

test('the square grid stays aligned to cell coordinates at fractional zoom', () => {
  const { container } = render(
    <SquareGrid
      grid={{ size: 50, offsetX: 10, offsetY: 20 }}
      view={{ x: 3, y: 4, zoom: 1.125 }}
      viewportSize={{ width: 400, height: 300 }}
      lineColor="#3aa0ff40"
      lineWidth={3}
    />,
  );

  const path = container.querySelector('[data-square-grid] path');
  // Origin: offset * zoom + pan. The next lines use exactly the same scaled
  // cell step as a token at column/row 1, including a non-integer zoom.
  expect(path.getAttribute('d')).toContain('M14.25 0V300');
  expect(path.getAttribute('d')).toContain('M70.5 0V300');
  expect(path.getAttribute('d')).toContain('M0 26.5H400');
  expect(path).toHaveAttribute('stroke', '#3aa0ff40');
  expect(path).toHaveAttribute('stroke-width', '3');
});

test('the selected laser follows pointer movement without a click', () => {
  const onLaser = vi.fn();
  const { viewport } = renderLaserViewport(onLaser);

  fireEvent.pointerMove(viewport, { clientX: 80, clientY: 60, pointerId: 1 });

  expect(onLaser).toHaveBeenCalledOnce();
  expect(onLaser).toHaveBeenCalledWith(expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }));
});

test('the local laser keeps following pointer frames between throttled broadcasts', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(1000);
  const onLaser = vi.fn();
  const { container, viewport } = renderLaserViewport(onLaser);
  const dot = container.querySelector('[data-local-laser="true"]');

  fireEvent.pointerMove(viewport, { clientX: 80, clientY: 60, pointerId: 1 });
  await waitFor(() => expect(dot.style.transform).not.toBe(''));
  const firstTransform = dot.style.transform;

  onLaser.mockClear();
  fireEvent.pointerMove(viewport, { clientX: 120, clientY: 60, pointerId: 1 });

  // The second event is inside the 50 ms network window, but the local ref is
  // still consumed by the overlay on its next animation frame.
  expect(onLaser).not.toHaveBeenCalled();
  await waitFor(() => expect(dot.style.transform).not.toBe(firstTransform));
});

test('clicking and releasing does not switch off a selected laser', () => {
  const onLaser = vi.fn();
  const { viewport } = renderLaserViewport(onLaser);

  fireEvent.pointerMove(viewport, { clientX: 80, clientY: 60, pointerId: 1 });
  onLaser.mockClear();
  fireEvent.pointerDown(viewport, { button: 0, clientX: 80, clientY: 60, pointerId: 1 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 80, clientY: 60, pointerId: 1 });

  expect(onLaser).toHaveBeenCalled();
  expect(onLaser).not.toHaveBeenCalledWith(null);
});

test('a stationary selected laser stays live', () => {
  vi.useFakeTimers();
  const onLaser = vi.fn();
  const { unmount, viewport } = renderLaserViewport(onLaser);

  fireEvent.pointerMove(viewport, { clientX: 80, clientY: 60, pointerId: 1 });
  const pointedAt = onLaser.mock.calls.at(-1)[0];
  onLaser.mockClear();
  act(() => vi.advanceTimersByTime(1000));

  expect(onLaser).toHaveBeenCalledWith(pointedAt);
  unmount();
  vi.useRealTimers();
});

test('an external piece is shown at map scale and dropped on the hovered cell', () => {
  const placementDrag = {
    kind: 'monster',
    count: 2,
    token: { label: 'Ogre', color: '#7a5a30', w: 2, h: 2, layer: 'tokens' },
  };
  const onDropPlacement = vi.fn();
  const { container } = render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      placementDrag={placementDrag}
      onDropPlacement={onDropPlacement}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const dataTransfer = { dropEffect: '', getData: vi.fn(() => '') };

  fireEvent.dragOver(viewport, { clientX: 150, clientY: 120, dataTransfer });
  expect(container.querySelector('[data-placement-preview]')).toBeTruthy();
  expect(screen.getByText('×2')).toBeTruthy();

  fireEvent.drop(viewport, { clientX: 150, clientY: 120, dataTransfer });
  expect(onDropPlacement).toHaveBeenCalledWith(
    placementDrag,
    expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
  );
});

test('a touch placement crosses tool overlays and drops at the release point', () => {
  const placement = {
    kind: 'object',
    object: { key: 'door-open', label: 'Door' },
    token: { iconKey: 'door-open', label: 'Door', w: 1, h: 1, layer: 'map' },
  };
  const onDropPlacement = vi.fn();
  const { container } = render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      placementDrag={placement}
      onDropPlacement={onDropPlacement}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  viewport.getBoundingClientRect = () => ({
    left: 0, top: 0, right: 320, bottom: 240, width: 320, height: 240,
  });

  act(() => window.dispatchEvent(new CustomEvent(PIECE_POINTER_DRAG_EVENT, {
    detail: { phase: 'move', placement, clientX: 140, clientY: 110 },
  })));
  expect(container.querySelector('[data-placement-preview]')).toBeTruthy();
  expect(container.querySelector('[data-placement-target-hint]')).toHaveTextContent('Release on the map to place');

  act(() => window.dispatchEvent(new CustomEvent(PIECE_POINTER_DRAG_EVENT, {
    detail: { phase: 'drop', placement, clientX: 160, clientY: 130 },
  })));
  expect(onDropPlacement).toHaveBeenCalledWith(
    placement,
    expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
  );
});

test('the background refuses piece placement', () => {
  const placementDrag = {
    kind: 'character',
    characterId: 'hero-1',
    token: { label: 'Aria', w: 1, h: 1, layer: 'tokens' },
  };
  const onDropPlacement = vi.fn();
  const { container } = render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      backgroundOnly
      placementDrag={placementDrag}
      onDropPlacement={onDropPlacement}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const dataTransfer = { dropEffect: '' };

  fireEvent.dragOver(viewport, { clientX: 150, clientY: 120, dataTransfer });
  fireEvent.drop(viewport, { clientX: 150, clientY: 120, dataTransfer });

  expect(dataTransfer.dropEffect).toBe('none');
  expect(container.querySelector('[data-placement-preview]')).toBeNull();
  expect(onDropPlacement).not.toHaveBeenCalled();
});

test('a Lucide map object persists its resized cell dimensions on release', () => {
  const onResizeToken = vi.fn();
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[{
        id: 'door-1', iconKey: 'door-open', label: 'Open door', layer: 'map', x: 0, y: 0, w: 1, h: 1,
      }]}
      snap
      canMove={() => true}
      fog={null}
      onResizeToken={onResizeToken}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const object = screen.getByRole('button', { name: 'Open door' });

  fireEvent.pointerDown(object, { button: 0, clientX: 25, clientY: 25, pointerId: 6 });
  expect(getComputedStyle(document.body).userSelect).toBe('none');
  fireEvent.pointerUp(viewport, { button: 0, clientX: 25, clientY: 25, pointerId: 6 });
  expect(getComputedStyle(document.body).userSelect).not.toBe('none');
  const handle = screen.getByRole('button', { name: 'Resize Open door' });

  fireEvent.pointerDown(handle, { button: 0, clientX: 50, clientY: 50, pointerId: 7 });
  expect(getComputedStyle(document.body).userSelect).toBe('none');
  fireEvent.pointerMove(viewport, { clientX: 100, clientY: 75, pointerId: 7 });
  fireEvent.pointerUp(viewport, { clientX: 100, clientY: 75, pointerId: 7 });
  expect(getComputedStyle(document.body).userSelect).not.toBe('none');

  // An object grows about the middle of its square (centre 25,25), its corner
  // under the pointer (100,75): 150 x 100 px, 3 x 2 squares.
  expect(onResizeToken).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'door-1' }),
    { w: 3, h: 2 },
  );
});

test('a Lucide map object persists rotation around its centre on release', () => {
  const onRotateToken = vi.fn();
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[{
        id: 'door-rotate', iconKey: 'door-open', label: 'Open door', layer: 'map',
        x: 0, y: 0, w: 1, h: 1, rotation: 0,
      }]}
      snap
      canMove={() => true}
      fog={null}
      onRotateToken={onRotateToken}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const object = screen.getByRole('button', { name: 'Open door' });

  fireEvent.pointerDown(object, { button: 0, clientX: 25, clientY: 25, pointerId: 7 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 25, clientY: 25, pointerId: 7 });
  const handle = screen.getByRole('button', { name: 'Rotate Open door' });

  fireEvent.pointerDown(handle, { button: 0, clientX: 50, clientY: 25, pointerId: 8 });
  expect(getComputedStyle(document.body).userSelect).toBe('none');
  fireEvent.pointerMove(viewport, { clientX: 25, clientY: 50, pointerId: 8 });
  fireEvent.pointerUp(viewport, { clientX: 25, clientY: 50, pointerId: 8 });
  expect(getComputedStyle(document.body).userSelect).not.toBe('none');

  expect(onRotateToken).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'door-rotate' }),
    { rotation: 90 },
  );
});

test('map object resize and rotation controls only appear on the selected icon', () => {
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[
        { id: 'door-1', iconKey: 'door-open', label: 'Open door', layer: 'map', x: 0, y: 0, w: 1, h: 1 },
        { id: 'window-1', iconKey: 'panels-top-left', label: 'Window', layer: 'map', x: 2, y: 0, w: 1, h: 1 },
      ]}
      snap
      canMove={() => true}
      fog={null}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  expect(screen.queryByRole('button', { name: 'Resize Open door' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Rotate Window' })).toBeNull();

  fireEvent.pointerDown(screen.getByRole('button', { name: 'Open door' }), {
    button: 0, clientX: 25, clientY: 25, pointerId: 20,
  });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 25, clientY: 25, pointerId: 20 });

  expect(screen.getByRole('button', { name: 'Resize Open door' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Rotate Open door' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Resize Window' })).toBeNull();

  fireEvent.pointerDown(screen.getByRole('button', { name: 'Window' }), {
    button: 0, clientX: 125, clientY: 25, pointerId: 21,
  });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 125, clientY: 25, pointerId: 21 });

  expect(screen.queryByRole('button', { name: 'Resize Open door' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Resize Window' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Rotate Window' })).toBeTruthy();

  fireEvent.pointerDown(viewport, { button: 0, clientX: 300, clientY: 200, pointerId: 22 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 300, clientY: 200, pointerId: 22 });

  expect(screen.queryByRole('button', { name: 'Resize Window' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Rotate Window' })).toBeNull();
});

function renderPicture({ onResizeToken, grid }) {
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false, ...grid }, playArea: null }}
      imageUrl={null}
      tokens={[{
        id: 'banner-1',
        label: 'Banner',
        layer: 'map',
        imagePath: 'camp/scene/banner.png',
        imageUrl: 'blob:banner',
        x: 0,
        y: 0,
        w: 4,
        h: 2,
      }]}
      snap
      canMove={() => true}
      fog={null}
      onResizeToken={onResizeToken}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  // Selecting it is what puts the handles on it, exactly as for an icon.
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Banner' }), {
    button: 0, clientX: 20, clientY: 20, pointerId: 40,
  });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 20, clientY: 20, pointerId: 40 });
  return { viewport, handle: screen.getByRole('button', { name: 'Resize Banner' }) };
}

test('a picture is stretched on the axis the corner was pulled along', () => {
  const onResizeToken = vi.fn();
  const { viewport, handle } = renderPicture({ onResizeToken });

  // A cell to the right and nothing downwards: only the width moves. No
  // modifier is involved, because a tablet has no key to hold.
  fireEvent.pointerDown(handle, { button: 0, clientX: 200, clientY: 100, pointerId: 41 });
  fireEvent.pointerMove(viewport, { clientX: 250, clientY: 100, pointerId: 41 });
  fireEvent.pointerUp(viewport, { clientX: 250, clientY: 100, pointerId: 41 });

  expect(onResizeToken).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'banner-1' }),
    { w: 5, h: 2 },
  );
});

test('a picture pulled diagonally grows on both axes at once', () => {
  const onResizeToken = vi.fn();
  const { viewport, handle } = renderPicture({ onResizeToken });

  fireEvent.pointerDown(handle, { button: 0, clientX: 200, clientY: 100, pointerId: 42 });
  fireEvent.pointerMove(viewport, { clientX: 250, clientY: 150, pointerId: 42 });
  fireEvent.pointerUp(viewport, { clientX: 250, clientY: 150, pointerId: 42 });

  expect(onResizeToken).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'banner-1' }),
    { w: 5, h: 3 },
  );
});

test('with snapping off objects land between squares while creatures keep theirs', () => {
  const onMoveToken = vi.fn();
  render(
    <SceneViewport
      scene={{
        grid: {
          size: 50, offsetX: 0, offsetY: 0, visible: false, snapObjects: false,
        },
        playArea: null,
      }}
      imageUrl={null}
      tokens={[
        { id: 'door-1', iconKey: 'door-open', label: 'Open door', layer: 'tokens', x: 0, y: 0, w: 1, h: 1 },
        { id: 'ogre-1', label: 'Ogre', layer: 'tokens', x: 4, y: 0, w: 1, h: 1 },
      ]}
      snap
      canMove={() => true}
      fog={null}
      onMoveToken={onMoveToken}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  fireEvent.pointerDown(screen.getByRole('button', { name: 'Open door' }), {
    button: 0, clientX: 25, clientY: 25, pointerId: 43,
  });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 60, clientY: 25, pointerId: 43 });

  expect(onMoveToken).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'door-1' }),
    { x: 0.7, y: 0 },
  );

  onMoveToken.mockClear();
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Ogre' }), {
    button: 0, clientX: 225, clientY: 25, pointerId: 44,
  });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 260, clientY: 25, pointerId: 44 });

  // The switch is about scenery. A creature nudged by two thirds of a square
  // still lands on one.
  expect(onMoveToken).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'ogre-1' }),
    { x: 5, y: 0 },
  );
});

// Two players' pieces on one square: on each screen your own is the one on
// top, so a press reaches it instead of a piece you cannot move.
test('a player’s own piece stands over another parked on its square', () => {
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[
        { id: 'mine', label: 'Mine', layer: 'tokens', x: 2, y: 2, w: 1, h: 1, characterId: 'hero-1' },
        { id: 'theirs', label: 'Theirs', layer: 'tokens', x: 2, y: 2, w: 1, h: 1, characterId: 'hero-2' },
      ]}
      canMove={(token) => token.id === 'mine'}
      fog={null}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const mine = screen.getByRole('button', { name: 'Mine' });
  const theirs = screen.getByRole('button', { name: 'Theirs' });
  // Same stacking level: the later one in the document is drawn on top.
  expect(theirs.compareDocumentPosition(mine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('the marquee selects only movable pieces on the active layer and moves them as a group', () => {
  const onMoveTokens = vi.fn();
  const { container } = render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[
        { id: 'hero-1', label: 'Hero', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 },
        { id: 'ogre-1', label: 'Ogre', layer: 'tokens', x: 2, y: 1, w: 1, h: 1 },
        { id: 'enemy-1', label: 'Enemy', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 },
        { id: 'door-1', label: 'Door', iconKey: 'door-open', layer: 'map', x: 1, y: 1, w: 1, h: 1 },
      ]}
      snap
      canMove={(token) => token.id !== 'enemy-1'}
      fog={null}
      paintMode="marquee"
      activeLayer="tokens"
      onMoveTokens={onMoveTokens}
      onDeleteTokens={vi.fn()}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  fireEvent.pointerDown(viewport, { button: 0, clientX: 40, clientY: 40, pointerId: 60 });
  fireEvent.pointerMove(viewport, { button: 0, clientX: 160, clientY: 110, pointerId: 60 });
  expect(container.querySelector('[data-selection-marquee]')).not.toBeNull();
  fireEvent.pointerUp(viewport, { button: 0, clientX: 160, clientY: 110, pointerId: 60 });

  expect(container.querySelectorAll('[data-token-selected="true"]')).toHaveLength(2);
  expect(screen.getByText('2 selected')).toBeInTheDocument();

  fireEvent.pointerDown(screen.getByRole('button', { name: 'Hero' }), {
    button: 0, clientX: 75, clientY: 75, pointerId: 61,
  });
  fireEvent.pointerMove(viewport, { button: 0, clientX: 125, clientY: 75, pointerId: 61 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 125, clientY: 75, pointerId: 61 });

  expect(onMoveTokens).toHaveBeenCalledWith([
    { token: expect.objectContaining({ id: 'hero-1' }), position: { x: 2, y: 1 } },
    { token: expect.objectContaining({ id: 'ogre-1' }), position: { x: 3, y: 1 } },
  ]);
});

test('Delete removes the current marquee selection and Escape only clears it', async () => {
  const onDeleteTokens = vi.fn(() => true);
  const { rerender } = render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[{ id: 'hero-1', label: 'Hero', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 }]}
      snap
      canMove={() => true}
      fog={null}
      paintMode="marquee"
      activeLayer="tokens"
      onMoveTokens={vi.fn()}
      onDeleteTokens={onDeleteTokens}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const selectHero = (pointerId) => {
    fireEvent.pointerDown(viewport, { button: 0, clientX: 40, clientY: 40, pointerId });
    fireEvent.pointerMove(viewport, { button: 0, clientX: 110, clientY: 110, pointerId });
    fireEvent.pointerUp(viewport, { button: 0, clientX: 110, clientY: 110, pointerId });
  };

  selectHero(62);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onDeleteTokens).not.toHaveBeenCalled();
  expect(screen.queryByText('1 selected')).not.toBeInTheDocument();

  selectHero(63);
  fireEvent.keyDown(window, { key: 'Delete' });
  expect(onDeleteTokens).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(onDeleteTokens).toHaveBeenCalledWith([expect.objectContaining({ id: 'hero-1' })]);
  await waitFor(() => expect(screen.queryByText('1 selected')).not.toBeInTheDocument());

  // Keep the component update path exercised: removed rows must not resurrect
  // a selection when realtime supplies the next token list.
  rerender(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => true}
      fog={null}
      paintMode="marquee"
      activeLayer="tokens"
      onMoveTokens={vi.fn()}
      onDeleteTokens={onDeleteTokens}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
});

function renderSelectionViewport(onDeleteTokens, extraProps = {}) {
  const props = {
    scene: { grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null },
    imageUrl: null,
    tokens: [{ id: 'hero-1', label: 'Hero', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 }],
    canMove: () => true,
    paintMode: 'marquee',
    activeLayer: 'tokens',
    onDeleteTokens,
    ...extraProps,
  };
  const result = render(<SceneViewport {...props} />);
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const select = () => {
    fireEvent.pointerDown(viewport, { button: 0, clientX: 40, clientY: 40 });
    fireEvent.pointerMove(viewport, { button: 0, clientX: 110, clientY: 110 });
    fireEvent.pointerUp(viewport, { button: 0, clientX: 110, clientY: 110 });
  };
  return { ...result, viewport, select, props };
}

test('selecting after editing a tool field transfers focus so the first Delete works', async () => {
  const user = userEvent.setup();
  const onDeleteTokens = vi.fn(() => true);
  const { viewport, select } = renderSelectionViewport(onDeleteTokens, {
    controls: <input data-viewport-control aria-label="Tool value" defaultValue="50" />,
  });
  await user.click(screen.getByRole('button', { name: 'Show the tools' }));
  await user.click(screen.getByRole('textbox', { name: 'Tool value' }));
  select();
  expect(viewport).toHaveFocus();
  await user.keyboard('{Delete}');
  const dialog = screen.getByRole('dialog', { name: 'Delete selected pieces?' });
  expect(onDeleteTokens).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
  expect(onDeleteTokens).toHaveBeenCalledOnce();
});

test('the rolls button sits just left of the tools toggle, in the same corner row', () => {
  renderSelectionViewport(vi.fn(), {
    controls: <div>Tool rail</div>,
    rolls: <button type="button">Rolls</button>,
  });
  const rolls = screen.getByRole('button', { name: 'Rolls' });
  const toggle = screen.getByRole('button', { name: 'Show the tools' });
  expect(rolls.parentElement).toBe(toggle.parentElement);
  expect(rolls.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('the Delete toolbar works on the first click and cancelling keeps the selection', async () => {
  const user = userEvent.setup();
  const onDeleteTokens = vi.fn();
  const { select, viewport } = renderSelectionViewport(onDeleteTokens);
  select();
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  const dialog = screen.getByRole('dialog');
  expect(viewport).toContainElement(dialog);
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  expect(onDeleteTokens).not.toHaveBeenCalled();
  await user.keyboard('{Backspace}');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  expect(onDeleteTokens).not.toHaveBeenCalled();
});

test('deletion stays visibly busy and repeated keys or clicks cannot submit it twice', async () => {
  const user = userEvent.setup();
  let finish;
  const onDeleteTokens = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
  const { select } = renderSelectionViewport(onDeleteTokens);
  select();
  await user.keyboard('{Delete}');
  const dialog = screen.getByRole('dialog');
  await user.dblClick(within(dialog).getByRole('button', { name: 'Delete' }));
  await user.keyboard('{Delete}{Backspace}{Escape}');
  expect(onDeleteTokens).toHaveBeenCalledOnce();
  expect(within(dialog).getByRole('button', { name: 'Deleting…' })).toBeDisabled();
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
  expect(dialog).toBeInTheDocument();
  await act(async () => finish(true));
  // The exit animation still paints this content after the operation settles.
  expect(dialog).toHaveTextContent('Remove Hero from the map?');
  expect(dialog).not.toHaveTextContent('Remove 0 selected pieces');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.queryByText('1 selected')).not.toBeInTheDocument();
});

test('a failed deletion can be retried without selecting the pieces again', async () => {
  const user = userEvent.setup();
  const onDeleteTokens = vi.fn().mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValue(true);
  const { select } = renderSelectionViewport(onDeleteTokens);
  select();
  await user.keyboard('{Delete}');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost');
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(onDeleteTokens).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('partial deletion leaves only the failed pieces selected for retry', async () => {
  const user = userEvent.setup();
  let finish;
  const onDeleteTokens = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
  const hero = { id: 'hero-1', label: 'Hero', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 };
  const ogre = { ...hero, id: 'ogre-1', label: 'Ogre' };
  const { select, rerender, props } = renderSelectionViewport(onDeleteTokens, { tokens: [hero, ogre] });
  select();
  await user.keyboard('{Delete}');
  expect(screen.getByText(/Remove 2 selected pieces/)).toBeInTheDocument();
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  rerender(<SceneViewport {...props} tokens={[ogre]} />);
  await act(async () => finish(false));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  await user.keyboard('{Backspace}');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(onDeleteTokens).toHaveBeenLastCalledWith([ogre]);
  await act(async () => finish(true));
});

test('confirmation rechecks permission changes received while the panel is open', async () => {
  const user = userEvent.setup();
  const onDeleteTokens = vi.fn();
  const { select, props, rerender } = renderSelectionViewport(onDeleteTokens);
  select();
  await user.keyboard('{Delete}');
  rerender(<SceneViewport {...props} canMove={() => false} />);
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  expect(onDeleteTokens).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

const HEX_SCENE = {
  grid: {
    size: 50, offsetX: 0, offsetY: 0, visible: true, shape: 'hex',
  },
  playArea: null,
};

test('a piece dragged on a hex map lands on the hex under it', () => {
  const onMoveToken = vi.fn();
  render(
    <SceneViewport
      scene={HEX_SCENE}
      imageUrl={null}
      tokens={[{ id: 'party-1', label: 'Party', layer: 'tokens', x: 0, y: 0, w: 1, h: 1 }]}
      snap
      canMove={() => true}
      fog={null}
      onMoveToken={onMoveToken}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  // Grabbed at its centre and carried one hex to the right: on axial
  // coordinates that is q + 1, and the row is untouched.
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Party' }), {
    button: 0, clientX: 0, clientY: 0, pointerId: 50,
  });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 50, clientY: 0, pointerId: 50 });

  expect(onMoveToken).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'party-1' }),
    { x: 1, y: 0 },
  );
});

// The marker is the map everyone reads, so the viewport draws it from props
// alone — a player's window and the projector pass the same one the GM's does.
test('a hex map marks where the party stands', () => {
  const { container } = render(
    <SceneViewport
      scene={HEX_SCENE}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      partyHex={{ q: 1, r: 0 }}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );

  expect(container.querySelector('[data-party-hex="1,0"]')).not.toBeNull();
});

test('the hexcrawl party marker is hidden with the battlemap overlays on a background', () => {
  const { container } = render(
    <SceneViewport
      scene={HEX_SCENE}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      backgroundOnly
      partyHex={{ q: 1, r: 0 }}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );

  expect(container.querySelector('[data-party-hex]')).toBeNull();
});

test('the hex overlay paints a coloured cell under its outline', () => {
  const { container } = render(
    <HexGrid
      grid={HEX_SCENE.grid}
      view={{ x: 0, y: 0, zoom: 1 }}
      viewportSize={{ width: 400, height: 300 }}
      cells={new Map([['1:0', { q: 1, r: 0, status: 'travelled', color: '#6f8f5a' }]])}
    />,
  );

  // One path per colour, not one element per hex: a travelled country is
  // hundreds of hexes in the same green.
  const painted = container.querySelector('path[fill="#6f8f5a"]');
  expect(painted).not.toBeNull();
  expect(painted.getAttribute('d')).toMatch(/^M[-\d.,LM]+Z$/);
});

// The mesh is one repeating tile, so zooming out to the whole map costs the
// same as zooming in on one fight — and the grid is still there at the bottom
// of the range, which is where it used to give up.
test('the hex mesh survives being zoomed all the way out', () => {
  const { container } = render(
    <HexGrid
      grid={HEX_SCENE.grid}
      view={{ x: 0, y: 0, zoom: 0.15 }}
      viewportSize={{ width: 1200, height: 800 }}
      cells={new Map([['1:0', { q: 1, r: 0, status: 'travelled', color: '#6f8f5a' }]])}
    />,
  );

  const pattern = container.querySelector('pattern');
  expect(pattern).not.toBeNull();
  // The rect has to be able to name the pattern: React's own ids carry colons,
  // which a url(#…) reference cannot.
  expect(pattern.id).toMatch(/^[a-zA-Z0-9_-]+$/);
  expect(container.querySelector('rect').getAttribute('fill')).toBe(`url(#${pattern.id})`);
  // One hex width across, two rows down: the period of the lattice.
  expect(Number(pattern.getAttribute('width'))).toBeCloseTo(50 * 0.15, 5);
  expect(container.querySelector('path[fill="#6f8f5a"]')).not.toBeNull();
});

test('clicking the board of a hex map picks a hex, dragging it still pans', () => {
  const onHexClick = vi.fn();
  render(
    <SceneViewport
      scene={HEX_SCENE}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      onHexClick={onHexClick}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  // The hand hides which hex a click lands on; the cross points at it.
  expect(viewport).toHaveStyle({ cursor: 'crosshair' });

  fireEvent.pointerDown(viewport, { button: 0, clientX: 50, clientY: 0, pointerId: 51 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 50, clientY: 0, pointerId: 51 });
  expect(onHexClick).toHaveBeenCalledWith({ q: 1, r: 0 });

  // A pan is a drag, and a drag is not a pick.
  onHexClick.mockClear();
  fireEvent.pointerDown(viewport, { button: 0, clientX: 50, clientY: 0, pointerId: 52 });
  fireEvent.pointerMove(viewport, { clientX: 160, clientY: 90, pointerId: 52 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 160, clientY: 90, pointerId: 52 });
  expect(onHexClick).not.toHaveBeenCalled();
});

test('clicking the hex bubble closes it without picking the hex behind it', () => {
  const onHexClick = vi.fn();
  const onHexBubbleClose = vi.fn();
  render(
    <SceneViewport
      scene={HEX_SCENE}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      onHexClick={onHexClick}
      hexBubble={{ hex: { q: 1, r: 0 }, headline: 'Wandering Monster', lines: [] }}
      onHexBubbleClose={onHexBubbleClose}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const bubble = screen.getByRole('button', { name: /wandering monster — close/i });

  fireEvent.pointerDown(bubble, { button: 0, clientX: 50, clientY: 0, pointerId: 71 });
  fireEvent.pointerUp(bubble, { button: 0, clientX: 50, clientY: 0, pointerId: 71 });
  fireEvent.click(bubble);
  expect(onHexBubbleClose).toHaveBeenCalledOnce();
  expect(onHexClick).not.toHaveBeenCalled();
});

// A background is a picture shown instead of the map: its pixels are no hex,
// and the bubble of the last hex has nowhere to stand on it.
test('a background shown over a hex map picks no hex and hides the hex bubble', () => {
  const onHexClick = vi.fn();
  render(
    <SceneViewport
      scene={HEX_SCENE}
      imageUrl={null}
      backgroundOnly
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      onHexClick={onHexClick}
      hexBubble={{ hex: { q: 1, r: 0 }, headline: 'Wandering Monster', lines: [] }}
      onHexBubbleClose={vi.fn()}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  expect(viewport).toHaveStyle({ cursor: 'grab' });
  fireEvent.pointerDown(viewport, { button: 0, clientX: 50, clientY: 0, pointerId: 61 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 50, clientY: 0, pointerId: 61 });
  expect(onHexClick).not.toHaveBeenCalled();
  expect(screen.queryByText('Wandering Monster')).toBeNull();
});

test('a hex outside the play area cannot be selected or rolled', () => {
  const onHexClick = vi.fn();
  render(
    <SceneViewport
      scene={{ ...HEX_SCENE, playArea: { x: 1, y: 1, w: 2, h: 2 } }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      onHexClick={onHexClick}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  // The axial play area begins at q=1,r=1. The infinite hex lattice still has a
  // cell at 25,25, but that staging-space cell must not trigger a crawl.
  fireEvent.pointerDown(viewport, { button: 0, clientX: 25, clientY: 25, pointerId: 53 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 25, clientY: 25, pointerId: 53 });
  expect(onHexClick).not.toHaveBeenCalled();

  // Centre of axial hex q=1,r=1 on a 50 px pointy-top grid.
  fireEvent.pointerDown(viewport, { button: 0, clientX: 75, clientY: 43.3, pointerId: 54 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 75, clientY: 43.3, pointerId: 54 });
  expect(onHexClick).toHaveBeenCalledOnce();
});

test('a fitted hex area cuts edge hexes at the exact image boundary', async () => {
  const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    bottom: 300,
    height: 300,
    left: 0,
    right: 400,
    top: 0,
    width: 400,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });

  try {
    const { container } = render(
      <SceneViewport
        scene={{ ...HEX_SCENE, playArea: { x: -1, y: 0, w: 5, h: 3 } }}
        imageUrl="map.webp"
        preparedImageSize={{ width: 200, height: 100 }}
        tokens={[]}
        snap
        canMove={() => false}
        fog={null}
        showPlayArea
        drawings={[]}
        lasers={[]}
        rollBubbles={[]}
        diceThrows={[]}
      />,
    );

    await waitFor(() => {
      const gridClip = container.querySelector('clipPath rect');
      expect(gridClip).toHaveAttribute('x', '24');
      expect(gridClip).toHaveAttribute('y', '62');
      expect(gridClip).toHaveAttribute('width', '352');
      expect(gridClip).toHaveAttribute('height', '176');
    });

    const guide = container.querySelector('[data-play-area="hex-map"] rect');
    expect(guide).not.toBeNull();
    expect(container.querySelector('[data-play-area="hex-map"] polygon')).toBeNull();
  } finally {
    rectSpy.mockRestore();
  }
});

test('a selected ruler starts on top of a token instead of dragging it', () => {
  const onMeasure = vi.fn();
  const onMoveToken = vi.fn();
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[{ id: 'ogre-1', label: 'Ogre', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 }]}
      snap
      canMove={() => true}
      fog={null}
      paintMode="measure"
      measureShape="line"
      feetPerCellForRuler={5}
      onMeasure={onMeasure}
      onMoveToken={onMoveToken}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const token = screen.getByRole('button', { name: 'Ogre' });
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  fireEvent.pointerDown(token, { button: 0, clientX: 60, clientY: 60, pointerId: 12 });
  fireEvent.pointerMove(viewport, { clientX: 120, clientY: 60, pointerId: 12 });

  expect(token).toHaveStyle({ pointerEvents: 'none' });
  expect(onMeasure).toHaveBeenCalledWith(expect.objectContaining({
    shape: 'line',
    from: expect.any(Object),
    to: expect.any(Object),
  }));
  expect(onMoveToken).not.toHaveBeenCalled();
});

test.each(['measure', 'select', 'draw', 'erase', 'reveal', 'hide', 'marquee', 'laser', 'text'])(
  'a held %s tool prevents page selection until release outside the map', (paintMode) => {
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => true}
      fog={null}
      paintMode={paintMode}
      measureShape="line"
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const selection = globalThis.getSelection();
  const range = document.createRange();
  range.selectNodeContents(viewport);
  selection.addRange(range);
  const pointerDown = new Event('pointerdown', { bubbles: true, cancelable: true });
  Object.defineProperties(pointerDown, {
    button: { value: 0 },
    clientX: { value: 60 },
    clientY: { value: 60 },
    pointerId: { value: 18 },
  });

  fireEvent(viewport, pointerDown);

  expect(pointerDown.defaultPrevented).toBe(true);
  expect(selection.rangeCount).toBe(0);
  const selectStart = new Event('selectstart', { bubbles: true, cancelable: true });
  fireEvent(document.body, selectStart);
  expect(selectStart.defaultPrevented).toBe(true);
  expect(getComputedStyle(document.body).userSelect).toBe('none');

  const pointerUp = new Event('pointerup', { bubbles: true });
  Object.defineProperty(pointerUp, 'pointerId', { value: 18 });
  fireEvent(document.body, pointerUp);
  const afterRelease = new Event('selectstart', { bubbles: true, cancelable: true });
  fireEvent(document.body, afterRelease);
  expect(afterRelease.defaultPrevented).toBe(false);
  expect(getComputedStyle(document.body).userSelect).not.toBe('none');
  },
);

function touchPointer(target, type, pointerId, { clientX = 60, clientY = 60, isPrimary = false } = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY });
  Object.defineProperties(event, {
    pointerId: { value: pointerId }, pointerType: { value: 'touch' },
    isPrimary: { value: isPrimary },
  });
  fireEvent(target, event);
}

test.each([true, false])('holding a token opens its menu without native selection (movable: %s)', (movable) => {
  vi.useFakeTimers();
  const token = { id: 'goblin', label: 'Goblin', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 };
  function Board() {
    const [menu, setMenu] = useState(null);
    return (
      <ThemeProvider theme={theme}>
        <SceneViewport
          scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
          tokens={[token]}
          canMove={() => movable}
          paintMode="select"
          onContextMenu={(piece, anchor) => setMenu({ token: piece, anchor })}
        />
        {menu ? <TokenMenu {...menu} onClose={() => setMenu(null)} onSave={vi.fn()} /> : null}
      </ThemeProvider>
    );
  }
  const { unmount } = render(<Board />);
  try {
    touchPointer(screen.getByRole('button', { name: 'Goblin' }), 'pointerdown', 1);
    expect(getComputedStyle(document.body).userSelect).toBe('none');
    expect(screen.queryByRole('textbox', { name: 'Label' })).not.toBeInTheDocument();

    act(() => vi.advanceTimersByTime(600));
    expect(screen.getByRole('textbox', { name: 'Label' })).toHaveValue('Goblin');
    expect(getComputedStyle(document.body).userSelect).toBe('none');
    for (const type of ['selectstart', 'contextmenu']) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      fireEvent(document.body, event);
      expect(event.defaultPrevented).toBe(true);
    }

    // The menu can cover the original target before the finger is released.
    touchPointer(document.body, 'pointerup', 1);
    expect(getComputedStyle(document.body).userSelect).not.toBe('none');
    const label = screen.getByRole('textbox', { name: 'Label' });
    const selectStart = new Event('selectstart', { bubbles: true, cancelable: true });
    fireEvent(label, selectStart);
    expect(selectStart.defaultPrevented).toBe(false);
    fireEvent.change(label, { target: { value: 'Goblin scout' } });
    expect(label).toHaveValue('Goblin scout');
  } finally {
    unmount();
    vi.useRealTimers();
  }
});

test('a pinch keeps selection blocked until both fingers finish', () => {
  const { viewport } = renderLaserViewport(vi.fn());
  touchPointer(viewport, 'pointerdown', 1);
  touchPointer(viewport, 'pointerdown', 2);
  touchPointer(window, 'pointerup', 1);
  expect(getComputedStyle(document.body).userSelect).toBe('none');
  touchPointer(window, 'pointercancel', 2);
  expect(getComputedStyle(document.body).userSelect).not.toBe('none');
});

function renderPinchViewport(props = {}) {
  const rendered = render(<SceneViewport
    scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
    imageUrl="/map.png"
    tokens={[]}
    canMove={() => false}
    paintMode="select"
    {...props}
  />);
  const image = rendered.container.querySelector('img');
  return {
    ...rendered,
    viewport: image.parentElement,
    zoom: () => Number(getComputedStyle(image).transform.match(/scale\(([^)]+)\)/)[1]),
  };
}

test.each(['pointerup', 'pointercancel', 'lostpointercapture'])(
  '%s outside the map stops pinch zoom with the remaining finger', (ending) => {
    const { viewport, zoom } = renderPinchViewport();
    touchPointer(viewport, 'pointerdown', 1, { isPrimary: true });
    touchPointer(viewport, 'pointerdown', 2, { clientX: 160 });
    touchPointer(viewport, 'pointermove', 2, { clientX: 260 });
    expect(zoom()).toBeCloseTo(2);

    touchPointer(document.body, ending, 2, { clientX: 260 });
    touchPointer(viewport, 'pointermove', 1, { clientX: 80 });
    expect(zoom()).toBeCloseTo(2);
    touchPointer(window, 'pointerup', 1);

    touchPointer(viewport, 'pointerdown', 3, { isPrimary: true });
    touchPointer(viewport, 'pointermove', 3, { clientX: 100 });
    expect(zoom()).toBeCloseTo(2);
    touchPointer(viewport, 'pointerdown', 4, { clientX: 200 });
    touchPointer(viewport, 'pointermove', 4, { clientX: 300 });
    expect(zoom()).toBeCloseTo(4);
  },
);

test.each(['blur', 'hidden', 'new primary touch'])(
  '%s clears stale fingers after an interrupted pinch', (ending) => {
    const { viewport, zoom } = renderPinchViewport();
    touchPointer(viewport, 'pointerdown', 1, { isPrimary: true });
    touchPointer(viewport, 'pointerdown', 2, { clientX: 160 });
    touchPointer(viewport, 'pointermove', 2, { clientX: 260 });
    expect(zoom()).toBeCloseTo(2);

    if (ending === 'blur') fireEvent(window, new Event('blur'));
    if (ending === 'hidden') {
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      visibility.mockRestore();
    }
    if (ending === 'new primary touch') {
      touchPointer(viewport, 'pointerdown', 1, { isPrimary: true });
    }
    touchPointer(viewport, 'pointermove', 1, { clientX: 100 });
    expect(zoom()).toBeCloseTo(2);
  },
);

test('a second finger on a token stays a pinch without opening its menu or moving the token', () => {
  vi.useFakeTimers();
  const onContextMenu = vi.fn();
  const onMoveToken = vi.fn();
  const { viewport, zoom, unmount } = renderPinchViewport({
    tokens: [{ id: 'goblin', label: 'Goblin', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 }],
    canMove: () => true, onContextMenu, onMoveToken,
  });
  try {
    touchPointer(viewport, 'pointerdown', 1, { isPrimary: true });
    touchPointer(screen.getByRole('button', { name: 'Goblin' }), 'pointerdown', 2, { clientX: 160 });
    act(() => vi.advanceTimersByTime(600));
    expect(onContextMenu).not.toHaveBeenCalled();
    touchPointer(viewport, 'pointermove', 2, { clientX: 260 });
    expect(zoom()).toBeCloseTo(2);
    touchPointer(viewport, 'pointerup', 2, { clientX: 260 });
    expect(onMoveToken).not.toHaveBeenCalled();
  } finally {
    unmount();
    vi.useRealTimers();
  }
});

test.each(['blur', 'unmount'])('%s restores selection during a map gesture', (ending) => {
  const { viewport, unmount } = renderLaserViewport(vi.fn());
  touchPointer(viewport, 'pointerdown', 1);
  expect(getComputedStyle(document.body).userSelect).toBe('none');
  if (ending === 'blur') fireEvent(window, new Event('blur'));
  else unmount();
  expect(getComputedStyle(document.body).userSelect).not.toBe('none');
  const event = new Event('selectstart', { bubbles: true, cancelable: true });
  fireEvent(document.body, event);
  expect(event.defaultPrevented).toBe(false);
});

test.each(['data-viewport-control', 'modal', 'input', 'contenteditable'])(
  '%s inside the viewport keeps normal text selection', (kind) => {
    const { viewport } = renderLaserViewport(vi.fn());
    const control = document.createElement(kind === 'input' ? 'input' : 'div');
    if (kind === 'data-viewport-control') control.setAttribute(kind, '');
    if (kind === 'modal') control.className = 'MuiModal-root';
    if (kind === 'contenteditable') control.setAttribute('contenteditable', 'true');
    // Prevent map actions, as the real editing controls do.
    control.addEventListener('pointerdown', (event) => event.stopPropagation());
    viewport.appendChild(control);
    touchPointer(control, 'pointerdown', 1);
    expect(getComputedStyle(document.body).userSelect).not.toBe('none');
  },
);

test('a spectator viewport leaves its pieces inert but keeps the fullscreen control', () => {
  const onMoveToken = vi.fn();
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[{ id: 'hero-1', label: 'Hero', layer: 'tokens', x: 1, y: 1, w: 1, h: 1 }]}
      snap
      canMove={() => true}
      fog={null}
      paintMode="select"
      onMoveToken={onMoveToken}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
      cameraLocked
    />,
  );

  const token = screen.getByRole('button', { name: 'Hero' });
  fireEvent.pointerDown(token, { button: 0, clientX: 60, clientY: 60, pointerId: 30 });

  expect(token).toHaveStyle({ pointerEvents: 'none' });
  expect(screen.getByRole('button', { name: 'Fullscreen map' })).toBeTruthy();
  expect(onMoveToken).not.toHaveBeenCalled();
});

test('fullscreen exposes a sheet button and opens the sheet inside the viewport', () => {
  const onFullscreenChange = vi.fn();
  const onSelectionChange = vi.fn();
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
      onFullscreenChange={onFullscreenChange}
      fullscreenSheet={{
        choices: [
          { characterId: 'aria', name: 'Aria' },
          { characterId: 'borin', name: 'Borin' },
        ],
        selectedId: 'aria',
        onSelectionChange,
        content: <div>Aria character sheet</div>,
      }}
    />,
  );

  expect(screen.queryByRole('button', { name: 'Show floating character sheet' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Fullscreen map' }));
  expect(onFullscreenChange).toHaveBeenLastCalledWith(true);

  fireEvent.click(screen.getByRole('button', { name: 'Show floating character sheet' }));
  const sheetContent = screen.getByText('Aria character sheet');
  expect(sheetContent).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Close floating sheet' })).toBeInTheDocument();

  const sheetWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100 });
  fireEvent(sheetContent, sheetWheel);
  expect(sheetWheel.defaultPrevented).toBe(false);

  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const mapWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100 });
  fireEvent(viewport, mapWheel);
  expect(mapWheel.defaultPrevented).toBe(true);

  fireEvent.change(screen.getByRole('combobox', { name: 'Character sheet' }), { target: { value: 'borin' } });
  expect(onSelectionChange).toHaveBeenCalledWith('borin');
});

test('the page can hold the floating sheet open, and hears it closed', () => {
  const onOpenChange = vi.fn();
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
      fullscreenSheet={{
        // A stat block on show: no character is picked, and the creature is
        // not one of the choices.
        choices: [{ characterId: 'aria', name: 'Aria' }],
        selectedId: null,
        onSelectionChange: vi.fn(),
        open: true,
        onOpenChange,
        content: <div>Goblin stat block</div>,
      }}
    />,
  );

  // Only a fullscreen board has the floating sheet.
  expect(screen.queryByText('Goblin stat block')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Fullscreen map' }));
  expect(screen.getByText('Goblin stat block')).toBeInTheDocument();
  const select = screen.getByRole('combobox', { name: 'Character sheet' });
  expect([...select.options].map((option) => option.textContent)).toEqual(['Character…', 'Aria']);
  expect(select.value).toBe('');

  fireEvent.click(screen.getByRole('button', { name: 'Close floating sheet' }));
  expect(onOpenChange).toHaveBeenLastCalledWith(false);
});

test('an iPad identifying as a Mac uses stable window coverage even with native fullscreen available', () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
  const { viewport } = renderLaserViewport(vi.fn());
  const request = vi.fn();
  viewport.requestFullscreen = request;
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Fullscreen map' }));
    expect(request).not.toHaveBeenCalled();
    expect(viewport).toHaveStyle({ position: 'fixed' });
    fireEvent.pointerDown(viewport, { button: 0, clientX: 60, clientY: 60 });
    fireEvent.pointerMove(viewport, { clientX: 100, clientY: 120 });
    fireEvent.pointerUp(viewport, { clientX: 100, clientY: 120 });
    expect(screen.getByRole('button', { name: 'Leave fullscreen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Leave fullscreen' }));
    expect(viewport).toHaveStyle({ position: 'relative' });
  } finally {
    delete navigator.maxTouchPoints;
  }
});

test('a rejected fullscreen request falls back to window coverage and can exit', async () => {
  const { viewport } = renderLaserViewport(vi.fn());
  viewport.requestFullscreen = vi.fn().mockRejectedValue(new Error('Fullscreen denied'));
  fireEvent.click(screen.getByRole('button', { name: 'Fullscreen map' }));
  // The rejection settles after a few renders: wait for its result, not a tick.
  await screen.findByRole('button', { name: 'Leave fullscreen' }, { timeout: 3000 });
  await waitFor(() => expect(viewport).toHaveStyle({ position: 'fixed' }));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(await screen.findByRole('button', { name: 'Fullscreen map' }, { timeout: 3000 })).toBeInTheDocument();
});

test('a replacement picture is framed from its prepared dimensions before paint', () => {
  const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    bottom: 600,
    height: 600,
    left: 0,
    right: 800,
    top: 0,
    width: 800,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  const scene = {
    grid: { size: 50, offsetX: 0, offsetY: 0, visible: false },
    playArea: null,
  };
  const renderViewport = ({ backgroundOnly, imageUrl, preparedImageSize }) => (
    <SceneViewport
      scene={scene}
      imageUrl={imageUrl}
      preparedImageSize={preparedImageSize}
      tokens={[]}
      snap
      canMove={() => false}
      fog={null}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
      backgroundOnly={backgroundOnly}
    />
  );

  try {
    const { container, rerender } = render(renderViewport({
      backgroundOnly: false,
      imageUrl: 'map.webp',
      preparedImageSize: { width: 1600, height: 800 },
    }));
    expect(container.querySelector('img')).toHaveStyle({
      transform: 'translate(24px, 112px) scale(0.47)',
    });

    rerender(renderViewport({
      backgroundOnly: true,
      imageUrl: 'background.webp',
      preparedImageSize: { width: 800, height: 1200 },
    }));
    expect(container.querySelector('img')).toHaveStyle({
      transform: 'translate(0px, -300px) scale(1)',
    });
  } finally {
    rectSpy.mockRestore();
  }
});

describe('shared ruler traffic', () => {
  const renderRuler = (onMeasure, paintMode = 'measure') => render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      snap
      canMove={() => true}
      fog={null}
      paintMode={paintMode}
      measureShape="line"
      feetPerCellForRuler={5}
      onMeasure={onMeasure}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const surface = () => screen.getByText('Upload a map image to start building this scene.').parentElement;

  afterEach(() => { vi.useRealTimers(); });

  test('a fast drag is throttled, ends on its last position, and release clears it', () => {
    vi.useFakeTimers();
    const onMeasure = vi.fn();
    renderRuler(onMeasure);
    fireEvent.pointerDown(surface(), { button: 0, clientX: 10, clientY: 10, pointerId: 3 });
    for (let x = 20; x <= 400; x += 10) {
      fireEvent.pointerMove(surface(), { clientX: x, clientY: 10, pointerId: 3 });
      act(() => { vi.advanceTimersByTime(4); });
    }
    act(() => { vi.advanceTimersByTime(100); });
    const shown = onMeasure.mock.calls.map(([value]) => value);
    // 39 pointer moves in ~160ms: a handful of messages, not 39.
    expect(shown.length).toBeLessThanOrEqual(5);
    // The middle of the square under the last position (x = 8 squares in).
    expect(shown.at(-1).to.x).toBeCloseTo(8.5, 5);

    fireEvent.pointerUp(surface(), { clientX: 400, clientY: 10, pointerId: 3 });
    expect(onMeasure).toHaveBeenLastCalledWith(null);
  });

  test('a click with the ruler sends nothing, and a pointer cancel still clears a shown ruler', () => {
    const onMeasure = vi.fn();
    renderRuler(onMeasure);
    fireEvent.pointerDown(surface(), { button: 0, clientX: 10, clientY: 10, pointerId: 4 });
    fireEvent.pointerUp(surface(), { clientX: 10, clientY: 10, pointerId: 4 });
    expect(onMeasure).not.toHaveBeenCalled();

    fireEvent.pointerDown(surface(), { button: 0, clientX: 10, clientY: 10, pointerId: 5 });
    fireEvent.pointerMove(surface(), { clientX: 200, clientY: 10, pointerId: 5 });
    fireEvent.pointerCancel(surface(), { pointerId: 5 });
    expect(onMeasure).toHaveBeenLastCalledWith(null);
  });

  test('changing tool or closing the map mid-measure clears it for everyone', async () => {
    const onMeasure = vi.fn();
    const { rerender, unmount } = renderRuler(onMeasure);
    fireEvent.pointerDown(surface(), { button: 0, clientX: 10, clientY: 10, pointerId: 6 });
    fireEvent.pointerMove(surface(), { clientX: 200, clientY: 10, pointerId: 6 });
    expect(onMeasure).toHaveBeenLastCalledWith(expect.objectContaining({ shape: 'line' }));
    rerender(
      <SceneViewport
        scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
        imageUrl={null} tokens={[]} snap canMove={() => true} fog={null}
        paintMode="select" measureShape="line" feetPerCellForRuler={5} onMeasure={onMeasure}
        drawings={[]} lasers={[]} rollBubbles={[]} diceThrows={[]}
      />,
    );
    expect(onMeasure).toHaveBeenLastCalledWith(null);
    const calls = onMeasure.mock.calls.length;

    rerender(
      <SceneViewport
        scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
        imageUrl={null} tokens={[]} snap canMove={() => true} fog={null}
        paintMode="measure" measureShape="line" feetPerCellForRuler={5} onMeasure={onMeasure}
        drawings={[]} lasers={[]} rollBubbles={[]} diceThrows={[]}
      />,
    );
    fireEvent.pointerDown(surface(), { button: 0, clientX: 10, clientY: 10, pointerId: 7 });
    fireEvent.pointerMove(surface(), { clientX: 300, clientY: 10, pointerId: 7 });
    // Inside the throttle window of the last send: it goes out as the trailing one.
    await waitFor(() => expect(onMeasure.mock.calls.length).toBe(calls + 1));
    unmount();
    expect(onMeasure).toHaveBeenLastCalledWith(null);
  });
});

// A piece placed with a click lands in the middle of the placer's view, so the
// viewport answers which cell that is — a square, or the hex under the centre.
test.each(['square', 'hex'])('the view reports the %s cell under its centre', async (shape) => {
  const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    bottom: 300, height: 300, left: 0, right: 400, top: 0, width: 400, x: 0, y: 0, toJSON: () => ({}),
  });
  const grid = { size: 50, offsetX: 0, offsetY: 0, visible: false, shape };
  const viewCenterRef = { current: null };
  try {
    render(
      <SceneViewport
        scene={{ grid, playArea: null }}
        imageUrl={null}
        tokens={[]}
        snap
        canMove={() => false}
        fog={null}
        drawings={[]}
        lasers={[]}
        rollBubbles={[]}
        diceThrows={[]}
        viewCenterRef={viewCenterRef}
      />,
    );
    await waitFor(() => expect(viewCenterRef.current?.()).toBeTruthy());
    const center = viewCenterRef.current();
    if (shape === 'square') {
      expect(center).toEqual({ x: 4, y: 3 });
    } else {
      const { hexToWorld } = await import('../../../../../src/shared/vtt/map/hexGeometry.js');
      const middle = hexToWorld({ q: center.x, r: center.y }, grid);
      expect(Math.hypot(middle.x - 200, middle.y - 150)).toBeLessThanOrEqual(50);
    }
  } finally {
    rectSpy.mockRestore();
  }
});

test('an area is dragged out a square at a time and opens its menu on a right click or a long press', async () => {
  const { drawingAtPoint } = await import('../../../../../src/shared/vtt/map/drawing.js');
  const onPlaceArea = vi.fn();
  const props = {
    scene: { grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null },
    imageUrl: null,
    tokens: [],
    canMove: () => false,
    fog: null,
    lasers: [],
    rollBubbles: [],
    diceThrows: [],
    feetPerCellForRuler: 5,
    areaOptions: { shape: 'circle', filled: true, effect: 'fire', breadthFt: 5, label: 'Fireball' },
  };
  const { rerender } = render(<SceneViewport {...props} paintMode="area" drawings={[]} onPlaceArea={onPlaceArea} />);
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  // A press alone places nothing.
  fireEvent.pointerDown(viewport, { button: 0, clientX: 100, clientY: 100, pointerId: 70 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 100, clientY: 100, pointerId: 70 });
  expect(onPlaceArea).not.toHaveBeenCalled();

  // Four squares and a bit to the right: a 20 ft radius.
  fireEvent.pointerDown(viewport, { button: 0, clientX: 100, clientY: 100, pointerId: 71 });
  fireEvent.pointerMove(viewport, { button: 0, clientX: 310, clientY: 100, pointerId: 71 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 310, clientY: 100, pointerId: 71 });
  expect(onPlaceArea).toHaveBeenCalledTimes(1);
  const placed = onPlaceArea.mock.calls[0][0];
  expect(placed.area).toEqual({ shape: 'circle', filled: true, effect: 'fire' });
  expect(placed.text).toBe('Fireball');
  const [origin, tip] = placed.points;
  expect(Math.hypot(tip.x - origin.x, tip.y - origin.y)).toBeCloseTo(4, 2);

  const drawing = { id: 'area-1', ...placed, color: '#ff7a2a', width: 3 };
  const onDrawingMenu = vi.fn();
  rerender(
    <SceneViewport
      {...props}
      paintMode="select"
      drawings={[drawing]}
      onSelectDrawing={vi.fn()}
      movableDrawing={(point) => drawingAtPoint([drawing], point, 0.5, { areaEdgeOnly: true })}
      drawingForMenu={(point) => drawingAtPoint([drawing], point)}
      onDrawingMenu={onDrawingMenu}
    />,
  );
  // Anywhere inside the area answers a right click: 1.4 squares from its origin.
  fireEvent.contextMenu(viewport, { clientX: 170, clientY: 100 });
  expect(onDrawingMenu).toHaveBeenCalledWith(drawing, { x: 170, y: 100 });

  // A finger held still on it does the same.
  vi.useFakeTimers();
  try {
    const touch = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 170, clientY: 100 });
    Object.defineProperties(touch, { pointerType: { value: 'touch' }, isPrimary: { value: true }, pointerId: { value: 72 } });
    fireEvent(viewport, touch);
    act(() => { vi.advanceTimersByTime(600); });
    expect(onDrawingMenu).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test('a mark is selected by a tap and only the selected one is dragged', async () => {
  const { drawingAtPoint } = await import('../../../../../src/shared/vtt/map/drawing.js');
  const drawing = { id: 'stroke-1', points: [{ x: 2, y: 2 }, { x: 6, y: 2 }], color: '#fff', width: 3 };
  const onSelectDrawing = vi.fn();
  const onMoveDrawing = vi.fn();
  const props = {
    scene: { grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null },
    imageUrl: null,
    tokens: [],
    canMove: () => false,
    fog: null,
    lasers: [],
    rollBubbles: [],
    diceThrows: [],
    paintMode: 'select',
    drawings: [drawing],
    onSelectDrawing,
    onMoveDrawing,
    movableDrawing: (point) => drawingAtPoint([drawing], point),
  };
  const { rerender } = render(<SceneViewport {...props} selectedDrawingId={null} />);
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;

  // Sliding across an unselected mark pans: nothing is moved or selected.
  fireEvent.pointerDown(viewport, { button: 0, clientX: 200, clientY: 100, pointerId: 80 });
  fireEvent.pointerMove(viewport, { button: 0, clientX: 300, clientY: 100, pointerId: 80 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 300, clientY: 100, pointerId: 80 });
  expect(onMoveDrawing).not.toHaveBeenCalled();
  expect(onSelectDrawing).not.toHaveBeenCalled();

  // A tap selects it.
  fireEvent.pointerDown(viewport, { button: 0, clientX: 200, clientY: 100, pointerId: 81 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 200, clientY: 100, pointerId: 81 });
  expect(onSelectDrawing).toHaveBeenLastCalledWith('stroke-1');

  // Once selected, the same gesture moves it two squares.
  rerender(<SceneViewport {...props} selectedDrawingId="stroke-1" />);
  fireEvent.pointerDown(viewport, { button: 0, clientX: 200, clientY: 100, pointerId: 82 });
  fireEvent.pointerMove(viewport, { button: 0, clientX: 300, clientY: 100, pointerId: 82 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 300, clientY: 100, pointerId: 82 });
  expect(onMoveDrawing).toHaveBeenCalledWith(drawing, { x: 2, y: 0 });

  // A tap on the empty board lets it go.
  fireEvent.pointerDown(viewport, { button: 0, clientX: 200, clientY: 400, pointerId: 83 });
  fireEvent.pointerUp(viewport, { button: 0, clientX: 200, clientY: 400, pointerId: 83 });
  expect(onSelectDrawing).toHaveBeenLastCalledWith(null);
});

// The GM opens a creature's stat block by clicking its piece: a press that
// moves the piece is a move, a touch is the marks' tap, and only a still mouse
// click counts.
test('a still mouse click on a piece is a click; a drag or a touch is not', () => {
  const onMoveToken = vi.fn();
  const onTokenClick = vi.fn();
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[{ id: 'ogre-1', label: 'Ogre', layer: 'tokens', x: 4, y: 0, w: 1, h: 1, sourceRef: 'inst:77:0' }]}
      snap
      canMove={() => true}
      fog={null}
      onMoveToken={onMoveToken}
      onTokenClick={onTokenClick}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  const ogre = screen.getByRole('button', { name: 'Ogre' });

  const press = (target, type, pointerType, pointerId, clientX, clientY) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY });
    Object.defineProperties(event, {
      pointerId: { value: pointerId }, pointerType: { value: pointerType }, isPrimary: { value: true },
    });
    fireEvent(target, event);
  };

  press(ogre, 'pointerdown', 'mouse', 51, 225, 25);
  press(viewport, 'pointermove', 'mouse', 51, 227, 26);
  press(viewport, 'pointerup', 'mouse', 51, 227, 26);
  expect(onTokenClick).toHaveBeenCalledWith(expect.objectContaining({ id: 'ogre-1' }));
  expect(onMoveToken).not.toHaveBeenCalled();

  onTokenClick.mockClear();
  press(ogre, 'pointerdown', 'mouse', 52, 225, 25);
  press(viewport, 'pointerup', 'mouse', 52, 290, 25);
  expect(onTokenClick).not.toHaveBeenCalled();
  expect(onMoveToken).toHaveBeenCalled();

  press(ogre, 'pointerdown', 'touch', 53, 225, 25);
  press(viewport, 'pointerup', 'touch', 53, 225, 25);
  expect(onTokenClick).not.toHaveBeenCalled();
});

// A finger that pressed a piece, moved a hair (other screens already saw it in
// motion) and then became a long press or a pinch must let the piece go on the
// other screens; otherwise this screen's keepalive pins it there.
function touchEvent(type, init) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperties(event, {
    pointerType: { value: 'touch' },
    isPrimary: { value: init.isPrimary ?? true },
    pointerId: { value: init.pointerId },
  });
  return event;
}

function renderTouchPiece(onDragToken) {
  render(
    <SceneViewport
      scene={{ grid: { size: 50, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[{ id: 'ogre-1', label: 'Ogre', layer: 'tokens', x: 2, y: 2, w: 1, h: 1 }]}
      canMove={() => true}
      fog={null}
      onDragToken={onDragToken}
      onMoveToken={vi.fn()}
      onContextMenu={vi.fn()}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  fireEvent(screen.getByRole('button', { name: 'Ogre' }), touchEvent('pointerdown', { clientX: 125, clientY: 125, pointerId: 90 }));
  fireEvent(viewport, touchEvent('pointermove', { clientX: 127, clientY: 125, pointerId: 90 }));
  expect(onDragToken).toHaveBeenCalledTimes(1);
  return viewport;
}

test('a piece nudged and then long-pressed for its menu is let go of on the other screens', () => {
  vi.useFakeTimers();
  try {
    const onDragToken = vi.fn();
    renderTouchPiece(onDragToken);
    act(() => { vi.advanceTimersByTime(600); });
    expect(onDragToken).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'ogre-1' }),
      { x: 2, y: 2, released: true },
    );
  } finally {
    vi.useRealTimers();
  }
});

test('a second finger turning a piece drag into a pinch lets the piece go on the other screens', () => {
  const onDragToken = vi.fn();
  const viewport = renderTouchPiece(onDragToken);
  fireEvent(viewport, touchEvent('pointerdown', { clientX: 300, clientY: 300, pointerId: 91, isPrimary: false }));
  expect(onDragToken).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: 'ogre-1' }),
    { x: 2, y: 2, released: true },
  );
});

test('fog already painted is stored when a second finger turns the brush into a pinch', () => {
  const onPaint = vi.fn();
  const onPaintEnd = vi.fn();
  render(
    <SceneViewport
      scene={{ grid: { size: 40, offsetX: 0, offsetY: 0, visible: false }, playArea: null }}
      imageUrl={null}
      tokens={[]}
      canMove={() => false}
      fog={createFog(40, 40)}
      paintMode="reveal"
      brushSize={1}
      onPaint={onPaint}
      onPaintEnd={onPaintEnd}
      drawings={[]}
      lasers={[]}
      rollBubbles={[]}
      diceThrows={[]}
    />,
  );
  const viewport = screen.getByText('Upload a map image to start building this scene.').parentElement;
  fireEvent(viewport, touchEvent('pointerdown', { clientX: 25, clientY: 25, pointerId: 95 }));
  fireEvent(viewport, touchEvent('pointermove', { clientX: 85, clientY: 25, pointerId: 95 }));
  expect(onPaint).toHaveBeenCalled();
  fireEvent(viewport, touchEvent('pointerdown', { clientX: 300, clientY: 300, pointerId: 96, isPrimary: false }));
  expect(onPaintEnd).toHaveBeenCalledTimes(1);
});
