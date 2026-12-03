/** Uses the current app origin in the browser, with production fallback on SSR. */
export const TRACKING_ORIGIN =
  typeof window !== "undefined" ? window.location.origin : "https://vision243.lovable.app";
