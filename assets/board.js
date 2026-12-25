'use strict';
const assetPath = path => window.embeddedMedia?.[path] ?? path;
const $ = (selector, parent=document) => parent.querySelector(selector);
const $$ = (selector, parent=document) => Array.from(parent.querySelectorAll(selector));
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const fixed = x => x == null ? '—' : x.toFixed(2);
const glyphs = {
  play: '<path d="M6 4L20 12 6 20Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M6 4H10V20H6ZM14 4H18V20H14Z" fill="currentColor" stroke="none"/>',
  prev: '<path d="M5 5V19M19 5 9 12 19 19Z"/>',
  next: '<path d="M19 5V19M5 5 15 12 5 19Z"/>',
  full: '<path d="M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15"/>',
  exit: '<path d="M9 4V9H4M20 9H15V4M20 15H15V20M4 15H9V20"/>',
  replay: '<path d="M3.5 10a8.5 8.5 0 1 1 2 8M3.5 4V10H10"/>',
  switch: '<path d="M3 8H20L16 4M21 16H4L8 20"/>',
  loop: '<path d="M4 12V9Q4 6 7 6H20L17 3M20 12V15Q20 18 17 18H4L7 21"/>',
  eye: '<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
};
const icon = id => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphs[id]}</svg>`;

function navigation() {
  const menu = $('.menu'), links = $$('#nav a');
  const bar = $('.bar'), cover = $('#cover');
  const sections = links.map(link => $(link.getAttribute('href')));
  function open(value) { menu.setAttribute('aria-expanded', value); }
  menu.onclick = () => open(menu.getAttribute('aria-expanded') !== 'true');
  document.addEventListener('click', e => { if(!menu.contains(e.target)) open(false); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.getAttribute('aria-expanded')==='true') {
      open(false); menu.focus();
    }
  });
  function track() {
    const onCover=cover.getBoundingClientRect().top>-bar.offsetHeight;
    bar.classList.toggle('on-cover',onCover);
    let current=-1;
    sections.forEach((s,i) => { if (s && s.getBoundingClientRect().top <= 130) current=i; });
    if (innerHeight+scrollY>=document.documentElement.scrollHeight-3) current=links.length-1;
    if (onCover) current=-1;
    const previous=$('#nav [aria-current]');
    if (previous!==links[current]) {
      previous?.removeAttribute('aria-current');
      links[current]?.setAttribute('aria-current','location');
    }
  }
  addEventListener('scroll',track,{passive:true});
  addEventListener('resize',track);
  track();
}

function leaderboard() {
  const {models, sets, vision} = window.boardData;
  const analytics = window.analyticsData;
  const source=$('#source'), ranking=$('#ranking');
  const dropWrap=$('#drop-view'), matrixWrap=$('#matrix-view');
  const replay=$('#replay');
  let sort='novel';
  let matrixSort={ key: 'novel', dir: -1 };
  let boardMode='drop';

  source.add(new Option('All scenes','all'));
  for (const [key,[name,n]] of Object.entries(sets)) source.add(new Option(`${name} (${n})`,key));

  const rows=models.map(({name,brand},index)=>{
    const row = document.createElement('li');
    row.innerHTML=`
      <div class="row">
        <button class="model" aria-expanded="false" aria-controls="details-${index}" aria-label="${name} details">
          <span class="rank"></span><span class="name"><span class="brand-mark"><img src="${assetPath('assets/brands/'+brand+'.svg')}" width="15" height="15" alt=""></span>${name}<i class="chev"></i></span>
        </button>
        <div class="track" aria-hidden="true"><i></i><i></i><i></i><i></i><div class="stem"></div><div class="distance"></div><div class="open-dot"></div><div class="closed-dot"></div></div>
        <span class="seen"></span><strong class="moved"></strong><span class="gap"></span>
        <a class="watch" href="#camera" aria-label="Watch ${name} on the exercise ball" title="Watch ${name} on the exercise ball">${icon('play')}</a>
      </div><dl hidden id="details-${index}"></dl>`;
    const btn=$('button',row), detail=$('dl',row);
    $('.row',row).onclick = e=>{
      if(e.target.closest('a')) return;
      const show = detail.hidden;
      $$('#ranking dl:not([hidden])').forEach(el=>{
        el.hidden=true;
        $('button',el.parentElement).setAttribute('aria-expanded',false);
      });
      btn.setAttribute('aria-expanded',show);
      detail.hidden=!show;
    };
    $('.watch',row).onclick=()=>document.dispatchEvent(new CustomEvent('show-model',{detail:index}));
    ranking.append(row);
    return row;
  });

  const matrixCols = [
    { key: 'seen',    label: 'Input',   dir: -1, fmt: v => fixed(v) },
    { key: 'novel',   label: 'Moved',   dir: -1, fmt: v => fixed(v), accent: true },
    { key: 'gap',     label: 'Gap',     dir:  1, fmt: v => '−'+fixed(v), noBest: true },
    { key: 't3d',     label: '3D',      dir: -1, fmt: v => fixed(v), allOnly: true },
    { key: 'tmask',   label: 'Masks',   dir: -1, fmt: v => fixed(v), allOnly: true },
    { key: 'tmade',   label: 'Made',    dir: -1, fmt: v => fixed(v), allOnly: true },
    { key: 'novel60', label: '60°+',    dir: -1, fmt: v => fixed(v) },
    { key: 'f5diag',  label: 'F3D',     dir: -1, fmt: v => fixed(v) },
    { key: 'cm',      label: 'cm',      dir:  1, fmt: v => v == null ? '—' : v.toFixed(1), allOnly: true },
    { key: 'pass60',  label: 'Pass',    dir: -1, fmt: v => v == null ? '—' : Math.round(v*100)+'%' },
    { key: 'cost',    label: 'Cost',    dir:  1, fmt: v => v == null ? 'FP8' : (v < 1 ? '$'+v.toFixed(2) : '$'+v.toFixed(2)), noBest: true },
  ];

  function getMatrixRecords(selected) {
    const all = selected === 'all';
    return models.map((m, i) => {
      const r = m.results[selected];
      const am = analytics?.models?.[i];
      const sub = am?.sub?.[selected];
      return {
        i,
        name: m.name,
        brand: m.brand,
        n: r.n,
        seen: r.seen,
        novel: r.novel,
        gap: r.gap,
        t3d: all ? am?.tiers?.t3d : null,
        tmask: all ? am?.tiers?.tmask : null,
        tmade: all ? am?.tiers?.tmade : null,
        novel60: r.novel60,
        f5diag: r.f5diag,
        cm: all ? m.cm : null,
        pass60: r.pass60,
        cost: sub?.cost ?? null,
      };
    });
  }

  function renderMatrix() {
    if (!matrixWrap) return;
    const selected = source.value;
    const all = selected === 'all';
    const cols = matrixCols.filter(c => all || !c.allOnly);
    if (!cols.some(c => c.key === matrixSort.key)) {
      matrixSort = { key: 'novel', dir: -1 };
    }
    const records = getMatrixRecords(selected);
    records.sort((a, b) => {
      const va = a[matrixSort.key], vb = b[matrixSort.key];
      if (va == null && vb == null) return a.i - b.i;
      if (va == null) return 1;
      if (vb == null) return -1;
      return matrixSort.dir * (va - vb) || a.i - b.i;
    });

    const bestByCol = {};
    for (const c of cols) {
      if (c.noBest) continue;
      const vals = records.map(r => r[c.key]).filter(v => v != null);
      if (vals.length) bestByCol[c.key] = c.dir === -1 ? Math.max(...vals) : Math.min(...vals);
    }

    const baselinesHTML = all && analytics?.baselines ? `
      <tbody class="matrix-baselines">
        <tr class="matrix-divider"><td colspan="${cols.length + 4}">Mask-assisted reference lines (evaluated with ground-truth object masks)</td></tr>
        ${analytics.baselines.map(b => `
          <tr>
            <td class="m-rank">—</td>
            <td class="m-name">${b.name}</td>
            <td class="m-n">${b.n}</td>
            <td>${fixed(b.seen)}</td>
            <td class="m-accent">${fixed(b.novel)}</td>
            <td colspan="${cols.length - 2}" class="m-desc">${b.desc}</td>
            <td></td>
          </tr>`).join('')}
      </tbody>` : '';

    matrixWrap.innerHTML = `
      <div class="matrix-scroll">
        <table class="matrix-table" aria-label="Full 10-metric coding model table">
          <thead>
            <tr>
              <th class="m-rank">#</th>
              <th class="m-name">Model</th>
              <th class="m-n">n</th>
              ${cols.map(c => {
                const active = matrixSort.key === c.key;
                const arrow = c.dir === -1 ? '↑' : '↓';
                return `<th><button type="button" data-msort="${c.key}" aria-pressed="${active}">${c.label}<i>${arrow}</i></button></th>`;
              }).join('')}
              <th class="m-watch">Watch</th>
            </tr>
          </thead>
          <tbody>
            ${records.map((r, rk) => `
              <tr>
                <td class="m-rank">${String(rk + 1).padStart(2, '0')}</td>
                <td class="m-name"><span class="brand-mark"><img src="${assetPath('assets/brands/'+r.brand+'.svg')}" width="14" height="14" alt=""></span>${r.name}</td>
                <td class="m-n">${r.n}</td>
                ${cols.map(c => {
                  const v = r[c.key];
                  const isBest = !c.noBest && v != null && bestByCol[c.key] != null && Math.abs(v - bestByCol[c.key]) < 1e-4;
                  const cls = [c.accent ? 'm-accent' : '', isBest ? 'm-best' : '', v == null ? 'm-muted' : ''].filter(Boolean).join(' ');
                  return `<td class="${cls}">${c.fmt(v)}</td>`;
                }).join('')}
                <td class="m-watch"><a class="watch" href="#camera" data-mwatch="${r.i}" aria-label="Watch ${r.name} on the exercise ball">${icon('play')}</a></td>
              </tr>`).join('')}
          </tbody>
          ${baselinesHTML}
        </table>
      </div>`;

    $$('[data-msort]', matrixWrap).forEach(btn => {
      btn.onclick = () => {
        const col = cols.find(c => c.key === btn.dataset.msort);
        matrixSort = { key: col.key, dir: col.dir };
        renderMatrix();
        $('#sort-note').textContent = `Ranked by ${col.label}`;
      };
    });
    $$('[data-mwatch]', matrixWrap).forEach(a => {
      a.onclick = () => document.dispatchEvent(new CustomEvent('show-model', { detail: Number(a.dataset.mwatch) }));
    });
  }

  function render(animate=false) {
    const selected=source.value;
    const sorted=models.map((m,i)=>({i,...m.results[selected]})).sort((a,b)=>b[sort]-a[sort] || a.i-b.i);
    const was=rows.map(row=>row.getBoundingClientRect().top);
    const all=selected==='all';
    $('#count').textContent=`15 models  ·  ${all ? 690 : sets[selected][1]} scenes`;
    $('#sort-note').textContent=`Ranked by ${sort==='seen'?'Input':'Moved'}`;
    $$('.board-head button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.sort===sort));
    sorted.forEach((r,rank)=>{
      const row=rows[r.i];
      const am = analytics?.models?.[r.i];
      const sub = am?.sub?.[selected];
      const display=[['Scored scenes',r.n],['Moved at 60°+',fixed(r.novel60)],['3D surface F-score',fixed(r.f5diag)],['Moved ≥ 0.60',Math.round(r.pass60*100)+'%']];
      if(all) display.push(['Median centre error',models[r.i].cm.toFixed(1)+' cm']);
      if(sub?.cost != null) display.push(['Mean API cost','$'+sub.cost.toFixed(2)+'/clip']);
      else if(sub?.tok) display.push(['Mean tokens',Math.round(sub.tok/1000)+'k/clip']);
      $('dl',row).innerHTML=display.map(([label,val])=>`<div><dt>${label}</dt><dd>${val}</dd></div>`).join('');
      row.dataset.top = rank < 3 ? 'true' : 'false';
      $('.rank',row).textContent=String(rank+1).padStart(2,'0');
      for (const [cl,key] of [['seen','seen'],['moved','novel'],['gap','gap']]) {
        $('.'+cl,row).textContent=fixed(r[key]);
      }
      row.style.setProperty('--input',r.seen*100+'%');
      row.style.setProperty('--moved',r.novel*100+'%');
      ranking.append(row);
    });
    if(boardMode === 'drop' && animate && !reduced.matches) rows.forEach((row,i)=>{
      const dy=was[i]-row.getBoundingClientRect().top;
      if(dy) row.animate([{transform:`translateY(${dy}px)`},{transform:'translateY(0)'}],{duration:480,easing:'cubic-bezier(.2,.75,.22,1)'});
    });
    renderMatrix();
    document.dispatchEvent(new CustomEvent('board-source-change', { detail: selected }));
  }

  $$('[data-board-view]').forEach(btn => {
    btn.onclick = () => {
      boardMode = btn.dataset.boardView;
      $$('[data-board-view]').forEach(b => b.setAttribute('aria-pressed', b === btn));
      const isDrop = boardMode === 'drop';
      dropWrap.hidden = !isDrop;
      matrixWrap.hidden = isDrop;
      if (replay) replay.hidden = !isDrop;
      if (!isDrop) renderMatrix();
    };
  });

  source.onchange=()=>render(true);
  $$('.board-head button').forEach(b=>b.onclick=()=>{sort=b.dataset.sort; render(true);});
  render();
  $('#vision-rows').innerHTML=vision.map(([name,...scores])=>`<tr><th scope="row">${name}</th>${scores.map(v=>`<td>${fixed(v)}</td>`).join('')}</tr>`).join('');
  replay.insertAdjacentHTML('afterbegin',icon('replay'));
  function shift(){
    if(reduced.matches) return;
    ranking.classList.remove('shift');
    void ranking.offsetWidth;
    ranking.classList.add('shift');
  }
  replay.onclick=shift;
  const enter=new IntersectionObserver(entries=>{
    if(entries[0].isIntersecting){shift();enter.disconnect();}
  },{rootMargin:'0px 0px -125px'});
  enter.observe(ranking);
}
navigation();
leaderboard();
