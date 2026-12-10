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

function quickBookmarkCurrent() {
  const info = getVideoInfo();
  if (!info.videoId) return;

  const time = info.currentTime ?? 0;
  chrome.storage.local.get(['bookmarks', 'videoMeta'], (res) => {
    const all = res.bookmarks || {};
    const meta = res.videoMeta || {};
    const arr = all[info.videoId] || [];
    arr.push({ time, label: '', createdAt: Date.now() });
    all[info.videoId] = arr;
    meta[info.videoId] = {
      title: info.title || 'Untitled Video',
      url: info.url,
    };
    chrome.storage.local.set({ bookmarks: all, videoMeta: meta }, () => {
      showToast(`Marked ${formatTime(time)}`);
    });
  });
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

  chrome.storage.local.get(['bookmarks'], (res) => {
    const list = (res.bookmarks && res.bookmarks[info.videoId]) || [];
    layer.innerHTML = '';

    list.forEach((bm) => {
      const pct = Math.min(100, Math.max(0, (bm.time / video.duration) * 100));
      const marker = document.createElement('div');
      marker.className = 'clipmark-marker';
      marker.style.left = `${pct}%`;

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

function syncPlayerUI() {
  injectPlayerButton();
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
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.bookmarks) {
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
