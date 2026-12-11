import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useLongPress } from '../../../../src/shared/ui/useLongPress.js';
import { LONG_PRESS_AFTERMATH_MS, LONG_PRESS_MS } from '../../../../src/shared/ui/longPress.js';

afterEach(() => vi.useRealTimers());

const finger = { pointerType: 'touch', clientX: 10, clientY: 10 };
const event = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn() });

test('what follows a hold is the hold\'s, until a new press', () => {
  vi.useFakeTimers();
  const open = vi.fn();
  const { result } = renderHook(() => useLongPress());
  act(() => { result.current.armLongPress(finger, open); });
  act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
  expect(open).toHaveBeenCalledWith({ x: 10, y: 10 });

  // While the finger is down (Android's own menu) and as it lifts (the click).
  const menu = event();
  expect(result.current.swallowLongPressAftermath(menu)).toBe(true);
  expect(menu.preventDefault).toHaveBeenCalled();
  act(() => { result.current.endLongPress(); });
  expect(result.current.swallowLongPressAftermath(event())).toBe(true);

  // Later, or after a new press, a tap is a tap.
  act(() => { vi.advanceTimersByTime(LONG_PRESS_AFTERMATH_MS); });
  expect(result.current.swallowLongPressAftermath(event())).toBe(false);
  act(() => { result.current.endLongPress(); });
  act(() => { result.current.armLongPress(finger, open); });
  act(() => { result.current.endLongPress(); });
  expect(result.current.swallowLongPressAftermath(event())).toBe(false);
});

test('a menu opened first another way is claimed: the hold opens none', () => {
  vi.useFakeTimers();
  const open = vi.fn();
  const { result } = renderHook(() => useLongPress());
  act(() => { result.current.armLongPress(finger, open); });
  act(() => { result.current.claimLongPress(); });
  act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
  expect(open).not.toHaveBeenCalled();
  expect(result.current.swallowLongPressAftermath(event())).toBe(true);
});

test('a mouse never holds, and a right click claims nothing', () => {
  vi.useFakeTimers();
  const open = vi.fn();
  const { result } = renderHook(() => useLongPress());
  act(() => { result.current.armLongPress({ ...finger, pointerType: 'mouse' }, open); });
  act(() => { result.current.claimLongPress(); });
  act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
  expect(open).not.toHaveBeenCalled();
  expect(result.current.swallowLongPressAftermath(event())).toBe(false);
});
