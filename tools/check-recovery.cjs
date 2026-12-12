const assert = require('node:assert/strict');

async function checkRecovery(browser, url, configureContext = async () => {}) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const errors = [];
  try {
    await configureContext(context);
    async function openGame() {
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__PP_booted);
      await page.waitForSelector('#pp-boot', { state: 'detached' });
      await page.evaluate(() => window.__PP_ensure(['create', 'career', 'story']));
      return page;
    }

    const page = await openGame();
    await page.evaluate(async () => {
      await refreshManualSaveMeta();
      initGame();
      STATE.mode = 'current';
      STATE.position = STATE.finalPosition = 'SG';
      STATE.careerTeam = 'LAL';
      STATE.career.currentAge = 24;
      STATE.career.seasonCount = 2;
      STATE.career.contract = 3;
      ATTR_KEYS.forEach(key => STATE.attrs[key] = 85);
      STATE.finalOVR = calcOVR(STATE.attrs);
      HUPU_USER.nickname = '存档检查';
      HUPU_USER.loaded = true;
      PP_FX._suppressAchievementPopups = true;
      resetForNewSeason();
      STATE.season.simulationPaused = true;
      showMyCard();
    });
    assert.equal(await page.evaluate(() => manualSaveGame(1)), true);

    const oldPage = await openGame();
    assert.equal(await oldPage.evaluate(() => manualLoadGame(1)), true);
    assert.equal(await page.evaluate(() => {
      STATE.career.currentAge++;
      return manualSaveGame(1);
    }), true);
    assert.equal(await oldPage.evaluate(() => exitToHomepage()), false);
    assert.match(await oldPage.locator('#manual-save-toast').textContent(), /另一个标签页/);
    assert.equal(await oldPage.evaluate(() => STATE.career.currentAge), 24);
    assert.equal(await oldPage.evaluate(() => manualLoadGame(1)), true);
    assert.equal(await oldPage.evaluate(() => STATE.career.currentAge), 25);
    await oldPage.close();

    const loadFailures = await page.evaluate(async () => {
      const key = MANUAL_SAVE_KEYS[0];
      const stored = await storageGet(key);
      const career = STATE.career;
      const league = NBA2K_DATA.LAL;
      const rng = _rngState;
      const before = JSON.stringify({ state: STATE, league: NBA2K_DATA, rng });
      const malformed = buildManualSaveSnapshot();
      malformed.state._seasonBranchEventId = 'missing-recovery-test-event';
      malformed.state.career.currentAge++;
      await storageSet(key, JSON.stringify(malformed));
      const unknownStory = await manualLoadGame(1);
      await storageSet(key, { c: 1, d: 'broken deflate' });
      const badDeflate = await manualLoadGame(1);
      delete malformed.state._seasonBranchEventId;
      malformed.state._offseasonQueue = [null];
      await storageSet(key, JSON.stringify(malformed));
      const failedMigration = await manualLoadGame(1);
      const pending = careerPreparedGame = {opponent:'BOS',options:{}};
      const marker = document.createElement('div');
      marker.id = 'career-pregame-modal';
      document.body.appendChild(marker);
      malformed.state._offseasonQueue = ['missing-retirement-story'];
      await storageSet(key, JSON.stringify(malformed));
      const preserved = !(await manualLoadGame(1)) && marker.isConnected && careerPreparedGame === pending;
      marker.remove();
      careerPreparedGame = null;
      await storageSet(key, stored);
      return {
        preserved, unknownStory, badDeflate, failedMigration,
        sameState: STATE.career === career && NBA2K_DATA.LAL === league && _rngState === rng
          && before === JSON.stringify({ state: STATE, league: NBA2K_DATA, rng })
      };
    });
    assert.deepEqual(loadFailures, { preserved:true, unknownStory: false, badDeflate: false, failedMigration: false, sameState: true });

    await page.evaluate(async () => {
      STATE.career.flags.countdownDone = true;
      STATE.season.schedule.forEach(game => game.simulated = true);
      STATE.season.playoffsDone = true;
      showMyCard();
      beginOffseason();
      await SAVE_WRITE_CHAIN;
    });
    const preTraining = await openGame();
    assert.equal(await preTraining.evaluate(() => manualLoadGame(1)), true);
    await preTraining.getByRole('button', { name: '宣布退役', exact: true }).waitFor();
    assert.deepEqual(await preTraining.evaluate(() => ({
      phase: STATE._retirementOfferPhase, age: STATE.career.currentAge, contract: STATE.career.contract
    })), { phase: 'pre-training', age: 25, contract: 3 });
    await preTraining.close();

    await page.evaluate(() => {
      STATE._retirementOfferPhase = null;
      document.querySelector('#player-retirement-choice').remove();
      STATE.career.currentAge = 42;
      STATE._trainingConfirmed = false;
      renderTrainingCamp();
    });
    await page.locator('#tp-confirm-btn').click();
    await page.evaluate(() => SAVE_WRITE_CHAIN.then(() => true));
    const trained = await openGame();
    assert.equal(await trained.evaluate(() => manualLoadGame(1)), true);
    await trained.getByRole('button', { name: '宣布退役', exact: true }).waitFor();
    assert.deepEqual(await trained.evaluate(() => {
      confirmTraining();
      return { phase: STATE._retirementOfferPhase, age: STATE.career.currentAge, contract: STATE.career.contract };
    }), { phase: 'post-training', age: 43, contract: 2 });
    await trained.close();

    await page.evaluate(async () => {
      STATE.career.currentAge = 39;
      STATE.career.contract = 0;
      STATE._retirementOfferPhase = null;
      document.querySelector('#player-retirement-choice').remove();
      showContractOffers();
    });
    await page.getByRole('button', { name: '退役', exact: true }).click();
    await page.evaluate(() => SAVE_WRITE_CHAIN.then(() => true));
    const contractPage = await openGame();
    assert.equal(await contractPage.evaluate(() => manualLoadGame(1)), true);
    await contractPage.getByRole('button', { name: '确认退役', exact: true }).waitFor();

    await contractPage.evaluate(async () => {
      await storageSet(CAREER_ARCHIVE_KEY, { v: 1, records: [{ id: 'existing-career' }] });
      const adapter = ColorboxAI.storage;
      window.writeOriginal = adapter.setValue;
      adapter.setValue = data => Object.hasOwn(data, CAREER_ARCHIVE_KEY)
        ? Promise.reject(new DOMException('注入归档写入故障', 'QuotaExceededError')) : writeOriginal(data);
    });
    await contractPage.getByRole('button', { name: '确认退役', exact: true }).click();
    await contractPage.getByRole('button', { name: '重试归档', exact: true }).waitFor();
    assert.deepEqual(await contractPage.evaluate(async () => ({
      slot: !!await storageGet(MANUAL_SAVE_KEYS[0]),
      ids: (await readCareerArchive()).map(record => record.id),
      stage: STATE._pendingCareerArchive
    })), { slot: true, ids: ['existing-career'], stage: 'retirement' });

    const recovered = await openGame();
    await recovered.evaluate(() => {
      const adapter = ColorboxAI.storage;
      window.readOriginal = adapter.getValue;
      adapter.getValue = key => key === CAREER_ARCHIVE_KEY
        ? Promise.reject(new Error('注入归档读取故障')) : readOriginal(key);
    });
    assert.equal(await recovered.evaluate(() => manualLoadGame(1)), true);
    await recovered.getByRole('button', { name: '重试归档', exact: true }).waitFor();
    assert.deepEqual(await recovered.evaluate(async () => ({
      slot: !!await storageGet(MANUAL_SAVE_KEYS[0]),
      ids: JSON.parse(await readOriginal(CAREER_ARCHIVE_KEY)).records.map(record => record.id)
    })), { slot: true, ids: ['existing-career'] });
    await recovered.evaluate(() => { ColorboxAI.storage.getValue = readOriginal; });
    await recovered.getByRole('button', { name: '重试归档', exact: true }).click();
    await recovered.locator('#legacy-modal').waitFor();
    assert.equal(await recovered.evaluate(async () => !!await storageGet(MANUAL_SAVE_KEYS[0])), false);
    assert.equal(await recovered.evaluate(async () => (await readCareerArchive()).filter(record => record.id === STATE.gameId).length), 1);

    await recovered.evaluate(() => {
      document.querySelector('#legacy-modal').remove();
      const adapter = ColorboxAI.storage;
      window.postOriginal = adapter.setValue;
      adapter.setValue = data => Object.hasOwn(data, CAREER_ARCHIVE_KEY)
        ? Promise.reject(new DOMException('注入退役后剧情写入故障', 'QuotaExceededError')) : postOriginal(data);
      return finishPostCareer();
    });
    await recovered.getByRole('button', { name: '重试归档', exact: true }).waitFor();
    assert.deepEqual(await recovered.evaluate(async () => ({
      slot: !!await storageGet(MANUAL_SAVE_KEYS[0]), stage: STATE._pendingCareerArchive
    })), { slot: true, stage: 'post-career' });
    await recovered.evaluate(() => { ColorboxAI.storage.setValue = postOriginal; });
    await recovered.getByRole('button', { name: '重试归档', exact: true }).click();
    await recovered.locator('#career-archive-pending-modal').waitFor({ state: 'detached' });
    assert.deepEqual(await recovered.evaluate(async () => ({
      slot: !!await storageGet(MANUAL_SAVE_KEYS[0]),
      ids: (await readCareerArchive()).filter(record => record.id === STATE.gameId).length,
      done: STATE.career.flags.postCareerDone
    })), { slot: false, ids: 1, done: true });
    assert.deepEqual(errors, []);
    return { staleTab: true, loadFailures, retirementPhases: 3, archiveRetries: 3, pageErrors: errors };
  } finally {
    await context.close();
  }
}

module.exports = { checkRecovery };
