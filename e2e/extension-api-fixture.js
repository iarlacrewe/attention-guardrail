// For the Firefox fallback only. The Chromium run loads the real extension APIs.
{
  const messageListeners = [];
  const storageListeners = [];
  const noopEvent = { addListener() {} };
  function storage(area, store) {
    const prefix = `extension-test:${area}:`;
    const read = (key) => JSON.parse(store.getItem(prefix + key) ?? "null");
    return {
      async get(keys) {
        return Object.fromEntries([keys].flat().map((key) => [key, read(key)]));
      },
      async set(values) {
        const changes = {};
        for (const [key, value] of Object.entries(values)) {
          const oldValue = read(key);
          if (JSON.stringify(oldValue) !== JSON.stringify(value)) changes[key] = { oldValue, newValue: value };
          store.setItem(prefix + key, JSON.stringify(value));
        }
        if (Object.keys(changes).length) {
          setTimeout(() => { for (const listener of storageListeners) listener(changes, area); }, 0);
        }
      },
      async remove(key) { store.removeItem(prefix + key); }
    };
  }
  const browser = {
    runtime: {
      id: "extension-fixture",
      getURL: (path) => `${location.origin}/__extension__/${path}`,
      onInstalled: noopEvent,
      onMessage: { addListener(listener) { messageListeners.push(listener); } },
      async sendMessage(message) {
        for (const listener of messageListeners) {
          const result = listener(structuredClone(message), { url: location.href, tab: { id: 1, windowId: 1 } });
          if (result !== undefined) return structuredClone(await result);
        }
      }
    },
    storage: {
      local: storage("local", localStorage),
      session: storage("session", sessionStorage),
      onChanged: { addListener(listener) { storageListeners.push(listener); } }
    },
    action: { onClicked: noopEvent },
    idle: {},
    alarms: {},
    tabs: { onUpdated: noopEvent, async query() { return [{ id: 1 }]; } }
  };
  globalThis.chrome = globalThis.browser = browser;
}
