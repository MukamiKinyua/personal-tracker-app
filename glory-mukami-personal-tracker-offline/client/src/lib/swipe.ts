/** Distance a finger must travel sideways to count as turning the page. */
const MIN_DISTANCE = 70;
/** The screen edges belong to the phone's own back gesture. */
const EDGE = 24;

/** Places where a sideways drag already means something else. */
function claimsDrag(target: EventTarget | null): boolean {
  let element = target instanceof Element ? target : null;
  if (element?.closest("input, textarea, select, [contenteditable], [role=dialog], [role=slider]")) {
    return true;
  }
  for (; element && element !== document.body; element = element.parentElement) {
    const { overflowX } = getComputedStyle(element);
    if ((overflowX === "auto" || overflowX === "scroll") && element.scrollWidth > element.clientWidth + 1) {
      return true;
    }
  }
  return false;
}

/** 1 for a swipe to the left (next page), -1 for a swipe to the right. */
export function swipeStep(dx: number, dy: number): 1 | -1 | null {
  if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * 2) return null;
  return dx < 0 ? 1 : -1;
}

export function onHorizontalSwipe(turn: (step: 1 | -1) => void): () => void {
  let start: { x: number; y: number } | null = null;
  const down = (event: TouchEvent) => {
    const touch = event.touches[0];
    start =
      event.touches.length === 1 &&
      touch.clientX > EDGE &&
      touch.clientX < window.innerWidth - EDGE &&
      !claimsDrag(event.target)
        ? { x: touch.clientX, y: touch.clientY }
        : null;
  };
  const up = (event: TouchEvent) => {
    if (!start) return;
    const touch = event.changedTouches[0];
    const step = swipeStep(touch.clientX - start.x, touch.clientY - start.y);
    start = null;
    if (step) turn(step);
  };
  document.addEventListener("touchstart", down, { passive: true });
  document.addEventListener("touchend", up, { passive: true });
  return () => {
    document.removeEventListener("touchstart", down);
    document.removeEventListener("touchend", up);
  };
}
