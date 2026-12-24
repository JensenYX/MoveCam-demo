'use strict';

(function initAnalytics(){
  const data = window.analyticsData;
  const board = window.boardData;
  if (!data || !board) return;

  const NS = 'http://www.w3.org/2000/svg';

  /* =========================================================================
   * 1. RLE-Style Interactive Pareto Frontier Chart (#pareto-svg)
   * ========================================================================= */
  const paretoSvg = $('#pareto-svg');
  const paretoTip = $('#pareto-tip');
  const paretoSub = $('#pareto-sub');
  const paretoNote = $('#pareto-note');

  if (paretoSvg) {
    let xMode = 'cost';   // 'cost' | 'tok' | 'wall'
    let yMode = 'novel';  // 'novel' | 'seen' | 'novel60'
    let showCI = true;
    let currentSubset = 'all';

    const X_META = {
      cost: {
        label: 'ESTIMATED MEAN API COST PER SCENE · USD, LOG SCALE',
        better: '↖ BETTER: HIGHER SCORE, LOWER COST',
        note: 'API costs use Dec 2026 list rates per 1M input/output tokens (including repair turns). Switch to Tokens or Wall time to include the 3 self-hosted FP8 models.',
        getVal: s => s.cost,
        fmt: v => v < 1 ? '$' + v.toFixed(2) : '$' + v.toFixed(2),
        ticks: [0.05, 0.1, 0.2, 0.5, 1, 2, 5],
        fmtTick: v => v < 1 ? '$' + v : '$' + v,
      },
      tok: {
        label: 'MEAN TOTAL TOKENS PER SCENE (INPUT + OUTPUT) · LOG SCALE',
        better: '↖ BETTER: HIGHER SCORE, FEWER TOKENS',
        note: 'Includes all 15 coding models (12 hosted APIs + 3 self-hosted FP8 models). Counts all input frames and multi-round Blender repair turns.',
        getVal: s => s.tok ? s.tok / 1000 : null,
        fmt: v => Math.round(v) + 'k tok',
        ticks: [40, 60, 100, 200, 400, 600],
        fmtTick: v => v + 'k',
      },
      wall: {
        label: 'MEAN END-TO-END WALL TIME PER SCENE · MINUTES, LOG SCALE',
        better: '↖ BETTER: HIGHER SCORE, FASTER RUNTIME',
        note: 'End-to-end session wall time per scene (model generation + headless Blender execution & visual feedback renders).',
        getVal: s => s.wall_s ? s.wall_s / 60 : null,
        fmt: v => v < 10 ? v.toFixed(1) + ' min' : Math.round(v) + ' min',
        ticks: [4, 8, 15, 30, 60, 90],
        fmtTick: v => v + 'm',
      },
    };

    const Y_META = {
      novel:   { label: 'MOVED SCORE (WITHHELD CAMERAS)', short: 'Moved' },
      seen:    { label: 'INPUT SCORE (RECORDING CAMERA)', short: 'Input' },
      novel60: { label: 'MOVED AT 60°+ (FAR VIEWPOINTS)', short: '60°+' },
    };

    function solveLabels(pts, box, frontierSegs) {
      // Deterministic multi-anchor label placement avoiding node, label, and frontier-line overlaps
      const placed = [];
      const nodeCircles = pts.map(p => ({ x: p.px, y: p.py, r: 16.5 }));
      const order = [...pts].sort((a, b) => (b.pareto - a.pareto) || (b.y - a.y));

      const candidatesPareto = [
        [-17, -13, 'end'],
        [  0, -25, 'middle'],
        [ 17, -13, 'start'],
        [-22, -24, 'end'],
        [  0, -34, 'middle'],
        [-18,  15, 'end'],
        [ 18,  15, 'start'],
      ];
      const candidatesDom = [
        [ 17,  13, 'start'],
        [  0,  29, 'middle'],
        [-17,  13, 'end'],
        [ 17, -11, 'start'],
        [-17, -11, 'end'],
        [  0, -25, 'middle'],
        [-20,  27, 'end'],
        [ 20,  27, 'start'],
        [  0,  38, 'middle'],
        [ 24, -22, 'start'],
        [-24, -22, 'end'],
      ];

      function segHitsRect(x0, y0, x1, y1, s) {
        // Sample 6 points along segment to penalize labels crossing the Pareto frontier curve
        for (let k = 1; k <= 5; k++) {
          const t = k / 6;
          const sx = s.x1 + (s.x2 - s.x1) * t;
          const sy = s.y1 + (s.y2 - s.y1) * t;
          if (sx >= x0 - 2 && sx <= x1 + 2 && sy >= y0 - 2 && sy <= y1 + 2) return true;
        }
        return false;
      }

      const out = new Map();
      for (const p of order) {
        const w = Math.max(p.titleText.length * 7.6, p.subText.length * 7.4) + 14;
        const h = 28;
        let best = null, bestPenalty = Infinity;
        const cands = p.pareto ? candidatesPareto : candidatesDom;

        for (const [dx, dy, anchor] of cands) {
          const lx = p.px + dx;
          const ly = p.py + dy;
          const x0 = anchor === 'start' ? lx : anchor === 'end' ? lx - w : lx - w / 2;
          const x1 = x0 + w;
          const y0 = ly - 11;
          const y1 = y0 + h;

          let penalty = 0;
          if (x0 < box.l + 4) penalty += (box.l + 4 - x0) * 14;
          if (x1 > box.r - 4) penalty += (x1 - (box.r - 4)) * 14;
          if (y0 < box.t + 18) penalty += (box.t + 18 - y0) * 14;
          if (y1 > box.b - 4) penalty += (y1 - (box.b - 4)) * 14;

          for (const c of nodeCircles) {
            const nx = Math.max(x0 - 3, Math.min(c.x, x1 + 3));
            const ny = Math.max(y0 - 2, Math.min(c.y, y1 + 2));
            const d2 = (nx - c.x) ** 2 + (ny - c.y) ** 2;
            if (d2 < c.r ** 2) penalty += 600 + (c.r - Math.sqrt(d2)) * 40;
          }
          for (const r of placed) {
            const ox = Math.min(x1 + 14, r.x1) - Math.max(x0 - 14, r.x0);
            const oy = Math.min(y1 + 5, r.y1) - Math.max(y0 - 5, r.y0);
            if (ox > 0 && oy > 0) penalty += 1000 + ox * oy;
          }
          for (const seg of frontierSegs) {
            if (segHitsRect(x0, y0, x1, y1, seg)) penalty += 380;
          }
          // Keep space clear on the left when another model sits closely to the left
          if (anchor === 'end' && pts.some(q => q !== p && q.px < p.px && p.px - q.px < 125 && Math.abs(p.py - q.py) < 42)) {
            penalty += 90;
          }
          penalty += Math.hypot(dx, dy) * 0.25;

          if (penalty < bestPenalty) {
            bestPenalty = penalty;
            best = { lx, ly, anchor, x0, y0, x1, y1, leader: Math.hypot(dx, dy) > 22 };
          }
        }
        placed.push(best);
        out.set(p.i, best);
      }
      return out;
    }

    function drawPareto() {
      const xm = X_META[xMode];
      const ym = Y_META[yMode];
      const setLabel = currentSubset === 'all' ? '690 scenes' : `${board.sets[currentSubset][0]} (${board.sets[currentSubset][1]} scenes)`;
      paretoSub.textContent = `Mean ${ym.short} score against ${xMode === 'cost' ? 'API cost' : xMode === 'tok' ? 'token use' : 'wall-clock runtime'} per scene (${setLabel}).`;
      paretoNote.textContent = xm.note;

      const W = 1060, H = 456;
      const box = { l: 64, r: 1028, t: 38, b: 404 };
      const pw = box.r - box.l, ph = box.b - box.t;

      // Gather valid points
      const raw = [];
      board.models.forEach((bm, i) => {
        const r = bm.results[currentSubset];
        const am = data.models[i];
        const sub = am.sub[currentSubset];
        const xv = xm.getVal(sub);
        const yv = r[yMode];
        if (xv == null || yv == null || xv <= 0) return;
        raw.push({
          i, name: bm.name, brand: bm.brand, open: am.open,
          x: xv, y: yv, r, sub, am,
          ci: yMode === 'novel' ? sub.novel_ci : null,
        });
      });

      const xs = raw.map(p => p.x);
      const minLog = Math.log10(Math.min(...xs, xm.ticks[0]) * 0.86);
      const maxLog = Math.log10(Math.max(...xs, xm.ticks[xm.ticks.length - 1]) * 1.18);
      const xOf = v => box.l + ((Math.log10(v) - minLog) / (maxLog - minLog)) * pw;
      const yMax = 1.0;
      const yOf = v => box.b - (Math.max(0, Math.min(yMax, v)) / yMax) * ph;

      // Compute Pareto frontier (lower X and higher Y is better)
      const byX = [...raw].sort((a, b) => a.x - b.x || b.y - a.y);
      let bestY = -Infinity;
      const frontier = [];
      for (const p of byX) {
        if (p.y > bestY + 1e-4) {
          p.pareto = 1;
          bestY = p.y;
          frontier.push(p);
        } else {
          p.pareto = 0;
        }
      }

      raw.forEach(p => {
        p.px = xOf(p.x);
        p.py = yOf(p.y);
        p.titleText = p.name;
        p.subText = `${fixed(p.y)} · ${xm.fmt(p.x)}`;
      });

      const frontierSegs = [];
      let areaD = '', lineD = '';
      if (frontier.length) {
        const f0 = frontier[0], fn = frontier[frontier.length - 1];
        frontierSegs.push({ x1: box.l, y1: f0.py, x2: f0.px, y2: f0.py });
        for (let k = 0; k < frontier.length - 1; k++) {
          frontierSegs.push({ x1: frontier[k].px, y1: frontier[k].py, x2: frontier[k+1].px, y2: frontier[k+1].py });
        }
        frontierSegs.push({ x1: fn.px, y1: fn.py, x2: box.r, y2: fn.py });
        const ptsStr = frontier.map(p => `${p.px.toFixed(1)},${p.py.toFixed(1)}`).join(' L ');
        lineD = `M ${box.l},${f0.py.toFixed(1)} L ${ptsStr} L ${box.r},${fn.py.toFixed(1)}`;
        areaD = `${lineD} L ${box.r},${box.b} L ${box.l},${box.b} Z`;
      }

      const labels = solveLabels(raw, box, frontierSegs);

      const yTicks = [0, 0.2, 0.4, 0.6, 0.8, 1.0];
      const activeXTicks = xm.ticks.filter(t => Math.log10(t) >= minLog - 0.02 && Math.log10(t) <= maxLog + 0.02);

      paretoSvg.innerHTML = `
        <defs>
          <linearGradient id="pareto-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#254f8e" stop-opacity="0.095"/>
            <stop offset="100%" stop-color="#254f8e" stop-opacity="0.012"/>
          </linearGradient>
        </defs>
        <!-- Drafting grid -->
        <g class="p-grid">
          ${yTicks.map(v => {
            const y = yOf(v).toFixed(1);
            return `<line x1="${box.l}" y1="${y}" x2="${box.r}" y2="${y}" class="${v === 0 ? 'axis-solid' : 'axis-dot'}"/>
                    <text x="${box.l - 10}" y="${+y + 4}" text-anchor="end" class="axis-num">${v === 0 ? '0' : v.toFixed(2)}</text>`;
          }).join('')}
          ${activeXTicks.map(t => {
            const x = xOf(t).toFixed(1);
            return `<line x1="${x}" y1="${box.t}" x2="${x}" y2="${box.b}" class="axis-dot"/>
                    <text x="${x}" y="${box.b + 20}" text-anchor="middle" class="axis-num">${xm.fmtTick(t)}</text>`;
          }).join('')}
        </g>
        <!-- Axis titles & RLE direction callout -->
        <text x="${box.l}" y="18" class="axis-cap">${ym.label}</text>
        <text x="${box.l + 10}" y="${box.t + 20}" class="better-cap">${xm.better}</text>
        <text x="${box.r}" y="${H - 8}" text-anchor="end" class="axis-cap">${xm.label}</text>

        <!-- Pareto shaded region & frontier curve -->
        ${areaD ? `<path d="${areaD}" fill="url(#pareto-fill)"/>` : ''}
        ${lineD ? `<path d="${lineD}" fill="none" stroke="#254f8e" stroke-width="2" stroke-linejoin="round"/>` : ''}

        <!-- Hover crosshair -->
        <g id="p-cross" hidden>
          <line id="p-cx" y1="${box.t}" y2="${box.b}" stroke="#9ca3af" stroke-dasharray="3 3"/>
          <line id="p-cy" x1="${box.l}" x2="${box.r}" stroke="#9ca3af" stroke-dasharray="3 3"/>
        </g>

        <!-- 95% Bootstrap CI whiskers -->
        <g class="p-cis">
          ${showCI ? raw.filter(p => p.ci).map(p => {
            const y0 = yOf(p.ci[0]).toFixed(1), y1 = yOf(p.ci[1]).toFixed(1), x = p.px.toFixed(1);
            const col = p.pareto ? '#254f8e' : '#9ca3af';
            return `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="${col}" stroke-width="1.2" opacity="0.65"/>
                    <line x1="${+x - 3.5}" y1="${y0}" x2="${+x + 3.5}" y2="${y0}" stroke="${col}" stroke-width="1.2" opacity="0.65"/>
                    <line x1="${+x - 3.5}" y1="${y1}" x2="${+x + 3.5}" y2="${y1}" stroke="${col}" stroke-width="1.2" opacity="0.65"/>`;
          }).join('') : ''}
        </g>

        <!-- Leader ticks for displaced labels -->
        <g class="p-leaders">
          ${raw.map(p => {
            const lb = labels.get(p.i);
            if (!lb || !lb.leader) return '';
            const tx = lb.anchor === 'start' ? lb.lx - 3 : lb.anchor === 'end' ? lb.lx + 3 : lb.lx;
            return `<line x1="${p.px.toFixed(1)}" y1="${p.py.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(lb.ly - 2).toFixed(1)}" stroke="#b8b5ac" stroke-width="0.9"/>`;
          }).join('')}
        </g>

        <!-- Circular Brand-Logo Nodes -->
        <g class="p-nodes">
          ${raw.map(p => {
            const ring = p.pareto ? '#254f8e' : '#b2b0a7';
            const sw = p.pareto ? 2.1 : 1.4;
            const dash = p.open ? 'stroke-dasharray="3 2"' : '';
            const rNode = p.pareto ? 14 : 12.5;
            const iconSz = p.pareto ? 15 : 13.5;
            return `<g class="p-node ${p.pareto ? 'is-pareto' : 'is-dom'}" data-idx="${p.i}" tabindex="0"
                       role="button" aria-label="${p.name}: ${ym.short} ${fixed(p.y)}, ${xm.fmt(p.x)}. Watch reconstruction"
                       transform="translate(${p.px.toFixed(1)},${p.py.toFixed(1)})">
              <circle r="${rNode}" fill="#ffffff" stroke="${ring}" stroke-width="${sw}" ${dash}/>
              <image href="${assetPath('assets/brands/' + p.brand + '.svg')}" x="${-iconSz/2}" y="${-iconSz/2}" width="${iconSz}" height="${iconSz}"/>
            </g>`;
          }).join('')}
        </g>

        <!-- Collision-resolved direct annotations -->
        <g class="p-labels">
          ${raw.map(p => {
            const lb = labels.get(p.i);
            if (!lb) return '';
            return `<g class="p-label ${p.pareto ? 'is-pareto' : 'is-dom'}" data-idx="${p.i}">
              <text x="${lb.lx.toFixed(1)}" y="${lb.ly.toFixed(1)}" text-anchor="${lb.anchor}" class="p-lbl-name">${p.titleText}</text>
              <text x="${lb.lx.toFixed(1)}" y="${(lb.ly + 12.5).toFixed(1)}" text-anchor="${lb.anchor}" class="p-lbl-val">${p.subText}</text>
            </g>`;
          }).join('')}
        </g>`;

      const cross = $('#p-cross', paretoSvg), cxLine = $('#p-cx', paretoSvg), cyLine = $('#p-cy', paretoSvg);
      const showPointTip = (p, evt) => {
        cross.removeAttribute('hidden');
        cxLine.setAttribute('x1', p.px); cxLine.setAttribute('x2', p.px);
        cyLine.setAttribute('y1', p.py); cyLine.setAttribute('y2', p.py);
        const ciTxt = p.sub.novel_ci ? ` [${fixed(p.sub.novel_ci[0])}, ${fixed(p.sub.novel_ci[1])}]` : '';
        const costLine = p.sub.cost != null
          ? `<div><span>API cost / scene</span><b>$${p.sub.cost.toFixed(2)}</b></div>` +
            (currentSubset === 'all' && p.am.main_usd ? `<div><span>Full 690-scene total</span><b>$${p.am.main_usd.toLocaleString()}</b></div>` : '')
          : `<div><span>Deployment</span><b>${p.am.note || 'Self-hosted FP8'}</b></div>`;
        paretoTip.innerHTML = `
          <div class="tip-title"><img src="${assetPath('assets/brands/' + p.brand + '.svg')}" width="14" height="14" alt=""><strong>${p.name}</strong>${p.pareto ? '<em>Frontier</em>' : ''}</div>
          <div class="tip-rows">
            <div><span>Moved (unseen)</span><b>${fixed(p.r.novel)}${ciTxt}</b></div>
            <div><span>Input · Gap</span><b>${fixed(p.r.seen)} · −${fixed(p.r.gap)}</b></div>
            ${costLine}
            <div><span>Tokens / scene</span><b>${Math.round(p.sub.tok / 1000)}k (${Math.round(p.sub.in_tok / 1000)}k in + ${Math.round(p.sub.out_tok / 1000)}k out)</b></div>
            ${p.sub.wall_s ? `<div><span>Mean wall time</span><b>${(p.sub.wall_s / 60).toFixed(1)} min (${Math.round(p.sub.wall_s)} s)</b></div>` : ''}
          </div>
          <div class="tip-cta">Click node to watch 3D reconstruction →</div>`;
        paretoTip.hidden = false;
        const wrapRect = paretoSvg.parentElement.getBoundingClientRect();
        const relX = (p.px / W) * wrapRect.width;
        const relY = (p.py / H) * wrapRect.height;
        paretoTip.style.left = Math.min(wrapRect.width - 260, Math.max(12, relX + 18)) + 'px';
        paretoTip.style.top = Math.max(10, relY - 36) + 'px';
      };

      $$('.p-node', paretoSvg).forEach(el => {
        const p = raw.find(item => item.i === Number(el.dataset.idx));
        el.onpointerenter = e => showPointTip(p, e);
        el.onfocus = e => showPointTip(p, e);
        el.onpointerleave = () => { cross.setAttribute('hidden', ''); paretoTip.hidden = true; };
        el.onblur = () => { cross.setAttribute('hidden', ''); paretoTip.hidden = true; };
        const activate = () => {
          document.dispatchEvent(new CustomEvent('show-model', { detail: p.i }));
          $('#camera')?.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth' });
        };
        el.onclick = activate;
        el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } };
      });
    }

    $$('#pareto-x button').forEach(btn => {
      btn.onclick = () => {
        xMode = btn.dataset.px;
        $$('#pareto-x button').forEach(b => b.setAttribute('aria-pressed', b === btn));
        drawPareto();
      };
    });
    $$('#pareto-y button').forEach(btn => {
      btn.onclick = () => {
        yMode = btn.dataset.py;
        $$('#pareto-y button').forEach(b => b.setAttribute('aria-pressed', b === btn));
        drawPareto();
      };
    });
    const ciBtn = $('#pareto-ci');
    if (ciBtn) {
      ciBtn.onclick = () => {
        showCI = !showCI;
        ciBtn.setAttribute('aria-pressed', showCI);
        drawPareto();
      };
    }
    document.addEventListener('board-source-change', e => {
      currentSubset = e.detail;
      drawPareto();
    });
    drawPareto();
  }

  /* =========================================================================
   * 2. Chapter 05: Interactive 13-Source Hidden Collapse Chart (#collapse-chart)
   * ========================================================================= */
  const collapseHost = $('#collapse-chart');
  if (collapseHost && data.families) {
    let cmMode = 'rate';
    const sourceToTab = {
      RX_HO3: 1, R1: 2, RX_ARC: 3, RX_BHV: 4, RX_DEX: 5,
      LH: 6, RX_BOP: 7, RW_UCO: 8, R2: 8, DX6: 9, DX5: 9, DX3: 9, DX2: 12,
    };

    function renderCollapse() {
      const items = data.families.filter(f => f.code !== 'all');
      const sorted = [...items].sort((a, b) =>
        cmMode === 'rate' ? (b.rate - a.rate || b.gap - a.gap) : (b.gap - a.gap)
      );

      if (cmMode === 'rate') {
        collapseHost.innerHTML = sorted.map(f => {
          const pct = (f.rate * 100).toFixed(1);
          const severe = f.rate >= 0.25;
          return `<button type="button" class="c-row" data-tab="${sourceToTab[f.code] || 0}"
              title="Open ${f.name} scenes in gallery">
            <span class="c-src"><b>${f.name}</b><i>${f.clips} clips</i></span>
            <span class="c-bar-wrap">
              <span class="c-bar ${severe ? 'is-severe' : ''}" style="width:${Math.max(f.rate * 100 * 1.65, f.fail ? 1.8 : 0).toFixed(1)}%"></span>
            </span>
            <span class="c-frac">${f.fail} / ${f.good}</span>
            <strong class="c-pct ${severe ? 'is-severe' : ''}">${pct}%</strong>
          </button>`;
        }).join('');
      } else {
        collapseHost.innerHTML = sorted.map(f => {
          const left = (f.moved * 100).toFixed(1);
          const right = (f.input * 100).toFixed(1);
          const w = Math.max(0, (f.input - f.moved) * 100).toFixed(1);
          return `<button type="button" class="c-row" data-tab="${sourceToTab[f.code] || 0}"
              title="Open ${f.name} scenes in gallery">
            <span class="c-src"><b>${f.name}</b><i>${f.clips} clips</i></span>
            <span class="c-bar-wrap is-dumbbell">
              <i class="c-drop-line" style="left:${left}%;width:${w}%"></i>
              <i class="c-dot-moved" style="left:${left}%"></i>
              <i class="c-dot-input" style="left:${right}%"></i>
            </span>
            <span class="c-frac">${fixed(f.input)} → ${fixed(f.moved)}</span>
            <strong class="c-pct">−${fixed(f.gap)}</strong>
          </button>`;
        }).join('');
      }

      $$('.c-row', collapseHost).forEach(btn => {
        btn.onclick = () => {
          if (window.openGalleryClip) window.openGalleryClip(null, Number(btn.dataset.tab));
        };
      });
    }

    $$('#collapse-mode button').forEach(btn => {
      btn.onclick = () => {
        cmMode = btn.dataset.cm;
        $$('#collapse-mode button').forEach(b => b.setAttribute('aria-pressed', b === btn));
        renderCollapse();
      };
    });
    renderCollapse();
  }

  /* =========================================================================
   * 3. Chapter 07: 60-Clip Stereo Scatter & Ray-Error Explorer (#stereo-svg)
   * ========================================================================= */
  const stereoSvg = $('#stereo-svg');
  const stereoTip = $('#stereo-tip');
  const rayBars = $('#ray-bars');

  if (stereoSvg && data.stereo) {
    const clips60 = data.stereo.clips;
    const W = 460, H = 360;
    const box = { l: 52, r: 432, t: 28, b: 312 };
    const sz = box.r - box.l; // 380? Make square plot area: 284x284 centered cleanly
    const side = 284;
    const ox = 62, oy = 28;
    const xOf = v => ox + v * side;
    const yOf = v => oy + (1 - v) * side;
    const ticks = [0, 0.25, 0.5, 0.75, 1.0];

    stereoSvg.innerHTML = `
      <rect x="${ox}" y="${oy}" width="${side}" height="${side}" fill="#f6f5f0" stroke="#d5d3ca"/>
      <!-- Favourable upper-left triangle subtle wash -->
      <polygon points="${ox},${oy} ${ox+side},${oy} ${ox},${oy+side}" fill="#254f8e" fill-opacity="0.045"/>
      ${ticks.map(t => {
        const x = xOf(t).toFixed(1), y = yOf(t).toFixed(1);
        return `<line x1="${ox}" y1="${y}" x2="${ox+side}" y2="${y}" class="axis-dot"/>
                <line x1="${x}" y1="${oy}" x2="${x}" y2="${oy+side}" class="axis-dot"/>
                <text x="${ox - 8}" y="${+y + 3.5}" text-anchor="end" class="axis-num">${t === 0 || t === 1 ? t : t.toFixed(2)}</text>
                <text x="${x}" y="${oy + side + 16}" text-anchor="middle" class="axis-num">${t === 0 || t === 1 ? t : t.toFixed(2)}</text>`;
      }).join('')}
      <!-- Diagonal parity line y = x -->
      <line x1="${ox}" y1="${oy+side}" x2="${ox+side}" y2="${oy}" stroke="#7c828d" stroke-width="1.1" stroke-dasharray="4 3"/>
      <text x="${ox}" y="${oy - 9}" class="better-cap">↖ ABOVE DIAGONAL: 56 OF 60 CLIPS IMPROVE</text>
      <text x="${ox + side / 2}" y="${H - 8}" text-anchor="middle" class="axis-cap">1 CAMERA · 16 FRAMES (MOVED)</text>
      <text x="16" y="${oy + side / 2}" text-anchor="middle" transform="rotate(-90 16 ${oy + side / 2})" class="axis-cap">2 CAMERAS · 8 + 8 FRAMES</text>

      <!-- Legend -->
      <g transform="translate(${ox + side + 16}, ${oy + 12})">
        <circle cx="6" cy="0" r="4" fill="#fff" stroke="#254f8e" stroke-width="1.5"/>
        <text x="15" y="3.5" class="s-leg">DexYCB (30)</text>
        <polygon points="6,17 10.5,21.5 6,26 1.5,21.5" fill="#373b42"/>
        <text x="15" y="25" class="s-leg">ARCTIC (30)</text>
        <circle cx="6" cy="43" r="5.5" fill="none" stroke="#c14c32" stroke-width="1.4"/>
        <text x="15" y="46.5" class="s-leg">Box examples</text>
      </g>

      <!-- 60 paired clips -->
      <g class="s-points">
        ${clips60.map((c, idx) => {
          const x = xOf(c.c16).toFixed(1), y = yOf(c.v2).toFixed(1);
          const hlRing = c.hl ? `<circle cx="${x}" cy="${y}" r="8" fill="none" stroke="#c14c32" stroke-width="1.5"/>` : '';
          const shape = c.group === 'DexYCB'
            ? `<circle cx="${x}" cy="${y}" r="4.1" fill="#ffffff" stroke="#254f8e" stroke-width="1.5"/>`
            : `<polygon points="${x},${+y-4.6} ${+x+4.6},${y} ${x},${+y+4.6} ${+x-4.6},${y}" fill="#373b42" stroke="#ffffff" stroke-width="0.6"/>`;
          return `<g class="s-pt ${c.hl ? 'is-hl' : ''}" data-sidx="${idx}" tabindex="0" role="button"
                     aria-label="${c.label}: 1x16 ${fixed(c.c16)} to 2x8 ${fixed(c.v2)}">${hlRing}${shape}</g>`;
        }).join('')}
      </g>`;

    $$('.s-pt', stereoSvg).forEach(el => {
      const c = clips60[Number(el.dataset.sidx)];
      const show = () => {
        const sign = c.gain >= 0 ? '+' : '−';
        stereoTip.innerHTML = `
          <div class="tip-title"><strong>${c.label}</strong>${c.hl ? `<em>${c.hl}</em>` : ''}</div>
          <div class="tip-rows">
            <div><span>Camera separation</span><b>${c.angle}°</b></div>
            <div><span>1 cam (16 frames)</span><b>${fixed(c.c16)}</b></div>
            <div><span>2 cams (8 + 8)</span><b>${fixed(c.v2)} (${sign}${Math.abs(c.gain).toFixed(2)})</b></div>
          </div>`;
        stereoTip.hidden = false;
        const rect = stereoSvg.parentElement.getBoundingClientRect();
        const px = (xOf(c.c16) / W) * rect.width;
        const py = (yOf(c.v2) / H) * rect.height;
        stereoTip.style.left = Math.min(rect.width - 220, Math.max(8, px + 12)) + 'px';
        stereoTip.style.top = Math.max(8, py - 24) + 'px';
      };
      el.onpointerenter = show;
      el.onfocus = show;
      el.onpointerleave = () => { stereoTip.hidden = true; };
      el.onblur = () => { stereoTip.hidden = true; };
      if (c.hl) {
        el.onclick = () => {
          const targetAction = c.hl.includes('Box 1') ? 'lifted' : 'supported';
          $(`#boxes [data-action="${targetAction}"]`)?.click();
          $(`#boxes [data-action="V2"]`)?.click();
          $('#boxes')?.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'center' });
        };
      }
    });

    if (rayBars && data.stereo.ray_cm) {
      const maxCm = 30;
      rayBars.innerHTML = `
        <div class="ray-head">
          <h5>Median error along camera A’s viewing ray (cm, lower is better)</h5>
          <div class="ray-legend">
            <span><i class="rb-c16"></i>1×16 frames</span>
            <span><i class="rb-c8"></i>1×8 frames</span>
            <span><i class="rb-v2"></i>2×8 stereo</span>
          </div>
        </div>
        ${data.stereo.ray_cm.map(m => `
          <div class="ray-group">
            <div class="ray-model">${m.name}</div>
            <div class="ray-tracks">
              <div class="ray-row"><span>A × 16</span><i><b class="rb-c16" style="width:${(m.c16/maxCm*100).toFixed(1)}%"></b></i><em>${m.c16.toFixed(2)} cm</em></div>
              <div class="ray-row"><span>A × 8</span><i><b class="rb-c8" style="width:${(m.c8/maxCm*100).toFixed(1)}%"></b></i><em>${m.c8.toFixed(2)} cm</em></div>
              <div class="ray-row is-v2"><span>A×8 + B×8</span><i><b class="rb-v2" style="width:${(m.v2/maxCm*100).toFixed(1)}%"></b></i><em>${m.v2.toFixed(2)} cm</em></div>
            </div>
          </div>`).join('')}
        <p class="ray-foot">Halving frames on one camera (1×8) leaves depth drift unchanged or worse; trading those 8 frames for a second viewpoint cuts ray-depth error by 68%–80%.</p>`;
    }
  }
})();
