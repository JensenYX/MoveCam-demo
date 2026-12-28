'use strict';

(function initAnalytics(){
  const data = window.analyticsData;
  const board = window.boardData;
  if (!data || !board) return;

  function inspect(id, action) {
    const player = $('#' + id);
    const selector = `.tools [data-action="${action}"]`;
    $(selector, player).click();
    $(selector, player).focus({preventScroll: true});
    player.scrollIntoView({behavior: reduced.matches ? 'auto' : 'smooth',
      block: player.offsetHeight > innerHeight - 84 ? 'start' : 'center'});
  }

  /* =========================================================================
   * 1. RLE-Style Interactive Pareto Frontier Chart (#pareto-svg)
   * ========================================================================= */
  const paretoSvg = $('#pareto-svg');
  const paretoTip = $('#pareto-tip');
  const paretoSub = $('#pareto-sub');
  const paretoNote = $('#pareto-note');

  if (paretoSvg) {
    const compactPlot = matchMedia('(max-width: 760px)');
    const measure = document.createElement('canvas').getContext('2d');
    const ciBtn = $('#pareto-ci');
    const capHalfWidth = 4.5;
    let xMode = 'cost';   // 'cost' | 'tok' | 'wall'
    let yMode = 'novel';  // 'novel' | 'seen' | 'novel60'
    let showCI = false;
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

    function solveLabels(pts, box, frontierSegs, compact) {
      // Deterministic multi-anchor label placement avoiding node, label, and frontier-line overlaps
      const placed = [];
      const nodeCircles = pts.map(p => ({ x: p.px, y: p.py, r: p.radius + 2 }));
      const intervals = pts.filter(p => p.ci);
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
        // Frontier segments run left to right and never descend on screen.
        const l = Math.max(x0 - 2, s.x1), r = Math.min(x1 + 2, s.x2);
        if (l > r) return false;
        const y = x => s.y1 + (s.y2 - s.y1) * (x - s.x1) / (s.x2 - s.x1);
        return y(l) >= y0 - 2 && y(r) <= y1 + 2;
      }

      // Dense subsets sometimes need a second row of labels or an inward
      // leader near a plot edge. Never move a measured point to make room.
      const fallback = [];
      for (const dy of [-40, 38, -56, 54, -74, 72, -94, 92, -116, 114, -140, 138]) {
        fallback.push([0, dy, 'middle'], [-10, dy, 'end'], [10, dy, 'start']);
      }
      for (const dx of [36, 56, 76]) {
        for (const dy of [-34, -12, 14, 38]) fallback.push([-dx,dy,'end'], [dx,dy,'start']);
      }

      function place(p, w, h) {
        let best = null, bestPenalty = Infinity;
        const cands = [...(p.pareto ? candidatesPareto : candidatesDom), ...fallback];

        for (const [dx, dy, anchor] of cands) {
          const distance = Math.hypot(dx,dy);
          if (compact && distance > (p.pareto ? 100 : 50)) continue;
          const lx = anchor === 'middle' ? Math.max(box.l + 2 + w/2, Math.min(box.r-w/2,p.px)) : p.px + dx;
          const ly = p.py + dy;
          const x0 = anchor === 'start' ? lx : anchor === 'end' ? lx - w : lx - w / 2;
          const x1 = x0 + w;
          const y0 = ly - 13;
          const y1 = y0 + h;

          if (x0 < box.l + 2 || x1 > box.r || y0 < box.t - 2 || y1 > box.b - 2) continue;
          if (nodeCircles.some(c => Math.hypot(Math.max(x0-c.x, 0, c.x-x1),
            Math.max(y0-c.y, 0, c.y-y1)) < c.r)) continue;
          // Intervals for individual scene sources can extend well beyond the logo.
          if (intervals.some(p => x0 < p.px+capHalfWidth+2 && x1 > p.px-capHalfWidth-2 &&
            y0 < p.ci.bottom+2 && y1 > p.ci.top-2)) continue;
          if (placed.some(r => x0 < r.x1+7 && x1+7 > r.x0 && y0 < r.y1+3 && y1+3 > r.y0)) continue;
          if (frontierSegs.some(seg => segHitsRect(x0, y0, x1, y1, seg))) continue;
          const tx = Math.max(x0, Math.min(x1, p.px)), ty = Math.max(y0, Math.min(y1, p.py));
          const vx = tx-p.px, vy = ty-p.py;
          let penalty = distance + (p.pareto && dy > 0 ? 8 : 0);
          // A line through another model would attach the number to the wrong logo.
          for (const q of pts) {
            if (q === p) continue;
            const u = ((q.px-p.px)*vx + (q.py-p.py)*vy)/(vx*vx+vy*vy);
            if (u>0 && u<1 && Math.hypot(q.px-p.px-u*vx, q.py-p.py-u*vy)<q.radius+2) penalty+=150;
          }

          if (penalty < bestPenalty) {
            bestPenalty = penalty;
            best = { lx, ly, anchor, x0, y0, x1, y1, leader: distance > 22 };
          }
        }
        return best;
      }

      const out = new Map();
      for (const p of order) {
        measure.font = `${p.pareto ? 600 : 500} ${compact ? 12 : 11.5}px PlusJakarta, sans-serif`;
        const titleWidth = measure.measureText(p.titleText).width;
        measure.font = `500 ${compact ? 11 : 10.5}px JetBrainsMono, monospace`;
        const w = Math.max(titleWidth, measure.measureText(p.subText).width) + 8;
        let best = place(p, w, 32);
        // Without a logo, keep the frontier model's name if only one line fits.
        if (!best && compact && p.ci && p.pareto) {
          best = place(p, titleWidth + 8, 18);
          if (best) best.nameOnly = true;
        }
        if (best) {
          placed.push(best);
          out.set(p.i, best);
        }
      }
      return out;
    }

    function drawPareto() {
      const xm = X_META[xMode];
      const ym = Y_META[yMode];
      const setLabel = currentSubset === 'all' ? '690 scenes' : `${board.sets[currentSubset][0]} (${board.sets[currentSubset][1]} scenes)`;
      paretoSub.textContent = `Mean ${ym.short} score against ${xMode === 'cost' ? 'API cost' : xMode === 'tok' ? 'token use' : 'wall-clock runtime'} per scene (${setLabel}).`;
      paretoNote.textContent = xm.note;

      const compact = compactPlot.matches;
      const W = compact ? 410 : 1060, H = 456;
      const box = compact ? { l: 43, r: 390, t: 54, b: 411 } : { l: 64, r: 1028, t: 38, b: 404 };
      paretoSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      paretoTip.hidden = true;
      ciBtn.disabled = yMode !== 'novel';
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
      raw.forEach(p => {
        const nearest = Math.min(...raw.filter(q => q !== p).map(q => Math.hypot(q.px-p.px, q.py-p.py)));
        p.radius = Math.max(compact ? 6 : 7.5, Math.min(nearest/2 - 1, compact ? 11 : p.pareto ? 14 : 12.5));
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
        <text x="${compact ? box.l : box.r}" y="${compact ? 37 : 18}" text-anchor="${compact ? 'start' : 'end'}" class="better-cap">${xm.better}</text>
        <text x="${box.r}" y="${H - 8}" text-anchor="end" class="axis-cap">${compact ? {cost:'API COST · USD PER SCENE', tok:'TOKENS PER SCENE', wall:'MINUTES PER SCENE'}[xMode]+' · LOG SCALE' : xm.label}</text>

        <!-- Pareto shaded region & frontier curve -->
        ${areaD ? `<path d="${areaD}" fill="url(#pareto-fill)"/>` : ''}
        ${lineD ? `<path d="${lineD}" fill="none" stroke="#254f8e" stroke-width="2" stroke-linejoin="round"/>` : ''}

        <!-- Hover crosshair -->
        <g id="p-cross" hidden>
          <line id="p-cx" y1="${box.t}" y2="${box.b}" stroke="#9ca3af" stroke-dasharray="3 3"/>
          <line id="p-cy" x1="${box.l}" x2="${box.r}" stroke="#9ca3af" stroke-dasharray="3 3"/>
        </g>

        <g class="p-leaders" aria-hidden="true"></g>
        <g class="p-cis" aria-hidden="true"></g>

        <!-- The transparent hit target stays full size in both modes. -->
        <g class="p-nodes">
          ${raw.map(p => {
            const ring = p.pareto ? '#254f8e' : '#b2b0a7';
            const sw = p.pareto ? 2.1 : 1.4;
            const dash = p.open ? 'stroke-dasharray="3 2"' : '';
            const rNode = p.radius;
            const iconSz = rNode * 1.08;
            return `<g class="p-node ${p.pareto ? 'is-pareto' : 'is-dom'}" data-idx="${p.i}" tabindex="0"
                       role="button" transform="translate(${p.px.toFixed(1)},${p.py.toFixed(1)})">
              <circle class="p-mark" r="${rNode}" fill="#ffffff" stroke="${ring}" stroke-width="${sw}" ${dash}/>
              <image href="${assetPath('assets/brands/' + p.brand + '.svg')}" x="${-iconSz/2}" y="${-iconSz/2}" width="${iconSz}" height="${iconSz}"/>
              <circle class="p-hit" r="${rNode}" fill="transparent"/>
            </g>`;
          }).join('')}
        </g>
        <g class="p-labels"></g>`;

      const nodes = $$('.p-node', paretoSvg);
      const cross = $('#p-cross', paretoSvg), cxLine = $('#p-cx', paretoSvg), cyLine = $('#p-cy', paretoSvg);
      const showPointTip = p => {
        cross.removeAttribute('hidden');
        cxLine.setAttribute('x1', p.px); cxLine.setAttribute('x2', p.px);
        cyLine.setAttribute('y1', p.py); cyLine.setAttribute('y2', p.py);
        const costLine = p.sub.cost != null
          ? `<div><span>API cost / scene</span><b>$${p.sub.cost.toFixed(2)}</b></div>` +
            (currentSubset === 'all' && p.am.main_usd ? `<div><span>Full 690-scene total</span><b>$${p.am.main_usd.toLocaleString()}</b></div>` : '')
          : `<div><span>Deployment</span><b>${p.am.note || 'Self-hosted FP8'}</b></div>`;
        paretoTip.innerHTML = `
          <div class="tip-title"><img src="${assetPath('assets/brands/' + p.brand + '.svg')}" width="14" height="14" alt=""><strong>${p.name}</strong>${p.pareto ? '<em>Frontier</em>' : ''}</div>
          <div class="tip-rows">
            <div><span>Moved (unseen)</span><b>${p.ci ? p.r.novel.toFixed(4) : fixed(p.r.novel)}</b></div>
            ${p.ci ? `<div><span>95% CI</span><b>${p.ci.text}</b></div>` : ''}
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
        const w = paretoTip.offsetWidth, h = paretoTip.offsetHeight;
        const x = relX + 18 + w < wrapRect.width ? relX + 18 : relX - w - 18;
        paretoTip.style.left = Math.max(0, Math.min(wrapRect.width-w, x)) + 'px';
        paretoTip.style.top = Math.max(0, Math.min(wrapRect.height-h, relY-36)) + 'px';
      };

      nodes.forEach((el, index) => {
        const p = raw[index];
        el.onpointerenter = el.onfocus = () => showPointTip(p);
        el.onpointerleave = () => { cross.setAttribute('hidden', ''); paretoTip.hidden = true; };
        el.onblur = () => { cross.setAttribute('hidden', ''); paretoTip.hidden = true; };
        const activate = () => {
          el.onblur();
          document.dispatchEvent(new CustomEvent('show-model', { detail: p.i }));
          $('#camera')?.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth' });
        };
        el.onclick = activate;
        el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } };
      });

      // Keep the nodes mounted so the logos can shrink in place. Only the
      // marker changes size; both endpoints use the same scale as the mean.
      function updateIntervals() {
        const active = showCI && !ciBtn.disabled;
        ciBtn.setAttribute('aria-pressed', active);
        ciBtn.title = ciBtn.disabled ? 'Intervals are available for Moved scores only'
          : `${active ? 'Hide' : 'Show'} 95% confidence intervals`;
        raw.forEach((p, index) => {
          const bounds = active && p.sub.novel_ci;
          p.ci = bounds && {
            top: yOf(bounds[1]), bottom: yOf(bounds[0]),
            text: `[${bounds[0].toFixed(4)}, ${bounds[1].toFixed(4)}]`,
          };
          const node = nodes[index];
          const radius = p.ci ? Math.min(2.5, Math.max(1.3, (p.ci.bottom-p.ci.top)/4)) : p.radius;
          node.classList.toggle('has-ci', !!p.ci);
          $('.p-mark', node).setAttribute('r', radius);
          const score = p.ci ? `${p.y.toFixed(4)}, 95% CI ${p.ci.text}` : fixed(p.y);
          node.setAttribute('aria-label', `${p.name}: ${ym.short} ${score}, ${xm.fmt(p.x)}. Watch reconstruction`);
        });
        $('.p-cis', paretoSvg).innerHTML = raw.filter(p => p.ci).map(p => {
          const x = +p.px.toFixed(1), {top, bottom} = p.ci;
          return `<g data-idx="${p.i}" stroke="${p.pareto ? 'var(--blue)' : 'var(--quiet)'}">
            <line x1="${x}" x2="${x}" y1="${top}" y2="${bottom}"/>
            <line x1="${x-capHalfWidth}" x2="${x+capHalfWidth}" y1="${top}" y2="${top}"/>
            <line x1="${x-capHalfWidth}" x2="${x+capHalfWidth}" y1="${bottom}" y2="${bottom}"/>
          </g>`;
        }).join('');

        updateLabels();
      }

      function updateLabels() {
        const labels = solveLabels(raw, box, frontierSegs, compact);
        $('.p-leaders', paretoSvg).innerHTML = raw.map(p => {
          const lb = labels.get(p.i);
          if (!lb || !lb.leader) return '';
          const tx = Math.max(lb.x0, Math.min(lb.x1, p.px));
          const ty = Math.max(lb.y0, Math.min(lb.y1, p.py));
          return `<line x1="${p.px.toFixed(1)}" y1="${p.py.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#b8b5ac" stroke-width="0.9"/>`;
        }).join('');
        $('.p-labels', paretoSvg).innerHTML = raw.map(p => {
          const lb = labels.get(p.i);
          if (!lb) return '';
          return `<g class="p-label ${p.pareto ? 'is-pareto' : 'is-dom'}" data-idx="${p.i}">
            <text x="${lb.lx.toFixed(1)}" y="${lb.ly.toFixed(1)}" text-anchor="${lb.anchor}" class="p-lbl-name">${p.titleText}</text>
            ${lb.nameOnly ? '' : `<text x="${lb.lx.toFixed(1)}" y="${(lb.ly + 12.5).toFixed(1)}" text-anchor="${lb.anchor}" class="p-lbl-val">${p.subText}</text>`}
          </g>`;
        }).join('');
        nodes.forEach((node, index) => {
          const label = $(`.p-label[data-idx="${node.dataset.idx}"]`, paretoSvg);
          if (label) label.onclick = node.onclick;
          if (!paretoTip.hidden && node.matches(':hover, :focus')) showPointTip(raw[index]);
        });
      }
      ciBtn.onclick = () => {
        showCI = !showCI;
        updateIntervals();
      };
      updateIntervals();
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
    document.addEventListener('board-source-change', e => {
      currentSubset = e.detail;
      drawPareto();
    });
    compactPlot.addEventListener('change', drawPareto);
    drawPareto();
    document.fonts.ready.then(drawPareto);
  }

  /* =========================================================================
   * 2. Chapter 05: Interactive 13-Source Hidden Collapse Chart (#collapse-chart)
   * ========================================================================= */
  const collapseHost = $('#collapse-chart');
  if (collapseHost && data.families) {
    let cmMode = 'rate';
    const settings = {LH: 'clutter', DX2: 'hover'};
    const description = $('#collapse-description'), rateDescription = description.textContent;

    function renderCollapse() {
      const items = data.families.filter(f => f.code !== 'all');
      const sorted = [...items].sort((a, b) =>
        cmMode === 'rate' ? (b.rate - a.rate || b.gap - a.gap) : (b.gap - a.gap)
      );

      const rate = cmMode === 'rate';
      description.textContent = rate ? rateDescription :
        'Mean scores across all runs by source. Open circles show Input, solid circles show Moved. Select a source to inspect it.';
      collapseHost.innerHTML = sorted.map(f => {
        const severe = rate && f.rate >= 0.25 ? 'is-severe' : '';
        const target = settings[f.code] ? 'physics' : 'collection';
        const pct = (f.rate * 100).toFixed(1) + '%';
        return `<button type="button" class="c-row" data-source="${f.code}" aria-controls="${target}"
            title="Inspect ${f.name} ${target === 'physics' ? 'in the experiment' : 'in the gallery'}">
          <span class="c-src"><b>${f.name}</b><i>${f.clips} clips</i></span>
          ${rate ? `<span class="c-bar-wrap"><span class="c-bar ${severe}" style="width:${pct}"></span></span>` : `
            <span class="c-bar-wrap is-dumbbell">
              <i class="c-drop-line" style="left:${100*f.moved}%;width:${100*(f.input-f.moved)}%"></i>
              <i class="c-dot-moved" style="left:${100*f.moved}%"></i>
              <i class="c-dot-input" style="left:${100*f.input}%"></i>
            </span>`}
          <span class="c-frac">${rate ? `${f.fail} / ${f.good}` : `${fixed(f.input)} → ${fixed(f.moved)}`}</span>
          <strong class="c-pct ${severe}">${rate ? pct : '−'+fixed(f.gap)}</strong>
        </button>`;
      }).join('');
      $$('.c-row', collapseHost).forEach((btn, i) => {
        const f = sorted[i];
        btn.onclick = () => {
          if (settings[f.code]) return inspect('physics', settings[f.code]);
          // Several collections contain more than one source.
          window.openGalleryClip(Object.keys(galleryData.clips).find(key => galleryData.clips[key].source === f.name));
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
    const player = $('#boxes'), links = $('#box-links');
    const boxId = c => c.hl.includes('Box 1') ? 'lifted' : 'supported';
    const examples = clips60.filter(c => c.hl);
    const H = 360;
    const side = 284;
    const ox = 62, oy = 28;
    const xOf = v => ox + v * side;
    const yOf = v => oy + (1 - v) * side;
    const ticks = [0, 0.25, 0.5, 0.75, 1.0];
    let baseline = 'c16';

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
      <text x="${ox}" y="${oy - 9}" class="better-cap"></text>
      <text x="${ox + side / 2}" y="${H - 8}" text-anchor="middle" class="axis-cap" id="stereo-x"></text>
      <text x="16" y="${oy + side / 2}" text-anchor="middle" transform="rotate(-90 16 ${oy + side / 2})" class="axis-cap" id="stereo-y">2 CAMERAS · 8 + 8 FRAMES</text>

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
        ${[...clips60.keys()].sort((i,j) => !!clips60[i].hl - !!clips60[j].hl).map(idx => {
          const c = clips60[idx];
          const shape = c.group === 'DexYCB'
            ? '<circle r="4.1" fill="#ffffff" stroke="#254f8e" stroke-width="1.5"/>'
            : '<polygon points="0,-4.6 4.6,0 0,4.6 -4.6,0" fill="#373b42" stroke="#ffffff" stroke-width="0.6"/>';
          return `<g class="s-pt ${c.hl ? 'is-hl' : ''}" data-sidx="${idx}" tabindex="${c.hl || !idx ? 0 : -1}"
            role="${c.hl ? 'button' : 'img'}">${c.hl ? '<circle class="s-ring" r="9"/>' : ''}${shape}</g>`;
        }).join('')}
      </g>`;

    const points = $$('.s-pt', stereoSvg);
    points.forEach((el, index) => {
      const c = clips60[Number(el.dataset.sidx)];
      const show = () => {
        const gain = c.v2 - c[baseline];
        stereoTip.innerHTML = `
          <div class="tip-title"><strong>${c.label}</strong>${c.hl ? `<em>${c.hl}</em>` : ''}</div>
          <div class="tip-rows">
            <div><span>Camera separation</span><b>${c.angle}°</b></div>
            <div><span>1 cam (${baseline.slice(1)} frames)</span><b>${fixed(c[baseline])}</b></div>
            <div><span>2 cams (8 + 8)</span><b>${fixed(c.v2)} (${gain >= 0 ? '+' : '−'}${fixed(Math.abs(gain))})</b></div>
          </div>`;
        stereoTip.hidden = false;
        const rect = stereoSvg.getBoundingClientRect(), r = el.getBoundingClientRect();
        const px = r.left - rect.left, py = r.bottom - rect.top;
        const w = stereoTip.offsetWidth, h = stereoTip.offsetHeight;
        stereoTip.style.left = Math.max(0, Math.min(rect.width - w, px > w + 12 ? px - w - 12 : px + 12)) + 'px';
        stereoTip.style.top = (py + h < rect.height ? py + 6 : py - h - r.height - 6) + 'px';
      };
      el.onpointerenter = show;
      el.onfocus = show;
      el.onpointerleave = () => { stereoTip.hidden = true; };
      el.onblur = () => { stereoTip.hidden = true; };
      if (c.hl) el.onclick = () => inspect('boxes', boxId(c));
      el.onkeydown = e => {
        if (e.key.startsWith('Arrow')) {
          e.preventDefault();
          const d = ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1;
          points[(index + d + points.length) % points.length].focus();
        } else if (c.hl && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          inspect('boxes', boxId(c));
        }
      };
    });

    links.innerHTML = examples.map(c => `<button data-box="${boxId(c)}" aria-controls="boxes">
      ${boxId(c) === 'lifted' ? 'In midair' : 'On support'} <span></span> ↗</button>`).join('');
    $$('button', links).forEach(el => el.onclick = () => inspect('boxes', el.dataset.box));
    const allocations = {c16: '1×16', c8: '1×8', v2: '2×8'};
    rayBars.innerHTML = `
      <div class="ray-head">
        <h4>Mean error along camera A’s viewing ray</h4>
        <div class="ray-legend" role="group" aria-label="Apply a frame allocation to the plot and box experiment">
          ${Object.entries(allocations).map(([key,title]) =>
            `<button data-allocation="${key}" aria-controls="boxes stereo-svg"><i class="rb-${key}"></i>${title}</button>`).join('')}
        </div>
      </div>
      ${data.stereo.ray_cm.map(m => `
        <div class="ray-group">
          <div class="ray-model">${m.name}</div>
          <div class="ray-tracks">
            ${Object.entries(allocations).map(([key,title]) => `
              <div class="ray-row" data-allocation="${key}"><span>${title}</span>
                <i><b class="rb-${key}" style="width:${100*m[key]/30}%"></b></i><em>${fixed(m[key])} cm</em></div>`).join('')}
          </div>
        </div>`).join('')}
      <p class="ray-foot">Across 60 clips, switching from 1×16 to 2×8 reduces the mean depth error by 68–80%, depending on the model. Lower is better.</p>`;
    $$('.ray-legend button', rayBars).forEach(btn => {
      btn.onclick = () => $(`[data-action="${btn.dataset.allocation.toUpperCase()}"]`, player).click();
    });

    function syncBoxes() {
      const [example, allocation] = $$('.options [aria-pressed=true]', player).map(b => b.dataset.action);
      const key = allocation.toLowerCase();
      // Keep the two-camera scores on Y. The single-camera control has
      // either eight or sixteen frames; only the latter matches its budget.
      baseline = key === 'c8' ? 'c8' : 'c16';
      const wins = clips60.filter(c => c.v2 > c[baseline]).length;
      const xLabel = `1 CAMERA · ${baseline.slice(1)} FRAMES (MOVED)`;
      $('.better-cap', stereoSvg).textContent = `↖ ABOVE DIAGONAL: ${wins} OF 60 CLIPS IMPROVE`;
      $('#stereo-x').textContent = xLabel;
      $('#stereo-x').classList.toggle('active-axis', key !== 'v2');
      $('#stereo-y').classList.toggle('active-axis', key === 'v2');
      stereoSvg.setAttribute('aria-label', `Moved scores, ${xLabel} versus 2 cameras, 8 frames each. ${wins} of 60 improve.`);
      stereoTip.hidden = true;
      points.forEach(el => {
        const c = clips60[Number(el.dataset.sidx)];
        el.setAttribute('transform', `translate(${xOf(c[baseline])} ${yOf(c.v2)})`);
        el.setAttribute('aria-label', `${c.hl || c.label}: ${allocations[baseline]} ${fixed(c[baseline])} to 2×8 ${fixed(c.v2)}`);
        if (c.hl) el.setAttribute('aria-pressed', boxId(c) === example);
      });
      $$('button', links).forEach((btn,i) => {
        btn.setAttribute('aria-pressed', btn.dataset.box === example);
        $('span', btn).textContent = `${allocations[key]} · ${fixed(examples[i][key])}`;
      });
      $$('[data-allocation]', rayBars).forEach(row => {
        const active = key === row.dataset.allocation;
        if (row.matches('button')) row.setAttribute('aria-pressed', active);
        else row.classList.toggle('is-active', active);
      });
    }
    player.addEventListener('box-change', syncBoxes);
    syncBoxes();
  }
})();
