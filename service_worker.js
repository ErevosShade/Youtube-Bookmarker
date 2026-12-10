const DB_NAME = 'clipmark_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(keys) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const result = {};
    let pending = keys.length;
    if (pending === 0) return resolve(result);

    keys.forEach((key) => {
      const req = store.get(key);
      req.onsuccess = () => {
        result[key] = req.result;
        if (--pending === 0) resolve(result);
      };
      req.onerror = () => reject(req.error);
    });
  });
}

async function dbSet(entries) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    Object.entries(entries).forEach(([key, val]) => store.put(val, key));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await dbGet(['bookmarks']);
  if (!existing.bookmarks) {
    await dbSet({ bookmarks: {}, videoMeta: {} });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === 'DB_GET') {
    dbGet(message.keys || ['bookmarks'])
      .then((data) => sendResponse({ success: true, data }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.type === 'DB_SET') {
    dbSet(message.entries || {})
      .then(() => {
        chrome.tabs.query({ url: ['https://www.youtube.com/*', 'https://youtube.com/*'] }, (tabs) => {
          tabs.forEach((t) => {
            if (t.id) chrome.tabs.sendMessage(t.id, { type: 'BOOKMARKS_UPDATED' }).catch(() => {});
          });
        });
        sendResponse({ success: true });
      })
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'quick-bookmark') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  chrome.tabs.sendMessage(tab.id, { type: 'QUICK_BOOKMARK' }).catch(() => {});
});
