import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createSimulation } from './bench-era-baseline.mjs';

const seed = 20261213;
const awardFile = new URL('../assets/js/perfect-player-awards.js', import.meta.url);
const awardSource = readFileSync(awardFile, 'utf8');

function careerFixture(era) {
  const fixture = createSimulation(era, seed);
  const { context, state } = fixture;
  state.careerTeam = 'ATL';
  state.position = 'SG';
  state.finalOVR = 81;
  context.getHupuDisplayName = () => 'Audit';
  context.HUPU_USER = { nickname: 'Audit' };
  context.autoSaveGame = () => {};
  vm.runInContext(awardSource, context, { filename: awardFile.pathname });
  return fixture;
}

function checkMarket(era) {
  const { context, state, teams, rosters } = careerFixture(era);
  const engine = context.PERFECT_PLAYER_AWARD_ENGINE;
  const seasons = [];
  let market;
  const assign = context.assignFreeAgents;
  context.assignFreeAgents = () => {
    market = [...state._freeAgentPool];
    assign();
  };
  context.showLeagueIntel = done => done();
  context.showTeamSystemChooser = done => done();
  context.maybeMoveUserInOffseason = done => done();
  context.finishOffseasonPipeline = () => {};
  state.career.contract = 0; // Expired contract skips the optional recruitment screen.

  for (let year = 1; year <= 8; year++) {
    const before = new Set(teams.flatMap(team => rosters[team]).concat(state._freeAgentPool || []));
    state.career.seasonCount = year;
    state.season.standings = Object.fromEntries(teams.map(team => [team, { wins: 41, losses: 41 }]));
    context.continueCareerAfterTraining();
    assert.equal(state._offseasonMarketStage, undefined);

    const active = teams.flatMap(team => rosters[team]);
    const activeSet = new Set(active);
    const unsigned = state._freeAgentPool;
    const present = new Set(active.concat(unsigned));
    assert.equal(present.size, active.length + unsigned.length, era + ' duplicate market destination');
    assert.ok(teams.every(team => new Set(Object.values(context.calcTeamLineup(team).starters)).size === 5), era + ' incomplete starting five');
    assert.ok(teams.every(team => rosters[team].length === 15), era + ' official roster size');
    assert.ok(market.every(player => present.has(player)), era + ' free agent disappeared');
    assert.ok(market.filter(player => player.ovr >= 90).every(player => activeSet.has(player)), era + ' unsigned star');
    const retired = new Set(state._leagueChanges.retired.map(player => player.nameEN));
    for (const player of before) {
      assert.ok(present.has(player) || retired.has(player.name), era + ' lost ' + player.name);
    }

    const candidates = engine.buildAllCandidatesAsOf(82);
    assert.equal(new Set(candidates.map(candidate => candidate.key)).size, candidates.length, era + ' repeated award key');
    const seasonStart = context.getSeasonStartYear(year + 1);
    assert.ok(active.some(player => player._enterYear === seasonStart), era + ' no rookies on an active roster');
    for (const candidate of candidates) {
      if (!candidate.isUser && candidate.player._enterYear != null) {
        assert.equal(candidate.isRookie, candidate.player._enterYear === seasonStart);
      }
    }
    if (era === 'current') {
      const modernNames = active.concat(unsigned).map(player =>
        context.normalizePlayerIdentityKey(player.nameEN || player.nameEn || player.name)
      );
      assert.equal(new Set(modernNames).size, modernNames.length, 'reused modern rookie name');
    }
    seasons.push({
      market: market.length,
      signed: market.filter(player => activeSet.has(player)).length,
      unsigned: unsigned.length,
      candidates: candidates.length
    });
  }
  state.careerTeam = teams[1];
  state.career.contract = 2;
  const beforeReserve = new Set(rosters[state.careerTeam]);
  context.reserveCareerRosterSpot();
  context.reserveCareerRosterSpot();
  const lineup = context.calcTeamLineup(state.careerTeam);
  assert.equal(lineup.allPlayers.length, 15);
  assert.equal(lineup.bench.length, 7);
  assert.equal(state._freeAgentPool.filter(p => beforeReserve.has(p)).length, 1);
  return { era, first: seasons[0], eighth: seasons[7], peakUnsigned: Math.max(...seasons.map(s => s.unsigned)) };
}

function checkUnsignedCareer() {
  const { context, state } = careerFixture('current');
  const older = { name:'Unsigned veteran', ovr:70, _age:38, _retirementAge:39, _declineStartAge:30 };
  state._freeAgentPool = [older];
  context.evolveLeague();
  assert.equal(older._age, 39);
  assert.ok(state._freeAgentPool.includes(older));
  context.evolveLeague();
  assert.ok(!state._freeAgentPool.includes(older));
  assert.ok(state._leagueChanges.retired.some(record => record.nameEN === older.name && record.age === 39));
}

function checkLegacyAwardKeys() {
  const { context, state, teams, rosters } = careerFixture('current');
  const league = context.PERFECT_PLAYER_AWARD_ENGINE;
  const [firstTeam, secondTeam] = teams;
  const [first, second] = [rosters[firstTeam][0], rosters[secondTeam][0]];
  first.nameEN = second.nameEN = 'Legacy duplicate name';
  state.career.leagueAwardHistory = { 'player:legacy duplicate name': { pts:999 } };
  const list = league.buildAllCandidatesAsOf(82);
  assert.notEqual(league.candidateKey(first), league.candidateKey(second));
  assert.equal(list.filter(row => row.player === first || row.player === second).length, 2);
  assert.ok(!list.some(row => (row.player === first || row.player === second) && row.prior?.pts === 999));
  state.career.seasonCount = 2;
  state.season.awards = [{act:'mvp',winnerEN:second.nameEN,team:secondTeam,winnerKey:league.candidateKey(second)}];
  context.updateAwardStreaks();
  assert.equal(second._awardStreak.mvp,1);
  assert.equal(first._awardStreak.mvp,0);
  assert.equal(context.findPlayerByIdentity(second.nameEN,'',secondTeam), second);
  const oldKey = league.candidateKey(first);
  const saved = JSON.parse(JSON.stringify(context.buildManualSaveSnapshot()));
  const restored = saved.league[firstTeam][0];
  rosters[firstTeam][0] = restored;
  league.buildAllCandidatesAsOf(82);
  assert.equal(league.candidateKey(restored), oldKey);
}

function checkSeasonLoad(staminaLoad, injuryRiskBonus, expectedStamina) {
  const { context, state } = careerFixture('current');
  const keys = vm.runInContext('ATTR_KEYS', context);
  state.attrs = Object.fromEntries(keys.map(key => [key, 80]));
  state.attrs.STA = 6;
  state.career.currentAge = 35;
  state.career.contract = 2;
  state.season.schedule = [{ simulated: true }];
  state.season.playoffsDone = true;
  Object.assign(state.career.nextSeasonMods, { staminaLoad, injuryRiskBonus });
  state.season.events.majorInjuryThisSeason = true;
  context.buildBranchEventQueue = () => [];
  context.showNextOffseasonEvent = () => {};
  let actual;
  context.continueCareerAfterTraining = context.showPlayerRetirementChoice = () => {
    actual = context.getCurrentPlayerLongevityContext();
  };

  context.beginOffseason();
  // 保存快照往返，并模拟休赛期选择给下一季新增了负荷。
  const saved = JSON.parse(JSON.stringify(context.buildManualSaveSnapshot()));
  state.season = saved.state.season;
  state.career.nextSeasonMods.staminaLoad = 2;
  state.career.nextSeasonMods.injuryRiskBonus = -1;
  context.confirmTraining();
  assert.equal(actual.staminaLoad, staminaLoad);
  assert.equal(actual.injuryRiskBonus, injuryRiskBonus);
  assert.equal(actual.majorInjuryThisSeason, true);
  assert.equal(state.attrs.STA, expectedStamina);
  assert.equal(state.career.nextSeasonMods.staminaLoad, 2);
  assert.equal(state.career.nextSeasonMods.injuryRiskBonus, -1);
  context.confirmTraining();
  assert.equal(state.attrs.STA, expectedStamina);
  const risk = context.getPlayerRetirementRisk(state.career.currentAge, state.attrs, state.finalOVR, actual);
  return Number((risk * 100).toFixed(2));
}

export function runCareerChecks() {
  const markets = ['current', 2003, 2010, 2016].map(checkMarket);
  checkUnsignedCareer();
  checkLegacyAwardKeys();
  const retirementRisk = [checkSeasonLoad(5, 3, 5), checkSeasonLoad(-3, -3, 7)];
  assert.ok(retirementRisk[0] > retirementRisk[1]);
  return { markets, retirementRisk };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(runCareerChecks(), null, 2));
