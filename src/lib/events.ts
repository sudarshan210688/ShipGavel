/** Tell the app header that release data or the verdict changed (same tab). */
export const DATA_CHANGED = 'shipgavel:data-changed';
export function notifyDataChanged() {
  window.dispatchEvent(new Event(DATA_CHANGED));
}
