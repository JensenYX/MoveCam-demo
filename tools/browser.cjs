// Usage: CHROME=/path/to/chrome node tools/browser.cjs [URL]
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const url = process.argv[2] || pathToFileURL(path.resolve(__dirname,'../index.html')).href;
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
async function run(browser, width){
  const mobile=width<650;
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',msg=>{if(msg.type()==='error') errors.push(msg.text())});
  await page.setViewport({width,height:mobile?844:930,isMobile:mobile,hasTouch:mobile});
  if(url.startsWith('file:'))await page.setOfflineMode(true);
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await page.goto(url,{waitUntil:'load'});
  await page.evaluate(()=>document.fonts.ready);
  const action=async(selector)=>mobile?page.tap(selector):page.click(selector);
  const present=async id=>{
    await page.$eval('#'+id,el=>el.scrollIntoView({block:'center'}));
    await ready(id);
  };
  const ready=id=>page.waitForFunction(id=>{
    const p=scenes.find(s=>s.el.id===id);
    return p?.loaded && p.videos.every(v=>v.readyState>=2&&!v.seeking);
  },{timeout:10000},id);
  const click=async(id,key)=>{await action('#'+id+' [data-action="'+key+'"]');await ready(id)};
  const text=sel=>page.$eval(sel,e=>e.textContent.trim());
  const times=id=>page.$$eval('#'+id+' video',vs=>vs.map(v=>v.currentTime));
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
  await page.$eval('#leaderboard',e=>e.scrollIntoView());
  assert.equal(await page.$$eval('#ranking li',els=>els.length),15);
  await page.$eval('[data-board-view="matrix"]',e=>e.click());
  assert.equal(await page.$$eval('#matrix-view tbody:first-of-type tr',els=>els.length),15);
  await page.$eval('[data-msort="cm"]',e=>e.click());
  await page.$eval('[data-board-view="drop"]',e=>e.click());
  assert.equal(await page.$$eval('#pareto-svg .p-node',els=>els.length),12);
  await page.$eval('[data-px="tok"]',e=>e.click());
  assert.equal(await page.$$eval('#pareto-svg .p-node',els=>els.length),15);
  await page.$eval('[data-px="wall"]',e=>e.click());
  assert.equal(await page.$$eval('#pareto-svg .p-node',els=>els.length),15);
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
  await click('ball','nine');
  await click('ball','move');
  assert.ok(Math.abs((await times('ball'))[0]-2)<.05);
  assert.equal(await text('#ball .render .metric b'),'0.82');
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
  assert.equal(await text('#ball .render .metric b'),'0.83');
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
  }
  await present('collection');
  const lineup=()=>page.evaluate(()=>collection.panels.filter(p=>p.movie).map(p=>p.key));
  const galleryModel=async n=>{
    await page.select('.gallery-model select',String(n));
    await ready('collection');
    assert.ok(await page.evaluate(n=>collection.panels.filter(p=>!p.movie).every(p=>p.src.endsWith('-'+n+'.webp')),n));
  };
  assert.deepEqual(await lineup(),['carton','tennis','laptop','truck']);
  await page.evaluate(()=>collection.jump(48));
  await click('collection','input');
  await galleryModel(1);
  await click('collection','test');
  for(const t of await times('collection'))assert.ok(Math.abs(t-2)<.05);
  await click('collection','open-laptop');
  assert.equal(await text('#collection .tools strong'),'Laptop');
  assert.equal(await text('#collection output'),'Frame 09');
  assert.equal(await page.$$eval('#collection canvas',els=>els.length),2);
  await galleryModel(2);
  await click('collection','next');
  assert.equal(await text('#collection output'),'Frame 11');
  await click('collection','back');
  await galleryModel(0);
  const groups=await page.evaluate(()=>Object.values(galleryData.groups));
  assert.equal(groups.length,12);
  for(const [n,keys] of groups.entries()){
    await page.$eval('[data-reel="'+(n+1)+'"]',el=>el.click());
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
  await click('collection','back');
  await present('banana');
  assert.match(await text('#choice .lead'),/Sol 6\.2.*Opus 5\.5/);
  assert.equal(await page.$('#banana .below button'),null);
  assert.deepEqual(await page.$$eval('#banana .render figcaption',els=>els.map(el=>el.textContent)),['Sol 6.2','Opus 5.5']);
  const bananaScores=()=>page.$$eval('#banana .metric b',els=>els.map(el=>Number(el.textContent)));
  assert.deepEqual(await bananaScores(),[0.85,0.56,0.76,0.68]);
  for(const key of ['cam0','cam1','cam2','cam3']){
    await click('banana',key);
    const [sol,solMoved,opus,opusMoved]=await bananaScores();
    assert.ok(sol<opus);
    assert.deepEqual([solMoved,opusMoved],[0.56,0.68]);
  }
  await click('banana','input');
  await present('physics');await click('physics','hover');
  assert.equal(await text('#physics figure:last-child b'),'0.28');
  assert.equal(await page.$$eval('#collapse-chart .c-row',els=>els.length),13);
  await page.$eval('[data-cm="drop"]',e=>e.click());
  await page.$eval('[data-cm="rate"]',e=>e.click());
  await present('shadows');await click('shadows','input');await click('shadows','az090');
  await present('bowl');await click('bowl','cam2');await click('bowl','lift');
  assert.equal(await text('#bowl output'),'Frame 38');
  await present('coffee');
  for(const id of ['v1','v5','v6','v3','surface','surface'])await click('coffee',id);
  assert.equal(await text('#coffee .key-seen'),'28% observed');
  await present('boxes');
  assert.equal(await page.$$eval('#stereo-svg .s-pt',els=>els.length),60);
  assert.equal(await page.$$eval('#ray-bars .ray-group',els=>els.length),3);
  await click('boxes','box9');
  for(const [key,v] of [['C8','0.53'],['V2','0.97'],['supported','0.97'],['C16','0.92']]){
    await click('boxes',key);
    assert.equal(await text('#boxes figure:last-child b'),v);
    for(const t of await times('boxes'))assert.ok(Math.abs(t-2)<.05);
  }
  assert.deepEqual(errors,[]);
  for(const w of (mobile?[320,360,390,430]:[768,900,1024,1366,1920])){
    await page.setViewport({width:w,height:900,isMobile:mobile,hasTouch:mobile});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),w);
  }
  console.log('Passed',width,'px, including 64-clip wall, Pareto frontier, 10-metric table, 48 gallery scenes, and diagnostic plots.');
  await page.close();
}
(async()=>{
  const browser=await puppeteer.launch({executablePath:process.env.CHROME,headless:true,args:['--disable-dev-shm-usage',...(process.getuid?.()===0?['--no-sandbox']:[])]});
  try{await run(browser,1366);await run(browser,390)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
