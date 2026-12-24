'use strict';
// Each panel maps the four-second playback clock to its own measured poses.
const scenes = [];
let activePlayer=null;
const labelButton=(action,label,glyph,attr='') =>
  `<button data-action="${action}" title="${label}" aria-label="${label}" ${attr}>${icon(glyph)}</button>`;
function rangeProgress(el) {
  el.style.setProperty('--progress', 100*(el.value-el.min)/(el.max-el.min)+'%');
}
function drawTile(canvas, image, x,y,w,h,outline) {
  const ctx=canvas.getContext('2d');
  ctx.drawImage(image,x,y,w,h,0,0,canvas.width,canvas.height);
  traceOutline(canvas,outline);
}
function traceOutline(canvas,outline){
  if (!outline) return;
  const ctx=canvas.getContext('2d');
  const path=new Path2D(outline);
  ctx.save();
  ctx.scale(canvas.width/640,canvas.height/480);
  ctx.lineJoin='round';
  ctx.strokeStyle='#fffdf8';
  ctx.lineWidth=6;
  ctx.stroke(path);
  ctx.strokeStyle='#c93922';
  ctx.lineWidth=3.5;
  ctx.stroke(path);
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
    this.userPaused=false;
    this.playing=false;
    this.loop=true;
    this.rate=1;
    this.tick=0;
    this.reference=true;
    this.serial=0;
    this.el.innerHTML=`
      <div class="tools"></div>
      <div class="screens"></div>
      <div class="controls">
        ${labelButton('play','Play','play')}
        ${labelButton('previous','Previous test frame','prev')}
        ${labelButton('next','Next test frame','next')}
        <input type="range" min="0" max="95" step="1" value="0" aria-label="Playback position">
        <output class="frame"></output>
        <button data-action="speed" title="Change playback speed" aria-label="Playback speed">1×</button>
        ${labelButton('loop','Loop video','loop','aria-pressed="true"')}
        ${labelButton('full','Full screen','full')}
      </div>
      <div class="below"></div>
      <div class="message" role="status" hidden></div>`;
    this.slider=$('input[type=range]',this.el);
    this.slider.oninput=()=>{this.stop(true);this.jump(+this.slider.value);};
    this.el.addEventListener('click', e=>{
      const target=e.target.closest('[data-action]');
      if(!target) {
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
    const view=this.config.view();
    // Keep decoded recordings at their current time across camera and model changes.
    const reusable=new Map();
    if(this.loaded)for(const p of this.panels){
      if(p.movie&&view.panels.some(next=>next.movie&&next.src===p.src))reusable.set(p.src,p.node);
    }
    this.stamp=view.stamp;
    this.panels=view.panels;
    this.held=view.held??this.panels.some(p=>p.movie&&p.held);
    $('.tools',this.el).innerHTML=view.tools;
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
    screens.innerHTML=this.panels.map((p,i)=>`<figure class="${p.movie?'movie':'render'}">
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
    this.marks=view.steps||this.panels[0].marks;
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
        traceOutline(p.overlay,outline);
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
