// A place on a page where the focus clock (components/FloatingTimer) docks
// instead of floating over the page: a notes page puts one at the top of its
// "On this page" column, so the clock sits there and the list moves below it.
// A page without one gets the floating clock in the corner.

import { useCallback, useEffect, useRef, useState } from "react";

let slot = null;
const listeners = new Set();

function setSlot(el) {
  if (el === slot) return;
  slot = el;
  listeners.forEach((fn) => fn(el));
}

// The slot is in a column that narrow screens hide; the clock floats there.
// (The slot itself has no box while empty, so its column is what's checked.)
function shown(el) {
  return !!el?.parentElement && el.parentElement.getClientRects().length > 0;
}

// The slot to dock in, or null while there's none on screen.
export function useClockSlot() {
  const [el, setEl] = useState(slot);
  const [, setWidth] = useState(0);
  useEffect(() => {
    listeners.add(setEl);
    setEl(slot);
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => {
      listeners.delete(setEl);
      window.removeEventListener("resize", onResize);
    };
  }, []);
  return shown(el) ? el : null;
}

export function ClockSlot({ className = "" }) {
  const own = useRef(null);
  // A slot leaving clears the slot only if it's still the one in use (the
  // next page's may have taken over already).
  const ref = useCallback((el) => {
    if (el) setSlot(el);
    else if (slot === own.current) setSlot(null);
    own.current = el;
  }, []);
  return <div ref={ref} className={`clock-slot empty:hidden ${className}`} />;
}
