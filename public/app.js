const API_BASE = window.location.pathname.startsWith('/t')
  ? '/t/api'
  : 'https://vidhak.com/t/api';

const HISTORY_KEY = 'vidhak_tools_cover_history_v1';

const form = document.getElementById('extract-form');
const urlInput = document.getElementById('url-input');
const pasteBtn = document.getElementById('paste-btn');
const clearBtn = document.getElementById('clear-btn');
const submitBtn = document.getElementById('submit-btn');
const btnLabel = submitBtn.querySelector('.btn-label');
const btnSpinner = submitBtn.querySelector('.btn-spinner');
const detectedBadge = document.getElementById('detected-badge');
const statusBanner = document.getElementById('status-banner');
const resultsSection = document.getElementById('results-section');
const resultsTitle = document.getElementById('results-title');
const resultsMeta = document.getElementById('results-meta');
const resultsPlatformPill = document.getElementById('results-platform-pill');
const coversGrid = document.getElementById('covers-grid');
const historySection = document.getElementById('history-section');
const historyList = document.getElementById('history-list');
const clearHistoryBtn = document.getElementById('clear-history-btn');

function detectPlatform(value) {
  const lower = (value || '').toLowerCase();
  if (lower.includes('instagram.com') || lower.includes('instagr.am')) return 'instagram';
  if (lower.includes('facebook.com') || lower.includes('fb.watch') || lower.includes('fb.com')) return 'facebook';
  return null;
}

function updateInputAffordances() {
  const val = urlInput.value.trim();
  clearBtn.hidden = val.length === 0;
  const platform = detectPlatform(val);
  if (platform === 'instagram') {
    detectedBadge.textContent = 'IG';
    detectedBadge.className = 'detected-badge ig';
    detectedBadge.hidden = false;
  } else if (platform === 'facebook') {
    detectedBadge.textContent = 'FB';
    detectedBadge.className = 'detected-badge fb';
    detectedBadge.hidden = false;
  } else {
    detectedBadge.hidden = true;
  }
}

function setLoading(isLoading) {
  submitBtn.disabled = isLoading;
  btnLabel.textContent = isLoading ? 'Fetching...' : 'Get Cover';
  btnSpinner.hidden = !isLoading;
}

function showStatus(message, type = 'info') {
  statusBanner.textContent = message;
  statusBanner.className = `status-banner ${type}`;
  statusBanner.hidden = false;
}

function clearStatus() {
  statusBanner.hidden = true;
  statusBanner.textContent = '';
}

function buildImageProxyUrl(imageUrl, { download = false, name = 'vidhak-cover' } = {}) {
  const params = new URLSearchParams({ url: imageUrl });
  if (download) {
    params.set('download', '1');
    params.set('name', name);
  }
  return `${API_BASE}/image?${params.toString()}`;
}

function renderResults(data) {
  resultsSection.hidden = false;
  resultsTitle.textContent = data.title || 'Extracted Covers';
  resultsMeta.textContent = [
    data.author ? data.author : null,
    `${data.covers.length} ${data.covers.length === 1 ? 'cover' : 'covers'} found`,
  ]
    .filter(Boolean)
    .join(' · ');
  resultsPlatformPill.textContent = `${data.platform} · ${data.kind}`;

  coversGrid.innerHTML = '';

  data.covers.forEach((cover, index) => {
    const card = document.createElement('article');
    card.className = 'cover-card';

    const previewWrap = document.createElement('div');
    previewWrap.className = 'cover-preview-wrap';

    const img = document.createElement('img');
    img.src = buildImageProxyUrl(cover.url);
    img.alt = `${data.platform} ${data.kind} cover ${index + 1}`;
    img.loading = 'lazy';

    const labelPill = document.createElement('span');
    labelPill.className = 'cover-label-pill';
    labelPill.textContent = cover.label || `Cover ${index + 1}`;

    previewWrap.appendChild(img);
    previewWrap.appendChild(labelPill);

    const actions = document.createElement('div');
    actions.className = 'cover-actions';

    const metaLine = document.createElement('div');
    metaLine.className = 'cover-meta-line';
    metaLine.textContent =
      cover.width && cover.height ? `${cover.width} × ${cover.height} px` : 'Original resolution';

    img.addEventListener('load', () => {
      if (img.naturalWidth && img.naturalHeight) {
        metaLine.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
      }
    });

    const actionRow = document.createElement('div');
    actionRow.className = 'action-row';

    const filename = `${data.platform}-${data.kind}-${data.id || 'cover'}-${index + 1}`;
    const downloadLink = document.createElement('a');
    downloadLink.className = 'download-btn';
    downloadLink.href = buildImageProxyUrl(cover.url, { download: true, name: filename });
    downloadLink.download = `${filename}.jpg`;
    downloadLink.textContent = 'Download Cover';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-btn';
    copyBtn.textContent = 'Copy URL';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(cover.url);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => {
          copyBtn.textContent = 'Copy URL';
        }, 1600);
      } catch {
        copyBtn.textContent = 'Failed';
      }
    });

    actionRow.appendChild(downloadLink);
    actionRow.appendChild(copyBtn);
    actions.appendChild(metaLine);
    actions.appendChild(actionRow);

    card.appendChild(previewWrap);
    card.appendChild(actions);
    coversGrid.appendChild(card);
  });
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveHistoryItem(item) {
  const items = loadHistory().filter((entry) => entry.url !== item.url);
  items.unshift(item);
  const trimmed = items.slice(0, 6);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
  renderHistory();
}

function renderHistory() {
  const items = loadHistory();
  if (items.length === 0) {
    historySection.hidden = true;
    return;
  }

  historySection.hidden = false;
  historyList.innerHTML = '';

  items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'history-item';

    const urlSpan = document.createElement('span');
    urlSpan.className = 'history-item-url';
    urlSpan.textContent = `${item.platform.toUpperCase()} · ${item.url}`;

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'ghost-btn';
    loadBtn.textContent = 'Fetch again';
    loadBtn.addEventListener('click', () => {
      urlInput.value = item.url;
      updateInputAffordances();
      form.requestSubmit();
    });

    row.appendChild(urlSpan);
    row.appendChild(loadBtn);
    historyList.appendChild(row);
  });
}

urlInput.addEventListener('input', updateInputAffordances);

clearBtn.addEventListener('click', () => {
  urlInput.value = '';
  clearStatus();
  updateInputAffordances();
  urlInput.focus();
});

pasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      urlInput.value = text.trim();
      updateInputAffordances();
    }
  } catch {
    showStatus('Clipboard access was blocked by your browser. Paste manually with Ctrl+V / Cmd+V.', 'info');
  }
});

clearHistoryBtn.addEventListener('click', () => {
  localStorage.removeItem(HISTORY_KEY);
  renderHistory();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearStatus();

  const rawUrl = urlInput.value.trim();
  if (!rawUrl) {
    showStatus('Please paste a Facebook or Instagram Reel URL.', 'error');
    return;
  }

  setLoading(true);
  try {
    const response = await fetch(`${API_BASE}/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: rawUrl }),
    });
    const data = await response.json();

    if (!response.ok || !data.ok) {
      resultsSection.hidden = true;
      showStatus(data.error || 'Could not extract cover from that link.', 'error');
      return;
    }

    renderResults(data);
    saveHistoryItem({ url: rawUrl, platform: data.platform, kind: data.kind });
  } catch {
    showStatus('Network error while extracting cover. Please try again.', 'error');
  } finally {
    setLoading(false);
  }
});

updateInputAffordances();
renderHistory();
