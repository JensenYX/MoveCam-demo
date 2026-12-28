// Usage: CHROME=/path/to/chrome node tools/browser.cjs [URL]
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const url = process.argv[2] || pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
async function openPage(browser,width,height,{reduce=false,blockFirstPlay=false}={}){
  const mobile=width<650||height<500;
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',msg=>{if(msg.type()==='error') errors.push(msg.text())});
  await page.setViewport({width,height,isMobile:mobile,hasTouch:mobile});
  if(url.startsWith('file:')){
    await page.setOfflineMode(true);
    page.on('request',req=>{if(/^https?:/.test(req.url()))errors.push('External resource: '+req.url())});
  }
  if(reduce)await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  if(blockFirstPlay)await page.evaluateOnNewDocument(()=>{
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){
      if(!this.closest('#cover'))return play.call(this);
      HTMLMediaElement.prototype.play=play;
      return Promise.reject(new DOMException('Autoplay blocked','NotAllowedError'));
    };
  });
  await page.goto(url,{waitUntil:'load',timeout:90000});
  await page.evaluate(()=>document.fonts.ready);
  return {page,errors,mobile};
}

async function drag(page,selector,from,to){
  const {x,y,w}=await page.$eval(selector,el=>{
    if(!el.closest('#cover'))el.scrollIntoView({block:'center'});
    const rect=el.getBoundingClientRect();
    return {x:rect.left,y:rect.top+rect.height/2,w:rect.width};
  });
  if(page.viewport().hasTouch){
    await page.touchscreen.touchStart(x+from*w,y);
    for(let i=1;i<=5;i++)await page.touchscreen.touchMove(x+(from+(to-from)*i/5)*w,y);
    // Release at rest. A synthetic fling makes Chromium consume the next tap.
    await delay(150);
    await page.touchscreen.touchEnd();
  }else{
    await page.mouse.move(x+from*w,y);
    await page.mouse.down();
    await page.mouse.move(x+to*w,y,{steps:8});
    await page.mouse.up();
  }
}

async function openingShot(browser){
  const {page,errors}=await openPage(browser,1366,768);
  const filmTime=()=>page.$eval('.plate video',v=>v.currentTime);
  const phase=name=>page.waitForFunction(name=>$('#cover').dataset.phase===name,{},name);
  await page.waitForFunction(()=>$('.plate video').currentTime>.1);
  if(await filmTime()>1.5){
    await phase('hold');await page.click('#intro-play');
  }
  await page.click('#intro-play');
  const paused=await filmTime();
  await delay(180);
  assert.equal(await filmTime(),paused);
  await page.click('#intro-play');
  await page.waitForFunction(t=>$('.plate video').currentTime>t,{},paused);
  await page.$eval('#showcase',el=>el.scrollIntoView());
  await page.waitForFunction(()=>$('.plate video').paused&&!$('.bar.on-cover')&&$('.wall-tile.is-playing'));
  const away=await filmTime();
  await delay(250);
  assert.equal(await filmTime(),away);
  assert.ok(await page.evaluate(()=>$$('.wall-tile video').length<=12));
  await page.evaluate(()=>scrollTo(0,0));
  await phase('orbit');
  assert.ok(Math.abs(await filmTime()-49/24)<.05);
  await page.waitForFunction(()=>+$('#cover-angle').value>5);
  await page.click('#intro-play');
  const angle=await page.$eval('#cover-angle',s=>s.value);
  await delay(180);
  assert.equal(await page.$eval('#cover-angle',s=>s.value),angle);
  await page.click('#intro-play');
  await phase('hold');
  assert.equal(await page.$eval('#cover-angle',el=>el.value),'90');
  assert.equal(await page.$eval('#cover-measure',el=>el.textContent),'90° · 97.69 px apart');
  await page.click('#intro-play');
  await phase('film');
  await drag(page,'#cover-orbit',.06,.9);
  await phase('hold');
  assert.equal(await page.$eval('#cover-angle',el=>el.value),'180');
  await page.click('#intro-play');
  await page.click('#intro-skip');
  await phase('hold');
  assert.equal(await page.$eval('#cover-angle',el=>el.value),'90');
  assert.deepEqual(errors,[]);
  await page.close();

  const landscape=await openPage(browser,844,390,{blockFirstPlay:true});
  const phone=landscape.page;
  await phone.waitForFunction(()=>$('#cover').dataset.phase==='hold'&&$('.plate video').paused);
  await drag(phone,'#cover-orbit',.8,.2);
  assert.equal(await phone.$eval('#cover-angle',el=>el.value),'0');
  await phone.tap('#intro-play');
  await phone.waitForFunction(()=>!$('.plate video').paused&&$('.plate video').currentTime>0);
  await phone.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await phone.waitForFunction(()=>$('#cover').dataset.phase==='hold'&&$('.plate video').paused);
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),844);
  assert.deepEqual(landscape.errors,[]);
  await phone.close();
  console.log('Opening shot: film, frame 9, pause/resume, orbit, replay, skip, offscreen, autoplay fallback and landscape touch passed.');
}

async function run(browser,width){
  const {page,mobile,errors}=await openPage(browser,width,width<650?844:930,{reduce:true});
  const action=async selector=>{
    await page.$eval(selector,el=>{
      if(el.closest('dialog,header.bar'))return;
      const rect=el.getBoundingClientRect();
      if(rect.top<$('.bar').offsetHeight||rect.bottom>innerHeight||rect.left<0||rect.right>innerWidth){
        el.scrollIntoView({block:'center',inline:'center'});
      }
    });
    return mobile?page.tap(selector):page.click(selector);
  };
  const present=async id=>{
    await page.$eval('#'+id,el=>el.scrollIntoView({block:'center'}));
    await ready(id);
  };
  const ready=id=>page.waitForFunction(id=>{
    const p=scenes.find(s=>s.el.id===id);
    return p?.loaded && p.videos.every(v=>v.readyState>=2&&!v.seeking);
  },{timeout:20000},id);
  const click=async(id,key)=>{await action('#'+id+' [data-action="'+key+'"]');await ready(id)};
  const text=sel=>page.$eval(sel,e=>e.textContent.trim());
  const times=id=>page.$$eval('#'+id+' video',vs=>vs.map(v=>v.currentTime));
  const synced=async(id,tick)=>{
    const v=await times(id);
    assert.ok(v.length&&v.every(t=>Math.abs(t-tick/24)<.05),`${id} expected tick ${tick}, got ${v}`);
  };
  const scores=id=>page.$$eval('#'+id+' .render .metric b',els=>els.map(el=>Number(el.textContent)));
  const held=async id=>page.evaluate(id=>scenes.find(p=>p.el.id===id).tick,id);
  assert.ok(await page.evaluate(()=>$('#cover').offsetHeight===innerHeight&&$('.plate video').paused));
  assert.equal(await text('#cover-measure'),'90° · 97.69 px apart');
  await page.focus('#cover-angle');
  await page.keyboard.press('Home');
  assert.equal(await text('#cover-measure'),'0° · 4.19 px apart');
  await page.keyboard.press('End');
  assert.equal(await text('#cover-measure'),'180° · 6.95 px apart');
  await drag(page,'#cover-orbit',.84,.1);
  assert.equal(await text('#cover-measure'),'0° · 4.19 px apart');
  if(mobile){
    await action('.menu');await action('#nav a[href="#leaderboard"]');
    assert.equal(await page.$eval('.menu',e=>e.getAttribute('aria-expanded')),'false');
  }
  await page.$eval('#showcase',e=>e.scrollIntoView());
  assert.equal(await page.$$eval('#task-wall .wall-row',els=>els.length),3);
  await page.$eval('[data-wall-filter="manip"]',e=>e.click());
  assert.equal(await page.$$eval('#task-wall .wall-row',els=>els.length),2);
  await page.$eval('[data-wall-filter="all"]',e=>e.click());
  assert.equal(await page.$$eval('#task-wall .wall-row',els=>els.length),3);
  const tiles=await page.$$eval('.wall-tile:not([aria-hidden])',els=>els.map(b=>[b.dataset.key,b.dataset.gallery]));
  assert.equal(new Set(tiles.map(([key])=>key)).size,64);
  assert.deepEqual(tiles.filter(([,g])=>g==='1').map(([k])=>k).sort(),await page.evaluate(()=>Object.keys(galleryData.clips).sort()));
  assert.deepEqual(tiles.filter(([,g])=>g==='0').map(([k])=>k).sort(),await page.evaluate(()=>analyticsData.wallExtra.map(w=>w.key).sort()));
  assert.equal(await page.$('#task-wall video'),null);
  await action('.wall-tile[data-key=w_box2]');
  await page.waitForFunction(()=>$('#clip-preview').open&&$('#clip-preview video').readyState>=2);
  assert.equal(await text('#preview-title'),await page.evaluate(()=>{
    const item=analyticsData.wallExtra.find(w=>w.key==='w_box2');return `${item.name} · ${item.source}`;
  }));
  if(mobile)await action('#clip-preview button');else await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!$('#clip-preview').open&&!$('#clip-preview video').hasAttribute('src'));
  await page.$eval('#leaderboard',e=>e.scrollIntoView());
  assert.equal(await page.$$eval('#ranking li',els=>els.length),15);
  await page.$eval('[data-board-view="matrix"]',e=>e.click());
  assert.equal(await page.$$eval('#matrix-view tbody:first-of-type tr',els=>els.length),15);
  await page.$eval('[data-msort="cm"]',e=>e.click());
  await page.$eval('[data-board-view="drop"]',e=>e.click());
  const checkCI=async enabled=>{
    assert.equal(await page.$eval('#pareto-ci',e=>e.getAttribute('aria-pressed')),String(enabled));
    const failures=await page.$eval('#pareto-svg',(svg,enabled)=>{
      const grid=$$('.p-grid line',svg).filter(l=>l.y1.baseVal.value===l.y2.baseVal.value);
      const zero=grid[0].getBoundingClientRect().top, one=grid.at(-1).getBoundingClientRect().top;
      const y=score=>zero+(one-zero)*score;
      return $$('.p-node',svg).filter(node=>{
        const id=node.dataset.idx, mark=$('.p-mark',node).getBoundingClientRect();
        const hit=$('.p-hit',node).getBoundingClientRect();
        const logo=getComputedStyle($('image',node)).opacity;
        const lines=$$(`.p-cis [data-idx="${id}"] line`,svg);
        if(!enabled)return lines.length||logo!=='1'||Math.abs(mark.width-hit.width)>.1;
        if(lines.length!==3||logo!=='0'||hit.width<=mark.width)return true;
        // A line in the DOM isn't enough: both caps must clear the marker
        // and land on the actual bounds in the rendered chart.
        const [lo,hi]=analyticsData.models[id].sub[$('#source').value].novel_ci;
        const [,top,bottom]=lines.map(l=>l.getBoundingClientRect());
        return top.top>=mark.top||bottom.top<=mark.bottom||top.width<=mark.width||
          Math.abs(top.top-y(hi))>.1||Math.abs(bottom.top-y(lo))>.1;
      }).map(n=>n.dataset.idx);
    },enabled);
    assert.deepEqual(failures,[],`Incorrect confidence intervals at ${width}px`);
    const tip=await page.$eval('.p-node[data-idx="0"]',node=>{
      node.focus({preventScroll:true});
      return $('#pareto-tip').textContent;
    });
    if(enabled)assert.match(tip,/95% CI\s*\[0\.7376, 0\.7639\]/);
    else assert.doesNotMatch(tip,/95% CI|\[/);
  };
  assert.equal(await page.$$eval('#pareto-svg .p-node',els=>els.length),12);
  await checkCI(false);
  await action('#pareto-ci');
  await checkCI(true);
  await page.$eval('[data-px="tok"]',e=>e.click());
  assert.equal(await page.$$eval('#pareto-svg .p-node',els=>els.length),15);
  await checkCI(true);
  await page.$eval('[data-px="wall"]',e=>e.click());
  assert.equal(await page.$$eval('#pareto-svg .p-node',els=>els.length),15);
  await checkCI(true);
  for(const metric of ['seen','novel60','novel']){
    await action(`[data-py="${metric}"]`);
    assert.equal(await page.$eval('#pareto-ci',e=>e.disabled),metric!=='novel');
    await checkCI(metric==='novel');
  }
  await action('#pareto-ci');
  await checkCI(false);
  await page.$eval('.p-node[data-idx="7"]',el=>el.focus());
  assert.equal(await page.$eval('#pareto-tip',el=>el.hidden),false);
  await page.keyboard.press('Enter');
  await ready('ball');
  assert.equal(await page.$eval('#ball select',el=>el.value),'7');
  await page.$eval('[data-px="cost"]',e=>e.click());
  for(const k of await page.$$eval('#source option',els=>els.map(el=>el.value))){
    await page.select('#source',k);
    for(const [metric,cls] of [['seen','seen'],['novel','moved']]){
      await page.$eval('[data-sort="'+metric+'"]',e=>e.click());
      const arr=await page.$$eval('#ranking .'+cls,els=>els.map(el=>Number(el.textContent)));
      assert.ok(arr.every((x,i)=>i===0||x<=arr[i-1]));
    }
  }
  await page.select('#source','all');
  await action('#ranking li:first-child .model');
  assert.equal(await page.$eval('#details-0',e=>e.hidden),false);
  await action('#ranking li:first-child .watch');
  await ready('ball');
  assert.equal(await page.$eval('#ball select',el=>el.value),'0');
  assert.equal(await page.evaluate(()=>scenes.some(p=>p.playing)),false);
  await click('ball','reset');
  assert.equal(await page.$eval('#ball select',el=>el.options.length),15);
  assert.equal(await page.$eval('#ball select',el=>el.value),'9');
  await click('ball','nine');
  await click('ball','move');
  await synced('ball',48);
  assert.deepEqual(await scores('ball'),[.29,.31]);
  await click('ball','compare');
  assert.deepEqual(await scores('ball'),[.29,.31,.84,.82,.54,.55]);
  await synced('ball',48);
  await click('ball','compare');
  assert.deepEqual(await scores('ball'),[.29,.31]);
  await synced('ball',48);
  const hasOutline=()=>page.$eval('#ball .movie canvas',canvas=>
    canvas.getContext('2d').getImageData(0,0,640,480).data.some(x=>x!==0));
  assert.equal(await hasOutline(),true);
  await click('ball','outline');
  assert.equal(await hasOutline(),false);
  await click('ball','outline');
  await page.select('#ball select','14');await ready('ball');
  await page.evaluate(()=>ball.jump(23));
  assert.equal(await text('#ball output'),'Frame 03');
  assert.equal(await page.$eval('#ball .offscreen',el=>el.hidden),false);
  await click('ball','next');
  assert.equal(await page.$eval('#ball .offscreen',el=>el.hidden),true);
  await click('ball','nine');
  await page.select('#ball select','7');await ready('ball');
  assert.deepEqual(await scores('ball'),[.84,.83]);
  await click('ball','previous');assert.equal(await text('#ball output'),'Frame 07');
  await click('ball','next');assert.equal(await text('#ball output'),'Frame 09');
  await click('ball','speed');await click('ball','loop');
  await click('ball','play');await delay(600);await click('ball','play');
  assert.ok((await times('ball'))[0]>2.1);
  await click('ball','full');
  await page.waitForFunction(()=>document.fullscreenElement||document.querySelector('.expanded'));
  await click('ball','full');
  await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.expanded'));
  await page.$eval('#orbit',el=>el.scrollIntoView({block:'center'}));
  for(const [i,score] of [[0,'4.19 px'],[2,'97.69 px'],[4,'6.95 px']]){
    await action('.ticks button:nth-child('+(i+1)+')');
    await page.waitForFunction(score=>document.querySelector('.orbit-pair figure:nth-child(2) span').textContent===score,{},score);
    assert.equal(await page.$eval('.angle .cursor',el=>el.getAttribute('transform')),`translate(${90*i} 0)`);
  }
  await drag(page,'#degrees',.95,.25);
  await page.waitForFunction(()=>Math.abs(parseInt($('#orbit output').textContent)-45)<3);
  await page.focus('#degrees');await page.keyboard.press('End');
  await page.waitForFunction(()=>$('#orbit output').textContent==='180°');
  await drag(page,'.orbit-pair',.9,.08);
  await page.waitForFunction(()=>$('#orbit output').textContent==='0°');
  await present('collection');
  const lineup=()=>page.evaluate(()=>collection.panels.filter(p=>p.movie).map(p=>p.key));
  const galleryModel=async n=>{
    await page.select('.gallery-model select',String(n));
    await ready('collection');
    assert.ok(await page.evaluate(n=>collection.panels.filter(p=>!p.movie).every(p=>p.src.endsWith('-'+n+'.webp')),n));
  };
  assert.deepEqual(await lineup(),['laptop']);
  assert.equal(await page.$$eval('.reels [data-clip]',els=>els.length),48);
  assert.equal(await page.$$eval('#reel option',els=>els.length),13);
  assert.equal(await page.$$eval('#collection canvas',els=>els.length),1);
  await page.evaluate(()=>collection.jump(48));
  await click('collection','both');
  await synced('collection',48);
  assert.equal(await page.$$eval('#collection canvas',els=>els.length),2);
  await click('collection','back');
  assert.deepEqual(await lineup(),['carton','tennis','laptop','truck']);
  await synced('collection',48);
  await click('collection','input');
  await galleryModel(1);
  await click('collection','test');
  for(const t of await times('collection'))assert.ok(Math.abs(t-2)<.05);
  await click('collection','open-laptop');
  assert.equal(await text('#collection .tools strong'),'Laptop');
  assert.equal(await text('#collection output'),'Frame 09');
  await click('collection','both');
  assert.equal(await page.$$eval('#collection canvas',els=>els.length),2);
  await galleryModel(2);
  await click('collection','next');
  assert.equal(await text('#collection output'),'Frame 11');
  await action('[data-clip="chair"]');await ready('collection');
  assert.deepEqual(await lineup(),['chair']);
  assert.equal(await page.$eval('#reel',el=>el.value),'4');
  await click('collection','back');
  await galleryModel(0);
  const groups=await page.evaluate(()=>Object.values(galleryData.groups));
  assert.equal(groups.length,12);
  for(const [n,keys] of groups.entries()){
    await page.select('#reel',String(n+1));
    await ready('collection');
    assert.deepEqual(await lineup(),keys);
    assert.equal(await page.evaluate(()=>collection.playing),false);
    if(keys.includes('board')){
      await page.evaluate(()=>collection.jump(5));
      assert.equal(await page.evaluate(()=>collection.panels.find(p=>p.key==='board'&&!p.movie).last),0);
      await click('collection','test');
      await page.evaluate(()=>collection.jump(55));
      assert.ok(await page.evaluate(()=>collection.panels.filter(p=>!p.movie).every(p=>p.last===0)));
    }
  }
  await action('#play-all');
  await page.waitForFunction(()=>collection.playing&&collection.panels[0].key==='carton');
  await page.evaluate(()=>collection.jump(90));
  await page.waitForFunction(()=>collection.playing&&collection.panels[0].key==='drill');
  await click('collection','loop');
  assert.equal(await page.$eval('#play-all',el=>el.getAttribute('aria-pressed')),'false');
  await click('collection','play');
  await click('collection','back');
  await galleryModel(2);
  await action('.wall-tile[data-key=mixer]');
  await ready('collection');
  assert.deepEqual(await lineup(),['mixer']);
  assert.equal(await page.$eval('.gallery-model select',el=>el.value),'0');
  assert.equal(await page.$$eval('#collection canvas',els=>els.length),2);
  console.log('Passed',width,'px: ranking, 64 wall entries, preview, model jump, real and virtual cameras, 48 clips and continuous play.');

  await present('banana');
  assert.equal(await text('#banana output'),'Frame 48');
  assert.doesNotMatch(await text('#banana'),/Sol 6\.2|Opus 5\.5|Moved/);
  assert.equal(await page.$('#banana .below button'),null);
  assert.equal(await page.$eval('#verdict',el=>el.hidden),true);
  assert.deepEqual(await scores('banana'),[]);
  await click('banana','pick-a');
  assert.match(await text('#banana .below'),/You chose A/);
  assert.equal(await page.$eval('#verdict',el=>el.hidden),false);
  assert.deepEqual(await scores('banana'),[.49,.67]);
  for(const [key,expected] of [['cam0',[.56,.65]],['cam1',[.49,.67]],['cam2',[.57,.72]],['cam3',[.57,.66]],['input',[.85,.76]]]){
    await click('banana',key);
    await synced('banana',63);
    assert.deepEqual(await scores('banana'),expected);
    assert.equal(await text('#banana .place'),key==='input'?'1st':'2nd');
    assert.deepEqual(await page.$$eval('#banana .below b',els=>els.map(el=>+el.textContent)),[.56,.68]);
  }
  await click('banana','again');await click('banana','pick-b');
  assert.match(await text('#banana .below'),/You chose B/);
  await click('banana','again');await click('banana','reveal');
  assert.doesNotMatch(await text('#banana .below'),/You chose/);
  await click('banana','previous');await click('banana','banana48');
  await synced('banana',63);

  await present('physics');
  assert.equal((await times('physics')).length,2);
  await synced('physics',57);
  assert.equal(await page.$$eval('#collapse-chart .c-row',els=>els.length),13);
  await action('[data-source=DX2]');await ready('physics');
  assert.deepEqual(await scores('physics'),[.99,.28]);
  await synced('physics',57);
  await action('[data-cm="drop"]');
  assert.match(await text('#collapse-description'),/Mean scores/);
  await action('[data-source=LH]');await ready('physics');
  assert.deepEqual(await scores('physics'),[.88,.81]);
  await synced('physics',57);
  await action('[data-cm="rate"]');
  await action('[data-source=DX5]');await ready('collection');
  assert.deepEqual(await lineup(),['orbiting']);
  await present('shadows');
  assert.equal((await times('shadows')).length,3);
  await synced('shadows',57);
  await click('shadows','input');await click('shadows','az090');
  assert.deepEqual(await scores('shadows'),[.98,.97,.28]);
  await synced('shadows',57);
  await click('shadows','next');await synced('shadows',70);

  await present('bowl');
  assert.equal(await text('#bowl output'),'Frame 38');
  assert.deepEqual(await scores('bowl'),[.65,.87]);
  assert.ok(await page.$eval('#bowl .render canvas',el=>el.getBoundingClientRect().width/el.clientWidth>3.35));
  await click('bowl','previous');await click('bowl','compare');
  assert.deepEqual(await scores('bowl'),[.53,.65,.87]);
  await synced('bowl',36);
  await click('bowl','input');await synced('bowl',36);
  await click('bowl','cam2');await click('bowl','compare');await click('bowl','lift');
  assert.equal(await text('#bowl output'),'Frame 38');
  await present('coffee');
  await drag(page,'#coffee .reveal',.5,.24);
  const divider=await page.$eval('.reveal',el=>+el.value);
  assert.ok(Math.abs(divider-24)<3,`Unexpected wipe position: ${divider}`);
  await click('coffee','next');
  for(const [id,percent] of [['v1',86],['v5',92],['v6',57],['v3',28]]){
    await click('coffee',id);
    assert.equal(await text('#coffee .key-seen'),`${percent}% observed`);
    assert.ok(await page.evaluate((id,divider)=>{
      const [film,ref,mask]=scenes.find(p=>p.el.id==='coffee').panels;
      return ref.v===id&&mask.v===id&&ref.last===5&&mask.last===5&&ref.node.parentNode===mask.node.parentNode&&
        mask.node.parentNode.style.getPropertyValue('--split')===`${divider}%`&&film.node.paused;
    },id,divider));
  }
  await page.focus('.reveal');await page.keyboard.press('Home');
  assert.equal(await page.$eval('.reveal',el=>el.value),'0');
  await click('coffee','surface');assert.equal(await page.$eval('.reveal',el=>el.value),'100');
  await click('coffee','surface');assert.equal(await page.$eval('.reveal',el=>el.value),'0');
  await synced('coffee',60);

  await present('boxes');
  assert.equal(await page.$$eval('#stereo-svg .s-pt',els=>els.length),60);
  assert.equal(await page.$$eval('#ray-bars .ray-group',els=>els.length),3);
  assert.deepEqual(await scores('boxes'),[.13]);
  assert.equal(await held('boxes'),48);
  await click('boxes','next');await click('boxes','compare');
  assert.equal(await page.$$eval('#boxes canvas',els=>els.length),2);
  await synced('boxes',60);
  await click('boxes','compare');
  await click('boxes','C8');
  assert.match(await text('#stereo-x'),/8 FRAMES/);
  assert.match(await text('#stereo-svg .better-cap'),/58 OF 60/);
  assert.equal(await page.$$eval('.ray-row.is-active[data-allocation=c8]',els=>els.length),3);
  await page.$eval('.s-pt[aria-label*="supported"]',el=>el.focus());
  await page.keyboard.press('Enter');await ready('boxes');
  assert.deepEqual(await scores('boxes'),[.87]);
  await synced('boxes',60);
  assert.match(await text('#box-links [aria-pressed=true]'),/On support.*0\.87/);
  await action('#box-links [data-box=lifted]');await ready('boxes');
  assert.deepEqual(await scores('boxes'),[.53]);
  await synced('boxes',60);
  await action('.ray-legend [data-allocation=v2]');await ready('boxes');
  assert.deepEqual(await scores('boxes'),[.97]);
  assert.match(await text('#stereo-svg .better-cap'),/56 OF 60/);
  assert.equal(await held('boxes'),60);
  await click('boxes','box9');
  for(const [key,v] of [['C8','0.53'],['V2','0.97'],['supported','0.97'],['C16','0.92']]){
    await click('boxes',key);
    assert.equal(await text('#boxes figure:last-child b'),v);
    await synced('boxes',48);
    assert.match(await text('#boxes .render figcaption'),['C8','V2'].includes(key)?/38°/:/79°/);
    assert.ok((await text('#box-links [aria-pressed=true]')).includes(v));
  }
  assert.deepEqual(errors,[]);
  for(const w of (mobile?[320,360,390,430]:[768,900,1024,1366,1920])){
    await page.setViewport({width:w,height:900,isMobile:mobile,hasTouch:mobile});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),w);
    assert.deepEqual(await page.evaluate(()=>$$('.cover-readout,.cover-foot, .player .tools,.player .controls,.player .screens, .chapter-title').filter(el=>{
      const r=el.getBoundingClientRect();
      return r.left<-.5||r.right>innerWidth+.5||el.scrollWidth>el.clientWidth+2;
    }).map(el=>el.parentElement.id+' '+el.className)),[],`Overflow at ${w}px`);
  }
  assert.deepEqual(errors,[]);
  console.log('Passed',width,'px: blind choice, source links, sync, mug detail, wipe, stereo allocation, keyboard, viewport widths.');
  await page.close();
}
(async()=>{
  const browser=await puppeteer.launch({executablePath:process.env.CHROME,headless:true,args:['--disable-dev-shm-usage',...(process.getuid?.()===0?['--no-sandbox']:[])]});
  try{await openingShot(browser);await run(browser,1366);await run(browser,390)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
