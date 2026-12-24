'use strict';

(function initTaskWall(){
  const host = $('#task-wall');
  if (!host || !window.galleryData || !window.analyticsData) return;

  const { clips: gClips, groups: gGroups } = window.galleryData;
  const wallExtra = window.analyticsData.wallExtra || [];
  const groupNames = Object.keys(gGroups);

  // Map source label to a representative gallery tab index (1-based because 0 is Highlights)
  const sourceFallbackTab = {
    'HO-3D': 1, 'Panoptic': 2, 'ARCTIC': 10, 'BEHAVE': 4,
    'DexYCB': 5, 'Clutter': 6, 'BOP': 7, 'uCO3D': 11, 'CO3D': 11,
    'Spin': 9, 'Orbit': 9, 'Thickness': 9, 'Hover': 12,
  };

  const domainOfSource = src => {
    if (['DexYCB', 'ARCTIC', 'HO-3D'].includes(src)) return 'manip';
    if (['BEHAVE', 'Panoptic', 'BOP', 'uCO3D', 'CO3D'].includes(src)) return 'walks';
    return 'cues';
  };

  const allItems = [];
  for (const key of Object.keys(gClips)) {
    const c = gClips[key];
    const s = c.scores[0]; // Astra 6.3 [seen, moved, side]
    allItems.push({
      key,
      gallery: true,
      name: c.name,
      source: c.source,
      domain: domainOfSource(c.source),
      seen: s[0],
      moved: s[1],
      poster: `media/gallery/${key}/thumb.webp`,
      mp4: `media/gallery/${key}/input.mp4`,
    });
  }
  for (const w of wallExtra) {
    allItems.push({
      key: w.key,
      gallery: false,
      fallbackTab: sourceFallbackTab[w.source] || 0,
      name: w.name,
      source: w.source,
      domain: domainOfSource(w.source),
      seen: w.seen,
      moved: w.moved,
      poster: `media/wall/clips/${w.key}.webp`,
      mp4: `media/wall/clips/${w.key}.mp4`,
    });
  }

  let currentFilter = 'all';
  let wallVisible = false;
  const activeVideos = new Set();
  const MAX_LIVE_VIDEOS = 12;

  function stopAllWallVideos() {
    for (const v of activeVideos) {
      v.pause();
      v.removeAttribute('src');
      v.load();
      v.parentElement?.classList.remove('is-playing');
      v.remove();
    }
    activeVideos.clear();
  }

  async function attachVideo(tile, force = false) {
    if (tile.querySelector('video')) return;
    if (!force && (reduced.matches || !wallVisible)) return;
    if (!force && activeVideos.size >= MAX_LIVE_VIDEOS) {
      const oldest = activeVideos.values().next().value;
      if (oldest && !oldest.parentElement?.matches(':hover')) {
        oldest.pause();
        oldest.removeAttribute('src');
        oldest.load();
        oldest.parentElement?.classList.remove('is-playing');
        oldest.remove();
        activeVideos.delete(oldest);
      } else if (!force) {
        return;
      }
    }
    const mp4 = tile.dataset.mp4;
    if (!mp4) return;
    const v = document.createElement('video');
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.setAttribute('aria-hidden', 'true');
    tile.appendChild(v);
    activeVideos.add(v);
    try {
      const src = await filmSource(mp4);
      if (!v.isConnected) return;
      v.src = src;
      await v.play();
      tile.classList.add('is-playing');
    } catch {
      activeVideos.delete(v);
      v.remove();
    }
  }

  function tileHTML(item) {
    const drop = item.seen - item.moved;
    const movedCls = drop >= 0.22 ? 'is-drop' : '';
    return `<button type="button" class="wall-tile" data-key="${item.key}" data-gallery="${item.gallery ? '1' : '0'}"
        data-tab="${item.fallbackTab ?? ''}" data-mp4="${item.mp4}"
        aria-label="${item.name} (${item.source}): Input ${fixed(item.seen)}, Moved ${fixed(item.moved)}. Open 3D comparison">
      <img loading="lazy" decoding="async" src="${assetPath(item.poster)}" alt="">
      <span class="wall-meta" aria-hidden="true">
        <span class="wall-title"><b>${item.name}</b><i>${item.source}</i></span>
        <span class="wall-score ${movedCls}">${fixed(item.seen)} → <b>${fixed(item.moved)}</b></span>
      </span>
    </button>`;
  }

  function distributeRows(filter) {
    if (filter === 'all') {
      const r1 = allItems.filter(x => x.domain === 'manip');
      const r2 = allItems.filter(x => x.domain === 'walks');
      const r3 = allItems.filter(x => x.domain === 'cues');
      // Balance row counts cleanly (~21 each) by lending a few abundant manipulation clips to row 3
      while (r1.length > 22 && r3.length < 20) r3.push(r1.pop());
      return [r1, r2, r3];
    }
    const pool = allItems.filter(x => x.domain === filter);
    const half = Math.ceil(pool.length / 2);
    return [pool.slice(0, half), pool.slice(half)];
  }

  function renderWall() {
    stopAllWallVideos();
    const rows = distributeRows(currentFilter);
    host.innerHTML = rows.map((items, idx) => {
      // Duplicate items once for seamless -50% infinite CSS marquee loop
      const minItems = items.length < 10 ? [...items, ...items] : items;
      const doubled = [...minItems, ...minItems];
      const dir = idx % 2 === 1 ? 'reverse' : 'normal';
      const dur = Math.round(minItems.length * 3.7);
      return `<div class="wall-row" style="--marquee-dur:${dur}s;--marquee-dir:${dir}">
        <div class="wall-track">${doubled.map(tileHTML).join('')}</div>
      </div>`;
    }).join('');
    if (wallVisible && !reduced.matches) seedVisibleVideos();
  }

  function seedVisibleVideos() {
    if (!wallVisible || reduced.matches) return;
    const tiles = $$('.wall-tile', host);
    const w = window.innerWidth;
    const visible = tiles.filter(t => {
      const r = t.getBoundingClientRect();
      return r.right > 40 && r.left < w - 40;
    });
    // Stagger a balanced subset across all rows for lively, smooth motion
    const step = Math.max(1, Math.floor(visible.length / 10));
    for (let i = 0; i < visible.length && activeVideos.size < 10; i += step) {
      attachVideo(visible[i], false);
    }
  }

  host.addEventListener('pointerenter', e => {
    const tile = e.target.closest('.wall-tile');
    if (tile) attachVideo(tile, true);
  }, true);

  host.addEventListener('click', e => {
    const tile = e.target.closest('.wall-tile');
    if (!tile || !window.openGalleryClip) return;
    if (tile.dataset.gallery === '1') {
      window.openGalleryClip(tile.dataset.key);
    } else {
      window.openGalleryClip(null, Number(tile.dataset.tab || 0));
    }
  });

  const filterBtns = $$('[data-wall-filter]');
  filterBtns.forEach(btn => {
    btn.onclick = () => {
      currentFilter = btn.dataset.wallFilter;
      filterBtns.forEach(b => b.setAttribute('aria-pressed', b === btn));
      renderWall();
    };
  });

  const io = new IntersectionObserver(entries => {
    wallVisible = entries[0].isIntersecting;
    if (wallVisible && !reduced.matches) {
      seedVisibleVideos();
    } else {
      stopAllWallVideos();
    }
  }, { rootMargin: '120px 0px' });

  renderWall();
  io.observe(host);

  setInterval(() => {
    if (wallVisible && !reduced.matches && !document.hidden) seedVisibleVideos();
  }, 3200);
})();
