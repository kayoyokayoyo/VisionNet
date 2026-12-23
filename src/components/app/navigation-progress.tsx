import { useEffect, useState } from "react";
import { useIsFetching } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";

/**
 * Discreet 2px top progress bar that appears during route transitions or
 * background query fetches. Delayed slightly so cached transitions never flash.
 */
export function NavigationProgress() {
  const isNavigating = useRouterState({ select: (s) => s.status === "pending" });
  const isFetching = useIsFetching() > 0;
  const active = isNavigating || isFetching;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), 120);
    return () => window.clearTimeout(timer);
  }, [active]);

  if (!visible) return null;

  return (
    <div
      role="progressbar"
      aria-label="Chargement en cours"
      aria-busy="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-primary/15"
    >
      <div className="animate-progress-bar h-full w-full bg-primary" />
    </div>
  );
}
