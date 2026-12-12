// 比较同一赛前状态。首次调用会生成本季球权系数，重放时也要恢复。
const assert = require('node:assert/strict');

exports.checkMatches = async (page, setup) => {
  let pairs = 0;
  for (const era of [2003,2010,2016,'current']) {
    await setup(era);
    pairs += await page.evaluate(() => {
      function check(ok, message) { if (!ok) throw new Error(message); }
      const dates = [{day:1,isB2B:true},{day:4},{day:5}];
      check(!isBackToBack(dates,1) && isBackToBack(dates,2),'背靠背按日期识别');
      let n = 0;
      for (const rating of [70,84]) {
        ATTR_KEYS.forEach(k => STATE.attrs[k] = rating);
        STATE.attrs.STA = 6;
        STATE.finalOVR = calcOVR(STATE.attrs);
        clearLineupCache();
        syncUserStarterStatus();
        for (let i=0; i<6; i++) {
          const options = {teamAHome:i%2===0,fatigueA:i%3===0 ? 1 : 0,isPlayoff:i>=4};
          const career = structuredClone(STATE.career);
          const bias = STATE.season._usageBias;
          let first;
          for (const watch of [false,true]) {
            STATE.career = structuredClone(career);
            STATE.season._usageBias = bias;
            _rngState = {s:20261213+i,c:0};
            const {result:r,stats} = watch ? PP_LIVE.run('LAL','BOS',options)
              : skipUserGamePack('BOS',options.isPlayoff,0,undefined,STATE.attrs,options);
            const signature = JSON.stringify([r.scoreA,r.scoreB,r.boxScore,stats,_rngState]);
            if (watch) check(signature === first,'切换观赛方式改变比赛');
            first = signature;
            for (const [team,score] of [['LAL',r.scoreA],['BOS',r.scoreB]]) {
              const rows = r.boxScore[team];
              check(rows.reduce((a,x)=>a+x.mins,0) === 240+25*(r.ot||0),'整队分钟');
              check(rows.reduce((a,x)=>a+x.pts,0) === score,'球队得分');
              check(rows.every(x=>x.pts === 2*x.fgm+x.threeM+x.ftm &&
                x.fgm-x.threeM <= x.fga-x.threeA && x.threeM <= x.threeA),'个人投篮');
            }
            const users = r.boxScore.LAL.filter(x=>x.isUser);
            check(users.length===1 && users[0].pts===stats.pts && users[0].mins===stats.mins,'轮换和个人行');
          }
          n++;
        }
      }
      return n;
    });
  }
  // 用一场短赛程覆盖常规赛结束后重新进入比赛记录的入口。
  await setup();
  await page.evaluate(() => {
    const s = STATE.season;
    const game = {day:1,opponent:'BOS',home:true,simulated:true};
    const pack = skipUserGamePack('BOS',false,0,null,STATE.attrs,{teamAHome:true});
    pack.result.rotation = {starter:false,plan:19};
    s.schedule = [game];
    s.games = [{game,stats:pack.stats,result:pack.result}];
    s._dayMap = {};
    STATE.career.trainingRecap = {season:STATE.career.seasonCount+1,gains:{PAS:2}};
    STATE.career.contract = 1;
    const recap = renderSeasonRecap();
    if (!recap.includes('训练营') || !recap.includes('本季到期')) throw new Error('缺少训练和合同回顾');
    STATE.career.seasonCount++;
    STATE._careerSaved = true;
    if (renderSeasonRecap() !== recap) throw new Error('保存后训练回顾发生变化');
    STATE.career.seasonCount--;
    STATE._careerSaved = false;
    showScreen('screen-season');
    renderSeasonScreenDOM();
    showEndOfSeason();
  });
  await page.setViewportSize({width:320,height:640});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'常规赛结束时不能横向溢出');
  await page.locator('#gdot-0').click({timeout:4000});
  assert.match(await page.locator('#season-game-review').innerText(),/替补.*计划 19 分钟/);
  await page.locator('#season-game-review .modal-close').click();
  return pairs;
};
