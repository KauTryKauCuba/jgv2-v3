import { useEffect, useRef } from "react";

// The redesign's useCenterActiveTab. On narrow screens the dashboard sidebar
// becomes a sideways-scrolling tab bar; this scrolls the current page's tab
// into the middle so it doesn't start off-screen. The superadmin sidebar is
// taller than most screens, so it does the same up and down.
export function useCenterActiveTab<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const bar = ref.current;
    const active = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!bar || !active) return;
    const b = bar.getBoundingClientRect();
    const a = active.getBoundingClientRect();
    if (bar.scrollWidth > bar.clientWidth) bar.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
    if (bar.scrollHeight > bar.clientHeight && (a.top < b.top || a.bottom > b.bottom)) {
      bar.scrollTop += a.top + a.height / 2 - (b.top + b.height / 2);
    }
  }, []);
  return ref;
}
