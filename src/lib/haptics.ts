/**
 * Short device taps for interaction feedback.
 *
 * `navigator.vibrate` is the zero-dependency way to reach the phone's motor from
 * the WebView: desktops ignore it, and Android only honours it when the host app
 * holds the VIBRATE permission (declared in AndroidManifest). It is always called
 * from a tap handler, which is where both the browser and the WebView require a
 * user gesture anyway.
 */
function buzz(pattern: number | number[]) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch {
    /* no motor, no permission, or a browser that refuses: stay silent. */
  }
}

/** A single light tap for a toggle, edit or save. */
export function tap() {
  buzz(10);
}

/** A short two-pulse confirmation for something saved or completed. */
export function success() {
  buzz([12, 36, 18]);
}
