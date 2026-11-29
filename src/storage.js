// What is kept in the browser between visits. Storage can be full, blocked or
// absent: nothing then breaks, it is only not remembered.

export function load(key, storage = globalThis.localStorage) {
  try {
    return JSON.parse(storage.getItem(key));
  } catch {
    return null;
  }
}

export function save(key, value, storage = globalThis.localStorage) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch { /* only the remembering is lost */ }
}
