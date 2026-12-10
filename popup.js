const tabCurrent = document.getElementById('tab-current');
const tabAll = document.getElementById('tab-all');
const viewCurrent = document.getElementById('view-current');
const viewAll = document.getElementById('view-all');

const videoTitleEl = document.getElementById('video-title');
const liveDotEl = document.getElementById('live-dot');
const currentTimeEl = document.getElementById('current-time');
const refreshBtn = document.getElementById('refresh-btn');
const saveForm = document.getElementById('save-form');
const labelInput = document.getElementById('label-input');
const saveBtn = document.getElementById('save-btn');

const bookmarkCountEl = document.getElementById('bookmark-count');
const copyBtn = document.getElementById('copy-btn');
const clearBtn = document.getElementById('clear-btn');
const bookmarksList = document.getElementById('bookmarks-list');

const videoCountEl = document.getElementById('video-count');
const searchVideosInput = document.getElementById('search-videos');
const themeToggleBtn = document.getElementById('theme-toggle');
const themeIconSun = document.getElementById('theme-icon-sun');
const themeIconMoon = document.getElementById('theme-icon-moon');
const importBtn = document.getElementById('import-btn');
const importFileInput = document.getElementById('import-file');
const exportBtn = document.getElementById('export-btn');
const clearAllVideosBtn = document.getElementById('clear-all-videos-btn');
const videosList = document.getElementById('videos-list');

function dbGet(keys, cb) {
  chrome.runtime.sendMessage({ type: 'DB_GET', keys }, (resp) => {
    cb((resp && resp.success && resp.data) || {});
  });
}

function dbSet(entries, cb) {
  chrome.runtime.sendMessage({ type: 'DB_SET', entries }, () => {
    if (cb) cb();
  });
}

let currentVideoInfo = null;
let selectedColor = '#ff3b3b';
let clearConfirmTimer = null;
let clearAllConfirmTimer = null;

function formatTime(seconds) {
  if (seconds == null || Number.isNaN(Number(seconds))) return '--:--';
  const s = Math.max(0, Math.floor(Number(seconds)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function setTab(tab) {
  const isCurrent = tab === 'current';
  tabCurrent.classList.toggle('active', isCurrent);
  tabCurrent.setAttribute('aria-selected', String(isCurrent));
  tabAll.classList.toggle('active', !isCurrent);
  tabAll.setAttribute('aria-selected', String(!isCurrent));
  viewCurrent.classList.toggle('hidden', !isCurrent);
  viewAll.classList.toggle('hidden', isCurrent);

  if (!isCurrent) {
    loadAllVideos();
  }
}

function renderVideoInfo(info) {
  if (!info || !info.videoId) {
    currentVideoInfo = null;
    videoTitleEl.textContent = 'Not on a YouTube watch page';
    videoTitleEl.classList.add('inactive');
    videoTitleEl.removeAttribute('title');
    liveDotEl.classList.remove('active');
    currentTimeEl.textContent = '--:--';
    labelInput.disabled = true;
    saveBtn.disabled = true;
    renderBookmarks([]);
    return;
  }

  currentVideoInfo = info;
  const title = info.title || 'Untitled Video';
  videoTitleEl.textContent = title;
  videoTitleEl.title = title;
  videoTitleEl.classList.remove('inactive');
  liveDotEl.classList.add('active');
  currentTimeEl.textContent = formatTime(info.currentTime);
  labelInput.disabled = false;
  saveBtn.disabled = false;
}

async function requestVideoInfo(loadList = true) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      renderVideoInfo(null);
      return;
    }
    chrome.tabs.sendMessage(tab.id, { type: 'GET_VIDEO_INFO' }, (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.success) {
        renderVideoInfo(null);
        return;
      }
      renderVideoInfo(resp.data);
      if (loadList && resp.data.videoId) {
        loadBookmarksForVideo(resp.data.videoId);
      }
    });
  } catch {
    renderVideoInfo(null);
  }
}

function loadBookmarksForVideo(videoId) {
  if (!videoId) {
    renderBookmarks([]);
    return;
  }
  dbGet(['bookmarks'], (res) => {
    const list = (res.bookmarks && res.bookmarks[videoId]) || [];
    renderBookmarks(list);
  });
}

function renderBookmarks(arr) {
  bookmarksList.innerHTML = '';
  bookmarkCountEl.textContent = String(arr.length);
  copyBtn.disabled = arr.length === 0;
  clearBtn.disabled = arr.length === 0;

  if (!arr.length) {
    const empty = document.createElement('li');
    empty.className = 'empty-state';
    empty.innerHTML = currentVideoInfo
      ? '<strong>No timestamps yet</strong>Press Enter or click Mark above to save one.'
      : '<strong>Open any YouTube video</strong>Your timestamps for that video will appear here.';
    bookmarksList.appendChild(empty);
    return;
  }

  const sorted = [...arr].sort((a, b) => a.time - b.time);

  sorted.forEach((bm) => {
    const li = document.createElement('li');
    li.className = 'bookmark-item';

    const jumpBtn = document.createElement('button');
    jumpBtn.type = 'button';
    jumpBtn.className = 'time-jump-btn';
    jumpBtn.textContent = formatTime(bm.time);
    jumpBtn.title = `Jump to ${formatTime(bm.time)}`;
    if (bm.color) {
      jumpBtn.style.color = bm.color;
      jumpBtn.style.background = `${bm.color}22`;
    }
    jumpBtn.addEventListener('click', () => jumpToTime(bm.time));

    const labelSpan = document.createElement('span');
    labelSpan.className = `bookmark-label${bm.label ? '' : ' empty'}`;
    labelSpan.textContent = bm.label || 'No note';
    labelSpan.title = bm.label || 'Double-click to add note';

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const linkBtn = document.createElement('button');
    linkBtn.type = 'button';
    linkBtn.className = 'item-action-btn';
    linkBtn.title = 'Copy timestamp link';
    linkBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`;
    linkBtn.addEventListener('click', async () => {
      if (!currentVideoInfo || !currentVideoInfo.videoId) return;
      const shareUrl = `https://youtu.be/${currentVideoInfo.videoId}?t=${bm.time}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
        linkBtn.style.color = 'var(--success)';
        setTimeout(() => { linkBtn.style.color = ''; }, 1200);
      } catch {
        // Ignore
      }
    });

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'item-action-btn';
    editBtn.title = 'Edit note';
    editBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'item-action-btn delete';
    delBtn.title = 'Delete';
    delBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;

    const startEdit = () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'bookmark-edit-input';
      input.value = bm.label || '';
      input.maxLength = 80;

      const commit = () => {
        updateBookmarkLabel(bm.createdAt, bm.time, input.value.trim());
      };

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          loadBookmarksForVideo(currentVideoInfo.videoId);
        }
      });
      input.addEventListener('blur', commit);

      li.replaceChild(input, labelSpan);
      input.focus();
      input.select();
    };

    editBtn.addEventListener('click', startEdit);
    labelSpan.addEventListener('dblclick', startEdit);
    delBtn.addEventListener('click', () => deleteBookmark(bm.createdAt, bm.time));

    actions.appendChild(linkBtn);
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    li.appendChild(jumpBtn);
    li.appendChild(labelSpan);
    li.appendChild(actions);
    bookmarksList.appendChild(li);
  });
}

function saveBookmark(e) {
  e.preventDefault();
  if (!currentVideoInfo || !currentVideoInfo.videoId) return;

  const id = currentVideoInfo.videoId;
  const time = currentVideoInfo.currentTime ?? 0;
  const label = labelInput.value.trim();

  dbGet(['bookmarks', 'videoMeta'], (res) => {
    const all = res.bookmarks || {};
    const meta = res.videoMeta || {};
    const arr = all[id] || [];

    arr.push({ time, label, color: selectedColor, createdAt: Date.now() });
    all[id] = arr;
    meta[id] = {
      title: currentVideoInfo.title || 'Untitled Video',
      url: currentVideoInfo.url || `https://www.youtube.com/watch?v=${id}`,
    };

    dbSet({ bookmarks: all, videoMeta: meta }, () => {
      labelInput.value = '';
      loadBookmarksForVideo(id);
    });
  });
}

function updateBookmarkLabel(createdAt, time, newLabel) {
  if (!currentVideoInfo || !currentVideoInfo.videoId) return;
  const id = currentVideoInfo.videoId;
  dbGet(['bookmarks'], (res) => {
    const all = res.bookmarks || {};
    const arr = all[id] || [];
    const target = arr.find((b) => b.createdAt === createdAt && b.time === time);
    if (target) {
      target.label = newLabel;
      all[id] = arr;
      dbSet({ bookmarks: all }, () => loadBookmarksForVideo(id));
    } else {
      loadBookmarksForVideo(id);
    }
  });
}

function deleteBookmark(createdAt, time) {
  if (!currentVideoInfo || !currentVideoInfo.videoId) return;
  const id = currentVideoInfo.videoId;
  dbGet(['bookmarks'], (res) => {
    const all = res.bookmarks || {};
    const arr = (all[id] || []).filter((b) => !(b.createdAt === createdAt && b.time === time));
    if (arr.length === 0) {
      delete all[id];
    } else {
      all[id] = arr;
    }
    dbSet({ bookmarks: all }, () => loadBookmarksForVideo(id));
  });
}

function handleClearCurrent() {
  if (!currentVideoInfo || !currentVideoInfo.videoId) return;
  if (!clearBtn.classList.contains('confirming')) {
    clearBtn.classList.add('confirming');
    clearBtn.textContent = 'Confirm?';
    clearTimeout(clearConfirmTimer);
    clearConfirmTimer = setTimeout(() => {
      clearBtn.classList.remove('confirming');
      clearBtn.textContent = 'Clear';
    }, 2500);
    return;
  }

  clearTimeout(clearConfirmTimer);
  clearBtn.classList.remove('confirming');
  clearBtn.textContent = 'Clear';

  const id = currentVideoInfo.videoId;
  dbGet(['bookmarks'], (res) => {
    const all = res.bookmarks || {};
    delete all[id];
    dbSet({ bookmarks: all }, () => loadBookmarksForVideo(id));
  });
}

function copyChapters() {
  if (!currentVideoInfo || !currentVideoInfo.videoId) return;
  dbGet(['bookmarks'], async (res) => {
    const arr = (res.bookmarks && res.bookmarks[currentVideoInfo.videoId]) || [];
    if (!arr.length) return;
    const text = [...arr]
      .sort((a, b) => a.time - b.time)
      .map((b) => `${formatTime(b.time)}${b.label ? ` ${b.label}` : ''}`)
      .join('\n');

    try {
      await navigator.clipboard.writeText(text);
      copyBtn.classList.add('copied');
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.classList.remove('copied');
        copyBtn.textContent = 'Copy';
      }, 1500);
    } catch {
      // Clipboard unavailable
    }
  });
}

function jumpToTime(time) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab || !tab.id) return;
    chrome.tabs.sendMessage(tab.id, { type: 'JUMP_TO_TIME', time }, () => {
      if (chrome.runtime.lastError) {
        // Ignore if tab navigated away
      }
    });
  });
}

function loadAllVideos() {
  const query = (searchVideosInput.value || '').trim().toLowerCase();
  dbGet(['bookmarks', 'videoMeta'], (res) => {
    const all = res.bookmarks || {};
    const meta = res.videoMeta || {};
    const allEntries = Object.entries(all).filter(([, list]) => Array.isArray(list) && list.length > 0);
    const entries = query
      ? allEntries.filter(([videoId]) => {
          const title = ((meta[videoId] && meta[videoId].title) || videoId).toLowerCase();
          return title.includes(query);
        })
      : allEntries;

    videoCountEl.textContent = String(entries.length);
    exportBtn.disabled = allEntries.length === 0;
    clearAllVideosBtn.disabled = allEntries.length === 0;
    videosList.innerHTML = '';

    if (!entries.length) {
      const empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.innerHTML = query
        ? '<strong>No matching videos</strong>Try a different search term.'
        : '<strong>No saved videos</strong>Bookmarks you create on YouTube will be listed here.';
      videosList.appendChild(empty);
      return;
    }

    entries.forEach(([videoId, list]) => {
      const li = document.createElement('li');
      li.className = 'video-list-item';

      const info = meta[videoId] || {};
      const titleSpan = document.createElement('span');
      titleSpan.className = 'video-list-title';
      titleSpan.textContent = info.title || `YouTube Video (${videoId})`;
      titleSpan.title = titleSpan.textContent;

      const countSpan = document.createElement('span');
      countSpan.className = 'video-list-count';
      countSpan.textContent = `${list.length}`;

      li.addEventListener('click', () => {
        const url = info.url || `https://www.youtube.com/watch?v=${videoId}`;
        chrome.tabs.create({ url });
      });

      li.appendChild(titleSpan);
      li.appendChild(countSpan);
      videosList.appendChild(li);
    });
  });
}

function handleClearAllVideos() {
  if (!clearAllVideosBtn.classList.contains('confirming')) {
    clearAllVideosBtn.classList.add('confirming');
    clearAllVideosBtn.textContent = 'Confirm?';
    clearTimeout(clearAllConfirmTimer);
    clearAllConfirmTimer = setTimeout(() => {
      clearAllVideosBtn.classList.remove('confirming');
      clearAllVideosBtn.textContent = 'Clear All';
    }, 2500);
    return;
  }

  clearTimeout(clearAllConfirmTimer);
  clearAllVideosBtn.classList.remove('confirming');
  clearAllVideosBtn.textContent = 'Clear All';

  dbSet({ bookmarks: {}, videoMeta: {} }, () => {
    loadAllVideos();
    if (currentVideoInfo && currentVideoInfo.videoId) {
      loadBookmarksForVideo(currentVideoInfo.videoId);
    }
  });
}

function exportAllBookmarks() {
  dbGet(['bookmarks', 'videoMeta'], (res) => {
    const payload = {
      exportedAt: new Date().toISOString(),
      bookmarks: res.bookmarks || {},
      videoMeta: res.videoMeta || {},
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'clipmark-bookmarks.json';
    a.click();
    URL.revokeObjectURL(url);
  });
}

function applyTheme(theme) {
  const isLight = theme === 'light';
  document.documentElement.setAttribute('data-theme', isLight ? 'light' : 'dark');
  themeIconSun.classList.toggle('hidden', !isLight);
  themeIconMoon.classList.toggle('hidden', isLight);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const next = current === 'light' ? 'dark' : 'light';
  applyTheme(next);
  dbSet({ theme: next });
}

function handleImportFile(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || '{}'));
      if (!parsed || typeof parsed.bookmarks !== 'object') return;
      dbGet(['bookmarks', 'videoMeta'], (res) => {
        const mergedBookmarks = { ...(res.bookmarks || {}), ...parsed.bookmarks };
        const mergedMeta = { ...(res.videoMeta || {}), ...(parsed.videoMeta || {}) };
        dbSet({ bookmarks: mergedBookmarks, videoMeta: mergedMeta }, () => {
          loadAllVideos();
          if (currentVideoInfo && currentVideoInfo.videoId) {
            loadBookmarksForVideo(currentVideoInfo.videoId);
          }
        });
      });
    } catch {
      // Invalid JSON; ignore
    } finally {
      importFileInput.value = '';
    }
  };
  reader.readAsText(file);
}

document.querySelectorAll('.color-dot').forEach((dot) => {
  dot.addEventListener('click', () => {
    document.querySelectorAll('.color-dot').forEach((d) => d.classList.remove('active'));
    dot.classList.add('active');
    selectedColor = dot.dataset.color || '#ff3b3b';
  });
});

themeToggleBtn.addEventListener('click', toggleTheme);
importBtn.addEventListener('click', () => importFileInput.click());
importFileInput.addEventListener('change', handleImportFile);

tabCurrent.addEventListener('click', () => setTab('current'));
tabAll.addEventListener('click', () => setTab('all'));
refreshBtn.addEventListener('click', () => requestVideoInfo(true));
saveForm.addEventListener('submit', saveBookmark);
copyBtn.addEventListener('click', copyChapters);
clearBtn.addEventListener('click', handleClearCurrent);
searchVideosInput.addEventListener('input', loadAllVideos);
exportBtn.addEventListener('click', exportAllBookmarks);
clearAllVideosBtn.addEventListener('click', handleClearAllVideos);

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'VIDEO_CHANGED') {
    requestVideoInfo(true);
  }
});

dbGet(['theme'], (res) => applyTheme(res.theme || 'dark'));
requestVideoInfo(true);
setInterval(() => requestVideoInfo(false), 1000);
