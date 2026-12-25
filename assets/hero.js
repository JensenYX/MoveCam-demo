'use strict';

// Use the same relative drag on the cover and on the two chapter projections.
// Leave vertical swipes to the page, including when a finger starts on the ball.
function orbitDrag(surface, slider, change) {
  let drag;
  surface.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    drag = {x:e.clientX, value:+slider.value, id:e.pointerId};
    surface.setPointerCapture(e.pointerId);
  };
  surface.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const delta = e.clientX - drag.x;
    if (Math.abs(delta) < 3 && !drag.moved) return;
    drag.moved = true;
    slider.value = drag.value + delta * 270 / surface.clientWidth;
    change(+slider.value);
  };
  surface.onlostpointercapture = () => { drag = null; };
}

(function openingShot() {
  const cover = $('#cover'), canvas = $('#cover-orbit'), ctx = canvas.getContext('2d');
  const film = $('.shot',cover), plate = $('.plate',film), video = $('video',film);
  const still = $('img',film), poster = still.src;
  const readout = $('.cover-readout',cover), measure = $('#cover-measure');
  const play = $('#intro-play'), skip = $('#intro-skip'), slider = $('#cover-angle');
  const {anchor, aperture, points, faces, center, eye, poses} = heroData;
  const portrait = matchMedia('(max-aspect-ratio: 6/5)');
  const material = new Image(), freeze = new Image();
  let w, h, pixelRatio, origin, scale;
  let phase = 'film', angle = 0, elapsed = 0, last = 0, raf = 0;
  let visible = false, running = !reduced.matches, blocked = false;
  const active = () => visible && !document.hidden;
  function ease(value) {
    const t=Math.min(1,Math.max(0,value));
    return t*t*(3-2*t);
  }

  // Project the measured Qwen mesh in the original camera pixel units. The
  // red reference path is from the shared 640 x 480, 370-pixel orbit gate.
  function projection(a) {
    const m = poses[a];
    return ([x,y,z]) => {
      const depth = x*m[6]+y*m[7]+z*m[8]+m[9];
      return [(x*m[0]+y*m[1]+z*m[2])/depth,(x*m[3]+y*m[4]+z*m[5])/depth];
    };
  }

  function solid(project, unit) {
    const hull = new Path2D();
    let l=Infinity, t=Infinity, r=-Infinity, b=-Infinity;
    const vertices = points.map(p => {
      const [x,y] = project(p);
      l=Math.min(l,x); r=Math.max(r,x); t=Math.min(t,y); b=Math.max(b,y);
      return [x,y];
    });
    for (const [i,j,k] of faces) {
      const [x,y]=vertices[i], [u,v]=vertices[j], [s,q]=vertices[k];
      if ((u-x)*(q-y) >= (s-x)*(v-y)) continue;
      hull.moveTo(x,y);
      hull.lineTo(u,v);
      hull.lineTo(s,q);
      hull.closePath();
    }
    ctx.save();
    ctx.clip(hull);
    if (material.naturalWidth) ctx.drawImage(material,l,t,r-l,b-t);
    else { ctx.fillStyle='#315c93'; ctx.fill(hull); }
    ctx.strokeStyle='rgba(205,227,255,.24)';
    ctx.lineWidth=.65/unit;
    ctx.stroke(hull);
    ctx.restore();
  }

  // Tangents from the projected recording camera explain the shared sightline.
  function rays(project, outline, unit) {
    const [ex,ey] = project(eye);
    if (!(ex < -55)) return;
    const slopes = outline.match(/[\d.]+,[\d.]+/g).map(pair => {
      const [x,y] = pair.split(',').map(Number);
      return ((y-240)*370/640-ey)/((x-320)*370/640-ex);
    });
    const fade=ctx.createLinearGradient(-95,0,185,0);
    fade.addColorStop(0,'rgba(236,238,240,0)');
    fade.addColorStop(.45,'rgba(236,238,240,.24)');
    fade.addColorStop(1,'rgba(236,238,240,0)');
    ctx.save();
    ctx.globalAlpha*=Math.sin(angle*Math.PI/180);
    ctx.strokeStyle=fade;
    ctx.lineWidth=1/unit;
    const beam=new Path2D();
    beam.moveTo(ex,ey);
    for (const slope of [Math.min(...slopes),Math.max(...slopes)]) {
      beam.lineTo(195,ey+(195-ex)*slope);
    }
    beam.closePath();
    ctx.stroke(beam);
    ctx.globalAlpha*=.18;
    ctx.fillStyle=fade;
    ctx.fill(beam);
    ctx.restore();
  }

  // A half-turn scale, with the same moving camera as the paper illustration.
  function dial(x,y,unit,alpha) {
    const rx=unit*119, ry=unit*78;
    ctx.save();
    ctx.translate(x,y);
    ctx.globalAlpha=alpha;
    ctx.beginPath();
    ctx.ellipse(0,0,rx,ry,0,Math.PI,2*Math.PI);
    ctx.setLineDash([2,5]);
    ctx.strokeStyle='#ffffff32';
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.ellipse(0,0,rx,ry,0,0,Math.PI);
    for (let i=0;i<=180;i+=5) {
      const rad=i*Math.PI/180, length=i%45===0?8:3;
      const x=-Math.cos(rad), y=Math.sin(rad);
      ctx.moveTo(x*rx,y*ry);
      ctx.lineTo(x*(rx+length),y*(ry+length));
    }
    ctx.strokeStyle='#ffffff46';
    ctx.stroke();
    const a=angle*Math.PI/180;
    ctx.translate(-rx*Math.cos(a),ry*Math.sin(a));
    ctx.rotate(-a);
    ctx.scale(Math.min(.8,unit*.46),Math.min(.8,unit*.46));
    ctx.fillStyle='#15171b';
    ctx.strokeStyle='#eae9e4';
    ctx.lineWidth=1.8;
    ctx.lineJoin='round';
    const lens=new Path2D('M-14 -8H5V8H-14ZM5 -4L14 -8V8L5 4Z');
    ctx.fill(lens);
    ctx.stroke(lens);
    ctx.restore();
  }

  function draw() {
    if (phase === 'film' || !w) return;
    const project = projection(angle), [dx,dy] = project(center);
    const [outline,,gap] = orbitData[angle];
    const zoom = ease((elapsed-300)/850);
    const fit = portrait.matches ? Math.min(w/272,h/434) : Math.min(w/516,h/360);
    const unit = scale+(fit-scale)*zoom;
    // Both projections always receive exactly the same zoom and translation.
    const x = origin.x+zoom*(w*(portrait.matches ? .5 : .73)-dx*fit/2-origin.x);
    const y = origin.y+zoom*(h*(portrait.matches ? .545 : .48)-origin.y);
    ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0);
    ctx.clearRect(0,0,w,h);
    if (zoom>0) dial(x+dx*unit/2,y,unit,zoom);
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(unit,unit);
    const mix = ease(elapsed/600);
    film.style.opacity = 1-mix;
    ctx.globalAlpha=mix;
    if (angle>3) rays(project,outline,unit);
    solid(project,unit);
    ctx.save();
    ctx.scale(370/640,370/640);
    ctx.translate(-320,-240);
    const path=new Path2D(outline);
    ctx.fillStyle='rgba(207,87,61,.045)';
    ctx.fill(path);
    ctx.lineWidth=Math.max(1.6,Math.min(3,unit*.88))*640/370/unit;
    ctx.lineJoin='round';
    ctx.strokeStyle='#e36749';
    ctx.stroke(path);
    ctx.restore();
    if (gap>10) {
      ctx.strokeStyle='#fff9';
      ctx.lineWidth=1/unit;
      ctx.setLineDash([3/unit,4/unit]);
      ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(dx,dy); ctx.stroke();
      ctx.fillStyle='#eee';
      ctx.beginPath(); ctx.arc(dx,dy,2.4/unit,0,2*Math.PI); ctx.fill();
      ctx.fillStyle='#e36749';
      ctx.beginPath(); ctx.arc(0,0,2.6/unit,0,2*Math.PI); ctx.fill();
    }
    ctx.restore();
    readout.hidden=false;
    readout.style.opacity=mix;
    measure.textContent=`${angle}° · ${gap.toFixed(2)} px apart`;
    slider.value=angle;
    slider.setAttribute('aria-valuetext',`${angle} degrees, projected centres ${gap.toFixed(2)} pixels apart`);
  }

  function resize() {
    const rect=cover.getBoundingClientRect(), photo=plate.getBoundingClientRect();
    w=rect.width; h=rect.height;
    pixelRatio=Math.min(devicePixelRatio,2,3000/w);
    canvas.width=Math.round(w*pixelRatio);
    canvas.height=Math.round(h*pixelRatio);
    scale=photo.width/aperture[2];
    origin={x:photo.left-rect.left+anchor[0]*scale,y:photo.top-rect.top+anchor[1]*scale};
    draw();
  }

  function controls() {
    const label = running ? 'Pause' : phase==='hold' ? 'Replay' : 'Play';
    play.innerHTML=icon(label.toLowerCase())+`<span>${label}</span>`;
    play.setAttribute('aria-label',label+' opening shot');
    skip.hidden=phase==='hold';
    cover.dataset.phase=phase;
  }
  function stopClock() {
    video.pause();
    cancelAnimationFrame(raf);
    last=raf=0;
  }
  function takeOver(value) {
    stopClock();
    running=false;
    phase='hold';
    elapsed=3000;
    angle=value;
    draw();
    if (cover.dataset.phase!=='hold') controls();
  }
  function tick(now) {
    if (last) elapsed+=now-last;
    last=now;
    if (elapsed>=3000) { takeOver(90); return; }
    const next=Math.round(90*ease((elapsed-990)/2010));
    if (elapsed<1200 || angle!==next) {
      angle=next;
      draw();
    }
    raf=requestAnimationFrame(tick);
  }
  function run() {
    if (!active() || !running) { stopClock(); return; }
    if (phase==='film') {
      if (!video.hasAttribute('src')) return;
      video.play().catch(error=>{
        if (error.name==='AbortError' || phase!=='film' || !active()) return;
        blocked=true;
        takeOver(90);
      });
    } else if (!raf) {
      raf=requestAnimationFrame(tick);
    }
  }
  function startFilm() {
    stopClock();
    phase='film';
    running=true;
    angle=elapsed=0;
    slider.value=0;
    slider.removeAttribute('aria-valuetext');
    readout.hidden=true;
    ctx.clearRect(0,0,w,h);
    film.style.opacity=1;
    still.src=poster;
    video.style.opacity=0;
    video.currentTime=0;
    controls();
    run();
  }
  video.onplaying=()=>{video.style.opacity=1;};
  video.onended=()=>{
    if (phase!=='film') return;
    if (freeze.naturalWidth) {
      still.src=freeze.src;
      video.style.opacity=0;
    }
    phase='orbit';
    controls();
    run();
  };
  play.onclick=()=>{
    if (phase==='hold') {
      if (blocked && video.error) {
        phase='orbit'; angle=elapsed=0; running=true;
      } else { startFilm(); return; }
    } else running=!running;
    controls();
    run();
  };
  skip.onclick=()=>takeOver(90);
  slider.oninput=()=>takeOver(+slider.value);
  orbitDrag(canvas,slider,takeOver);
  reduced.addEventListener('change',()=>{if (reduced.matches) takeOver(90);});
  document.addEventListener('visibilitychange',run);
  material.onload=draw;
  let prepared=false;
  async function prepare() {
    if (prepared) return;
    prepared=true;
    material.src=assetPath('media/hero/material.webp');
    freeze.src=assetPath('media/hero/freeze.webp');
    try {
      video.src=await filmSource('media/hero/lift.mp4');
      run();
    } catch {
      blocked=true;
      takeOver(90);
      play.hidden=true;
    }
  }
  new ResizeObserver(resize).observe(cover);
  new IntersectionObserver(([entry])=>{
    visible=entry.intersectionRatio>=.2;
    if (visible) prepare();
    run();
  },{threshold:[0,.2]}).observe(cover);
  resize();
  controls();
  if (reduced.matches) takeOver(90);
  $('.cover-actions',cover).hidden=false;
  $('.orbit-invite',cover).hidden=false;
})();
