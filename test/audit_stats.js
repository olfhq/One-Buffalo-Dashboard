const fs = require('fs');

const data = JSON.parse(fs.readFileSync('data.json', 'utf8'));
const billsHtml = fs.readFileSync('bills.html', 'utf8');
const sabresHtml = fs.readFileSync('sabres.html', 'utf8');
const banditsHtml = fs.readFileSync('bandits.html', 'utf8');
const indexHtml = fs.readFileSync('index.html', 'utf8');

const findings = [];

function check(label, condition, detail) {
  if (!condition) {
    findings.push({ label, status: 'FAIL', detail });
  } else {
    findings.push({ label, status: 'PASS', detail });
  }
}

// 1. BILLS DATA.JSON INTERNAL CONSISTENCY
const b = data.bills;
const bSeedSum = b.seedDistribution.reduce((acc, s) => acc + (s.pct || 0), 0);
const bMaxSeedSum = 100 + b.seedDistribution.length * 0.5;
check('Bills playoff odds vs seed sum', Math.abs(b.makePlayoffs - Math.min(100, bSeedSum)) <= 1 && bSeedSum <= bMaxSeedSum, `makePlayoffs=${b.makePlayoffs}, seedSum=${bSeedSum}`);
check('Bills leverage calculation', b.nextGame.leverage === Math.abs(b.nextGame.ifWin - b.nextGame.ifLoss), `leverage=${b.nextGame.leverage}, diff=${Math.abs(b.nextGame.ifWin - b.nextGame.ifLoss)}`);
check('Bills nextGame.isoTime is valid date', !!b.nextGame.isoTime && !isNaN(new Date(b.nextGame.isoTime).getTime()), `isoTime=${b.nextGame.isoTime}`);

// Bills division radar vs winDivision
const billsRadarTeam = b.divisionRadar.find(t => t.team === 'Bills');
check('Bills division radar contains Bills', !!billsRadarTeam, `Found: ${JSON.stringify(billsRadarTeam)}`);
if (billsRadarTeam) {
  check('Bills winDivision matches divisionRadar pct', billsRadarTeam.pct === b.winDivision, `winDivision=${b.winDivision}, radar=${billsRadarTeam.pct}`);
}

// Bills Seed 1 vs seedDistribution #1 Seed
const bSeed1Item = b.seedDistribution.find(s => s.seed === '#1 Seed');
if (bSeed1Item) {
  check('Bills seed1 matches seedDistribution #1 Seed', b.seed1 === bSeed1Item.pct, `seed1=${b.seed1}, dist=${bSeed1Item.pct}`);
}

// Bills 1st-round opponents consistency vs #1 Bye probability
const bOpps = Array.isArray(b.opponents) ? b.opponents : [];
const bPlayR1Max = Math.max(0, 100 - (Number(b.seed1) || 0));
if (b.seed1 === 100) {
  check('Bills clinched #1 Bye has no 1st-round opponents', bOpps.length === 0, `opponents=${bOpps.length}`);
} else if (b.seed1 > 99 && b.seed1 < 100) {
  const hasWholePctOpp = bOpps.some(o => Number(o.pct) >= 1);
  check('Bills >99% #1 Bye has only <1% 1st-round opponents', !hasWholePctOpp, `seed1=${b.seed1}, opps=${JSON.stringify(bOpps)}`);
} else {
  const wholeOppSum = bOpps.filter(o => Number(o.pct) >= 1).reduce((acc, o) => acc + Number(o.pct), 0);
  check('Bills 1st-round opponent sum <= Round 1 play probability', wholeOppSum <= Math.ceil(bPlayR1Max) + 2, `wholeOppSum=${wholeOppSum}, maxR1=${bPlayR1Max}`);
}

// Bills clinched magic number & leverage regression checks
if (b.winDivision === 100) {
  check(
    'Bills clinched AFC East magicNumberLabel updated',
    b.magicNumberLabel === 'For #1 Bye' || b.magicNumberLabel === '#1 Bye Clinched',
    `magicNumber=${b.magicNumber}, magicNumberLabel=${b.magicNumberLabel}`
  );
}
if (b.makePlayoffs === 100 && b.seed1 < 100) {
  check(
    'Bills clinched playoffs leverage reflects #1 Bye or AFC East',
    b.nextGame.leverageLabel === '#1 Bye Leverage Impact' || b.nextGame.leverageLabel === 'AFC East Leverage Impact',
    `label=${b.nextGame.leverageLabel}, ifWin=${b.nextGame.ifWin}, ifLoss=${b.nextGame.ifLoss}, leverage=${b.nextGame.leverage}`
  );
}

// 2. SABRES DATA.JSON INTERNAL CONSISTENCY
const s = data.sabres;
const sSeedSum = s.seedDistribution.reduce((acc, s) => acc + (s.pct || 0), 0);
const sMaxSeedSum = 100 + s.seedDistribution.length * 0.5;
check('Sabres playoff odds vs seed sum', Math.abs(s.makePlayoffs - Math.min(100, sSeedSum)) <= 1 && sSeedSum <= sMaxSeedSum, `makePlayoffs=${s.makePlayoffs}, seedSum=${sSeedSum}`);
const sDivWcSum = s.winDivision + s.wildcard;
check('Sabres playoff odds = winDivision + wildcard', Math.abs(s.makePlayoffs - Math.min(100, sDivWcSum)) <= 1 && sDivWcSum <= sMaxSeedSum, `makePlayoffs=${s.makePlayoffs}, div+wc=${sDivWcSum}`);
check('Sabres leverage calculation', s.nextGame.leverage === Math.abs(s.nextGame.ifWin - s.nextGame.ifLoss), `leverage=${s.nextGame.leverage}, diff=${Math.abs(s.nextGame.ifWin - s.nextGame.ifLoss)}`);
check('Sabres nextGame.isoTime is valid date', !!s.nextGame.isoTime && !isNaN(new Date(s.nextGame.isoTime).getTime()), `isoTime=${s.nextGame.isoTime}`);

// Sabres division radar
const sabresRadarTeam = s.divisionRadar.find(t => t.team === 'Sabres');
check('Sabres division radar contains Sabres', !!sabresRadarTeam, `Found: ${JSON.stringify(sabresRadarTeam)}`);
if (sabresRadarTeam) {
  check('Sabres makePlayoffs matches divisionRadar pct', sabresRadarTeam.pct === s.makePlayoffs, `makePlayoffs=${s.makePlayoffs}, radar=${sabresRadarTeam.pct}`);
}

// Radar descending sort checks
const isBillsRadarSorted = b.divisionRadar.every((val, i, arr) => !i || arr[i - 1].pct >= val.pct);
check('Bills division radar sorted descending by pct', isBillsRadarSorted, JSON.stringify(b.divisionRadar.map(r => `${r.team}:${r.pct}`)));

const isSabresRadarSorted = s.divisionRadar.every((val, i, arr) => !i || arr[i - 1].pct >= val.pct);
check('Sabres division radar sorted descending by pct', isSabresRadarSorted, JSON.stringify(s.divisionRadar.map(r => `${r.team}:${r.pct}`)));

// 2b. BANDITS DATA.JSON INTERNAL CONSISTENCY
const bd = data.bandits;
check('Bandits data present', !!bd && typeof bd === 'object', `team=${bd?.team}`);
if (bd) {
  check('Bandits nextGame.isoTime is valid date', !!bd.nextGame?.isoTime && !isNaN(new Date(bd.nextGame.isoTime).getTime()), `isoTime=${bd.nextGame?.isoTime}`);
  check('Bandits nextGame.winChance in [0, 100]', typeof bd.nextGame?.winChance === 'number' && bd.nextGame.winChance >= 0 && bd.nextGame.winChance <= 100, `winChance=${bd.nextGame?.winChance}`);
  check('Bandits standings contains 12 teams', Array.isArray(bd.standings) && bd.standings.length === 12, `count=${bd.standings?.length}`);
  const banditsStRow = (bd.standings || []).find(r => r.isBandits);
  check('Bandits standings contains Buffalo Bandits', !!banditsStRow, JSON.stringify(banditsStRow));
  if (banditsStRow) {
    check('Bandits standingPosition matches standings rank', bd.standingPosition === banditsStRow.rank, `pos=${bd.standingPosition}, rank=${banditsStRow.rank}`);
    check('Bandits record matches standings W-L', bd.record === `${banditsStRow.wins}-${banditsStRow.losses}`, `record=${bd.record}, st=${banditsStRow.wins}-${banditsStRow.losses}`);
    check('Bandits goalDiff matches standings diff', bd.goalDiff === banditsStRow.diff, `goalDiff=${bd.goalDiff}, stDiff=${banditsStRow.diff}`);
  }
  const areBanditsRanksSequential = (bd.standings || []).every((r, i) => r.rank === i + 1);
  check('Bandits standings ranks sequential 1..12', areBanditsRanksSequential, JSON.stringify((bd.standings || []).map(r => r.rank)));
}

// 3. CHECK FALLBACK_DATA IN HTML FILES
function extractFallback(html, filename) {
  const m = html.match(/const\s+FALLBACK_DATA\s*=\s*(\{[\s\S]*?\n\s*\};)/);
  if (m) {
    let raw = m[1].trim();
    if (raw.endsWith(';')) raw = raw.slice(0, -1);
    try {
      return JSON.parse(raw);
    } catch (e) {
      console.error(`Failed to parse extracted fallback from ${filename}:`, e.message);
      return null;
    }
  }
  const m2 = html.match(/const\s+FALLBACK_DATA\s*=\s*(\{[\s\S]*?\});\s*(?:try|const|let|var|if)/);
  if (m2) {
    try {
      return JSON.parse(m2[1]);
    } catch (e) {
      console.error(`Failed to parse extracted fallback m2 from ${filename}:`, e.message);
      return null;
    }
  }
  return null;
}

const fbIndex = extractFallback(indexHtml, 'index.html');
const fbBills = extractFallback(billsHtml, 'bills.html');
const fbSabres = extractFallback(sabresHtml, 'sabres.html');
const fbBandits = extractFallback(banditsHtml, 'bandits.html');

console.log('=== CHECKING INLINED HTML FALLBACK INTEGRITY ===');
check('index.html fallback parsed', typeof fbIndex === 'object' && fbIndex !== null, 'parsed');
check('bills.html fallback parsed', typeof fbBills === 'object' && fbBills !== null, 'parsed');
check('sabres.html fallback parsed', typeof fbSabres === 'object' && fbSabres !== null, 'parsed');
check('bandits.html fallback parsed', typeof fbBandits === 'object' && fbBandits !== null, 'parsed');

if (typeof fbIndex === 'object' && fbIndex !== null) {
  check('index.html FALLBACK_DATA bills.makePlayoffs matches data.json', fbIndex.bills.makePlayoffs === b.makePlayoffs, `index=${fbIndex.bills.makePlayoffs}, data=${b.makePlayoffs}`);
  check('index.html FALLBACK_DATA sabres.makePlayoffs matches data.json', fbIndex.sabres.makePlayoffs === s.makePlayoffs, `index=${fbIndex.sabres.makePlayoffs}, data=${s.makePlayoffs}`);
  check('index.html FALLBACK_DATA sabres.winDivision matches data.json', fbIndex.sabres.winDivision === s.winDivision, `index=${fbIndex.sabres.winDivision}, data=${s.winDivision}`);
  check('index.html FALLBACK_DATA sabres.wildcard matches data.json', fbIndex.sabres.wildcard === s.wildcard, `index=${fbIndex.sabres.wildcard}, data=${s.wildcard}`);
  if (bd) {
    check('index.html FALLBACK_DATA bandits.record matches data.json', fbIndex.bandits?.record === bd.record, `index=${fbIndex.bandits?.record}, data=${bd.record}`);
    check('index.html FALLBACK_DATA bandits.nextGame.winChance matches data.json', fbIndex.bandits?.nextGame?.winChance === bd.nextGame?.winChance, `index=${fbIndex.bandits?.nextGame?.winChance}, data=${bd.nextGame?.winChance}`);
  }
}

if (typeof fbBandits === 'object' && fbBandits !== null && bd) {
  check('bandits.html FALLBACK_DATA bandits.record matches data.json', fbBandits.bandits?.record === bd.record, `bandits=${fbBandits.bandits?.record}, data=${bd.record}`);
  check('bandits.html FALLBACK_DATA bandits.standingPosition matches data.json', fbBandits.bandits?.standingPosition === bd.standingPosition, `bandits=${fbBandits.bandits?.standingPosition}, data=${bd.standingPosition}`);
  check('bandits.html FALLBACK_DATA bandits.nextGame.opponent matches data.json', fbBandits.bandits?.nextGame?.opponent === bd.nextGame?.opponent, `bandits=${fbBandits.bandits?.nextGame?.opponent}, data=${bd.nextGame?.opponent}`);
  check('bandits.html FALLBACK_DATA bandits.nextGame.winChance matches data.json', fbBandits.bandits?.nextGame?.winChance === bd.nextGame?.winChance, `bandits=${fbBandits.bandits?.nextGame?.winChance}, data=${bd.nextGame?.winChance}`);
}

if (typeof fbBills === 'object' && fbBills !== null) {
  check('bills.html FALLBACK_DATA bills.makePlayoffs matches data.json', fbBills.bills.makePlayoffs === b.makePlayoffs, `bills=${fbBills.bills.makePlayoffs}, data=${b.makePlayoffs}`);
  check('bills.html FALLBACK_DATA sabres.makePlayoffs matches data.json', fbBills.sabres.makePlayoffs === s.makePlayoffs, `bills=${fbBills.sabres.makePlayoffs}, data=${s.makePlayoffs}`);
}

if (typeof fbSabres === 'object' && fbSabres !== null) {
  check('sabres.html FALLBACK_DATA sabres.makePlayoffs matches data.json', fbSabres.sabres.makePlayoffs === s.makePlayoffs, `sabres=${fbSabres.sabres.makePlayoffs}, data=${s.makePlayoffs}`);
  check('sabres.html FALLBACK_DATA bills.makePlayoffs matches data.json', fbSabres.bills.makePlayoffs === b.makePlayoffs, `sabres=${fbSabres.bills.makePlayoffs}, data=${b.makePlayoffs}`);
}

// 4. CHECK <1% / >99% ODDS FORMATTING & FIRST-ROUND BYE DISPLAY
const sharedJs = fs.readFileSync('assets/shared.js', 'utf8');
check('assets/shared.js defines formatOddsPct', /function\s+formatOddsPct\s*\(/.test(sharedJs), 'formatOddsPct helper present');
check('bills.html uses formatOddsPct and displays First-Round Bye in matchups', billsHtml.includes('formatOddsPct(b.seed1)') && billsHtml.includes('First-Round Bye'), 'bills.html radar formatting');
check('sabres.html uses formatOddsPct for radar odds', sabresHtml.includes('formatOddsPct(o.pct)'), 'sabres.html radar formatting');
check('index.html uses formatOddsPct for portal odds', indexHtml.includes('formatOddsPct(b.seed1)'), 'index.html portal formatting');

console.log('\n=== STATS AUDIT RESULTS ===');
let failed = 0;
findings.forEach(f => {
  console.log(`[${f.status}] ${f.label} (${f.detail})`);
  if (f.status === 'FAIL') failed++;
});

if (failed > 0) {
  console.error(`\nStats audit failed with ${failed} failure(s).`);
  process.exit(1);
} else {
  console.log('\nAll stats audit checks passed successfully.');
}
