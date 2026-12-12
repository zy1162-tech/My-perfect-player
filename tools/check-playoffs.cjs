// Independent Chrome context. Game fixtures never use the player's browser storage.
const assert = require('node:assert/strict');

async function checkPlayoffs(browser, url) {
  const context = await browser.newContext({serviceWorkers:'block'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.__PP_booted);
    await page.waitForSelector('#pp-boot', {state:'detached'});
    await page.evaluate(() => window.__PP_ensure(['career', 'story', 'live']));
    await page.evaluate(() => {
      window.realPlayInPack = liveOrSkipUserPack;
      window.realSkipUserGamePack = skipUserGamePack;
      window.fixtureRegularSeason = (seed, team = 'LAL', finished = true) => {
        initGame();
        STATE.mode = 'current';
        HUPU_USER.nickname = '季后赛测试';
        HUPU_USER.loaded = true;
        HUPU_USER.isLogin = false;
        STATE.position = STATE.finalPosition = 'SG';
        STATE.careerTeam = team;
        STATE.career = createFreshCareer();
        STATE.career.currentAge = 24;
        STATE.career.seasonCount = 2;
        STATE.career.contract = 3;
        ATTR_KEYS.forEach(key => { STATE.attrs[key] = 85; });
        STATE.finalOVR = calcOVR(STATE.attrs);
        PP_FX._suppressAchievementPopups = true;
        STATE._careerSaved = true;
        resetForNewSeason();
        STATE.season.simulationPaused = true;
        STATE.season._dayMap = {};
        STATE.season.schedule.forEach(game => { game.simulated = finished; });
        const conf = getConference(team);
        const ordered = SIM_CONFIG.CONFERENCE[conf].filter(entry => entry !== team);
        ordered.splice(seed - 1, 0, team);
        ordered.forEach((entry, index) => Object.assign(STATE.season.standings[entry], {
          wins: 56 - index, losses: 26 + index
        }));
        STATE.season.wins = 57 - seed;
        STATE.season.losses = 25 + seed;
        showScreen('screen-season');
        renderSeasonScreenDOM();
        if (finished) showEndOfSeason();
      };
    });

    const gated = await page.evaluate(() => {
      fixtureRegularSeason(7, 'LAL', false);
      renderPlayoffs();
      const midseason = STATE.season.playoffBracket === null && !isSeasonFinished() && !STATE.season.isPlayoffs;
      fixtureRegularSeason(7);
      const afterRegular = !isSeasonFinished() && beginOffseason() === false;
      const earlyFinale = PP_SEASON_REPORT.ensureLeagueFinale();
      showSeasonResults();
      const beforeDraw = document.querySelector('.screen.active').id;
      fixtureRegularSeason(11, 'BOS');
      renderPlayoffs();
      const unqualified = STATE.season.playoffBracket === null && !STATE.season.isPlayoffs;
      showSeasonResults();
      const {season} = STATE;
      return {
        midseason, afterRegular, earlyFinale, beforeDraw, unqualified,
        outside:season.playoffBracket.teams.some(entry => entry.team === 'BOS'),
        otherTeams:season.otherBracket.teams.length,
        hasChampion:!!season.leagueFinale?.complete
      };
    });
    assert.deepEqual(gated, {midseason:true, afterRegular:true, earlyFinale:null, beforeDraw:'screen-season',
      unqualified:true, outside:false, otherTeams:8, hasChampion:true});

    const cases = [];
    for (const seed of [7, 8, 9, 10]) {
      const startingGame = seed < 9 ? 'A' : 'B';
      for (const branch of [0, 1, 2]) {
        const outcomes = (startingGame === 'A' ? [[true], [false, true], [false, false]]
          : [[true, true], [true, false], [false]])[branch];
        const expectedSeed = (startingGame === 'A' ? [7, 8, null] : [8, null, null])[branch];
        const initial = await page.evaluate(({seed}) => {
          fixtureRegularSeason(seed, seed % 2 ? 'BOS' : 'LAL');
          const conferenceSeed = getConferenceSeed(STATE.careerTeam);
          renderPlayoffs();
          navigatePlayoffRound(1);
          switchPlayoffConf(getConference(STATE.careerTeam) === 'EAST' ? 'WEST' : 'EAST');
          simPlayoffSeries(0, 0);
          simPlayInGame('C');
          window.playInStarts = 0;
          liveOrSkipUserPack = (_opponent, _options, callback) => {
            window.playInStarts++;
            window.settleTestGame = callback;
          };
          return {
            conferenceSeed,
            hasBracket:!!STATE.season.playoffBracket,
            hasArrows:!!document.querySelector('#playoffs-area .bv-round-arrow'),
            canAdvanceOffseason:isSeasonFinished()
          };
        }, {seed});
        assert.deepEqual(initial, {conferenceSeed:seed, hasBracket:false, hasArrows:false, canAdvanceOffseason:false});
        for (let i = 0; i < outcomes.length; i++) {
          const gameId = i === 0 ? startingGame : 'C';
          await page.locator('#playoffs-area button[onclick="simPlayInGame(\'' + gameId + '\')"]').click();
          const result = await page.evaluate(({gameId, won}) => {
            simPlayInGame(gameId);
            const pack = {result:{won, scoreA:won ? 101 : 100, scoreB:won ? 100 : 101}, stats:{pts:17, mins:25}};
            window.settleTestGame(pack);
            window.settleTestGame(pack);
            simPlayInGame(gameId);
            return {starts:window.playInStarts, games:STATE.season.playoffStats.games, points:STATE.season.playoffStats.pts};
          }, {gameId, won:outcomes[i]});
          assert.deepEqual(result, {starts:i + 1, games:i + 1, points:(i + 1) * 17});
          await page.evaluate(() => SAVE_WRITE_CHAIN);
        }
        if (expectedSeed) {
          await page.getByRole('button', {name:new RegExp('进入季后赛（' + expectedSeed + '号种子）')}).click();
        } else {
          await page.locator('#playoffs-area').getByRole('button', {name:/查看赛季总结/}).click();
        }

        const after = await page.evaluate(() => {
          const s = STATE.season;
          const team = STATE.careerTeam;
          const {playoffBracket, otherBracket, playInState, otherPlayInState} = s;
          const describe = (bracket, pi) => ({
            teams:bracket.teams.map(entry => entry.team),
            firstRound:bracket.rounds[0].flatMap(series => [series.high.team, series.low.team]),
            a:pi.gameAResult, b:pi.gameBResult, c:pi.gameCResult,
            results:bracket.results.length
          });
          const last = s.leagueFinale;
          const savedResult = last && JSON.stringify(last);
          if (last) showSeasonResults();
          return {
            team, seed:s.playoffSeed, eliminated:s.playInState.isEliminated, finished:isSeasonFinished(),
            player:describe(playoffBracket, playInState), other:describe(otherBracket, otherPlayInState),
            label:document.querySelector('#screen-results .sr-result')?.textContent,
            startCount:document.querySelectorAll('#playoffs-area button[onclick*="simPlayoffSeries"]').length,
            sameFinale:savedResult ? savedResult === JSON.stringify(s.leagueFinale) : null
          };
        });
        for (const draw of [after.player, after.other]) {
          assert.equal(new Set(draw.teams).size, 8);
          assert.deepEqual(draw.firstRound, [0, 7, 1, 6, 2, 5, 3, 4].map(index => draw.teams[index]));
          assert.equal(draw.teams[6], draw.a.winner);
          assert.equal(draw.teams[7], draw.c.winner);
          assert.ok(draw.b.winner === draw.c.winner || draw.b.winner === draw.c.loser);
          assert.ok(draw.a.loser === draw.c.winner || draw.a.loser === draw.c.loser);
        }
        assert.equal(after.other.results, 7);
        assert.equal(after.seed, expectedSeed);
        assert.equal(after.eliminated, !expectedSeed);
        assert.equal(after.finished, !expectedSeed);
        if (expectedSeed) {
          assert.equal(after.player.teams[expectedSeed - 1], after.team);
          assert.equal(after.startCount, 1);
          await page.locator('.bv-round-arrow').first().click();
          await page.getByText('附加赛', {exact:true}).last().waitFor();
          assert.equal(await page.locator('#playoffs-area button[onclick*="simPlayInGame"]').count(), 0);
        } else {
          assert.ok(!after.player.teams.includes(after.team));
          assert.match(after.label, /附加赛.*淘汰/);
          assert.equal(after.sameFinale, true);
        }
        cases.push({seed, outcomes, playoffSeed:expectedSeed});
      }
    }

    // The actual pregame modal and simulated game entry, including the saved result.
    await page.evaluate(() => {
      fixtureRegularSeason(8);
      liveOrSkipUserPack = window.realPlayInPack;
      skipUserGamePack = (...args) => {
        const pack = window.realSkipUserGamePack(...args);
        pack.result.won = false;
        return pack;
      };
    });
    await page.locator('#screen-season').getByRole('button', {name:/附加赛（8号种子）/}).click();
    await page.getByRole('button', {name:/模拟7vs8/}).click();
    await page.locator('#career-pregame-modal').getByRole('button', {name:/模拟本场/}).click();
    const resumed = await page.evaluate(async () => {
      const resultA = JSON.stringify(STATE.season.playInState.gameAResult);
      const before = STATE.season.playoffStats.games;
      await manualSaveGame(1);
      await manualLoadGame(1);
      return {
        before, games:STATE.season.playoffStats.games, sameGameA:resultA === JSON.stringify(STATE.season.playInState.gameAResult),
        noBracket:!STATE.season.playoffBracket, screen:document.querySelector('.screen.active').id
      };
    });
    assert.deepEqual(resumed, {before:1, games:1, sameGameA:true, noBracket:true, screen:'screen-playoffs'});
    await page.getByRole('button', {name:/模拟败者组决赛/}).waitFor();

    const oldArchives = await page.evaluate(async () => {
      fixtureRegularSeason(8);
      const s = STATE.season;
      const conf = getConference(STATE.careerTeam);
      const pi = s.playInState = createPlayInState(conf);
      const oldA = {winner:pi.seed7.team, loser:pi.seed8.team};
      const oldC = {winner:pi.seed8.team};
      s.playoffBracket = buildPlayoffBracket(conf, {gameAResult:oldA, gameCResult:oldC});
      s.isPlayoffs = true;
      showScreen('screen-playoffs');
      await manualSaveGame(1);
      await manualLoadGame(1);
      const oldPlaceholderCleared = !STATE.season.playoffBracket && !STATE.season.playInState.gameAResult &&
        !!document.querySelector('#playoffs-area button[onclick*="simPlayInGame"]');

      fixtureRegularSeason(6);
      renderPlayoffs();
      const old = STATE.season;
      const played = old.playoffBracket.rounds[0][2];
      played.progress = {winsA:0, winsB:1, seriesGames:[{myScore:90, oppScore:104}], userGameStats:[]};
      // The old build had created the user's first-round matchup before running the play-in.
      const swapped = getConferenceSorted(conf)[7].team;
      [old.standings.LAL, old.standings[swapped]] = [old.standings[swapped], old.standings.LAL];
      delete old.playInState;
      delete old.otherPlayInState;
      const primary = JSON.stringify(old.playoffBracket);
      const other = JSON.stringify(old.otherBracket);
      const rngBefore = JSON.stringify(_rngState);
      await manualSaveGame(1);
      await manualLoadGame(1);
      renderPlayoffs();
      return {
        oldPlaceholderCleared, preservedGames:primary === JSON.stringify(STATE.season.playoffBracket),
        preservedOther:other === JSON.stringify(STATE.season.otherBracket),
        preservedRng:rngBefore === JSON.stringify(_rngState)
      };
    });
    assert.deepEqual(oldArchives, {oldPlaceholderCleared:true, preservedGames:true, preservedOther:true, preservedRng:true});
    assert.deepEqual(errors, []);
    return {gated, cases, resumed, oldArchives, pageErrors:errors};
  } finally {
    await context.close();
  }
}

module.exports = checkPlayoffs;
module.exports.checkPlayoffs = checkPlayoffs;
