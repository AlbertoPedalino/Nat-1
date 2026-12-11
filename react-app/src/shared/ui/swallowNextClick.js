// A drag ends with the pointer let go, and the browser follows that with a
// click on whatever it was let go over: the drag's own, not a click on that
// thing (a piece dragged onto the map is not also placed the quick way, a
// thumbnail dragged into place is not also put on show, a row dragged along
// does not open the turn it stops on). Called as the drag ends, it stops that
// one click on `element` or anything inside it, and lets every later one by:
// the click comes straight after the release, before the guard is gone.
export function swallowNextClick(element) {
  if (!element) return;
  const swallow = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  element.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => element.removeEventListener('click', swallow, true), 0);
}
