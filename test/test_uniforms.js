// test/test_uniforms.js
// Integrity & smoke tests for the Buffalo Bills Uniform Tracker (V1).
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const uniformsPath = path.join(ROOT, 'bills-uniforms.json');
const dataPath = path.join(ROOT, 'data.json');
const billsHtmlPath = path.join(ROOT, 'bills.html');
const uniformSvgPath = path.join(ROOT, 'assets', 'uniform-svg.js');

console.log('=== TESTING BILLS UNIFORM TRACKER (V1) ===');

// 1. Validate bills-uniforms.json
assert.ok(fs.existsSync(uniformsPath), 'bills-uniforms.json must exist');
const uniforms = JSON.parse(fs.readFileSync(uniformsPath, 'utf8'));
assert.strictEqual(uniforms.team, 'BUF', 'bills-uniforms.json team must be BUF');
assert.strictEqual(uniforms.sport, 'nfl', 'bills-uniforms.json sport must be nfl');
assert.ok(Array.isArray(uniforms.games) && uniforms.games.length >= 1000, `Expected >= 1000 games, got ${uniforms.games?.length}`);
assert.ok(Array.isArray(uniforms.wardrobe2026) && uniforms.wardrobe2026.length >= 3, 'wardrobe2026 must contain special uniform trackers');

// 2. Check uniqueness of (season, week, playoffs)
const seen = new Set();
for (const g of uniforms.games) {
  const key = `${g.s}-${g.po ? 'PO' : 'REG'}-${g.w}`;
  assert.ok(!seen.has(key), `Duplicate uniform game entry: ${key}`);
  seen.add(key);
}
console.log(`[PASS] bills-uniforms.json schema & uniqueness (${uniforms.games.length} games, 1960–2026)`);

// 3. Cross-check current season games against data.json
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const schedCurrent = (data.bills?.seasonSchedule || []).filter(g => !g.isBye);
const currentSeason = uniforms.games.reduce((maxS, g) => (!g.po && g.s > maxS ? g.s : maxS), 0);
const uniCurrent = uniforms.games.filter(g => g.s === currentSeason && !g.po);
assert.strictEqual(uniCurrent.length, schedCurrent.length, `${currentSeason} game count mismatch: uniforms=${uniCurrent.length}, schedule=${schedCurrent.length}`);

for (const sg of schedCurrent) {
  const ug = uniCurrent.find(x => x.w === sg.week);
  assert.ok(ug, `Missing ${currentSeason} Week ${sg.week} in bills-uniforms.json`);
  if (sg.statusState === 'post' && sg.result) {
    assert.strictEqual(ug.res, sg.result, `Result mismatch for ${currentSeason} Week ${sg.week}: ${ug.res} vs ${sg.result}`);
  }
  assert.ok(sg.uniforms && ['confirmed', 'expected', 'tbd'].includes(sg.uniforms.status), `Schedule Week ${sg.week} missing uniforms status`);
}
console.log(`[PASS] ${currentSeason} season alignment (${schedCurrent.length} games synced with data.json)`);

// 4. Verify nextGame.uniforms
const nextUni = data.bills?.nextGame?.uniforms;
assert.ok(nextUni && ['confirmed', 'expected', 'tbd'].includes(nextUni.status), 'bills.nextGame.uniforms must be populated');
console.log(`[PASS] nextGame.uniforms present (Week ${nextUni.week}, status=${nextUni.status}, Bills=${nextUni.buf?.label || 'TBD'})`);

// 5. Verify timeframe era coverage
const allenCount = uniforms.games.filter(g => g.s >= 2018 && g.res).length;
const modernCount = uniforms.games.filter(g => g.s >= 2011 && g.res).length;
const allTimeCount = uniforms.games.filter(g => g.res).length;
assert.ok(allenCount >= 100, `Expected >= 100 Josh Allen era games, got ${allenCount}`);
assert.ok(modernCount > allenCount, 'Modern era must have more games than Allen era');
assert.ok(allTimeCount > modernCount, 'All-Time must have more games than Modern era');
console.log(`[PASS] Era coverage verified (Allen=${allenCount}, Modern=${modernCount}, All-Time=${allTimeCount})`);

// 5b. Data accuracy regressions (2002-2010 white road jerseys, Tampa Bay prefix, 2025 W5 Cold Front)
const navyAwayWhite = uniforms.games.filter(g => g.era === 'navy-00s' && !g.home && g.buf?.j === 'white').length;
assert.ok(navyAwayWhite >= 50, `Expected >= 50 white away jerseys in 2002-2010 navy era, got ${navyAwayWhite}`);
const tbFalseThrowbacks = uniforms.games.filter(g => g.opp === 'TB' && (g.oppUni?.tags || []).includes('throwback')).length;
assert.ok(tbFalseThrowbacks < 5, `Tampa Bay prefix 'TB' should not flag all Bucs games as throwbacks (found ${tbFalseThrowbacks})`);
const cf2025 = uniforms.games.find(g => g.s === 2025 && g.w === 5);
assert.strictEqual(cf2025?.buf?.h, 'cold-front', '2025 Week 5 vs NE must be tagged as Cold Front (Rivalries)');
const bothWhiteCount = uniforms.games.filter(g => (g.buf?.j === 'white' || g.buf?.j === 'ice-white') && g.oppUni?.j === 'white').length;
assert.strictEqual(bothWhiteCount, 0, `Expected 0 impossible Both-White NFL games, got ${bothWhiteCount}`);
console.log(`[PASS] Historical accuracy checks verified (2002-2010 away white=${navyAwayWhite}, TB throwbacks=${tbFalseThrowbacks}, 2025 W5=Cold Front, bothWhite=${bothWhiteCount})`);

// 6. Verify bills.html integration, shared.js tab registration & SVG renderer
const sharedJs = fs.readFileSync(path.join(ROOT, 'assets', 'shared.js'), 'utf8');
assert.ok(/VALID_TAB_IDS\s*=\s*\[[^\]]*'uniforms'/.test(sharedJs), 'assets/shared.js VALID_TAB_IDS must include uniforms');
const billsHtml = fs.readFileSync(billsHtmlPath, 'utf8');
for (const marker of ['id="tab-btn-uniforms"', 'id="tab-uniforms"', 'id="bills-intel-uniforms-wrap"', 'assets/uniform-svg.js', 'assets/bills-uniforms.js']) {
  assert.ok(billsHtml.includes(marker), `bills.html missing required marker: ${marker}`);
}

const vm = require('vm');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(uniformSvgPath, 'utf8'), sandbox);
const svgConfirmed = sandbox.window.UniformSVG.renderKit({ h: 'white', j: 'royal', p: 'white', label: 'Royal Blue on White' }, { isBills: true });
const svgTbd = sandbox.window.UniformSVG.renderKit(null, { tbd: true });
assert.ok(svgConfirmed.startsWith('<svg') && svgConfirmed.includes('#00338D'), 'SVG renderer must output valid Bills royal SVG');
assert.ok(svgTbd.startsWith('<svg') && svgTbd.includes('uni-svg-tbd'), 'SVG renderer must support TBD silhouette');
console.log('[PASS] bills.html DOM hooks and UniformSVG renderer verified');

console.log('All Bills Uniform Tracker tests passed successfully.');
