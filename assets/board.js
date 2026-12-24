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
  exit: '<path d="M9 4V9H4M20 9H15V4M15 20V15H20M4 15H9V20"/>',
  replay: '<path d="M3.5 10a8.5 8.5 0 1 1 2 8M3.5 4V10H10"/>',
  switch: '<path d="M3 8H20L16 4M21 16H4L8 20"/>',
  loop: '<path d="M4 12V9Q4 6 7 6H20L17 3M20 12V15Q20 18 17 18H4L7 21"/>',
  eye: '<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
};
const icon = id => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphs[id]}</svg>`;

function navigation() {
  const menu = $('.menu'), links = $$('#nav a');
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
    let current=0;
    sections.forEach((s,i) => { if (s.getBoundingClientRect().top <= 130) current=i; });
    if (innerHeight+scrollY>=document.documentElement.scrollHeight-3) current=links.length-1;
    if (!links[current].hasAttribute('aria-current')) {
      links.forEach(l => l.removeAttribute('aria-current'));
      links[current].setAttribute('aria-current','location');
    }
  }
  addEventListener('scroll',track,{passive:true}); track();
}

function leaderboard() {
  const {models, sets, vision} = window.boardData;
  const source=$('#source'), ranking=$('#ranking');
  let sort='novel';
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
      const display=[['Scored scenes',r.n],['Moved at 60°+',fixed(r.novel60)],['3D surface F-score',fixed(r.f5diag)],['Moved ≥ 0.60',Math.round(r.pass60*100)+'%']];
      if(all) display.push(['Median centre error',models[r.i].cm.toFixed(1)+' cm']);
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
    if(animate && !reduced.matches) rows.forEach((row,i)=>{
      const dy=was[i]-row.getBoundingClientRect().top;
      if(dy) row.animate([{transform:`translateY(${dy}px)`},{transform:'translateY(0)'}],{duration:480,easing:'cubic-bezier(.2,.75,.22,1)'});
    });
  }
  source.onchange=()=>render(true);
  $$('.board-head button').forEach(b=>b.onclick=()=>{sort=b.dataset.sort; render(true);});
  render();
  $('#vision-rows').innerHTML=vision.map(([name,...scores])=>`<tr><th scope="row">${name}</th>${scores.map(v=>`<td>${fixed(v)}</td>`).join('')}</tr>`).join('');
  const replay=$('#replay');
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
