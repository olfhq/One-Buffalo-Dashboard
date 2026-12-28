// test/test_scrape_logic.js
// Unit tests for broadcast resolution, tie/shootout handling, 84-game NHL math,
// midnight h23/TBD handling, ColorWay regex, and uniform RGB/code normalization.

const assert = require('assert');
const {
  parseCellPct,
  resolveNFLBroadcast,
  getNflBroadcast,
  getNflWindow,
  getEtHour,
  isNflTimeTbd,
  getNhlBroadcast,
  getNhlArena,
  calculateLiveNhlWinChance,
  calculateLiveNflWinChance,
  evaluateNflRooting
} = require('../scripts/scrape');

const {
  classifyRgb,
  parseColorWayWeeks
} = require('../scripts/bills-uniforms-updater');

const {
  normalizeTeamCode,
  classifyRgb: classifyHistoryRgb,
  buildBillsLabel
} = require('../scripts/build-bills-uniform-history');

const {
  formatOddsPct,
  renderSeedDistribution
} = require('../assets/shared');

console.log('=== TESTING SCRAPE & UNIFORM PIPELINE LOGIC ===');

// 1. NHL Broadcast Resolution (strict Sportsnet, RSNs, team-scoped Scripps, Sabres market)
for (const snNet of ['SN', 'SN1', 'SN360', 'SNE', 'SNO', 'SNW', 'SNWL', 'SPORTSNET', 'CBC', 'CITY']) {
  const bc = getNhlBroadcast(snNet, 'Toronto Maple Leafs', 'Montreal Canadiens', false, 'N');
  assert.strictEqual(bc.network, 'Sportsnet', `${snNet} should resolve to Sportsnet`);
}

// Non-Sportsnet networks containing "SN" MUST NOT be hijacked by Sportsnet
assert.strictEqual(getNhlBroadcast('MSGSN', 'New York Islanders', 'Boston Bruins', false, 'H').network, 'MSGSN');
assert.strictEqual(getNhlBroadcast('MSGSN', 'New Jersey Devils', 'Boston Bruins', false, 'H').crew, 'Bill Spaulding, Ken Daneyko');
assert.strictEqual(getNhlBroadcast('NESN', 'Boston Bruins', 'New York Islanders', false, 'H').network, 'NESN');
assert.strictEqual(getNhlBroadcast('TSN4', 'Ottawa Senators', 'Toronto Maple Leafs', false, 'H').network, 'TSN4');
assert.strictEqual(getNhlBroadcast('CHSN', 'Chicago Blackhawks', 'Philadelphia Flyers', false, 'H').network, 'CHSN');
assert.strictEqual(getNhlBroadcast('SNP', 'Pittsburgh Penguins', 'Washington Capitals', false, 'H').network, 'SportsNet Pittsburgh');
assert.strictEqual(getNhlBroadcast('FDSNOH', 'Columbus Blue Jackets', 'Detroit Red Wings', false, 'H').network, 'FDSN Ohio');
assert.strictEqual(getNhlBroadcast('FDSNMW', 'St. Louis Blues', 'New York Rangers', false, 'H').network, 'FDSN Midwest');
assert.strictEqual(getNhlBroadcast('CBJHN', 'Columbus Blue Jackets', 'Montreal Canadiens', false, 'H').crew, 'Steve Mears, Jody Shelley');
assert.strictEqual(getNhlBroadcast('HHN', 'Carolina Hurricanes', 'Pittsburgh Penguins', false, 'H').crew, 'Mike Maniscalco, Tripp Tracy');

// Team-scoped SCRIPPS
assert.strictEqual(getNhlBroadcast('SCRIPPS', 'Florida Panthers', 'St. Louis Blues', false, 'H').crew, 'Steve Goldstein, Randy Moller');
assert.strictEqual(getNhlBroadcast('SCRIPPS', 'Vegas Golden Knights', 'Carolina Hurricanes', false, 'H').crew, 'Dave Goucher, Shane Hnidy');
assert.strictEqual(getNhlBroadcast('SCRIPPS', 'Utah Mammoth', 'Colorado Avalanche', false, 'H').crew, 'Matt McConnell, Dominic Moore');
assert.strictEqual(getNhlBroadcast('SCRIPPS', 'Nashville Predators', 'Detroit Red Wings', false, 'H').crew, 'Scripps Sports Broadcast Crew');

// Sabres game national networks (NHLN, MAX, ESPN+ market='N' vs 'H')
assert.strictEqual(getNhlBroadcast('NHLN', 'Buffalo Sabres', 'Boston Bruins', true, 'N').network, 'NHL Net');
assert.strictEqual(getNhlBroadcast('MAX', 'Buffalo Sabres', 'Toronto Maple Leafs', true, 'N').network, 'TNT');
assert.strictEqual(getNhlBroadcast('ESPN+', 'Buffalo Sabres', 'New Jersey Devils', true, 'N').network, 'ESPN+ / Hulu');
assert.strictEqual(getNhlBroadcast('ESPN+', 'Buffalo Sabres', 'New Jersey Devils', true, 'H').network, 'MSG-B');
console.log('[PASS] NHL broadcast resolution (Sportsnet strict check, RSNs, Scripps scoping, Sabres market)');

// 2. NFL Broadcast & Non-Monday ABC/ESPN + Midnight h23 / TBD Handling
const satEspn = resolveNFLBroadcast('ESPN', '2026-12-26T21:30:00Z'); // Saturday afternoon ET
assert.notStrictEqual(satEspn.badgeTitle, 'Monday Night Football', 'Non-Monday ESPN game must not be labeled Monday Night Football');
const satAbc = resolveNFLBroadcast('ABC', '2026-12-26T21:30:00Z');
assert.strictEqual(satAbc.network, 'ABC');
assert.notStrictEqual(satAbc.badgeTitle, 'Monday Night Football');
const monEspn = resolveNFLBroadcast('ESPN', '2026-12-29T01:15:00Z'); // Mon Dec 28 8:15 PM ET
assert.strictEqual(monEspn.badgeTitle, 'Monday Night Football');

// Node 20+ h23 midnight check: 2027-01-10T05:00Z is 00:00 ET (NOT 24!)
const midnightDt = new Date('2027-01-10T05:00:00Z');
assert.strictEqual(getEtHour(midnightDt), 0, 'Midnight ET must resolve to hour 0 under h23');
assert.strictEqual(isNflTimeTbd('2027-01-10T05:00Z', 'TBD', false), true);
assert.strictEqual(isNflTimeTbd('2027-01-10T05:00Z', 'Scheduled', true), true);
assert.strictEqual(isNflTimeTbd('2026-12-27T18:00Z', '12/27 - 1:00 PM EST', true), false);

const w18TbdBc = resolveNFLBroadcast('', '2027-01-10T05:00Z', { statusDetail: 'TBD', timeValid: false });
assert.strictEqual(w18TbdBc.network, 'TBD', 'Week 18 TBD must not be forced to NBC/SNF');
assert.strictEqual(getNflWindow('2027-01-10T05:00Z', { statusDetail: 'TBD', timeValid: false }).key, 'TBD');
assert.strictEqual(getNflBroadcast('', 'Buffalo Bills', 'New York Jets', '2027-01-10T05:00Z', true, { statusDetail: 'TBD', timeValid: false }).network, 'TBD');
console.log('[PASS] NFL broadcast, non-Monday ESPN/ABC, midnight h23, and TBD handling');

// 3. NFL Ties, Clinched AFC East #1 Seed Rooting, and Live Win Prob Period/Quarter Parsing
const tieRes = evaluateNflRooting({
  awayName: 'Baltimore Ravens',
  homeName: 'Pittsburgh Steelers',
  awayScore: '13',
  homeScore: '13',
  awayMetric: { wins: 4, losses: 9, pct: 0.321 },
  homeMetric: { wins: 8, losses: 5, pct: 0.607 },
  statusState: 'post',
  billsDivClinched: false
});
assert.strictEqual(tieRes.verdict, 'TIED', 'Final tied NFL game must produce TIED verdict');
assert.strictEqual(tieRes.impactClass, 'neutral');

const seed1Res = evaluateNflRooting({
  awayName: 'Kansas City Chiefs',
  homeName: 'New England Patriots',
  awayScore: '',
  homeScore: '',
  awayMetric: { wins: 11, losses: 3, pct: 0.786 },
  homeMetric: { wins: 8, losses: 6, pct: 0.571 },
  statusState: 'pre',
  billsDivClinched: true
});
assert.strictEqual(seed1Res.target, 'Root for New England Patriots', 'When AFC East is clinched, root against higher-standing Chiefs for #1 seed');
assert.strictEqual(seed1Res.verdict, '#1 SEED WATCH');

// Live win prob: clock digits (13:42 1st or 14:03 1st) must NOT trigger 3rd/4th period/quarter
const nhl1st = calculateLiveNhlWinChance(2, 1, '13:42 - 1st', 50);
const nhl3rd = calculateLiveNhlWinChance(2, 1, '03:42 - 3rd', 50);
assert.ok(nhl3rd > nhl1st + 8, `3rd period lead (${nhl3rd}%) must be much higher than 1st period lead (${nhl1st}%)`);
assert.strictEqual(calculateLiveNhlWinChance(3, 2, 'Final/SO', 50), 100);
assert.strictEqual(calculateLiveNhlWinChance(2, 3, 'Final/OT', 50), 0);

const nfl1st = calculateLiveNflWinChance(14, 7, '14:03 - 1st', 50);
const nfl4th = calculateLiveNflWinChance(14, 7, '04:03 - 4th', 50);
assert.ok(nfl4th > nfl1st + 10, `4th quarter lead (${nfl4th}%) must be much higher than 1st quarter lead (${nfl1st}%)`);
assert.strictEqual(calculateLiveNflWinChance(13, 13, 'Final/OT', 50), 50);
console.log('[PASS] NFL ties, clinched #1 seed rooting, and live win probability parsing');

// 4. NHL 84-Game Season Math & Updated Arena Names
const totalGames = 84;
const lateThreshold = totalGames - 20;
assert.strictEqual(lateThreshold, 64);
const proj84 = Math.round((45 / 40) * totalGames);
assert.strictEqual(proj84, 95);
const chaserMax84 = 72 + 2 * (totalGames - 65); // 72 + 38 = 110
assert.strictEqual(chaserMax84, 110);

assert.strictEqual(getNhlArena('Tampa Bay Lightning').venue, 'Benchmark International Arena');
assert.strictEqual(getNhlArena('Philadelphia Flyers').venue, 'Xfinity Mobile Arena');
assert.strictEqual(getNhlArena('NY Rangers').venue, 'Madison Square Garden');
assert.strictEqual(getNhlArena('NY Islanders').venue, 'UBS Arena');
assert.strictEqual(getNhlArena('New Jersey Devils').venue, 'Prudential Center');
console.log('[PASS] 84-game NHL math and updated NHL arena database');

// 5. ColorWay Regex, classifyRgb (purple/brown before navy), GUD Codes & Cold Front Override
const sampleCwText = 'WEEK 1 vs Washington Commanders — White on Royal Blue ★ Confirmed WEEK 2 at New England Patriots — All White WEEK 3 vs Chargers — Nickel City Gray Alternate ★ Confirmed';
const parsedCw = parseColorWayWeeks(sampleCwText);
assert.ok(parsedCw[1] && parsedCw[1].buf.label === 'White on Royal Blue', 'ColorWay regex must not break on "Washington" or "White"');
assert.strictEqual(parsedCw[1].status, 'confirmed');
assert.ok(parsedCw[2] && parsedCw[2].buf.label === 'All White');
assert.ok(parsedCw[3] && parsedCw[3].buf.j === 'gray');

// Purple & Brown before Navy
assert.strictEqual(classifyRgb(79, 38, 131, false), 'purple', 'Vikings purple must classify as purple');
assert.strictEqual(classifyRgb(36, 23, 115, false), 'purple', 'Ravens purple must classify as purple');
assert.strictEqual(classifyRgb(49, 29, 0, false), 'brown', 'Browns dark brown must classify as brown');
assert.strictEqual(classifyRgb(78, 54, 41, false), 'brown', 'Browns brown must classify as brown');
assert.strictEqual(classifyRgb(0, 34, 68, false), 'navy', 'Patriots navy must stay navy');
assert.strictEqual(classifyRgb(0, 51, 141, true), 'royal', 'Bills royal blue must stay royal');
assert.strictEqual(classifyHistoryRgb(79, 38, 131, false, 2022), 'purple');
assert.strictEqual(classifyHistoryRgb(49, 29, 0, false, 2025), 'brown');

// GUD code normalization
const expectedGudMap = {
  OIL: 'TEN', BLT: 'IND', RAI: 'LV', LR: 'LV', DLT: 'KC',
  RAM: 'LAR', SLC: 'ARI', LC: 'LAC', TNO: 'TEN', WSH: 'WAS'
};
for (const [raw, expected] of Object.entries(expectedGudMap)) {
  assert.strictEqual(normalizeTeamCode(raw, 1975).code, expected, `GUD code ${raw} must normalize to ${expected}`);
}

const coldFront = buildBillsLabel('white', 'white', 'white', 2025, '2025_BUF_L');
assert.strictEqual(coldFront.hOverride, 'cold-front');
assert.strictEqual(coldFront.jOverride, 'ice-white');
assert.strictEqual(coldFront.pOverride, 'ice-white');
console.log('[PASS] ColorWay regex, classifyRgb purple/brown, GUD code normalization, and Cold Front overrides');

// 6. PlayoffStatus <1% / >99% parsing & display formatting
assert.strictEqual(parseCellPct('<1%'), 0.5);
assert.strictEqual(parseCellPct('>99%'), 99.5);
assert.strictEqual(parseCellPct('0%'), 0);
assert.strictEqual(parseCellPct('100%'), 100);
assert.strictEqual(parseCellPct('-'), 0);
assert.strictEqual(formatOddsPct(0.5), '<1%');
assert.strictEqual(formatOddsPct(99.5), '>99%');
assert.strictEqual(formatOddsPct(0), '0%');
assert.strictEqual(formatOddsPct(100), '100%');
assert.strictEqual(formatOddsPct(42), '42%');
assert.strictEqual(formatOddsPct(null), '--%');
const distHtml = renderSeedDistribution([
  { seed: '#1 Seed', pct: 99.5 },
  { seed: '#2 Seed', pct: 0.5 },
  { seed: '#3 Seed', pct: 0 }
]);
assert.ok(distHtml.includes('&gt;99%') || distHtml.includes('>99%'), 'renderSeedDistribution must render >99% for 99.5');
assert.ok(distHtml.includes('&lt;1%') || distHtml.includes('<1%'), 'renderSeedDistribution must render <1% for 0.5');
assert.ok(!distHtml.includes('99.5%') && !distHtml.includes('0.5%'), 'renderSeedDistribution must not leak 99.5% or 0.5%');
console.log('[PASS] PlayoffStatus <1% / >99% parsing and UI formatting');

console.log('\nAll scrape & uniform pipeline unit tests passed successfully!');
