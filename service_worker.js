chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['bookmarks'], (res) => {
    if (!res.bookmarks) chrome.storage.local.set({ bookmarks: {} });
  });
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'quick-bookmark') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  chrome.tabs.sendMessage(tab.id, { type: 'QUICK_BOOKMARK' }).catch(() => {});
});
