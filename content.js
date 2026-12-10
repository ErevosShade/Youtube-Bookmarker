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

function findVideoElement() {
  return document.querySelector('video');
}

function formatTime(seconds) {
  if (seconds == null || Number.isNaN(Number(seconds))) return '0:00';
  const s = Math.max(0, Math.floor(Number(seconds)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function getVideoInfo() {
  const video = findVideoElement();
  const url = location.href;
  let currentTime = null;
  if (video && typeof video.currentTime === 'number' && !Number.isNaN(video.currentTime)) {
    currentTime = Math.floor(video.currentTime);
  }
  const title = document.title.replace(/ - YouTube$/, '').trim();
  const urlObj = new URL(url);
  const videoId = urlObj.searchParams.get('v') || null;
  return { title, currentTime, videoId, url };
}

function showToast(text) {
  const player = document.querySelector('#movie_player') || document.querySelector('.html5-video-player');
  if (!player) return;

  let toast = player.querySelector('.clipmark-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'clipmark-toast';
    toast.innerHTML = '<span class="clipmark-toast-dot"></span><span class="clipmark-toast-text"></span>';
    player.appendChild(toast);
  }

  toast.querySelector('.clipmark-toast-text').textContent = text;
  toast.classList.add('show');
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => toast.classList.remove('show'), 1800);
}

function quickBookmarkAt(timeSeconds, customLabel = '') {
  const info = getVideoInfo();
  if (!info.videoId) return;

  const time = Math.max(0, Math.floor(timeSeconds ?? info.currentTime ?? 0));
  dbGet(['bookmarks', 'videoMeta'], (res) => {
    const all = res.bookmarks || {};
    const meta = res.videoMeta || {};
    const arr = all[info.videoId] || [];
    arr.push({ time, label: customLabel, createdAt: Date.now() });
    all[info.videoId] = arr;
    meta[info.videoId] = {
      title: info.title || 'Untitled Video',
      url: info.url,
    };
    dbSet({ bookmarks: all, videoMeta: meta }, () => {
      showToast(`Marked ${formatTime(time)}`);
    });
  });
}

function quickBookmarkCurrent() {
  quickBookmarkAt(null);
}

function renderTimelineMarkers() {
  const info = getVideoInfo();
  const video = findVideoElement();
  const progressBar = document.querySelector('.ytp-progress-bar');
  if (!progressBar) return;

  let layer = progressBar.querySelector('.clipmark-markers-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'clipmark-markers-layer';
    progressBar.appendChild(layer);
  }

  if (!info.videoId || !video || !video.duration || Number.isNaN(video.duration)) {
    layer.innerHTML = '';
    return;
  }

  dbGet(['bookmarks'], (res) => {
    const list = (res.bookmarks && res.bookmarks[info.videoId]) || [];
    layer.innerHTML = '';

    list.forEach((bm) => {
      const pct = Math.min(100, Math.max(0, (bm.time / video.duration) * 100));
      const marker = document.createElement('div');
      marker.className = 'clipmark-marker';
      marker.style.left = `${pct}%`;
      if (bm.color) marker.style.background = bm.color;

      const tooltip = document.createElement('div');
      tooltip.className = 'clipmark-marker-tooltip';
      tooltip.textContent = `${formatTime(bm.time)}${bm.label ? ` — ${bm.label}` : ''}`;
      marker.appendChild(tooltip);

      marker.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const v = findVideoElement();
        if (v) v.currentTime = Number(bm.time);
      });

      layer.appendChild(marker);
    });
  });
}

function injectPlayerButton() {
  const controls = document.querySelector('.ytp-right-controls');
  if (!controls || controls.querySelector('.clipmark-player-btn')) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ytp-button clipmark-player-btn';
  btn.title = 'ClipMark: Bookmark timestamp (Alt+B)';
  btn.setAttribute('aria-label', 'ClipMark: Bookmark timestamp');
  btn.innerHTML = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
      <path d="M5 4.5C5 3.67 5.67 3 6.5 3h11C18.33 3 19 3.67 19 4.5v16.2a.5.5 0 0 1-.79.41L12 16.65l-6.21 4.46A.5.5 0 0 1 5 20.7V4.5Z" stroke="currentColor" stroke-width="2" fill="none"/>
    </svg>
  `;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    quickBookmarkCurrent();
  });

  controls.prepend(btn);
}

function setupTimelineHoverPin() {
  const progressBar = document.querySelector('.ytp-progress-bar');
  if (!progressBar || progressBar.dataset.clipmarkHoverBound) return;
  progressBar.dataset.clipmarkHoverBound = '1';

  const pin = document.createElement('button');
  pin.type = 'button';
  pin.className = 'clipmark-hover-pin';
  pin.title = 'Click to bookmark this timestamp';
  progressBar.appendChild(pin);

  let hoveredTime = 0;
  let isScrubbing = false;

  progressBar.addEventListener('mousedown', (e) => {
    if (e.target === pin || pin.contains(e.target)) return;
    isScrubbing = true;
    pin.style.display = 'none';
  });

  window.addEventListener('mouseup', () => {
    isScrubbing = false;
  });

  progressBar.addEventListener('mousemove', (e) => {
    if (isScrubbing || e.buttons !== 0) {
      pin.style.display = 'none';
      return;
    }
    const video = findVideoElement();
    if (!video || !video.duration || Number.isNaN(video.duration)) {
      pin.style.display = 'none';
      return;
    }
    const rect = progressBar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    hoveredTime = Math.floor(ratio * video.duration);
    pin.style.left = `${ratio * 100}%`;
    pin.textContent = `+ ${formatTime(hoveredTime)}`;
    pin.style.display = 'inline-flex';
  });

  progressBar.addEventListener('mouseleave', () => {
    pin.style.display = 'none';
  });

  pin.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    e.preventDefault();
  });

  pin.addEventListener('mouseup', (e) => {
    e.stopPropagation();
    e.preventDefault();
  });

  pin.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    quickBookmarkAt(hoveredTime);
  });
}

function injectSideFab() {
  const player = document.querySelector('#movie_player') || document.querySelector('.html5-video-player');
  if (!player) return;

  let fab = player.querySelector('.clipmark-side-fab');
  if (!fab) {
    fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'clipmark-side-fab';
    fab.title = 'ClipMark: Save current timestamp (Alt+B)';
    fab.innerHTML = `
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">
        <line x1="12" y1="5" x2="12" y2="19"/>
        <line x1="5" y1="12" x2="19" y2="12"/>
      </svg>
      <span class="clipmark-side-fab-time">0:00</span>
    `;
    fab.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      quickBookmarkCurrent();
    });
    player.appendChild(fab);
  }

  const video = findVideoElement();
  const timeEl = fab.querySelector('.clipmark-side-fab-time');
  if (timeEl && video && !Number.isNaN(video.currentTime)) {
    timeEl.textContent = formatTime(Math.floor(video.currentTime));
  }
}

function jumpAdjacentBookmark(direction) {
  const info = getVideoInfo();
  const video = findVideoElement();
  if (!info.videoId || !video) return;

  dbGet(['bookmarks'], (res) => {
    const list = ((res.bookmarks && res.bookmarks[info.videoId]) || [])
      .map((b) => b.time)
      .sort((a, b) => a - b);
    if (!list.length) return;

    const now = video.currentTime;
    let target = null;
    if (direction < 0) {
      const prev = list.filter((t) => t < now - 1.5);
      target = prev.length ? prev[prev.length - 1] : list[0];
    } else {
      const next = list.find((t) => t > now + 0.5);
      target = next !== undefined ? next : list[list.length - 1];
    }
    video.currentTime = target;
    showToast(`Jumped to ${formatTime(target)}`);
  });
}

document.addEventListener('keydown', (e) => {
  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    e.preventDefault();
    jumpAdjacentBookmark(e.key === 'ArrowLeft' ? -1 : 1);
  }
});

function injectTimebarPlusButton() {
  const leftControls = document.querySelector('.ytp-left-controls');
  const timeDisplay = leftControls && leftControls.querySelector('.ytp-time-display');
  const player = document.querySelector('#movie_player') || document.querySelector('.html5-video-player');
  if (!leftControls || !timeDisplay || !player || leftControls.querySelector('.clipmark-timebar-btn')) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ytp-button clipmark-timebar-btn';
  btn.title = 'ClipMark: Add timestamp with note';
  btn.setAttribute('aria-label', 'ClipMark: Add timestamp with note');
  btn.innerHTML = `
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round">
      <line x1="12" y1="5" x2="12" y2="19"/>
      <line x1="5" y1="12" x2="19" y2="12"/>
    </svg>
    <span>Mark</span>
  `;

  let popover = player.querySelector('.clipmark-note-popover');
  if (!popover) {
    popover = document.createElement('div');
    popover.className = 'clipmark-note-popover';
    popover.innerHTML = `
      <span class="clipmark-note-time">0:00</span>
      <input type="text" class="clipmark-note-input" placeholder="Add note… (Enter)" maxlength="80" autocomplete="off" />
      <button type="button" class="clipmark-note-save">Save</button>
    `;
    player.appendChild(popover);
  }

  const timeBadge = popover.querySelector('.clipmark-note-time');
  const noteInput = popover.querySelector('.clipmark-note-input');
  const saveBtn = popover.querySelector('.clipmark-note-save');
  let capturedTime = 0;

  const closePopover = () => popover.classList.remove('open');
  const commitPopover = () => {
    quickBookmarkAt(capturedTime, noteInput.value.trim());
    noteInput.value = '';
    closePopover();
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (popover.classList.contains('open')) {
      closePopover();
      return;
    }
    const video = findVideoElement();
    capturedTime = video && !Number.isNaN(video.currentTime) ? Math.floor(video.currentTime) : 0;
    timeBadge.textContent = formatTime(capturedTime);
    noteInput.value = '';
    popover.classList.add('open');
    setTimeout(() => noteInput.focus(), 10);
  });

  saveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    commitPopover();
  });

  noteInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      commitPopover();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePopover();
    }
  });

  popover.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', (e) => {
    if (popover.classList.contains('open') && !popover.contains(e.target) && e.target !== btn) {
      closePopover();
    }
  });

  leftControls.appendChild(btn);
}

function syncPlayerUI() {
  injectPlayerButton();
  injectTimebarPlusButton();
  setupTimelineHoverPin();
  renderTimelineMarkers();
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === 'GET_VIDEO_INFO') {
    sendResponse({ success: true, data: getVideoInfo() });
  } else if (message.type === 'JUMP_TO_TIME') {
    const video = findVideoElement();
    if (video && message.time != null) {
      try {
        video.currentTime = Number(message.time);
        sendResponse({ success: true });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    } else {
      sendResponse({ success: false, error: 'No video element or invalid time' });
    }
  } else if (message.type === 'QUICK_BOOKMARK') {
    quickBookmarkCurrent();
    sendResponse({ success: true });
  } else if (message.type === 'BOOKMARKS_UPDATED') {
    renderTimelineMarkers();
  }
});

let lastVideoId = new URL(location.href).searchParams.get('v');

function detectVideoChange() {
  const vid = new URL(location.href).searchParams.get('v');
  if (vid !== lastVideoId) {
    lastVideoId = vid;
    try {
      chrome.runtime.sendMessage({ type: 'VIDEO_CHANGED', videoId: vid }).catch(() => {});
    } catch {
      // Popup closed; ignore
    }
  }
  syncPlayerUI();
}

window.addEventListener('yt-navigate-finish', detectVideoChange);
window.addEventListener('popstate', detectVideoChange);
document.addEventListener('loadedmetadata', syncPlayerUI, true);

syncPlayerUI();
setInterval(syncPlayerUI, 2000);
