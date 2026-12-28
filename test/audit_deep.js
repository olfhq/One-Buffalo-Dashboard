const fs = require('fs');

const data = JSON.parse(fs.readFileSync('data.json', 'utf8'));
let errors = 0;

console.log('=== CHECKING EFFICIENCY STATS ===');
console.log('Bills efficiency count:', data.bills.nextGame.efficiency?.length || 0);
if (!data.bills.nextGame.efficiency || data.bills.nextGame.efficiency.length < 6) {
  console.error('FAIL: Bills efficiency count is less than 6');
  errors++;
} else {
  data.bills.nextGame.efficiency.forEach(e => {
    console.log(`  ${e.metric}: Bills ${e.bills} vs Opp ${e.opp}`);
  });
}

console.log('\nSabres efficiency count:', data.sabres.nextGame.efficiency?.length || 0);
if (!data.sabres.nextGame.efficiency || data.sabres.nextGame.efficiency.length < 6) {
  console.error('FAIL: Sabres efficiency count is less than 6');
  errors++;
} else {
  data.sabres.nextGame.efficiency.forEach(e => {
    console.log(`  ${e.metric}: Sabres ${e.sabres} vs Opp ${e.opp}`);
  });
}

console.log('\nBandits efficiency count:', data.bandits?.nextGame?.efficiency?.length || 0);
if (!data.bandits?.nextGame?.efficiency || data.bandits.nextGame.efficiency.length < 6) {
  console.error('FAIL: Bandits efficiency count is less than 6');
  errors++;
} else {
  data.bandits.nextGame.efficiency.forEach(e => {
    console.log(`  ${e.metric}: Bandits ${e.bandits} vs Opp ${e.opp}`);
  });
}

console.log('\n=== CHECKING COUNTDOWN ISO TIMESTAMPS ===');
if (!data.bills.nextGame.isoTime || isNaN(new Date(data.bills.nextGame.isoTime).getTime())) {
  console.error('FAIL: Bills nextGame.isoTime is invalid or missing:', data.bills.nextGame.isoTime);
  errors++;
} else {
  console.log('Bills nextGame.isoTime is valid:', data.bills.nextGame.isoTime);
}

if (!data.sabres.nextGame.isoTime || isNaN(new Date(data.sabres.nextGame.isoTime).getTime())) {
  console.error('FAIL: Sabres nextGame.isoTime is invalid or missing:', data.sabres.nextGame.isoTime);
  errors++;
} else {
  console.log('Sabres nextGame.isoTime is valid:', data.sabres.nextGame.isoTime);
}

if (!data.bandits?.nextGame?.isoTime || isNaN(new Date(data.bandits.nextGame.isoTime).getTime())) {
  console.error('FAIL: Bandits nextGame.isoTime is invalid or missing:', data.bandits?.nextGame?.isoTime);
  errors++;
} else {
  console.log('Bandits nextGame.isoTime is valid:', data.bandits.nextGame.isoTime);
}

console.log('\n=== CHECKING INJURIES ===');
console.log('Bills injuries count:', data.bills.nextGame.injuries?.length || 0);
console.log('Sabres injuries count:', data.sabres.nextGame.injuries?.length || 0);

if (!data.bills.nextGame.injuries || data.bills.nextGame.injuries.length === 0) {
  console.error('FAIL: Bills injuries list is empty');
  errors++;
}
if (!data.sabres.nextGame.injuries || data.sabres.nextGame.injuries.length === 0) {
  console.error('FAIL: Sabres injuries list is empty');
  errors++;
} else if (data.sabres.nextGame.injuries.some(i => i.player === 'Roster Reserve')) {
  console.error('FAIL: Sabres injuries contains hardcoded placeholder "Roster Reserve"');
  errors++;
}

console.log('\n=== CHECKING 1ST ROUND PLAYOFF OPPONENTS & SPECIAL TEAMS / TURNOVER RATIO ===');
if (!Array.isArray(data.bills.opponents) || (data.bills.seed1 < 100 && data.bills.opponents.length === 0)) {
  console.error('FAIL: Bills 1st-round opponents list is missing or empty while #1 Bye is not clinched');
  errors++;
} else if (data.bills.seed1 === 100 && data.bills.opponents.length > 0) {
  console.error('FAIL: Bills clinched #1 Bye (100%) but still lists 1st-round opponents');
  errors++;
} else {
  console.log('Bills 1st-round opponents:', data.bills.opponents.length > 0 ? data.bills.opponents.map(o => `${o.team} (${o.pct}%)`).join(', ') : 'First-Round Bye Clinched');
}

if (!Array.isArray(data.sabres.opponents) || (data.sabres.makePlayoffs > 0 && data.sabres.opponents.length === 0)) {
  console.error('FAIL: Sabres 1st-round opponents list is missing or empty');
  errors++;
} else {
  console.log('Sabres 1st-round opponents:', data.sabres.opponents.map(o => `${o.team} (${o.pct}%)`).join(', '));
}

if (!data.bills.nextGame.turnoverRatio?.bills || !data.bills.nextGame.turnoverRatio?.opp) {
  console.error('FAIL: Bills turnoverRatio missing');
  errors++;
}
if (!data.sabres.nextGame.specialTeams?.sabres || !data.sabres.nextGame.specialTeams?.opp) {
  console.error('FAIL: Sabres specialTeams missing');
  errors++;
}
if (!data.bandits?.nextGame?.restAdvantage?.summary) {
  console.error('FAIL: Bandits restAdvantage summary missing');
  errors++;
}
if (!data.bandits?.nextGame?.scoringEdge?.advantage) {
  console.error('FAIL: Bandits scoringEdge advantage missing');
  errors++;
}

console.log('\n=== CHECKING ROOTING GUIDE VS OUT OF TOWN GAMES ===');
if (!data.sabres.outOfTownGames || data.sabres.outOfTownGames.length === 0) {
  console.error('FAIL: Sabres out of town games list is empty');
  errors++;
} else {
  data.sabres.outOfTownGames.forEach((g, i) => {
    if (!g.impactClass || !g.verdict || !g.target) {
      console.error(`FAIL: Sabres game ${i} missing verdict/impact/target:`, g.awayName, '@', g.homeName);
      errors++;
    }
  });
  console.log('Sabres out of town games all have valid impactClass, verdict, target.');
}

if (!data.bills.outOfTownGames || data.bills.outOfTownGames.length === 0) {
  console.error('FAIL: Bills out of town games list is empty');
  errors++;
} else {
  data.bills.outOfTownGames.forEach((g, i) => {
    if (!g.impactClass || !g.verdict || !g.target) {
      console.error(`FAIL: Bills game ${i} missing verdict/impact/target:`, g.awayName, '@', g.homeName);
      errors++;
    }
  });
  console.log('Bills out of town games all have valid impactClass, verdict, target.');
}

if (!data.bandits?.leagueScoreboard || data.bandits.leagueScoreboard.length === 0) {
  console.error('FAIL: Bandits leagueScoreboard is empty');
  errors++;
} else {
  data.bandits.leagueScoreboard.forEach((g, i) => {
    if (!g.impactClass || !g.verdict || !g.target) {
      console.error(`FAIL: Bandits league game ${i} missing verdict/impact/target:`, g.awayTeam, '@', g.homeTeam);
      errors++;
    }
  });
  console.log(`Bandits leagueScoreboard verified (${data.bandits.leagueScoreboard.length} games with valid impactClass, verdict, target).`);
}

console.log('\n=== CHECKING FULL SEASON SCHEDULES ===');
if (!Array.isArray(data.bills.seasonSchedule) || data.bills.seasonSchedule.length !== 18) {
  console.error(`FAIL: Bills seasonSchedule must have 18 weeks, found ${data.bills.seasonSchedule?.length}`);
  errors++;
} else {
  const bye = data.bills.seasonSchedule.find(g => g.isBye);
  if (!bye) {
    console.error('FAIL: Bills seasonSchedule missing bye week');
    errors++;
  }
  const played = data.bills.seasonSchedule.filter(g => g.statusState === 'post');
  const inProgress = data.bills.seasonSchedule.filter(g => g.statusState === 'in');
  const future = data.bills.seasonSchedule.filter(g => g.statusState === 'pre');
  if (played.length + inProgress.length + future.length < 17) {
    console.error(`FAIL: Bills seasonSchedule must have at least 17 non-bye games (played=${played.length}, in=${inProgress.length}, future=${future.length})`);
    errors++;
  }
  played.forEach(g => {
    if (g.bufScore === null || g.oppScore === null || !g.result) {
      console.error(`FAIL: Bills played week ${g.week} missing score/result`);
      errors++;
    }
  });
  future.forEach(g => {
    if (!g.date || !g.dayOfWeek || !g.opponent) {
      console.error(`FAIL: Bills future week ${g.week} missing date/day/opp`);
      errors++;
    }
  });
  console.log(`Bills season schedule verified: 18 weeks (${played.length} played, ${future.length} upcoming, bye week present)`);
}

if (!Array.isArray(data.sabres.seasonSchedule) || data.sabres.seasonSchedule.length < 80) {
  console.error(`FAIL: Sabres seasonSchedule must have >= 80 games, found ${data.sabres.seasonSchedule?.length}`);
  errors++;
} else {
  const months = new Set(data.sabres.seasonSchedule.map(g => g.monthLabel));
  const expectedMonths = ['OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR', 'APR'];
  expectedMonths.forEach(m => {
    if (!months.has(m)) {
      console.error(`FAIL: Sabres seasonSchedule missing games for month ${m}`);
      errors++;
    }
  });
  const played = data.sabres.seasonSchedule.filter(g => g.statusState === 'post');
  const future = data.sabres.seasonSchedule.filter(g => g.statusState === 'pre');
  played.forEach(g => {
    if (g.bufScore === null || g.oppScore === null || !g.result) {
      console.error(`FAIL: Sabres played game ${g.gameNumber} missing score/result`);
      errors++;
    }
  });
  future.forEach(g => {
    if (!g.date || !g.dayOfWeek || !g.opponent) {
      console.error(`FAIL: Sabres future game ${g.gameNumber} missing date/day/opp`);
      errors++;
    }
  });
  console.log(`Sabres season schedule verified: ${data.sabres.seasonSchedule.length} games across months ${[...months].join(', ')} (${played.length} played, ${future.length} upcoming)`);
}

if (!Array.isArray(data.bandits?.seasonSchedule) || data.bandits.seasonSchedule.length < 18) {
  console.error(`FAIL: Bandits seasonSchedule must have >= 18 games, found ${data.bandits?.seasonSchedule?.length}`);
  errors++;
} else {
  const bMonths = new Set(data.bandits.seasonSchedule.map(g => g.monthLabel));
  ['NOV', 'DEC', 'JAN', 'FEB', 'MAR', 'APR'].forEach(m => {
    if (!bMonths.has(m)) {
      console.error(`FAIL: Bandits seasonSchedule missing games for month ${m}`);
      errors++;
    }
  });
  data.bandits.seasonSchedule.forEach(g => {
    if (!g.date || !g.dayOfWeek || !g.opponent) {
      console.error(`FAIL: Bandits game ${g.gameNumber} missing date/day/opp`);
      errors++;
    }
  });
  console.log(`Bandits season schedule verified: ${data.bandits.seasonSchedule.length} games across months ${[...bMonths].join(', ')}`);
}

if (errors > 0) {
  console.error(`\nTest failed with ${errors} error(s).`);
  process.exit(1);
} else {
  console.log('\nDeep audit passed successfully.');
}
