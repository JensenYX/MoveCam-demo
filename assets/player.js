'use strict';
// Each panel maps the four-second playback clock to its own measured poses.
const scenes = [];
let activePlayer=null;

const STUDIO_SVG = `<svg aria-hidden="true" width="0" height="0" style="position:fixed;width:0;height:0;overflow:hidden;pointer-events:none">
  <defs>
    <filter id="mc-studio" color-interpolation-filters="sRGB" x="0%" y="0%" width="100%" height="100%">
      <!-- Detect cool/slate 3D meshes (including specular highlights) vs. pale background & floor grids -->
      <feColorMatrix in="SourceGraphic" type="matrix"
        values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -27 0 22 0 2.35" result="mCool"/>
      <!-- Detect warm amber hidden-surface regions with smooth anti-aliased edge ramp -->
      <feColorMatrix in="SourceGraphic" type="matrix"
        values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  4.4 0 -4.4 0 -0.38" result="mWarm"/>
      <feComposite in="mCool" in2="mWarm" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="fgAlpha"/>
      <!-- Sculpted mineral tonal contrast while preserving true cobalt & amber hues -->
      <feColorMatrix in="SourceGraphic" type="matrix"
        values="1.05 0 0 0 -0.02  0 1.05 0 0 -0.015  0 0 1.08 0 -0.01  0 0 0 1 0" result="richObj"/>
      <feComposite in="richObj" in2="fgAlpha" operator="in" result="fgMasked"/>
      <!-- Second alpha pass cleanly suppresses white anti-aliased edge fringes -->
      <feComposite in="fgMasked" in2="fgAlpha" operator="in" result="fgClean"/>
      <!-- Calm physical studio drop shadow beneath the 3D solid -->
      <feDropShadow in="fgClean" dx="0" dy="5" stdDeviation="5.5" flood-color="#050608" flood-opacity="0.54" result="fgLit"/>
      <!-- Remap pale void into velvety matte carbon (#16181d) while inverting z=0 floor grids -->
      <feComponentTransfer in="SourceGraphic" result="darkStudio">
        <feFuncR type="table" tableValues="0.22 0.20 0.19 0.18 0.17 0.16 0.15 0.16 0.175 0.082 0.090"/>
        <feFuncG type="table" tableValues="0.23 0.21 0.20 0.19 0.18 0.17 0.16 0.17 0.185 0.089 0.098"/>
        <feFuncB type="table" tableValues="0.26 0.24 0.22 0.21 0.20 0.19 0.18 0.19 0.205 0.105 0.114"/>
      </feComponentTransfer>
      <feComposite in="fgLit" in2="darkStudio" operator="over"/>
    </filter>
  </defs>
</svg>`;

function ensureStudioFilter(){
  if(!document.getElementById('mc-studio')){
    document.body.insertAdjacentHTML('beforeend', STUDIO_SVG);
  }
}

let hatchPattern=null;
function getHatchPattern(ctx){
  if(hatchPattern)return hatchPattern;
  const tile=document.createElement('canvas');
  tile.width=8; tile.height=8;
  const tctx=tile.getContext('2d');
  tctx.strokeStyle='rgba(212, 98, 74, 0.13)';
  tctx.lineWidth=1;
  tctx.beginPath();
  tctx.moveTo(-2,6); tctx.lineTo(6,-2);
  tctx.moveTo(2,10); tctx.lineTo(10,2);
  tctx.stroke();
  return hatchPattern=ctx.createPattern(tile,'repeat');
}

const outlineStatsCache=new Map();
function parseOutlineStats(outline){
  if(outlineStatsCache.has(outline))return outlineStatsCache.get(outline);
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  let area2=0,cx6=0,cy6=0,totalPts=0,sumX=0,sumY=0;
  const polys=outline.split('Z');
  for(const poly of polys){
    const nums=poly.match(/-?\d+(?:\.\d+)?/g);
    if(!nums||nums.length<4)continue;
    const n=nums.length>>1;
    let pArea=0,pCx=0,pCy=0;
    for(let i=0;i<n;i++){
      const x0=+nums[i*2],y0=+nums[i*2+1];
      const j=(i+1)%n;
      const x1=+nums[j*2],y1=+nums[j*2+1];
      if(x0<minX)minX=x0; if(x0>maxX)maxX=x0;
      if(y0<minY)minY=y0; if(y0>maxY)maxY=y0;
      sumX+=x0; sumY+=y0; totalPts++;
      const cross=x0*y1-x1*y0;
      pArea+=cross;
      pCx+=(x0+x1)*cross;
      pCy+=(y0+y1)*cross;
    }
    const s=pArea<0?-1:1;
    area2+=s*pArea;
    cx6+=s*pCx;
    cy6+=s*pCy;
  }
  const stats=totalPts?{
    minX,minY,maxX,maxY,
    cx:area2>4?cx6/(3*area2):sumX/totalPts,
    cy:area2>4?cy6/(3*area2):sumY/totalPts
  }:null;
  outlineStatsCache.set(outline,stats);
  return stats;
}

const predCentroidCache=new WeakMap();
function getPredictedCentroid(image,x,y,w,h){
  let map=predCentroidCache.get(image);
  if(!map){map=new Map();predCentroidCache.set(image,map);}
  const key=`${x},${y},${w},${h}`;
  if(map.has(key))return map.get(key);
  let result=null;
  try{
    const sw=80,sh=60;
    const probe=getPredictedCentroid.probe||(getPredictedCentroid.probe=Object.assign(document.createElement('canvas'),{width:sw,height:sh}));
    const pctx=probe.getContext('2d',{willReadFrequently:true});
    pctx.clearRect(0,0,sw,sh);
    pctx.drawImage(image,x,y,w,h,0,0,sw,sh);
    const data=pctx.getImageData(0,0,sw,sh).data;
    let sumW=0,sx=0,sy=0;
    for(let py=0;py<sh;py++){
      for(let px=0;px<sw;px++){
        const idx=(py*sw+px)*4;
        const r=data[idx]/255,b=data[idx+2]/255;
        const cool=-27*r+22*b+2.35;
        const warm=4.4*(r-b)-0.38;
        const wt=Math.max(0,Math.min(1,Math.max(cool,warm)));
        if(wt>0.45){
          sumW+=wt;
          sx+=(px+0.5)*wt;
          sy+=(py+0.5)*wt;
        }
      }
    }
    if(sumW>3){
      result={cx:sx/sumW*(640/sw),cy:sy/sumW*(480/sh)};
    }
  }catch{
    result=null;
  }
  map.set(key,result);
  return result;
}

const labelButton=(action,label,glyph,attr='') =>
  `<button data-action="${action}" title="${label}" aria-label="${label}" ${attr}>${icon(glyph)}</button>`;

function rangeProgress(el) {
  const pct = 100*(el.value-el.min)/(el.max-el.min)+'%';
  el.style.setProperty('--progress', pct);
  el.parentElement?.style.setProperty('--progress', pct);
}

function drawCornerTicks(ctx,stats,pad,len,color){
  if(!stats)return;
  const x0=Math.max(3,stats.minX-pad),y0=Math.max(3,stats.minY-pad);
  const x1=Math.min(637,stats.maxX+pad),y1=Math.min(477,stats.maxY+pad);
  if(x1-x0<14||y1-y0<14)return;
  const t=Math.min(len,(x1-x0)*0.24,(y1-y0)*0.24);
  ctx.strokeStyle=color;
  ctx.lineWidth=1;
  ctx.beginPath();
  ctx.moveTo(x0,y0+t); ctx.lineTo(x0,y0); ctx.lineTo(x0+t,y0);
  ctx.moveTo(x1-t,y0); ctx.lineTo(x1,y0); ctx.lineTo(x1,y0+t);
  ctx.moveTo(x0,y1-t); ctx.lineTo(x0,y1); ctx.lineTo(x0+t,y1);
  ctx.moveTo(x1-t,y1); ctx.lineTo(x1,y1); ctx.lineTo(x1,y1-t);
  ctx.stroke();
}

function drawTile(canvas, image, x,y,w,h,outline) {
  ensureStudioFilter();
  const ctx=canvas.getContext('2d');
  ctx.save();
  ctx.fillStyle='#16181d';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.filter='url(#mc-studio)';
  ctx.drawImage(image,x,y,w,h,0,0,canvas.width,canvas.height);
  ctx.restore();
  const pred=outline?getPredictedCentroid(image,x,y,w,h):null;
  traceOutline(canvas,outline,false,pred);
}

function traceOutline(canvas,outline,isOverlay=true,pred=null){
  if (!outline) return;
  const ctx=canvas.getContext('2d');
  const path=new Path2D(outline);
  const stats=parseOutlineStats(outline);
  ctx.save();
  ctx.scale(canvas.width/640,canvas.height/480);
  ctx.lineJoin='round';
  ctx.lineCap='round';

  if(isOverlay){
    // Recorded video: crisp rangefinder contour with subtle dark contrast backing (no white sticker halo)
    ctx.strokeStyle='rgba(10, 12, 16, 0.62)';
    ctx.lineWidth=3.1;
    ctx.stroke(path);
    ctx.strokeStyle='#e26b50';
    ctx.lineWidth=1.65;
    ctx.stroke(path);
    drawCornerTicks(ctx,stats,5,6,'rgba(237, 237, 235, 0.58)');
  }else{
    // 3D studio viewport: restrained 7% matte terracotta veil + fine micro-hatch + 1.35px contour
    ctx.fillStyle='rgba(212, 98, 74, 0.072)';
    ctx.fill(path);
    ctx.save();
    ctx.clip(path);
    ctx.fillStyle=getHatchPattern(ctx);
    ctx.fillRect(0,0,640,480);
    ctx.restore();

    ctx.strokeStyle='rgba(10, 12, 15, 0.55)';
    ctx.lineWidth=2.5;
    ctx.stroke(path);
    ctx.strokeStyle='#d4624a';
    ctx.lineWidth=1.35;
    ctx.stroke(path);
    drawCornerTicks(ctx,stats,5,5.5,'rgba(237, 237, 235, 0.26)');

    if(stats && pred){
      const dx=pred.cx-stats.cx, dy=pred.cy-stats.cy;
      const dist=Math.hypot(dx,dy);
      if(dist>9){
        // Quiet rangefinder leader line connecting true centroid (+) to predicted centroid (•)
        ctx.strokeStyle='rgba(212, 98, 74, 0.78)';
        ctx.lineWidth=1.1;
        ctx.beginPath();
        ctx.moveTo(stats.cx-3.5,stats.cy); ctx.lineTo(stats.cx+3.5,stats.cy);
        ctx.moveTo(stats.cx,stats.cy-3.5); ctx.lineTo(stats.cx,stats.cy+3.5);
        ctx.stroke();

        ctx.save();
        ctx.strokeStyle='rgba(237, 237, 235, 0.58)';
        ctx.lineWidth=1.05;
        ctx.setLineDash([3,3]);
        ctx.beginPath();
        ctx.moveTo(stats.cx,stats.cy);
        ctx.lineTo(pred.cx,pred.cy);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle='#ededeb';
        ctx.beginPath();
        ctx.arc(pred.cx,pred.cy,2.3,0,Math.PI*2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

// A blob URL makes the full four-second clip seekable on static hosts
// that do not implement HTTP range requests. Local files are already seekable.
const films=new Map();
function filmSource(src){
  if(window.embeddedMedia)return assetPath(src);
  if(location.protocol==='file:')return src;
  if(!films.has(src)){
    films.set(src,fetch(src).then(response=>{
      if(!response.ok)throw new Error('Missing clip');
      return response.blob();
    }).then(blob=>URL.createObjectURL(blob)).catch(error=>{
      films.delete(src);throw error;
    }));
  }
  return films.get(src);
}

class Player {
  constructor(id,config){
    this.el=document.getElementById(id);
    this.config=config;
    // Some chapters open on a measured pose. Changing the layout never
    // changes the movie clock or releases a deliberately held frame.
    this.userPaused=config.at!=null;
    this.comparing=false;
    this.playing=false;
    this.loop=true;
    this.rate=1;
    this.tick=config.at??0;
    this.reference=true;
    this.serial=0;
    this.el.innerHTML=`
      <div class="tools"></div>
      <div class="screens"></div>
      <div class="controls">
        <div class="transport-left">
          ${labelButton('play','Play','play')}
          ${labelButton('previous','Previous test frame','prev')}
          ${labelButton('next','Next test frame','next')}
        </div>
        <div class="scrubber">
          <div class="scrubber-rail" aria-hidden="true">
            <div class="scrubber-fill"></div>
            <div class="scrubber-marks"></div>
            <div class="scrubber-needle"></div>
          </div>
          <input type="range" min="0" max="95" step="1" value="0" aria-label="Playback position">
        </div>
        <div class="transport-right">
          <output class="frame"></output>
          <button data-action="speed" title="Change playback speed" aria-label="Playback speed">1×</button>
          ${labelButton('loop','Loop video','loop','aria-pressed="true"')}
          ${labelButton('full','Full screen','full')}
        </div>
      </div>
      <div class="below"></div>
      <div class="message" role="status" hidden></div>`;
    this.slider=$('input[type=range]',this.el);
    this.marksEl=$('.scrubber-marks',this.el);
    this.slider.oninput=()=>{this.stop(true);this.jump(+this.slider.value);};
    this.el.addEventListener('click', e=>{
      const target=e.target.closest('[data-action]');
      if(!target) {
        if(e.target.closest('input,select,label'))return;
        const media=e.target.closest('.media');
        if(media){
          if(media.dataset.open)this.config.action(media.dataset.open,this);
          else this.toggle();
        }
        return;
      }
      switch(target.dataset.action){
        case 'play': this.toggle(); break;
        case 'previous': this.step(-1); break;
        case 'next': this.step(1); break;
        case 'speed':
          this.rate=this.rate===1?.5:this.rate===.5?.25:1;
          this.videos?.forEach(v=>v.playbackRate=this.rate);
          target.textContent=this.rate+'×'; break;
        case 'loop':
          this.loop=!this.loop;
          target.setAttribute('aria-pressed',this.loop);
          this.videos?.forEach(v=>v.loop=this.loop);
          this.config.loopChanged?.(this.loop);break;
        case 'full': this.fullscreen();break;
        case 'compare':
          this.comparing=!this.comparing;
          this.refresh();break;
        case 'outline':
          this.reference=!this.reference;
          target.setAttribute('aria-pressed',this.reference);
          this.paint(true);break;
        case 'retry': this.refresh();break;
        default: this.config.action(target.dataset.action,this);
      }
    });
    this.el.onkeydown=e=>{
      if(e.key==='Escape' && this.el.classList.contains('expanded')) this.fullscreen();
      if(e.target.matches('select,input')) return;
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault();this.step(e.key==='ArrowLeft'?-1:1);
      }
    };
    scenes.push(this);
    this.refresh();
  }
  refresh(){
    const focus=this.el.contains(document.activeElement)?document.activeElement.dataset.action:null;
    const view=this.config.view(this);
    // Keep decoded recordings at their current time across camera and model changes.
    const reusable=new Map();
    if(this.loaded)for(const p of this.panels){
      if(p.movie&&view.panels.some(next=>next.movie&&next.src===p.src))reusable.set(p.src,p.node);
    }
    this.stamp=view.stamp;
    this.panels=view.panels;
    this.held=view.held??this.panels.some(p=>p.movie&&p.held);
    const compare=view.compare?`<button class="compare" data-action="compare" aria-pressed="${this.comparing}">${this.comparing?(view.focus||'Focus view'):view.compare}</button>`:'';
    $('.tools',this.el).innerHTML=view.tools+compare;
    $('.below',this.el).innerHTML=view.below||'';
    $('.message',this.el).hidden=true;
    if(this.playing && reduced.matches)this.wantsPlay=true;
    this.stop(false);
    this.videos?.forEach(v=>{
      if(!reusable.has(v.dataset.source)){v.removeAttribute('src');v.load();}
    });
    this.loaded=false;
    this.serial++;
    const screens=$('.screens',this.el);
    screens.className='screens '+(view.layout||'cols-'+this.panels.length);
    screens.innerHTML=this.panels.map(p=>`<figure class="${p.movie?'movie':'render'}">
      <figcaption>${p.title}</figcaption>
      <div class="media">${p.movie?
        `<video muted playsinline preload="none" aria-label="${p.label}" poster="${assetPath(p.poster||'media/'+p.key+'/'+p.v+'-cover.webp')}"></video>`:
        `<canvas width="640" height="480" aria-label="${p.label}"></canvas>`}</div>
      ${p.caption?`<div class="metric">${p.caption}</div>`:''}</figure>`).join('');
    this.panels.forEach((p,i)=>{
      p.node=$('video,canvas',screens.children[i]);
      if(p.movie&&reusable.has(p.src)){
        const previous=reusable.get(p.src);
        previous.setAttribute('aria-label',p.label);
        p.node.replaceWith(previous);
        p.node=previous;
        p.reused=true;
      }
      if(p.open)p.node.parentElement.dataset.open=p.open;
      if(p.outside){
        p.note=document.createElement('span');
        p.note.className='offscreen';
        p.note.textContent='Prediction outside crop';
        p.note.hidden=true;
        p.node.after(p.note);
      }
      if(p.movie && p.outlines){
        p.overlay=document.createElement('canvas');
        p.overlay.width=640;
        p.overlay.height=480;
        p.overlay.setAttribute('aria-hidden','true');
        p.node.after(p.overlay);
      }
    });
    this.videos=$$('video',screens);
    this.master=this.videos[0];
    view.mounted?.(this,screens);
    this.marks=view.steps||this.panels[0].marks;
    this.marksEl.innerHTML=this.marks.map(m=>`<i style="left:${(m/95*100).toFixed(3)}%"></i>`).join('');
    this.markNodes=$$('i',this.marksEl);
    $('[data-action=loop]',this.el).setAttribute('aria-pressed',this.loop);
    const outline=$('[data-action=outline]',this.el);
    if(outline) outline.setAttribute('aria-pressed',this.reference);
    this.el.classList.add('loading');
    if(focus) $(`[data-action="${focus}"]`,this.el)?.focus({preventScroll:true});
    if(this.near) this.load();
  }
  async load(){
    if(this.loaded || this.pending===this.serial) return;
    const serial=this.pending=this.serial;
    try{
      await Promise.all(this.panels.map(async p=>{
        if(!p.movie){
          p.image=new Image();
          p.image.src=assetPath(p.src);
          return p.image.decode();
        }
        const v=p.node;
        v.muted=true;
        v.loop=this.loop;
        v.playbackRate=this.rate;
        if(p.reused)return;
        const src=await filmSource(p.src);
        if(serial!==this.serial)return;
        v.dataset.source=p.src;
        return new Promise((resolve,reject)=>{
          v.onemptied=()=>{if(serial!==this.serial)resolve();};
          v.onloadeddata=resolve;
          v.onerror=reject;
          v.preload='auto';
          v.src=src;
          v.load();
        });
      }));
      if(this.serial!==serial) return;
      this.loaded=true;
      this.el.classList.remove('loading');
      this.jump(this.tick);
      this.master.onended=()=>{
        if(serial!==this.serial||this.loop)return;
        if(this.config.onEnd?.(this))return;
        this.stop(true);this.jump(95);
      };
      if(activePlayer===this && (!this.userPaused&&!reduced.matches || this.wantsPlay)) this.start();
    }catch{
      if(this.serial!==serial) return;
      this.el.classList.remove('loading');
      const msg=$('.message',this.el);
      msg.hidden=false;
      msg.innerHTML='Media could not load. <button data-action="retry">Try again</button>';
    }
  }
  paint(force=false){
    if(!this.loaded)return;
    for(const p of this.panels){
      if(p.movie&&!p.overlay) continue;
      const i=this.testFrame(p.marks,p.held);
      if(!force && i===p.last)continue;
      const outline=this.reference&&p.outlines?.[i];
      if(p.note)p.note.hidden=!p.outside.includes(i);
      if(p.overlay){
        p.overlay.getContext('2d').clearRect(0,0,640,480);
        traceOutline(p.overlay,outline,true);
      }else{
        const cols=Math.min(4,p.marks.length);
        const width=p.image.naturalWidth/cols, height=width*.75;
        drawTile(p.node,p.image,i%cols*width,Math.floor(i/cols)*height,width,height,outline);
      }
      p.last=i;
    }
    this.slider.value=this.tick;
    rangeProgress(this.slider);
    const i=this.testFrame(this.marks);
    if(this.markNodes){
      this.markNodes.forEach((el,idx)=>el.classList.toggle('is-active',idx===i));
    }
    const stamp=this.stamp?this.stamp(this.tick,i):
      'Frame '+String(clips[this.panels[0].key].times[i]).padStart(2,'0');
    $('.frame',this.el).textContent=stamp;
    this.slider.setAttribute('aria-valuetext',stamp);
  }
  testFrame(marks,held=this.held){
    // These recordings hold each sampled image until the next one arrives.
    // Never show a future pose on a held image, including the paired box views.
    if(held)return marks.reduce((idx,x,i)=>x<=this.tick?i:idx,0);
    return marks.reduce((idx,x,i)=>Math.abs(this.tick-x)<Math.abs(this.tick-marks[idx])?i:idx,0);
  }
  jump(tick){
    this.tick=tick;
    if(!this.loaded) return;
    for(const v of this.videos) v.currentTime=(tick+.12)/24;
    this.paint(true);
  }
  step(delta){
    this.stop(true);
    const steps=delta<0?[...this.marks].reverse():this.marks;
    this.jump(steps.find(t=>delta*(t-this.tick)>0)??steps[0]);
  }
  button(){
    const b=$('[data-action=play]',this.el);
    b.title=this.playing?'Pause':'Play';
    b.setAttribute('aria-label',b.title);
    b.innerHTML=icon(this.playing?'pause':'play');
  }
  async start(){
    if(!this.loaded||this.playing)return;
    this.wantsPlay=false;
    if(!this.loop&&this.tick===95)this.jump(0);
    const serial=this.serial;
    this.playing=true;
    this.button();
    try{
      await Promise.all(this.videos.map(v=>v.play()));
    }catch{
      if(serial===this.serial) this.stop(false);
      return;
    }
    const advance=()=>{
      if(!this.playing||serial!==this.serial)return;
      const time=this.master.currentTime;
      const tick=Math.min(95,Math.floor(time*24+.001));
      for(const v of this.videos.slice(1)){
        if(!v.seeking && Math.abs(v.currentTime-time)>.055)v.currentTime=time;
      }
      if(tick!==this.tick){this.tick=tick;this.paint();}
      this.raf=requestAnimationFrame(advance);
    };
    advance();
  }
  stop(manual){
    if(manual) {this.userPaused=true;this.wantsPlay=false;}
    this.playing=false;
    cancelAnimationFrame(this.raf);
    this.videos?.forEach(v=>v.pause());
    this.button();
  }
  toggle(){
    if(this.playing){this.stop(true);return;}
    activePlayer?.stop(false);
    activePlayer=this;
    this.userPaused=false;
    this.wantsPlay=true;
    this.loaded?this.start():this.load();
  }
  fullscreen(){
    if(document.fullscreenElement){document.exitFullscreen();return;}
    const fallback=()=>{
      const shown=this.el.classList.toggle('expanded');
      document.body.classList.toggle('lock',shown);
      fullButton();
    };
    if(this.el.requestFullscreen&&!this.el.classList.contains('expanded')){
      this.el.requestFullscreen().catch(fallback);
    }else fallback();
  }
}

function fullButton(){
  scenes.forEach(p=>{
    const b=$('[data-action=full]',p.el);
    const full=document.fullscreenElement===p.el||p.el.classList.contains('expanded');
    b.innerHTML=icon(full?'exit':'full');
    b.title=full?'Exit full screen':'Full screen';
    b.setAttribute('aria-label',b.title);
  });
  visiblePlayer();
}
function visiblePlayer(){
  let next=null,best=0;
  for(const p of scenes){
    if(document.hidden)break;
    if(document.fullscreenElement===p.el||p.el.classList.contains('expanded')){next=p;break;}
    const rect=$('.screens',p.el).getBoundingClientRect();
    const overlap=Math.min(innerHeight,rect.bottom)-Math.max(60,rect.top);
    if(overlap<Math.min(innerHeight*.38,rect.height*.45))continue;
    const relevance=1-Math.abs(rect.top+rect.height/2-innerHeight/2)/(innerHeight+rect.height);
    if(relevance>best){best=relevance;next=p;}
  }
  if(activePlayer===next)return;
  activePlayer?.stop(false);
  activePlayer=next;
  if(next&&!next.userPaused&&!reduced.matches) next.start();
}
function mountPlayers(){
  const observer=new IntersectionObserver(entries=>{
    for(const e of entries){
      const p=scenes.find(player=>player.el===e.target);
      p.near=e.isIntersecting;
      if(p.near)p.load();
    }
  },{rootMargin:'440px 0px'});
  scenes.forEach(p=>observer.observe(p.el));
  let raf;
  const schedule=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(visiblePlayer);};
  addEventListener('scroll',schedule,{passive:true});
  addEventListener('resize',schedule);
  document.addEventListener('fullscreenchange',fullButton);
  document.addEventListener('visibilitychange',visiblePlayer);
  reduced.addEventListener('change',()=>{if(reduced.matches)activePlayer?.stop(false);});
  visiblePlayer();
}
