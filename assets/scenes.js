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
let selection=[3,4,9],camera='input';
function dropdown(value,i) {
  const list=modelNames.map((name,k)=>`<option value="${k}" ${k===value?'selected':''}>${name}</option>`).join('');
  return `<label class="choose"><select aria-label="Reconstruction ${i+1} model" data-slot="${i}">${list}</select><i class="chev"></i></label>`;
}
const ball=new Player('ball',{
  view(){
    const input=camera==='input';
    const panels=[movie('ball',camera,'Recorded video',input?'Input camera':'Side camera · 72°')];
    selection.forEach((m,i)=>{
      const s=clips.ball.scores[m];
      panels.push(mesh('ball',camera,m,dropdown(m,i),input?badge('Input',s.input):badge('Moved',s.moved),modelNames[m]));
    });
    return {
      tools:options('Viewing camera',{input:'Input',k2:'Side · 72°'},camera)+
        `<button class="move" data-action="move">${icon('switch')}${input?'Move the camera':'Return to input'}</button>`+outline,
      panels,
      below:`<span>${input?'Select a model name to change the comparison.':'Moved combines all three test cameras.'}${selection.includes(11)?' Qwen4 35B shows the first run.':''}</span>
        <button data-action="nine">Frame 9</button><button data-action="reset">Reset models</button>`
    };
  },
  action(id,p) {
    if(id==='nine'){p.stop(true);p.jump(p.marks[4]);return;}
    if(id==='reset')selection=[3,4,9];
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
  camera='input';selection=[3,4,9];
  ball.tick=0;
  ball.userPaused=false;
  replaceModel(0,e.detail);
});

const bananaViews=Object.fromEntries(Object.entries(clips.banana.angles).map(
  ([id,angle])=>[id,id==='input'?'Input':angle+'°']
));
let bananaView='input';
new Player('banana',{
  view(){
    const label=bananaViews[bananaView];
    const panels=[movie('banana',bananaView,'Recorded video',bananaView==='input'?'Input camera':'Test camera · '+label)];
    for(const [track,model] of [['a','Sol 6.2'],['b','Opus 5.5']]){
      const scores=clips.banana.scores[track];
      panels.push(mesh('banana',bananaView,track,model,
        `${badge(label,scores[bananaView])} · ${badge('Moved',scores.moved)}`));
    }
    return {
      tools:options('Camera angle',bananaViews,bananaView)+outline,
      panels,
      below:'<span>Moved combines all four test views.</span>'
    };
  },
  action(id,p){bananaView=id;p.refresh();}
});

let scene='clutter';
new Player('physics',{
  view(){
    const s=clips[scene].scores.sol;
    return {
      tools:options('Physical setting',{clutter:'Clutter',hover:'Hover'},scene)+outline,
      panels:[movie(scene,'input','Original video',scene==='clutter'?'Nine objects':'One floating block'),
        mesh(scene,'input','sol','Input camera',badge('Input',s.input)),
        mesh(scene,'az090','sol','Side camera · '+clips[scene].angles.az090+'°',badge('Moved',s.moved))],
      below:'<span>Sol 6.2 · Moved combines six test views.</span>'
    };
  },
  action(id,p){scene=id;p.refresh();}
});

let shadowCam='az090';
new Player('shadows',{
  view(){
    const panels=[], tracks=[];
    for(const [key,distance] of [['near','4.58 m'],['far','5.44 m'],['hover','7.69 m']]){
      const s=clips[key].scores.sol;
      const input=shadowCam==='input';
      panels.push(movie(key,'input',distance+(key==='hover'?' · No shadow':' · Shadow')));
      tracks.push(mesh(key,shadowCam,'sol',input?'Input camera':'Side camera · 84°',input?badge('Input',s.input):badge('Moved',s.moved)));
    }
    return {tools:options('Reconstruction view',{input:'Input',az090:'Side · 84°'},shadowCam)+outline,
      panels:[...panels,...tracks],layout:'shadow-grid',
      below:'<span>Sol 6.2 · Distances measured from the input camera.</span>'};
  },
  action(id,p){shadowCam=id;p.refresh();}
});

let deskView='input';
new Player('bowl',{
  view(){
    const panels=[movie('depth',deskView,'Recorded video','DexYCB')];
    for(const [track,title] of [['vggt','VGGT · Floor scale'],['oracle','VGGT · True scale'],['astra','Astra 6.3']]){
      const s=clips.depth.scores[track];
      panels.push(mesh('depth',deskView,track,title,deskView==='input'?badge('Input',s.input):badge('Moved',s.moved)));
    }
    return {tools:options('Camera',{input:'Input',cam2:'Side · 69°'},deskView)+outline,panels,
      below:'<span>Moved combines all seven test views.</span><button data-action="lift">Watch the lift · Frame 38</button>'};
  },
  action(id,p){
    if(id==='lift'){p.stop(true);p.jump(p.marks[4]);return;}
    deskView=id;p.refresh();
  }
});

let coffeeView='v6', showSurface=true;
new Player('coffee',{
  view(){
    const fraction={v5:92,v1:86,v6:57,v3:28}[coffeeView];
    return {tools:options('Withheld camera',{v5:'37°',v1:'55°',v6:'80°',v3:'130°'},coffeeView)+
        `<button class="surface" data-action="surface" aria-pressed="${showSurface}">${icon('eye')}Observed surfaces</button>`,
      panels:[movie('coffee','input','Input camera','Recorded video'),
        mesh('coffee',coffeeView,showSurface?'visible':'reference','Reference · '+clips.coffee.angles[coffeeView]+'°',
          showSurface?`<span class="key-seen">${fraction}% observed</span> <span class="key-hidden">${100-fraction}% hidden</span>`:'3D reference')],
      below:'<span>Surface shares are pooled over the full clip.</span>'};
  },
  action(id,p){if(id==='surface')showSurface=!showSurface;else coffeeView=id;p.refresh();}
});

let box='lifted',budget='C16';
const settings={C16:'A × 16',C8:'A × 8',V2:'A × 8 + B × 8'};
new Player('boxes',{
  view(){
    const v=box==='lifted'?'v4':'v7';
    const s=clips[box].scores;
    return {tools:options('Box position',{lifted:'In midair',supported:'On support'},box)+outline,
      panels:[movie(box,'input','Camera A',budget==='C16'?'16 frames':'8 frames'),
        movie(box,'v1','Camera B',budget==='V2'?'8 frames':'Held back'),
        mesh(box,v,'reference','Reference','Test view · '+clips[box].angles[v]+'°'),
        mesh(box,v,budget,'Sol 6.2',badge('Moved',s[budget].moved))],
      below:'<span>Input frames</span>'+options('Frame allocation',settings,budget)+'<button data-action="box9">Frame 9</button>'};
  },
  action(id,p){
    if(id==='box9'){p.stop(true);p.jump(p.marks[4]);return;}
    if(id in settings)budget=id;else box=id;
    p.refresh();
  }
});

function orbitViewer(){
  const area=$('#orbit'), degrees=$('#degrees'), pair=$('.orbit-pair');
  const cache=new Map();
  const canvases=$$('canvas',pair);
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
    const output=$('output',area);
    output.textContent=a+'°';
    output.style.left=a/1.8+'%';
    rangeProgress(degrees);
    degrees.setAttribute('aria-valuetext',a+' degrees');
    const x=13+246*a/180, y=68-230*(a/180)*(1-a/180);
    $('#sight').setAttribute('d',`M136 68L${x} ${y}`);
    $('#lens').setAttribute('transform',`translate(${x} ${y}) rotate(${a}) scale(.63)`);
    const index=Math.floor(a/16);
    const img=get(index);
    function draw(){
      if(id!==request)return;
      const [line,...values]=orbitData[a];
      canvases.forEach((canvas,k)=>{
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
  $$('.ticks button').forEach(b=>b.onclick=()=>{degrees.value=parseInt(b.textContent);update();});
  let start=null;
  pair.onpointerdown=e=>{
    start=[e.clientX,+degrees.value];
    pair.setPointerCapture(e.pointerId);
  };
  pair.onpointermove=e=>{
    if(!start)return;
    degrees.value=start[1]+(e.clientX-start[0])*240/pair.clientWidth;
    update();
  };
  pair.onlostpointercapture=()=>{start=null;};
}
orbitViewer();
const collection=initGallery();
mountPlayers();
