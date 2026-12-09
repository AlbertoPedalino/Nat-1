import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import TokenSprite from '../../../../../src/pages/vtt/tokens/TokenSprite.jsx';
import { combatantToToken } from '../../../../../src/shared/vtt/tokens/encounterImport.js';

test.each(['online', 'focus', 'timer'])('failed artwork retries the same URL on %s', async (trigger) => {
  vi.useFakeTimers();
  const token = { id: 'retry', label: 'Retry', layer: 'tokens', imageUrl: 'signed:retry.png' };
  const { container, unmount } = render(<TokenSprite token={token} size={64} />);
  try {
    fireEvent.error(container.querySelector('img'));
    expect(container.querySelector('img')).toBeNull();
    await act(async () => {
      if (trigger === 'timer') await vi.advanceTimersByTimeAsync(5000);
      else window.dispatchEvent(new Event(trigger));
    });
    const recovered = container.querySelector('img');
    expect(recovered).toHaveAttribute('src', token.imageUrl);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(container.querySelector('img')).toBe(recovered);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    unmount();
    vi.useRealTimers();
  }
});

test('unmounting a failed token cancels its retry timer', () => {
  vi.useFakeTimers();
  const { container, unmount } = render(
    <TokenSprite token={{ id: 'retry', imageUrl: 'signed:retry.png' }} size={64} />,
  );
  try {
    fireEvent.error(container.querySelector('img'));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('a character without a portrait uses the primary class icon', () => {
  const { container } = render(
    <TokenSprite
      token={{
        id: 'hero-1',
        characterId: 'character-1',
        label: 'Aria',
        className: 'Wizard',
        layer: 'tokens',
      }}
      size={64}
      interactive
      movable={false}
    />,
  );

  expect(container.querySelector('[data-class-icon="Wizard"]')).toBeTruthy();
  expect(screen.queryByText('A')).not.toBeInTheDocument();
});

test('an uploaded token portrait stays circular inside its selected color ring', () => {
  const { container } = render(
    <TokenSprite
      token={{
        id: 'villager-1',
        label: 'Villager',
        color: '#336699',
        imagePath: 'campaign/scene/villager.png',
        imageUrl: 'signed:villager.png',
        layer: 'tokens',
      }}
      size={64}
      interactive
      movable={false}
    />,
  );

  const image = container.querySelector('img');
  const frame = image.parentElement;
  expect(getComputedStyle(frame).borderRadius).toBe('50%');
  expect(getComputedStyle(frame).borderWidth).toBe('5px');
  expect(getComputedStyle(frame).borderColor).toBe('rgb(51, 102, 153)');
  expect(getComputedStyle(frame).overflow).toBe('hidden');
  expect(getComputedStyle(image).objectFit).toBe('cover');
  expect(screen.queryByRole('button', { name: 'Resize Villager' })).not.toBeInTheDocument();
});

test('a dead token shows a skull instead of counting Dead as a numbered mark', () => {
  render(
    <TokenSprite
      token={{
        id: 'goblin-dead',
        label: 'Goblin',
        layer: 'tokens',
        conditions: ['dead'],
        effects: [],
      }}
      size={64}
      interactive
      movable={false}
    />,
  );

  expect(screen.getByLabelText('Dead')).toBeInTheDocument();
  expect(screen.queryByText('1')).not.toBeInTheDocument();
});

test('a character at zero hp replaces the hp bar with death save progress', () => {
  const onDeathSaveChange = vi.fn();
  const { container } = render(
    <TokenSprite
      token={{
        id: 'hero-dying',
        characterId: 'character-1',
        label: 'Aria',
        layer: 'tokens',
        hpCurrent: 0,
        hpMax: 24,
        showHp: true,
        deathSaves: { success: 2, fail: 1 },
      }}
      size={64}
      interactive
      movable={false}
      canSetDeathSaves
      onDeathSaveChange={onDeathSaveChange}
    />,
  );

  expect(screen.getByLabelText('2 death save successes, 1 failures')).toBeInTheDocument();
  expect(screen.queryByText('0/24')).not.toBeInTheDocument();
  expect(container.querySelectorAll('[data-death-save="success"]')).toHaveLength(3);
  expect(container.querySelectorAll('[data-death-save="failure"]')).toHaveLength(3);
  expect(container.querySelectorAll('[data-death-save="success"][data-active="true"]')).toHaveLength(2);
  expect(container.querySelectorAll('[data-death-save="failure"][data-active="true"]')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Death save failure 3' }));
  expect(onDeathSaveChange).toHaveBeenCalledWith('fail', 3);
});

test('the third death save failure leaves only the Dead marker', () => {
  const { container } = render(
    <TokenSprite
      token={{
        id: 'hero-dead',
        characterId: 'character-1',
        label: 'Aria',
        layer: 'tokens',
        hpCurrent: 0,
        hpMax: 24,
        showHp: true,
        deathSaves: { success: 1, fail: 3 },
        conditions: ['dead'],
      }}
      size={64}
      interactive
      movable={false}
    />,
  );

  expect(screen.getByLabelText('Dead')).toBeInTheDocument();
  expect(container.querySelector('[data-death-save]')).toBeNull();
  expect(screen.queryByLabelText('1 death save successes, 3 failures')).not.toBeInTheDocument();
});

test('a Lucide map object renders as a vector and exposes its resize handle', () => {
  const onResizePointerDown = vi.fn();
  const onRotatePointerDown = vi.fn();
  const { container } = render(
    <TokenSprite
      token={{
        id: 'door-1', iconKey: 'door-open', iconStrokeWidth: 3.2, label: 'Open door', layer: 'map',
      }}
      size={64}
      interactive
      movable
      resizable
      rotatable
      onResizePointerDown={onResizePointerDown}
      onRotatePointerDown={onRotatePointerDown}
    />,
  );

  expect(container.querySelector('svg')).toBeTruthy();
  expect(screen.getByText('Open door')).toBeInTheDocument();
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Resize Open door' }));
  expect(onResizePointerDown).toHaveBeenCalledOnce();
  fireEvent.pointerDown(screen.getByRole('button', { name: 'Rotate Open door' }));
  expect(onRotatePointerDown).toHaveBeenCalledOnce();
});

test('hovering a token condition pill shows its rules text', async () => {
  const user = userEvent.setup();
  render(
    <TokenSprite
      token={{
        id: 'goblin-1',
        label: 'Goblin',
        layer: 'tokens',
        conditions: ['prone'],
        effects: [],
      }}
      size={64}
      interactive
      movable={false}
      conditionEntries={{
        prone: ['The creature has Disadvantage on attack rolls.'],
      }}
    />,
  );

  fireEvent.pointerEnter(screen.getByRole('button', { name: 'Goblin' }));
  await user.hover(screen.getByText('Prone'));

  expect(await screen.findByText('The creature has Disadvantage on attack rolls.')).toBeInTheDocument();
});

test('condition pills stay open while the pointer crosses from the token to them', () => {
  vi.useFakeTimers();
  const { unmount } = render(
    <TokenSprite
      token={{
        id: 'goblin-1',
        label: 'Goblin',
        layer: 'tokens',
        conditions: ['prone'],
        effects: [],
      }}
      size={64}
      interactive
      movable={false}
      conditionEntries={{ prone: ['Prone rules'] }}
    />,
  );

  const token = screen.getByRole('button', { name: 'Goblin' });
  fireEvent.pointerEnter(token);
  const pill = screen.getByText('Prone');
  fireEvent.pointerLeave(token);
  fireEvent.pointerEnter(pill);
  act(() => vi.advanceTimersByTime(200));

  expect(screen.getByText('Prone')).toBeInTheDocument();
  unmount();
  vi.useRealTimers();
});

test('condition pills collapse while their token is being dragged', () => {
  render(
    <TokenSprite
      token={{
        id: 'goblin-1',
        label: 'Goblin',
        layer: 'tokens',
        conditions: ['prone'],
        effects: [],
      }}
      size={64}
      interactive
      movable
      conditionEntries={{ prone: ['Prone rules'] }}
    />,
  );

  const token = screen.getByRole('button', { name: 'Goblin' });
  fireEvent.pointerEnter(token);
  expect(screen.getByText('Prone')).toBeInTheDocument();

  fireEvent.pointerDown(token, { button: 0 });

  expect(screen.queryByText('Prone')).not.toBeInTheDocument();
  expect(screen.getByText('1')).toBeInTheDocument();
});

test.each([null, undefined, {}, { tokenId: 'another-token', conditionKey: 'prone' }])(
  'an imported preview keeps its condition badge without a matching inspection (%j)',
  (presentedInspection) => {
    const token = combatantToToken({
      id: 7, name: 'Goblin', hpCurrent: 4, hpMax: 7, activeConditions: ['prone'],
    }, { instanceId: 'encounter-1', fightId: 'fight-1' });

    render(
      <TokenSprite
        token={token}
        size={64}
        interactive={false}
        movable={false}
        conditionEntries={{ prone: ['Prone rules'] }}
        presentedInspection={presentedInspection}
      />,
    );

    expect(screen.getByRole('button', { name: 'Goblin' })).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.queryByText('Prone')).not.toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  },
);

test('a projector inspection expands the token and opens the matching condition rules', async () => {
  render(
    <TokenSprite
      token={{
        id: 'goblin-1',
        label: 'Goblin',
        layer: 'tokens',
        conditions: ['prone'],
        effects: [],
      }}
      size={64}
      interactive={false}
      movable={false}
      conditionEntries={{ prone: ['Prone rules for the projector'] }}
      presentedInspection={{ tokenId: 'goblin-1', conditionKey: 'prone' }}
    />,
  );

  expect(screen.getAllByText('Prone')).toHaveLength(2);
  expect(await screen.findByText('Prone rules for the projector')).toBeInTheDocument();
  expect(screen.queryByText('1')).not.toBeInTheDocument();
});

test('token and condition hover changes are reported to the presenter', () => {
  const onInspectionChange = vi.fn();
  render(
    <TokenSprite
      token={{
        id: 'goblin-1', label: 'Goblin', layer: 'tokens', conditions: ['prone'], effects: [],
      }}
      size={64}
      interactive
      movable={false}
      conditionEntries={{ prone: ['Prone rules'] }}
      onInspectionChange={onInspectionChange}
    />,
  );

  fireEvent.pointerEnter(screen.getByRole('button', { name: 'Goblin' }));
  fireEvent.pointerEnter(screen.getByText('Prone'));

  expect(onInspectionChange).toHaveBeenCalledWith({ tokenId: 'goblin-1', conditionKey: null });
  expect(onInspectionChange).toHaveBeenCalledWith({ tokenId: 'goblin-1', conditionKey: 'prone' });
});

// A reminder is there to be read at a glance, so the first one is written
// inside the cell without hovering, with a count of the rest; hovering writes
// the rest out above the piece. Never folded into the numbered badge.
test('reminders past two are counted, open on hover, and are not counted in the badge', () => {
  const { container } = render(
    <TokenSprite
      token={{
        id: 'hero-1',
        characterId: 'character-1',
        label: 'Aria',
        layer: 'tokens',
        conditions: ['prone'],
        effects: [
          { key: 'custom', text: 'Bardic Inspiration' },
          { key: 'custom', text: 'Guidance' },
          { key: 'custom', text: 'Bless' },
        ],
      }}
      size={64}
      interactive
      movable={false}
    />,
  );

  // Two reminders are written in the cell; only the third is counted.
  const inline = container.querySelector('[data-token-reminders]');
  expect(inline).toHaveTextContent('Bardic Inspiration');
  expect(inline).toHaveTextContent('Guidance');
  expect(inline).toHaveTextContent('+1');
  expect(screen.queryByText('Bless')).not.toBeInTheDocument();
  // Prone only; the reminders are not marks.
  expect(screen.getByText('1')).toBeInTheDocument();
  expect(screen.queryByText('Prone')).not.toBeInTheDocument();

  fireEvent.pointerEnter(screen.getByRole('button', { name: 'Aria' }));
  expect(screen.getByText('Prone')).toBeInTheDocument();
  expect(screen.getByText('Bless')).toBeInTheDocument();
  // The reminders written in the cell stay put; only the rest open above.
  expect(screen.getAllByText('Bardic Inspiration')).toHaveLength(1);
  expect(screen.getAllByText('Guidance')).toHaveLength(1);
});

test('two reminders are both written in the cell, with no count', () => {
  const { container } = render(
    <TokenSprite
      token={{
        id: 'hero-3', label: 'Cora', layer: 'tokens', conditions: [],
        effects: [{ key: 'custom', text: 'Bless' }, { key: 'custom', text: 'Guidance' }],
      }}
      size={64}
      interactive
      movable={false}
    />,
  );
  const inline = container.querySelector('[data-token-reminders]');
  expect(inline).toHaveTextContent('Bless');
  expect(inline).toHaveTextContent('Guidance');
  expect(inline).not.toHaveTextContent('+');
});

test('a token with only reminders wears no badge', () => {
  render(
    <TokenSprite
      token={{
        id: 'hero-2', label: 'Bram', layer: 'tokens', conditions: [],
        effects: [{ key: 'custom', text: 'Bless' }],
      }}
      size={64}
    />,
  );

  expect(screen.getByText('Bless')).toBeInTheDocument();
  expect(screen.queryByText('1')).not.toBeInTheDocument();
});

// jsdom has no PointerEvent, so the touch fields are put on a mouse event.
function touch(target, type, { x = 10, y = 10 } = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperties(event, {
    pointerType: { value: 'touch' },
    isPrimary: { value: true },
  });
  fireEvent(target, event);
}

test('on a touch screen a tap opens the condition pills and a second tap or a tap elsewhere closes them', () => {
  const onInspectionChange = vi.fn();
  render(
    <TokenSprite
      token={{ id: 'goblin-1', label: 'Goblin', layer: 'tokens', conditions: ['prone'], effects: [] }}
      size={64}
      interactive
      movable
      conditionEntries={{ prone: ['Prone rules'] }}
      onInspectionChange={onInspectionChange}
    />,
  );
  const token = screen.getByRole('button', { name: 'Goblin' });
  const tap = () => {
    touch(token, 'pointerover');
    touch(token, 'pointerdown');
    touch(token, 'pointerup', { x: 11 });
    touch(token, 'pointerout');
  };

  tap();
  expect(screen.getByText('Prone')).toBeInTheDocument();
  expect(onInspectionChange).toHaveBeenLastCalledWith({ tokenId: 'goblin-1', conditionKey: null });

  tap();
  expect(screen.queryByText('Prone')).not.toBeInTheDocument();
  expect(screen.getByText('1')).toBeInTheDocument();

  tap();
  touch(document.body, 'pointerdown');
  expect(screen.queryByText('Prone')).not.toBeInTheDocument();
  expect(onInspectionChange).toHaveBeenLastCalledWith(null);
});

test('a touch that drags the piece does not open its condition pills', () => {
  render(
    <TokenSprite
      token={{ id: 'goblin-1', label: 'Goblin', layer: 'tokens', conditions: ['prone'], effects: [] }}
      size={64}
      interactive
      movable
    />,
  );
  const token = screen.getByRole('button', { name: 'Goblin' });
  touch(token, 'pointerdown');
  touch(token, 'pointermove', { x: 60 });
  touch(token, 'pointerup');
  expect(screen.queryByText('Prone')).not.toBeInTheDocument();
});

// The map lifts the holder of an open piece over its neighbours by this flag,
// for a local hover and for a projector following the GM's alike.
test('a token flags itself while its condition pills are open', () => {
  const token = { id: 'goblin-1', label: 'Goblin', layer: 'tokens', conditions: ['prone'], effects: [] };
  const { rerender } = render(<TokenSprite token={token} size={64} interactive movable={false} />);
  const piece = screen.getByRole('button', { name: 'Goblin' });
  expect(piece).not.toHaveAttribute('data-marks-expanded');

  fireEvent.pointerEnter(piece);
  expect(piece).toHaveAttribute('data-marks-expanded', 'true');

  rerender(
    <TokenSprite
      token={{ ...token, id: 'goblin-2' }}
      size={64}
      presentedInspection={{ tokenId: 'goblin-2', conditionKey: null }}
    />,
  );
  expect(screen.getByRole('button', { name: 'Goblin' })).toHaveAttribute('data-marks-expanded', 'true');
});

test('a name only the GM sees wears the dashed gold outline, a public one none', () => {
  const { rerender } = render(<TokenSprite token={{ id: 'chest', label: '', secretLabel: 'Mimic', layer: 'tokens' }} size={64} />);
  expect(getComputedStyle(screen.getByText('Mimic')).outline).toMatch(/dashed/);
  rerender(<TokenSprite token={{ id: 'chest', label: 'Chest', layer: 'tokens' }} size={64} />);
  expect(getComputedStyle(screen.getByText('Chest')).outline).not.toMatch(/dashed/);
});

// A secret piece is faded for the GM, except a GM-layer piece while the GM
// works on the GM layer: there it is what is being edited.
test('a GM-layer piece is faded until the GM works on the GM layer', () => {
  const opacity = (token, props) => {
    const { container, unmount } = render(<TokenSprite token={token} size={64} {...props} />);
    const value = getComputedStyle(container.querySelector('[role="button"]')).opacity;
    unmount();
    return Number(value);
  };
  const gmPiece = { id: 'g', label: 'Chest', layer: 'gm', hiddenFromPlayers: true, iconKey: 'game:chest' };
  const hiddenToken = { id: 'h', label: 'Spy', layer: 'tokens', hiddenFromPlayers: true };
  expect(opacity(gmPiece)).toBeLessThan(1);
  expect(opacity(gmPiece, { gmLayerActive: true })).toBe(1);
  expect(opacity(hiddenToken, { gmLayerActive: true })).toBeLessThan(1);
});

test('a character in the fight wears its Armor Class shield; out of it, or a creature, none', () => {
  const hero = { id: 'hero-ac', characterId: 'c1', label: 'Aria', layer: 'tokens', armorClass: 17 };
  const { rerender } = render(<TokenSprite token={{ ...hero, turnOrder: 2 }} size={64} />);
  expect(screen.getByRole('img', { name: 'Armor Class 17' })).toHaveTextContent('17');

  rerender(<TokenSprite token={{ ...hero, turnOrder: null }} size={64} />);
  expect(screen.queryByRole('img', { name: /Armor Class/ })).toBeNull();

  rerender(<TokenSprite token={{ ...hero, characterId: null, turnOrder: 2 }} size={64} />);
  expect(screen.queryByRole('img', { name: /Armor Class/ })).toBeNull();

  rerender(<TokenSprite token={{ ...hero, armorClass: null, turnOrder: 2 }} size={64} />);
  expect(screen.queryByRole('img', { name: /Armor Class/ })).toBeNull();
});
