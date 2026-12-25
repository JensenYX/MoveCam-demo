'use strict';

// The first selection cuts across collections. The continuous sequence visits each clip once.
function initGallery(){
  const {clips:library,groups,models}=galleryData;
  const highlights=['carton','tennis','laptop','truck'];
  const sets=[['Highlights',highlights],...Object.entries(groups)];
  const order=Object.values(groups).flat();
  const strip=$('.reels'), reel=$('#reel');
  const playAll=$('#play-all');
  let tab=0, model=0, view='test', opened='laptop', continuous=false;
  const groupOf=key=>sets.findIndex(([,keys],i)=>i>0&&keys.includes(key));
  sets.forEach(([title],n)=>reel.add(new Option(title,n)));
  strip.innerHTML=order.map((key,n)=>`
    <button aria-controls="collection" data-clip="${key}" title="${library[key].name} · ${library[key].source}">
      <img loading="lazy" src="${assetPath('media/gallery/'+key+'/thumb.webp')}" alt="">
      <span>${String(n+1).padStart(2,'0')}</span> ${library[key].name}
    </button>`).join('');
  const selectors=$$('button',strip);
  $$('.filmstrip>button').forEach((el,i)=>el.onclick=()=>{
    strip.scrollBy({left:(i?1:-1)*strip.clientWidth*.82,behavior:reduced.matches?'instant':'smooth'});
  });
  function updateStrip(){
    const selected=opened?[opened]:sets[tab][1];
    reel.value=tab;
    selectors.forEach(b=>b.setAttribute('aria-pressed',selected.includes(b.dataset.clip)));
    const item=selectors[order.indexOf(selected[0])];
    if(item.offsetLeft<strip.scrollLeft||item.offsetLeft+item.offsetWidth>strip.scrollLeft+strip.clientWidth){
      strip.scrollLeft=item.offsetLeft-(strip.clientWidth-item.offsetWidth)/2;
    }
    playAll.innerHTML=continuous?icon('loop')+'Loop this clip':icon('play')+'Play all '+order.length;
    playAll.setAttribute('aria-pressed',continuous);
  }
  function recording(key,small){
    const d=library[key];
    const title=small?`<button data-action="open-${key}" aria-label="Open ${d.name}">${d.name}<span aria-hidden="true">↗</span></button>`
      :`Recording · ${d.source}`;
    return {key,movie:true,title,label:d.name,marks:d.marks,caption:small?'':view==='test'?badge('Input',d.scores[model][0]):'Input camera',
      open:small?'open-'+key:null,poster:'media/gallery/'+key+'/cover.webp',src:'media/gallery/'+key+'/input.mp4'};
  }
  function render(key,v,small){
    const d=library[key],file=v+'-'+model;
    const input=v==='input',scores=d.scores[model];
    const title=input?'Input view':`Test view · ${d.angle}°`;
    const caption=small?badge('Input',scores[0])+'<span aria-hidden="true">→</span>'+badge('Moved',scores[1])
      :input?badge('Input',scores[0]):`<span>This view <b>${fixed(scores[2])}</b></span><span>Moved <b>${fixed(scores[1])}</b></span>`;
    return {key,title,caption,label:models[model]+' · '+d.name+' · '+title,
      open:small?'open-'+key:null,src:`media/gallery/${key}/${file}.webp`,held:d.held,
      marks:!input&&d.measured===1?[0]:d.marks,outlines:d.outlines[v],outside:d.outside[file]};
  }
  const modelPicker=()=>`<label class="source gallery-model"><select aria-label="Gallery model">${
    models.map((m,i)=>`<option value="${i}" ${i===model?'selected':''}>${m}</option>`).join('')
  }</select><i class="chev"></i></label>`;
  function controls(n,total,unit){
    return `<div class="pager">
      <button data-action="older" aria-label="Previous ${unit}"><i class="chev"></i></button>
      <span>${n+1} / ${total}</span>
      <button data-action="newer" aria-label="Next ${unit}"><i class="chev"></i></button>
    </div>`;
  }
  function galleryView(){
    updateStrip();
    if(!opened){
      const [,keys]=sets[tab];
      const list=keys.map(key=>recording(key,true)).concat(keys.map(key=>render(key,view,true)));
      const walk=keys.every(key=>library[key].measured===1);
      const hint=walk?'The input camera moves around each object. The test camera stays still.'
        :'Select a clip for a closer look. Moved combines all test views.';
      return {
        tools:modelPicker()+options('Reconstruction camera',{input:'Input',test:'Test view'},view)+outline,
        layout:'lineup',panels:list,stamp:tick=>(tick/24).toFixed(1)+' s',
        steps:Array.from(new Set(keys.flatMap(key=>library[key].marks))).sort((a,b)=>a-b),
        below:`<span>${hint}</span>${controls(tab,sets.length,'collection')}`
      };
    }
    const d=library[opened];
    const details=d.measured===1?'One fixed mesh is shown from 16 input camera positions and one test position.'
      :`Moved combines ${d.count} test views.`;
    return {
      tools:`<button class="to-grid" data-action="back" title="Show four clips from this collection">Four-up</button>
        <strong aria-live="polite">${d.name}</strong>`+modelPicker()+
        options('Reconstruction camera',{input:'Input',test:'Test',both:'Both'},view)+outline,
      panels:[recording(opened,false),...(view==='both'?['input','test']:[view]).map(v=>render(opened,v,false))],
      held:d.held,stamp:(tick,i)=>'Frame '+String(d.times[i]).padStart(2,'0'),
      below:`<span>${observations[opened]} ${details}</span>${controls(order.indexOf(opened),order.length,'scene')}`
    };
  }
  function refresh(reset=false,start=false){
    if(reset)player.tick=0;
    if(start){player.userPaused=false;player.wantsPlay=true;}
    player.refresh();
  }
  function framePlayer(){
    if(document.fullscreenElement||player.el.classList.contains('expanded'))return;
    const rect=player.el.getBoundingClientRect();
    if(rect.top<62||rect.bottom>innerHeight){
      player.el.scrollIntoView({block:rect.height>innerHeight-80?'start':'center'});
    }
    visiblePlayer();
  }
  function sequence(on){
    continuous=on;
    player.loop=!on;
    player.videos.forEach(v=>v.loop=!on);
    $('[data-action=loop]',player.el).setAttribute('aria-pressed',!on);
    updateStrip();
  }
  function select(n){
    tab=n;
    opened=null;
    view=library[sets[n][1][0]].measured===1?'input':'test';
    sequence(false);
    refresh(true);
  }
  function move(delta){
    if(!opened){select((tab+delta+sets.length)%sets.length);return;}
    opened=order[(order.indexOf(opened)+delta+order.length)%order.length];
    tab=groupOf(opened);
    refresh(true);
  }
  const player=new Player('collection',{
    view:galleryView,
    onEnd(){
      if(!continuous)return false;
      if(order.indexOf(opened)===order.length-1){sequence(false);return false;}
      move(1);
      return true;
    },
    loopChanged(loop){
      if(loop&&continuous){continuous=false;updateStrip();}
    },
    action(id){
      if(id==='older'||id==='newer'){move(id==='older'?-1:1);return;}
      if(id==='back'){
        const key=opened;
        opened=null;
        if(view==='both')view='test';
        sequence(false);
        refresh();
        framePlayer();
        $(`[data-action="open-${key}"]`,player.el)?.focus({preventScroll:true});
        return;
      }
      if(id.startsWith('open-')){
        opened=id.slice(5);
        refresh();
        framePlayer();
        $('.to-grid',player.el).focus({preventScroll:true});
        return;
      }
      view=id;
      refresh();
    }
  });
  reel.onchange=()=>select(+reel.value);
  selectors.forEach(b=>b.onclick=()=>{
    opened=b.dataset.clip;
    tab=groupOf(opened);
    sequence(false);
    refresh(true);
  });
  player.el.onchange=e=>{
    if(!e.target.matches('.gallery-model select'))return;
    model=+e.target.value;
    refresh();
    $('.gallery-model select',player.el).focus({preventScroll:true});
  };
  playAll.onclick=()=>{
    if(continuous){sequence(false);return;}
    opened=order[0];
    tab=groupOf(opened);
    sequence(true);
    refresh(true,true);
    framePlayer();
  };
  window.openGalleryClip=(key,groupIndex=null)=>{
    if(key && library[key]){
      opened=key;
      tab=groupOf(key);
      // The scrolling wall always reports Astra 6.3, regardless of the last
      // comparison selected here. Land on that exact clip and reconstruction.
      model=0;
      view='both';
      sequence(false);
      refresh(true,!reduced.matches);
      framePlayer();
      $('.to-grid',player.el).focus({preventScroll:true});
    }else if(groupIndex!=null){
      select(groupIndex);
      framePlayer();
    }
  };
  return player;
}

// One visual cue per scene. The measurements come from the corresponding frozen run.
const observations={
  carton:'As the box turns edge-on, compare its thickness in the two views.',
  drill:'Follow the black tip of the drill as it turns towards the camera.',
  bottle:'Astra 6.3 and Sol 6.2 both score 0.95 on Input. Switch models and watch where the bottle sits in the test view.',
  mug:'Follow the handle as it swings under the rim.',
  tennis:'Follow the racket through the turn and the step that follows.',
  juggle:'Watch the gaps between the hands and the balls in flight.',
  bat:'Follow the bat as it passes behind the head and the shoulders turn.',
  stack:'Watch the hands meet the top box as the stack comes together.',
  laptop:'The screen folds flat and opens again. Compare the height of the hinge in the two views.',
  iron:'Watch the gap between the two plates widen as the lid rises.',
  notebook:'The spine touches the support as the notebook closes. Watch where the two covers meet.',
  door:'The open door is easy to see from the front. From behind, the depth of the cabinet stands out.',
  chair:'The backrest comes into view first. Follow the legs as the chair turns.',
  suitcase:'Watch the bottom of the case as it comes towards the camera and swings away.',
  mat:'The roll turns from end-on to broadside. Watch its apparent length change.',
  table:'As the tabletop tips upright, the far legs disappear behind it.',
  scissors:'The blades emerge from the mug and turn sideways in the hand.',
  wood:'Follow the block as it passes in front of the bowl.',
  bowl:'Watch the gap under the bowl as it clears the tabletop.',
  packet:'The small carton rises beside the blue container. Check their separation from the side.',
  truck:'Keep an eye on the yellow truck as the objects around it land.',
  boots:'The two boots land at different angles. Compare their soles after impact.',
  seat:'Follow the blue container as it tips onto its side.',
  toys:'Watch where the scattered objects come to rest relative to each other.',
  dragon:'As the platform turns, follow the wings and tail past each other.',
  watering:'Follow the tip of the spout as the can tilts.',
  kitchen:'Use the checkerboard to judge the distance between the banana and the yellow bottle.',
  tools:'Watch the gap between the bottle and the clamp as the camera moves.',
  dump:'Compare the width of the truck bed with the spacing of the wheels.',
  chairblue:'Look through the gaps in the chair back as the camera moves around it.',
  board:'The front and rear wheels come into view at different angles.',
  tractor:'Track the front and rear wheels as the camera rounds the cab.',
  spin:'The thin edge comes into view twice during a full turn.',
  orbiting:'The camera moves past the inner corner of the blue block.',
  thick:'Switch between Astra 6.3 and Sol 6.2 to compare the thickness of the upright.',
  air:'Follow the shadow below the wedge, then compare the height each model predicts.',
  capsule:'Follow the hinged lever as the hands lift and tilt the machine.',
  mixer:'Astra 6.3 scores 0.96 on Input yet drops to 0.45 on Moved as the mixer head tilts.',
  espresso:'Track the handle against the white housing across the turn.',
  phone:'Watch the upper clamshell open away from the keypad in the side view.',
  chopper:'Follow the rotor blades and tail boom as the camera circles the table.',
  cooker:'Track the black lid handle relative to the pot rim from the held-out angle.',
  train:'Compare the length of the locomotive boiler from the side camera.',
  toaster:'Follow the bread slots as the camera walks past the chrome housing.',
  pitcher:'Watch the lifted blue pitcher clear the red bowl and coffee tin below.',
  brick:'Follow the red foam block as the hand lifts it off the tabletop.',
  pile:'Watch the white teapot and shoe settle amongst the scattered blocks.',
  unshadowed:'Without a floor shadow, models match the 2D outline at 0.99 while drifting in depth.'
};
