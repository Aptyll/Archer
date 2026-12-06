// localStorage that never throws: private windows and sandboxed frames can refuse it,
// and the game should still run there (it just forgets between visits).
const mem = new Map();
export const store = {
  get(key) {
    try {
      const v = localStorage.getItem(key);
      return v === null && mem.has(key) ? mem.get(key) : v;
    } catch {
      return mem.has(key) ? mem.get(key) : null;
    }
  },
  set(key, value) {
    mem.set(key, String(value));
    try {
      localStorage.setItem(key, String(value));
    } catch {
      /* kept in memory only */
    }
  },
};
