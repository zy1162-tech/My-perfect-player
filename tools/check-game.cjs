// node tools/check-game.cjs [页面地址] [效果图目录]
// 使用已安装的 Playwright/Chrome；独立浏览器会话，不读取玩家的存档。
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

(async () => {
  const {createSimulation} = await import('./bench-era-baseline.mjs');
  const {runCareerChecks} = await import('./check-career.mjs');
  const marketChecks = runCareerChecks();
  const offlineAssets = await require('./check-offline.cjs').checkOffline();
  for (const era of ['current',2003,2010,2016]) {
    const {context:c,state:s} = createSimulation(era,194);
    const result = c.simulate82StyleMatchup('LAL','BOS',{neutralState:true});
    assert.ok(result.scoreA>0 && result.scoreB>0 && result.scoreA!==result.scoreB);
    assert.equal(result.boxScore.LAL.reduce((n,p)=>n+p.pts,0),result.scoreA);
    assert.equal(result.boxScore.BOS.reduce((n,p)=>n+p.pts,0),result.scoreB);
    s.career = c.createFreshCareer();
    if (era === 'current') s.career.draft = {year:2025};
    assert.equal(c.getSeasonStartYear(2),(era === 'current' ? 2025 : era)+1);
    s.season={schedule:[{simulated:true}],isPlayoffs:true,playoffsDone:false};
    let advanced=false;
    c.applyAnnualAttributeDrift=c.renderTrainingCamp=()=>{advanced=true;};
    c.showManualSaveToast=()=>{};
    assert.equal(c.isSeasonFinished(),false);
    assert.equal(c.beginOffseason(),false);
    assert.equal(advanced,false,'季后赛未结束不得推进成长或训练');
  }
  const browser = await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  try {
    const url = process.argv[2] || pathToFileURL(path.resolve(__dirname,'../nba-perfect-player.html')).href;
    await page.goto(url);
    await page.waitForFunction(()=>window.__PP_booted);
    await page.waitForSelector('#pp-boot',{state:'detached'});
    await page.evaluate(()=>window.__PP_ensure(['career','story']));
    await page.locator('.arena-player-model').evaluate(img=>img.decode());
    async function picture(name) {
      if (process.argv[3]) {
        await page.waitForSelector('#manual-save-toast',{state:'detached'});
        const output={path:path.join(process.argv[3],name+'.png'),animations:'disabled'};
        if(name==='game-pregame') await page.locator('#career-pregame-modal .ce-modal').screenshot(output);
        else await page.screenshot({...output,fullPage:true});
      }
    }
    async function fits() {
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'页面不能横向溢出');
    }
    await picture('game-lobby');
    for (const width of [390,320]) {await page.setViewportSize({width,height:844});await fits();}
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:'开始生涯 →',exact:true}).click();
    assert.equal(await page.evaluate(()=>document.querySelector('.screen.active').id),'screen-character');

    async function setup(era='current') {
      await page.evaluate(era=>{
        initGame();STATE.mode=era==='current'?'current':'legend';STATE.eraStart=era==='current'?null:era;
        if(STATE.mode==='legend')applyLegendEraLeague();
        HUPU_USER.nickname='陈越';HUPU_USER.loaded=true;HUPU_USER.isLogin=false;
        STATE.position='SG';STATE.finalPosition='SG';STATE.careerTeam='LAL';STATE.career=createFreshCareer();
        STATE.career.currentAge=24;STATE.career.seasonCount=2;STATE.career.contract=3;
        ATTR_KEYS.forEach(k=>STATE.attrs[k]=85);STATE.attrs.STA=6;STATE.attrs.PAS=70;STATE.finalOVR=calcOVR(STATE.attrs);
        delete STATE._contractOfferOptions;delete STATE._offseasonMarketStage;delete STATE._seasonBranchEventId;
        delete STATE._offseasonQueue;delete STATE._tpPending;delete STATE._trainingConfirmed;
        PP_FX._suppressAchievementPopups=true;
        resetForNewSeason();STATE._careerSaved=false;STATE.season.simulationPaused=true;
      },era);
    }
    await setup();
    const restored=await page.evaluate(async()=>{
      showMyCard();const before=STATE.season.schedule.filter(g=>!g.simulated).length;
      await manualSaveGame(1);await manualLoadGame(1);
      return {screen:document.querySelector('.screen.active').id,before,after:STATE.season.schedule.filter(g=>!g.simulated).length,paused:STATE.season.simulationPaused};
    });
    assert.equal(restored.screen,'screen-mycard');assert.equal(restored.before,restored.after);assert.equal(restored.paused,true);
    await page.evaluate(()=>backToSeason());
    assert.equal(await page.evaluate(()=>document.querySelector('.screen.active').id),'screen-season');
    await page.evaluate(()=>{STATE.season.schedule.forEach(g=>g.simulated=true);STATE.season.isPlayoffs=true;STATE.season.playoffsDone=false;showMyCard();});
    assert.equal(await page.getByRole('button',{name:'进入休赛期',exact:false}).count(),0);

    const contracts=await page.evaluate(async()=>{
      STATE.career.contract=0;showContractOffers();const offers=JSON.stringify(STATE._contractOfferOptions);
      await manualSaveGame(1);await manualLoadGame(1);startNewSeason();startNewSeason();
      return {screen:document.querySelector('.screen.active').id,count:document.querySelectorAll('#contract-modal').length,
        contract:STATE.career.contract,offersUnchanged:offers===JSON.stringify(STATE._contractOfferOptions),games:STATE.season.games.length};
    });
    assert.equal(contracts.screen,'screen-roster-review');assert.equal(contracts.count,1);
    assert.equal(contracts.contract,0);assert.equal(contracts.games,0);assert.equal(contracts.offersUnchanged,true);
    const signing=await page.evaluate(()=>{
      const offer=STATE._contractOfferOptions.offers[0];if(!offer)throw new Error('没有签约测试对象');
      selectContractOption(offer.team,offer.years);const first=STATE.career.contract;
      selectContractOption(offer.team,5);return {first,second:STATE.career.contract};
    });
    assert.ok(signing.first>0);assert.equal(signing.first,signing.second);
    const teamChange = page.locator('#fa-team-change-modal');
    if(await teamChange.count()) await teamChange.getByRole('button').last().click();
    const rosterReport = page.locator('#offseason-team-report');
    if(await rosterReport.count()) await rosterReport.getByRole('button').last().click();

    await setup();
    const random=await page.evaluate(()=>{
      simulate82StyleMatchup('LAL','BOS',{neutralState:true});
      function match(){clearLineupCache();const r=simulate82StyleMatchup('LAL','BOS',{neutralState:true});return [r.scoreA,r.scoreB];}
      _rngState={s:194,c:0};const before=match();_rngState={s:194,c:0};
      PP_FX.tapSpark(300,200);const calls=_rngState.c;const after=match();
      return {before,after,calls};
    });
    assert.equal(random.calls,0);assert.deepEqual(random.before,random.after);
    const years=await page.evaluate(()=>{
      STATE.career.draft={year:2025};STATE.career.seasonCount=1;
      const t=PP_SEASON_REPORT._test.buildHonorTimeline(STATE);
      return {label:getCurrentSeasonLabel(),timeline:t.end,economy:getCareerEconomicYear()};
    });
    assert.equal(years.label,'2026-27赛季');assert.equal(years.timeline,2026);assert.equal(years.economy,2026);

    for(const era of ['current',2003,2010,2016]) {
      await setup(era);await page.evaluate(()=>renderTrainingCamp());
      const points=await page.evaluate(()=>calcTrainingPoints());
      await page.locator('.training-scout-row').filter({hasText:'传球'}).getByRole('button',{name:'重点训练'}).click();
      assert.equal(await page.evaluate(()=>getPendingTrainingCost()),Math.min(2,points));
      await page.locator('.training-scout-row').filter({hasText:'传球'}).getByRole('button',{name:'撤回'}).click();
      assert.equal(await page.evaluate(()=>getPendingTrainingCost()),0);
      await fits();
      if(era==='current') await picture('game-training');
      for(const width of [390,320]) {await page.setViewportSize({width,height:844});await fits();}
      await page.setViewportSize({width:1440,height:900});
    }
    await setup();
    await page.evaluate(()=>{showScreen('screen-season');renderSeasonScreenDOM();STATE.season.simulationPaused=false;STATE.season.pauseAfterNextGame=true;quickSimAllGames();});
    await page.waitForSelector('#career-pregame-modal');
    await picture('game-pregame');
    await page.getByRole('button',{name:'模拟本场',exact:true}).click();
    await page.waitForFunction(()=>STATE.season.games.length===1);
    assert.equal(await page.evaluate(()=>STATE.season.schedule.filter(g=>g.simulated).length),1);
    assert.equal(await page.evaluate(()=>STATE.season.simulationPaused),true);

    const failedExit = await page.evaluate(async()=>{
      await autoSaveGame();
      const original = storageSet, stored = await storageGet(MANUAL_SAVE_KEYS[0]);
      const team = STATE.careerTeam, games = STATE.season.games.length;
      STATE.attrs.FIN += 1;
      const pendingRun = regularSeasonRun;
      STATE.season.simulationPaused=false;
      setTimeout(regularSeasonRun.next,0);
      storageSet = () => new Promise((resolve,reject)=>setTimeout(()=>reject(new Error('test: storage full')),250));
      try {
        const exited = await exitToHomepage();
        return {exited,teamUnchanged:STATE.careerTeam===team,gamesUnchanged:STATE.season.games.length===games,
          screen:document.querySelector('.screen.active').id,paused:STATE.season.simulationPaused,
          inert:document.getElementById('app').inert,toast:document.getElementById('manual-save-toast').textContent,
          runWaiting:regularSeasonRun===pendingRun && regularSeasonRun.waiting,
          saveUnchanged:await storageGet(MANUAL_SAVE_KEYS[0])===stored};
      } finally {storageSet=original;}
    });
    assert.equal(failedExit.exited,false);assert.equal(failedExit.teamUnchanged,true);assert.equal(failedExit.gamesUnchanged,true);
    assert.equal(failedExit.screen,'screen-season');assert.equal(failedExit.paused,true);assert.equal(failedExit.inert,false);
    assert.equal(failedExit.saveUnchanged,true);assert.match(failedExit.toast,/保存失败/);
    assert.equal(failedExit.runWaiting,true);
    const retryExit = await page.evaluate(async()=>{
      const fin=STATE.attrs.FIN, original=storageSet;let writes=0;
      storageSet=(...args)=>{writes++;return original(...args);};
      try {
        const first=exitToHomepage(), second=exitToHomepage(), blocked=document.getElementById('app').inert;
        await first;
        const screen=document.querySelector('.screen.active').id;
        await manualLoadGame(1);
        return {samePromise:first===second,writes,blocked,screen,restoredFin:STATE.attrs.FIN===fin,inert:document.getElementById('app').inert};
      } finally {storageSet=original;}
    });
    assert.equal(retryExit.samePromise,true);assert.equal(retryExit.writes,1);assert.equal(retryExit.blocked,true);
    assert.equal(retryExit.screen,'screen-menu');assert.equal(retryExit.restoredFin,true);assert.equal(retryExit.inert,false);

    // 保留旧版 Base64 存储外壳的读取兼容。
    assert.equal(await page.evaluate(async()=>{
      const fin=STATE.attrs.FIN, key=Object.keys(localStorage).find(k=>k.startsWith('cb_storage:') && k.endsWith(':'+MANUAL_SAVE_KEYS[0]));
      const raw=localStorage.getItem(key);
      localStorage.setItem(key,'__b64__:'+btoa(unescape(encodeURIComponent(raw))));
      STATE.attrs.FIN=0;await manualLoadGame(1);return STATE.attrs.FIN===fin;
    }),true);

    for (const saved of [false,true]) {
      await setup();
      const playoffExit=await page.evaluate(async saved=>{
        STATE.season.isPlayoffs=true;
        const season=STATE.season,original=autoSaveGame;let release,completed=0;
        const pending=new Promise(resolve=>{release=resolve;});
        autoSaveGame=()=>pending;
        try {
          const exiting=exitToHomepage();
          simOnePlayoffGame('finals',0,'LAL','BOS',true,4,4,0,[],[],'总决赛',()=>{completed++;});
          const before=completed;release(saved);await exiting;
          return {before,completed,sameSeason:STATE.season===season};
        } finally {autoSaveGame=original;}
      },saved);
      assert.equal(playoffExit.before,0);
      assert.equal(playoffExit.completed,saved ? 0 : 1);
      assert.equal(playoffExit.sameSeason,!saved);
    }

    await setup();await page.evaluate(()=>{showScreen('screen-season');renderSeasonScreenDOM();});
    await page.setViewportSize({width:390,height:844});
    await page.locator('.ce-hub-actions button').filter({hasText:'球队与教练'}).click();
    assert.equal(await page.locator('#career-coach-modal .ce-choice').count(),5);
    assert.equal(await page.locator('#career-coach-modal .ce-choice:disabled').count(),5);
    await page.getByRole('button',{name:'返回',exact:true}).click();
    await page.evaluate(()=>{getNextSeasonMods().teamChemistry=6;});
    await page.locator('.ce-hub-actions button').filter({hasText:'球队与教练'}).click();
    await page.locator('#career-coach-modal .ce-choice').filter({hasText:'五外空间'}).click();
    assert.equal(await page.evaluate(()=>STATE.teamSystems[STATE.careerTeam]),'five_out');

    await page.evaluate(()=>window.__PP_ensure('live'));
    const matchChecks = await require('./check-matches.cjs').checkMatches(page,setup);
    await setup();
    await page.evaluate(()=>{
      window.__watchFinished=0;
      const career = structuredClone(STATE.career), bias = STATE.season._usageBias;
      _rngState = {s:891763,c:0};
      const signature = pack => JSON.stringify([pack.result.boxScore,pack.stats,_rngState]);
      const expected = signature(skipUserGamePack('BOS',false,0,null,null,{teamAHome:true}));
      STATE.career = career;
      STATE.season._usageBias = bias;
      _rngState = {s:891763,c:0};
      PP_LIVE.playTheaterWatch({teamA:'LAL',teamB:'BOS',options:{teamAHome:true}},pack=>{
        window.__watchFinished++;
        window.__watchMatchesSkip = signature(pack) === expected;
      });
    });
    await page.locator('#pp-live-pause').click();
    const viewports=[[390,844],[375,667],[320,640],[844,390],[960,540],[1366,768]];
    async function reachable(selector) {
      assert.equal(await page.locator(selector).evaluate(e=>{
        const r=e.getBoundingClientRect(),card=e.closest('.pp-live-card').getBoundingClientRect();
        return r.top>=card.top && r.bottom<=card.bottom+1 && r.top>=0 && r.bottom<=innerHeight &&
          e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),true,selector+' must be visible and clickable');
    }
    for (const [width,height] of viewports) {
      await page.setViewportSize({width,height});await fits();
      for(const id of ['#pp-live-pause','#pp-live-fast','#pp-live-end']) await reachable(id);
    }
    await page.setViewportSize({width:320,height:640});
    await picture('game-live-mobile');
    await page.locator('#pp-live-end').click();await page.waitForSelector('#pp-live-continue');
    for (const [width,height] of viewports) {await page.setViewportSize({width,height});await reachable('#pp-live-continue');}
    await page.locator('#pp-live-continue').click();
    assert.equal(await page.evaluate(()=>window.__watchFinished),1);
    assert.equal(await page.evaluate(()=>window.__watchMatchesSkip),true);
    assert.deepEqual(errors,[]);
    const recovery = await require('./check-recovery.cjs').checkRecovery(browser,url);
    const playoffs = await require('./check-playoffs.cjs').checkPlayoffs(browser,url);
    console.log(JSON.stringify({ok:true,matchChecks,offlineAssets,marketEras:marketChecks.markets.length, recovery, playoffCases:playoffs.cases, eras:4,save:restored,contracts,random,years,failedExit,retryExit,liveViewports:viewports.length,pageErrors:errors}));
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
