'use strict';
function movie(key, v, title, caption='') {
  const held=v!=='input' && key!=='banana';
  const outlines=key==='ball' && held ? clips[key].outlines[v] : null;
  return {key,v,title,label:title,movie:true,held,outlines,marks:clips[key].video[v],src:`media/${key}/${v}.mp4`,caption};
}
function mesh(key, v, track, title, caption='', label=title) {
  const c=clips[key];
  return {key,v,title,label,caption,marks:c.video[v]||c.video.input,outside:c.outside?.[v]?.[track],
    src:`media/${key}/${v}-${track}.webp`,outlines:c.scores[track]?c.outlines[v]:null};
}
function options(label,items,active){
  return `<div class="options" role="group" aria-label="${label}">${Object.entries(items).map(([id,text])=>
    `<button data-action="${id}" aria-pressed="${active===id}">${text}</button>`).join('')}</div>`;
}
const outline='<button data-action="outline" class="outline"><i></i>True outline</button>';
const badge=(label,value)=>`<span>${label}</span> <b>${fixed(value)}</b>`;
const modelNames=boardData.models.map(m=>m.name);
const ballDefaults=[9,3,4];
let selection=[...ballDefaults],camera='input';
function dropdown(value,i) {
  const list=modelNames.map((name,k)=>`<option value="${k}" ${k===value?'selected':''}>${name}</option>`).join('');
  return `<label class="choose"><select aria-label="Reconstruction ${i+1} model" data-slot="${i}">${list}</select><i class="chev"></i></label>`;
}
const ball=new Player('ball',{
  view(player){
    const input=camera==='input';
    const panels=[movie('ball',camera,'Recorded video',input?'Input camera':'Side camera · 72°')];
    selection.slice(0,player.comparing?3:1).forEach((m,i)=>{
      const s=clips.ball.scores[m];
      const score=input?badge('Input',s.input):`<span>This view <b>${fixed(s.k2)}</b></span><span>Moved <b>${fixed(s.moved)}</b></span>`;
      panels.push(mesh('ball',camera,m,dropdown(m,i),score,modelNames[m]));
    });
    return {
      tools:`<button class="move" data-action="move">${icon('switch')}${input?'Move to 72°':'Return to input'}</button>
        <button class="cue" data-action="nine">Frame 9</button>`+outline,
      panels, compare:'Compare 3 models',
      below:`<span>${input?'Choose any of the 15 models above.':'Moved combines all three test cameras.'}${panels.some(p=>p.label===modelNames[11])?' Qwen4 35B shows the first run.':''}</span>
        <button data-action="reset">Reset models</button>`
    };
  },
  action(id,p) {
    if(id==='nine'){p.stop(true);p.jump(p.marks[4]);return;}
    if(id==='reset')selection=[...ballDefaults];
    else camera=id==='move'?(camera==='input'?'k2':'input'):id;
    p.refresh();
  }
});
function replaceModel(i,m){
  const previous=selection.indexOf(m);
  if(previous>=0)selection[previous]=selection[i];
  selection[i]=m;
  ball.refresh();
}
ball.el.onchange=e=>{
  const field=e.target.dataset.slot;
  if(field===undefined)return;
  replaceModel(+field,+e.target.value);
  $(`[data-slot="${field}"]`,ball.el).focus({preventScroll:true});
};
document.addEventListener('show-model', e=>{
  camera='input';selection=[...ballDefaults];
  ball.comparing=false;
  ball.tick=0;
  ball.userPaused=false;
  replaceModel(0,e.detail);
});

const bananaViews=Object.fromEntries(Object.entries(clips.banana.angles).map(
  ([id,angle])=>[id,id==='input'?'Input':angle+'°']
));
let bananaView='input', revealed=false, pick='';
new Player('banana',{
  at:clips.banana.video.input[clips.banana.times.indexOf(48)],
  view(){
    $('#verdict').hidden=!revealed;
    const label=bananaViews[bananaView];
    const front=bananaView==='input';
    const {a,b}=clips.banana.scores;
    const winner=a[bananaView]>b[bananaView]?'a':'b';
    const panels=[movie('banana',bananaView,'Recording',front?'Input camera':'Test camera · '+label)];
    for(const [track,model] of [['a','Sol 6.2'],['b','Opus 5.5']]){
      const letter=track.toUpperCase();
      const title=revealed?`${letter} / ${model}`:`Reconstruction ${letter}`;
      const result=revealed
        ? `<span class="place">${track===winner?'1st':'2nd'}</span>${badge(label,clips.banana.scores[track][bananaView])}`
        : `<button class="vote" data-action="pick-${track}">Choose ${letter}</button>`;
      panels.push(mesh('banana',bananaView,track,title,result));
    }
    return {
      tools:(revealed?options('Camera angle',bananaViews,bananaView)
        :'<button class="cue" data-action="reveal">Reveal scores</button>')+outline,
      panels,layout:`cols-3 ${revealed?'answered':'blind'}`,
      below:revealed?`<span role="status">${pick?`You chose ${pick.toUpperCase()}. `:''}Moved · all four views <span>Sol 6.2 <b>${fixed(a.moved)}</b></span> <span>Opus 5.5 <b>${fixed(b.moved)}</b></span></span>
        <button data-action="banana48">Frame 48</button><button data-action="again">Try again</button>`:''
    };
  },
  action(id,p){
    if(id==='banana48'){p.stop(true);p.jump(p.marks[clips.banana.times.indexOf(48)]);return;}
    if(id in bananaViews){bananaView=id;p.refresh();return;}
    pick=id.startsWith('pick-')?id.slice(-1):'';
    revealed=id!=='again';
    bananaView=revealed?'cam1':'input';
    p.refresh();
    $(revealed?'[data-action="cam1"]':'[data-action="reveal"]',p.el).focus({preventScroll:true});
  }
});

let scene='pair';
new Player('physics',{
  at:clips.hover.video.input[4],
  view(){
    const tools=options('Physical setting',{pair:'Both scenes',clutter:'Clutter',hover:'Hover'},scene);
    const below='<span>Sol 6.2 · Moved combines six test views.</span>';
    if(scene==='pair'){
      const panels=['clutter','hover'].map(key=>{
        const label=key==='clutter'?'Clutter':'Hover', s=clips[key].scores.sol;
        const panel=movie(key,'input',key==='clutter'?'Clutter · Nine objects':'Hover · One block',
          `<span>Input <b>${fixed(s.input)}</b></span> → <span>Moved <b>${fixed(s.moved)}</b></span>
           <button class="inspect" data-action="${key}">Inspect ${label} ↗</button>`);
        panel.open=key;
        return panel;
      });
      // The two recordings have different sample schedules after 1.6 s.
      const steps=Array.from(new Set(panels.flatMap(p=>p.marks))).sort((a,b)=>a-b);
      return {tools,panels,steps,stamp:t=>(t/24).toFixed(2)+' s',below};
    }
    const s=clips[scene].scores.sol;
    return {
      tools:tools+outline,
      panels:[movie(scene,'input','Original video',scene==='clutter'?'Nine objects':'One floating block'),
        mesh(scene,'input','sol','Input camera',badge('Input',s.input)),
        mesh(scene,'az090','sol','Side camera · '+clips[scene].angles.az090+'°',badge('Moved',s.moved))],
      below
    };
  },
  action(id,p){scene=id;p.refresh();}
});

let shadowCam='films';
new Player('shadows',{
  at:clips.near.video.input[4],
  view(){
    const panels=[], tracks=[];
    for(const [key,distance] of [['near','4.58 m'],['far','5.44 m'],['hover','7.69 m']]){
      const light=key==='hover'?'No shadow':'Shadow';
      const film=movie(key,'input',`${distance}<span>${light}</span>`);
      film.label=`${distance} · ${light}`;
      panels.push(film);
      if(shadowCam==='films')continue;
      const s=clips[key].scores.sol, input=shadowCam==='input';
      tracks.push(mesh(key,shadowCam,'sol',input?'Input camera':'Side camera · 84°',input?badge('Input',s.input):badge('Moved',s.moved)));
    }
    return {tools:options('Reconstruction view',{films:'Recordings',input:'Input match',az090:'Side · 84°'},shadowCam)+(tracks.length?outline:''),
      panels:[...panels,...tracks],layout:tracks.length?'shadow-grid':'shadow-films',
      below:`<span>Distance from the input camera.${tracks.length?' Sol 6.2 · Moved combines six test views.':''}</span>`};
  },
  action(id,p){shadowCam=id;p.refresh();}
});

let deskView='cam2';
new Player('bowl',{
  at:clips.depth.video.cam2[clips.depth.times.indexOf(38)],
  view(player){
    const side=deskView==='cam2', detail=side&&!player.comparing;
    const panels=[movie('depth',deskView,'Recording · DexYCB',detail?'Mug detail · 3.4×':side?'Side camera':'Input camera')];
    for(const [track,title] of [['vggt','VGGT · Floor scale'],['oracle','VGGT · True scale'],['astra','Astra 6.3']]){
      if(detail&&track==='vggt')continue;
      const s=clips.depth.scores[track];
      panels.push(mesh('depth',deskView,track,title,deskView==='input'?badge('Input',s.input):badge('Moved',s.moved)));
    }
    return {tools:options('Camera',{input:'Input',cam2:'Side · 69°'},deskView)+outline,panels,
      layout:detail?'cols-3 mug-detail':'cols-4',compare:side?'Full scene':null,focus:'Mug detail',
      below:'<span>Scores cover the full scene. Moved combines seven test views.</span><button data-action="lift">Frame 38</button>'};
  },
  action(id,p){
    if(id==='lift'){p.stop(true);p.jump(p.marks[4]);return;}
    deskView=id;p.refresh();
  }
});

let coffeeView='v6', split=50;
function revealSurface(player,value){
  split=value;
  const slider=$('.reveal',player.el);
  slider.value=value;
  slider.setAttribute('aria-valuetext',`${value}% surface map, ${100-value}% reference`);
  slider.parentElement.style.setProperty('--split',`${value}%`);
  $('.surface',player.el).setAttribute('aria-pressed',value>0);
}
new Player('coffee',{
  at:clips.coffee.video.input[4],
  view(){
    const fraction={v5:92,v1:86,v6:57,v3:28}[coffeeView];
    return {tools:options('Withheld camera',{v5:'37°',v1:'55°',v6:'80°',v3:'130°'},coffeeView)+
        `<button class="surface" data-action="surface">${icon('eye')}Surface map</button>`,
      layout:'cols-2 wipe',
      panels:[movie('coffee','input','Input recording','ARCTIC'),
        mesh('coffee',coffeeView,'reference','Test camera · '+clips.coffee.angles[coffeeView]+'°',
          `<span class="key-seen">${fraction}% observed</span> <span class="key-hidden">${100-fraction}% hidden</span>`),
        mesh('coffee',coffeeView,'visible','Observed and hidden surfaces')],
      mounted(player,screens){
        // Keep both tracks on the same Player clock; the divider only clips
        // the second canvas, never seeks, rescales or replaces either image.
        const media=player.panels[1].node.parentElement;
        media.append(player.panels[2].node);
        screens.lastElementChild.remove();
        media.insertAdjacentHTML('beforeend',`<span class="seam" aria-hidden="true"></span>
          <input type="range" class="reveal" min="0" max="100" aria-label="Reveal surface map over the reference">`);
        const slider=$('.reveal',media);
        slider.oninput=()=>revealSurface(player,+slider.value);
        revealSurface(player,split);
      },
      below:'<span>Observed and hidden shares cover the full clip. The divider changes only the overlay.</span>'};
  },
  action(id,p){
    if(id==='surface'){revealSurface(p,split?0:100);return;}
    coffeeView=id;p.refresh();
  },
});

let box='lifted',budget='C16';
const settings={C16:'1×16',C8:'1×8',V2:'2×8'};
new Player('boxes',{
  at:clips.lifted.video.input[4],
  view(player){
    const v=box==='lifted'?'v4':'v7';
    const angle=clips[box].angles[v], score=clips[box].scores[budget];
    const panels=[movie(box,'input',`Camera A · ${budget==='C16'?16:8} frames`),
      movie(box,'v1','Camera B · '+(budget==='V2'?'8 frames':'Held back'))];
    if(player.comparing)panels.push(mesh(box,v,'reference','Reference',`Test view · ${angle}°`));
    panels.push(mesh(box,v,budget,`Sol 6.2 · Test view · ${angle}°`,badge('Moved',score.moved)));
    return {tools:options('Box position',{lifted:'In midair',supported:'On support'},box)+
        options('Cameras × frames per camera',settings,budget)+outline,
      panels,layout:player.comparing?'cols-4':'third-camera',compare:'Add reference',
      below:'<span>Allocation: cameras × frames per camera. The test camera is never an input.</span><button data-action="box9">Frame 9</button>'};
  },
  action(id,p){
    if(id==='box9'){p.stop(true);p.jump(p.marks[4]);return;}
    if(id in settings)budget=id;else box=id;
    p.refresh();
    p.el.dispatchEvent(new CustomEvent('box-change'));
  }
});

function orbitViewer(){
  const area=$('#orbit'), degrees=$('#degrees'), pair=$('.orbit-pair');
  const cache=new Map();
  const canvases=$$('canvas',pair);
  const plot=$('.angle svg',area);
  const y=value=>128-1.28*value;
  const curve=k=>orbitData.map((row,i)=>`${i*2},${y(row[k]).toFixed(2)}`).join(' ');
  plot.innerHTML=`
    <path class="curve-grid" d="M0 0H360M0 64H360M0 128H360M90 0V128M180 0V128M270 0V128"/>
    <polyline class="curve-astra" points="${curve(1)}"/>
    <polyline class="curve-qwen" points="${curve(2)}"/>
    <g class="cursor"><path d="M0 -4V132"/><circle class="curve-astra" r="3.5"/><circle class="curve-qwen" r="3.5"/></g>`;
  const cursor=$('.cursor',plot);
  const dots=$$('circle',cursor);
  const ticks=$$('.ticks button',area);
  function get(n) {
    if(!cache.has(n)){
      const img=new Image();
      img.src=assetPath('media/orbit/'+n+'.webp');
      cache.set(n,img);
    }
    return cache.get(n);
  }
  let request=0;
  function update(){
    const id=++request;
    const a=+degrees.value;
    const index=Math.floor(a/16);
    const img=get(index);
    function draw(){
      if(id!==request)return;
      const [line,...values]=orbitData[a];
      $('output',area).textContent=a+'°';
      degrees.setAttribute('aria-valuetext',`${a} degrees. Astra 6: ${values[0]} pixels. Qwen4 Max: ${values[1]} pixels.`);
      cursor.setAttribute('transform',`translate(${2*a} 0)`);
      ticks.forEach(b=>b.setAttribute('aria-pressed',parseInt(b.textContent)===a));
      canvases.forEach((canvas,k)=>{
        dots[k].setAttribute('cy',y(values[k]));
        drawTile(canvas,img,a%4*800+k*400,Math.floor(a%16/4)*300,400,300,line);
        $('span',canvas.parentElement).textContent=values[k].toFixed(2)+' px';
      });
    }
    if(img.complete && img.naturalWidth)draw();
    else img.onload=draw;
  }
  const preload=new IntersectionObserver(entries=>{
    if(!entries[0].isIntersecting)return;
    update();
    for(let i=0;i<12;i++) get(i);
    preload.disconnect();
  },{rootMargin:'400px'});
  preload.observe(area);
  degrees.oninput=update;
  ticks.forEach(b=>b.onclick=()=>{degrees.value=parseInt(b.textContent);update();});
  orbitDrag(pair,degrees,update);
}
orbitViewer();
const collection=initGallery();
mountPlayers();
