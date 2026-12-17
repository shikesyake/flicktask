/** Short vibration on Android (no-op where unsupported). */
export function haptic(ms = 8) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignored */
  }
}
