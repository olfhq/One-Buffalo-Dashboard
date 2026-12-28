// scripts/scrape.js
const fs = require('fs');
const path = require('path');
let cheerio;
try { cheerio = require('cheerio'); } catch (_) { cheerio = null; }

async function fetchHtml(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    }
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  return await response.text();
}

function parseCellPct(rawText) {
  if (!rawText) return 0;
  const text = rawText.trim();
  if (text === '-' || text === '--' || text === '' || text === '0') return 0;
  if (text.includes('<1')) return 0.5;
  if (text.includes('>99')) return 99.5;
  
  const match = text.match(/\d+(?:\.\d+)?/);
  if (!match) return 0;
  const val = parseFloat(match[0]);
  return isNaN(val) ? 0 : Math.min(100, Math.round(val));
}

function calculateLiveNhlWinChance(bufScore, oppScore, statusDetail, preGameProb = 52) {
  const buf = parseInt(bufScore) || 0;
  const opp = parseInt(oppScore) || 0;
  const diff = buf - opp;
  const detail = (statusDetail || '').toLowerCase();

  if (detail.includes('final')) {
    if (diff > 0) return 100;
    if (diff < 0) return 0;
    return 50;
  }

  let minsRemaining = 60;
  if (/\bot\b|\bovertime\b|\bso\b|\bshootout\b/i.test(detail)) {
    minsRemaining = 2.0;
  } else if (detail.includes('end of 2') || detail.includes('end of the 2')) {
    minsRemaining = 20.0;
  } else if (detail.includes('end of 1') || detail.includes('end of the 1')) {
    minsRemaining = 40.0;
  } else if (/\b3rd\b|\bperiod\s*3\b|\bp3\b/i.test(detail)) {
    const match = detail.match(/(\d+):(\d+)/);
    minsRemaining = match ? Math.max(0.1, parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 10;
  } else if (/\b2nd\b|\bperiod\s*2\b|\bp2\b/i.test(detail)) {
    const match = detail.match(/(\d+):(\d+)/);
    minsRemaining = match ? Math.max(20.1, 20 + parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 30;
  } else if (/\b1st\b|\bperiod\s*1\b|\bp1\b/i.test(detail)) {
    const match = detail.match(/(\d+):(\d+)/);
    minsRemaining = match ? Math.max(40.1, 40 + parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 50;
  }

  if (diff === 0 && minsRemaining <= 1.0) return 50;

  const frac = Math.max(0.005, minsRemaining / 60);
  const p0 = Math.min(0.95, Math.max(0.05, (preGameProb || 52) / 100));
  const baselineLogit = Math.log(p0 / (1 - p0));
  const sigma = Math.sqrt(0.12 * minsRemaining + 0.25);
  const z = (baselineLogit * frac * 0.5) + (diff * 1.55 / sigma);
  const prob = 1 / (1 + Math.exp(-z));

  return Math.min(99, Math.max(1, Math.round(prob * 100)));
}

function calculateLiveNflWinChance(bufScore, oppScore, statusDetail, preGameProb = 60) {
  const buf = parseInt(bufScore) || 0;
  const opp = parseInt(oppScore) || 0;
  const diff = buf - opp;
  const detail = (statusDetail || '').toLowerCase();

  if (detail.includes('final')) {
    if (diff > 0) return 100;
    if (diff < 0) return 0;
    return 50;
  }

  let minsRemaining = 60;
  if (/\bot\b|\bovertime\b/i.test(detail)) {
    minsRemaining = 5.0;
  } else if (/\b4th\b|\bq4\b|\b4q\b/i.test(detail)) {
    const match = detail.match(/(\d+):(\d+)/);
    minsRemaining = match ? Math.max(0.2, parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 7.5;
  } else if (/\b3rd\b|\bq3\b|\b3q\b/i.test(detail)) {
    const match = detail.match(/(\d+):(\d+)/);
    minsRemaining = match ? Math.max(15.2, 15 + parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 22.5;
  } else if (/\bhalf\b|\bhalftime\b/i.test(detail)) {
    minsRemaining = 30;
  } else if (/\b2nd\b|\bq2\b|\b2q\b/i.test(detail)) {
    const match = detail.match(/(\d+):(\d+)/);
    minsRemaining = match ? Math.max(30.2, 30 + parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 37.5;
  } else if (/\b1st\b|\bq1\b|\b1q\b/i.test(detail)) {
    const match = detail.match(/(\d+):(\d+)/);
    minsRemaining = match ? Math.max(45.2, 45 + parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 52.5;
  }

  if (diff === 0 && minsRemaining <= 1.0) return 50;

  const frac = Math.max(0.005, minsRemaining / 60);
  const p0 = Math.min(0.95, Math.max(0.05, (preGameProb || 60) / 100));
  const baselineLogit = Math.log(p0 / (1 - p0));
  const sigma = Math.max(1.5, 13.5 * Math.sqrt(frac));
  const z = (baselineLogit * frac * 0.4) + (diff * 1.6 / sigma);
  const prob = 1 / (1 + Math.exp(-z));

  return Math.min(99, Math.max(1, Math.round(prob * 100)));
}

// Scrape dynamic Bills Playoff Leverage (If Win / If Lose / Swing) from PlayoffStatus.com
async function fetchBillsLeverage(oppShortName, billsCurrentPlayoffPct, billsWinDivPct = null, billsSeed1Pct = null) {
  const byeClinched = billsSeed1Pct === 100;
  const divClinched = billsWinDivPct === 100;
  const poClinched = billsCurrentPlayoffPct === 100;

  let mode = 'playoffs';
  let leverageLabel = 'Playoff Leverage Impact';
  let leverageShortLabel = 'PO';
  let base = billsCurrentPlayoffPct ?? 79;

  if (byeClinched) {
    return {
      ifWin: 100,
      ifLoss: 100,
      leverage: 0,
      leverageLabel: '#1 Bye Clinched',
      leverageShortLabel: 'Bye'
    };
  } else if (divClinched) {
    mode = 'bye';
    leverageLabel = '#1 Bye Leverage Impact';
    leverageShortLabel = 'Bye';
    base = billsSeed1Pct ?? 50;
  } else if (poClinched) {
    mode = 'division';
    leverageLabel = 'AFC East Leverage Impact';
    leverageShortLabel = 'Div';
    base = billsWinDivPct ?? 50;
  }

  let leverageData = {
    ifWin: Math.min(99, Math.round(base + 6)),
    ifLoss: Math.max(mode === 'playoffs' ? 50 : 1, Math.round(base - 10)),
    leverage: 16,
    leverageLabel,
    leverageShortLabel
  };
  leverageData.leverage = Math.abs(leverageData.ifWin - leverageData.ifLoss);

  try {
    const html = await fetchHtml('http://www.playoffstatus.com/nfl/billsmig.html');
    const $ = cheerio.load(html);
    const oppRegex = new RegExp(`\\b${oppShortName}\\b`, 'i');

    let winRow = null;
    $('tr').each((_, el) => {
      if (winRow) return;
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (/Bills\s+Wins/i.test(text) && (oppRegex.test(text) || (oppShortName === 'Ravens' && text.includes('Baltimore')))) {
        winRow = $(el);
      }
    });
    if (!winRow) {
      $('tr').each((_, el) => {
        if (winRow) return;
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        if (/Bills\s+Wins/i.test(text)) {
          winRow = $(el);
        }
      });
    }

    if (winRow) {
      let lossRow = null;
      let cursor = winRow.next('tr');
      for (let i = 0; i < 3 && cursor.length > 0; i++) {
        const cText = cursor.text().replace(/\s+/g, ' ').trim();
        if (!/Current\s+Probabilities/i.test(cText) && /\bWins\b/i.test(cText)) {
          lossRow = cursor;
          break;
        }
        cursor = cursor.next('tr');
      }

      if (lossRow) {
        const winCells = winRow.find('td').map((_, td) => $(td).text().trim()).get();
        const lossCells = lossRow.find('td').map((_, td) => $(td).text().trim()).get();

        if (winCells.length >= 8 && lossCells.length >= 8) {
          const winArr = winCells.slice(-8).map(parseCellPct);
          const lossArr = lossCells.slice(-8).map(parseCellPct);

          let winTotal = 0;
          let lossTotal = 0;

          if (mode === 'bye') {
            winTotal = winArr[0] === 99.5 ? 99 : Math.round(winArr[0]);
            lossTotal = lossArr[0] === 99.5 ? 99 : Math.round(lossArr[0]);
          } else if (mode === 'division') {
            winTotal = Math.min(100, Math.round(winArr.slice(0, 4).reduce((a, b) => a + b, 0)));
            lossTotal = Math.min(100, Math.round(lossArr.slice(0, 4).reduce((a, b) => a + b, 0)));
          } else {
            winTotal = Math.min(100, Math.max(0, Math.round(100 - winArr[7])));
            lossTotal = Math.min(100, Math.max(0, Math.round(100 - lossArr[7])));
          }

          if (winTotal >= lossTotal && winTotal >= 0 && lossTotal >= 0) {
            leverageData = {
              ifWin: winTotal,
              ifLoss: lossTotal,
              leverage: Math.abs(winTotal - lossTotal),
              leverageLabel,
              leverageShortLabel
            };
          }
        }
      }
    }
  } catch (err) {
    console.warn('Bills MIG leverage scrape fallback:', err.message);
  }
  return leverageData;
}

// Scrape dynamic Sabres Playoff Leverage (If Win / If Lose / Swing) from PlayoffStatus.com
async function fetchSabresLeverage(oppShortName, sabresCurrentPlayoffPct) {
  const base = sabresCurrentPlayoffPct || 42;
  let leverageData = {
    ifWin: Math.min(99, Math.round(base + 6)),
    ifLoss: Math.max(1, Math.round(base - 5)),
    leverage: 11
  };
  leverageData.leverage = Math.abs(leverageData.ifWin - leverageData.ifLoss);

  try {
    const html = await fetchHtml('http://www.playoffstatus.com/nhl/sabresmig.html');
    const $ = cheerio.load(html);
    const oppRegex = oppShortName ? new RegExp(`\\b${oppShortName}\\b`, 'i') : null;

    let winRow = null;
    if (oppRegex) {
      $('tr').each((_, el) => {
        if (winRow) return;
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        if (/Sabres\s+Wins/i.test(text) && oppRegex.test(text)) {
          winRow = $(el);
        }
      });
    }
    if (!winRow) {
      $('tr').each((_, el) => {
        if (winRow) return;
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        if (/Sabres\s+Wins/i.test(text)) {
          winRow = $(el);
        }
      });
    }

    if (winRow) {
      let lossRow = null;
      let cursor = winRow.next('tr');
      for (let i = 0; i < 3 && cursor.length > 0; i++) {
        const cText = cursor.text().replace(/\s+/g, ' ').trim();
        if (!/Current\s+Probabilities/i.test(cText) && /\bWins\b/i.test(cText)) {
          lossRow = cursor;
          break;
        }
        cursor = cursor.next('tr');
      }

      if (lossRow) {
        const winCells = winRow.find('td').map((_, td) => $(td).text().trim()).get();
        const lossCells = lossRow.find('td').map((_, td) => $(td).text().trim()).get();
        if (winCells.length >= 2 && lossCells.length >= 2) {
          const winNoPo = parseCellPct(winCells[winCells.length - 1]);
          const lossNoPo = parseCellPct(lossCells[lossCells.length - 1]);
          const winTotal = Math.min(100, Math.max(0, Math.round(100 - winNoPo)));
          const lossTotal = Math.min(100, Math.max(0, Math.round(100 - lossNoPo)));

          if (winTotal >= lossTotal && winTotal > 0) {
            leverageData = {
              ifWin: winTotal,
              ifLoss: lossTotal,
              leverage: Math.abs(winTotal - lossTotal)
            };
          }
        }
      }
    }
  } catch (err) {
    console.warn('Sabres MIG leverage scrape fallback:', err.message);
  }
  return leverageData;
}

// Parse PlayoffStatus Clinching Options HTML (#hasties / #noties h3 + p layout)
function parsePlayoffStatusClinch(html) {
  const $ = cheerio.load(html);
  const root = $('#hasties').length ? $('#hasties') : ($('#noties').length ? $('#noties') : $('body'));
  const cases = [];
  const clinchedSpots = [];

  root.find('h3').each((_, el) => {
    const spotTitle = $(el).text().replace(/\s+/g, ' ').trim();
    const numMatch = spotTitle.match(/Spot\s*#(\d+)/i);
    const spotNum = numMatch ? parseInt(numMatch[1], 10) : 99;
    let firstCase = null;
    let alreadyWon = false;

    let sib = $(el).next();
    while (sib.length && !sib.is('h3')) {
      const txt = sib.text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      if (/already won this spot/i.test(txt)) {
        alreadyWon = true;
      } else if (!firstCase && /\bCase\s+1\b/i.test(txt) && !/No clinching cases/i.test(txt)) {
        const cleaned = txt.replace(/^Case\s+1\s*/i, '').trim();
        if (cleaned.length > 5) firstCase = cleaned;
      }
      sib = sib.next();
    }

    if (alreadyWon) {
      clinchedSpots.push({ spotNum, spotTitle });
    } else if (firstCase) {
      cases.push({ spotNum, spotTitle, caseText: firstCase });
    }
  });

  // Fallback for older table-based clinch pages
  if (cases.length === 0 && clinchedSpots.length === 0) {
    $('tr').each((_, el) => {
      const text = $(el).text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      if (text.includes('Case') && !text.includes('No clinching cases') && text.length > 10) {
        cases.push({ spotNum: 99, spotTitle: 'Playoff Spot', caseText: text });
      }
    });
  }

  return { cases, clinchedSpots };
}

// NFL Stadium, Broadcast, and Window Metadata Helpers
const NFL_STADIUMS = {
  'Bills': { venue: 'Highmark Stadium', city: 'Orchard Park, NY', lat: 42.7738, lon: -78.7870, roof: 'Open-Air Stadium', surface: 'Natural Grass', weather: '46°F, 18mph Wind, 20% PoP' },
  'Dolphins': { venue: 'Hard Rock Stadium', city: 'Miami Gardens, FL', lat: 25.9580, lon: -80.2389, roof: 'Open-Air Stadium', surface: 'Natural Bermuda Grass', weather: '82°F, 9mph Wind, 15% PoP' },
  'Patriots': { venue: 'Gillette Stadium', city: 'Foxborough, MA', lat: 42.0909, lon: -71.2643, roof: 'Open-Air Stadium', surface: 'FieldTurf CORE', weather: '51°F, 11mph Wind, 15% PoP' },
  'Jets': { venue: 'MetLife Stadium', city: 'East Rutherford, NJ', lat: 40.8128, lon: -74.0742, roof: 'Open-Air Stadium', surface: 'FieldTurf CORE', weather: '54°F, 8mph Wind, 10% PoP' },
  'Ravens': { venue: 'M&T Bank Stadium', city: 'Baltimore, MD', lat: 39.2780, lon: -76.6227, roof: 'Open-Air Stadium', surface: 'Natural Bermuda Grass', weather: '58°F, 8mph Wind, 10% PoP' },
  'Bengals': { venue: 'Paycor Stadium', city: 'Cincinnati, OH', lat: 39.0955, lon: -84.5161, roof: 'Open-Air Stadium', surface: 'FieldTurf CORE', weather: '55°F, 10mph Wind, 15% PoP' },
  'Browns': { venue: 'Huntington Bank Field', city: 'Cleveland, OH', lat: 41.5061, lon: -81.6995, roof: 'Open-Air Stadium', surface: 'Natural Kentucky Bluegrass', weather: '48°F, 14mph Wind, 25% PoP' },
  'Steelers': { venue: 'Acrisure Stadium', city: 'Pittsburgh, PA', lat: 40.4468, lon: -80.0158, roof: 'Open-Air Stadium', surface: 'Natural Kentucky Bluegrass', weather: '52°F, 11mph Wind, 20% PoP' },
  'Texans': { venue: 'NRG Stadium', city: 'Houston, TX', lat: 29.6847, lon: -95.4107, roof: 'Retractable Roof (Closed)', surface: 'Hellas Matrix Turf', weather: 'Controlled 72°F Climate' },
  'Colts': { venue: 'Lucas Oil Stadium', city: 'Indianapolis, IN', lat: 39.7601, lon: -86.1639, roof: 'Retractable Roof (Closed)', surface: 'Shaw Momentum Turf', weather: 'Controlled 72°F Climate' },
  'Jaguars': { venue: 'EverBank Stadium', city: 'Jacksonville, FL', lat: 30.3239, lon: -81.6373, roof: 'Open-Air Stadium', surface: 'Natural Bermuda Grass', weather: '74°F, 7mph Wind, 10% PoP' },
  'Titans': { venue: 'Nissan Stadium', city: 'Nashville, TN', lat: 36.1665, lon: -86.7713, roof: 'Open-Air Stadium', surface: 'Matrix Helix Turf', weather: '62°F, 9mph Wind, 10% PoP' },
  'Broncos': { venue: 'Empower Field at Mile High', city: 'Denver, CO', lat: 39.7439, lon: -105.0201, roof: 'Open-Air Stadium', surface: 'Natural Kentucky Bluegrass', weather: '52°F, 9mph Wind, 0% PoP' },
  'Chiefs': { venue: 'GEHA Field at Arrowhead', city: 'Kansas City, MO', lat: 39.0489, lon: -94.4839, roof: 'Open-Air Stadium', surface: 'Natural Bermuda Grass', weather: '59°F, 12mph Wind, 5% PoP' },
  'Raiders': { venue: 'Allegiant Stadium', city: 'Las Vegas, NV', lat: 36.0909, lon: -115.1833, roof: 'Domed Stadium', surface: 'Natural Bermuda Grass Tray', weather: 'Controlled 72°F Climate' },
  'Chargers': { venue: 'SoFi Stadium', city: 'Inglewood, CA', lat: 33.9535, lon: -118.3390, roof: 'Indoor Canopy Stadium', surface: 'Matrix Turf', weather: 'Controlled 70°F Climate' },
  'Cowboys': { venue: 'AT&T Stadium', city: 'Arlington, TX', lat: 32.7480, lon: -97.0930, roof: 'Retractable Roof (Closed)', surface: 'Matrix Turf', weather: 'Controlled 72°F Climate' },
  'Giants': { venue: 'MetLife Stadium', city: 'East Rutherford, NJ', lat: 40.8128, lon: -74.0742, roof: 'Open-Air Stadium', surface: 'FieldTurf CORE', weather: '54°F, 8mph Wind, 10% PoP' },
  'Eagles': { venue: 'Lincoln Financial Field', city: 'Philadelphia, PA', lat: 39.9008, lon: -75.1675, roof: 'Open-Air Stadium', surface: 'Natural Grass (Desso)', weather: '56°F, 10mph Wind, 10% PoP' },
  'Commanders': { venue: 'Northwest Stadium', city: 'Landover, MD', lat: 38.9076, lon: -76.8645, roof: 'Open-Air Stadium', surface: 'Natural Bermuda Grass', weather: '57°F, 9mph Wind, 10% PoP' },
  'Bears': { venue: 'Soldier Field', city: 'Chicago, IL', lat: 41.8623, lon: -87.6167, roof: 'Open-Air Stadium', surface: 'Natural Bermuda Grass', weather: '49°F, 15mph Wind, 20% PoP' },
  'Lions': { venue: 'Ford Field', city: 'Detroit, MI', lat: 42.3400, lon: -83.0456, roof: 'Domed Stadium', surface: 'FieldTurf CORE', weather: 'Controlled 72°F Climate' },
  'Packers': { venue: 'Lambeau Field', city: 'Green Bay, WI', lat: 44.5013, lon: -88.0622, roof: 'Open-Air Stadium', surface: 'Natural Grass (SISGrass)', weather: '41°F, 16mph Wind, 30% PoP' },
  'Vikings': { venue: 'U.S. Bank Stadium', city: 'Minneapolis, MN', lat: 44.9736, lon: -93.2575, roof: 'Domed Stadium', surface: 'Act Global Turf', weather: 'Controlled 72°F Climate' },
  'Falcons': { venue: 'Mercedes-Benz Stadium', city: 'Atlanta, GA', lat: 33.7553, lon: -84.4006, roof: 'Retractable Roof (Closed)', surface: 'FieldTurf CORE', weather: 'Controlled 72°F Climate' },
  'Panthers': { venue: 'Bank of America Stadium', city: 'Charlotte, NC', lat: 35.2258, lon: -80.8528, roof: 'Open-Air Stadium', surface: 'FieldTurf', weather: '66°F, 6mph Wind, 10% PoP' },
  'Saints': { venue: 'Caesars Superdome', city: 'New Orleans, LA', lat: 29.9511, lon: -90.0812, roof: 'Domed Stadium', surface: 'Turf Nation', weather: 'Controlled 72°F Climate' },
  'Buccaneers': { venue: 'Raymond James Stadium', city: 'Tampa, FL', lat: 27.9759, lon: -82.5033, roof: 'Open-Air Stadium', surface: 'Natural Bermuda Grass', weather: '78°F, 6mph Wind, 15% PoP' },
  'Cardinals': { venue: 'State Farm Stadium', city: 'Glendale, AZ', lat: 33.5276, lon: -112.2626, roof: 'Retractable Roof (Closed)', surface: 'Natural Bermuda Grass Tray', weather: 'Controlled 72°F Climate' },
  'Rams': { venue: 'SoFi Stadium', city: 'Inglewood, CA', lat: 33.9535, lon: -118.3390, roof: 'Indoor Canopy Stadium', surface: 'Matrix Turf', weather: 'Controlled 70°F Climate' },
  '49ers': { venue: "Levi's Stadium", city: 'Santa Clara, CA', lat: 37.4033, lon: -121.9694, roof: 'Open-Air Stadium', surface: 'Natural Bermuda Grass', weather: '68°F, 7mph Wind, 0% PoP' },
  'Seahawks': { venue: 'Lumen Field', city: 'Seattle, WA', lat: 47.5952, lon: -122.3316, roof: 'Open-Air Stadium', surface: 'FieldTurf Revolution', weather: '53°F, 12mph Wind, 40% Rain' }
};

const NEUTRAL_STADIUM_COORDS = {
  'Wembley': { lat: 51.5560, lon: -0.2795 },
  'Tottenham': { lat: 51.6042, lon: -0.0662 },
  'Allianz': { lat: 48.2188, lon: 11.6247 },
  'Frankfurt': { lat: 50.0686, lon: 8.6455 },
  'Olympiastadion': { lat: 52.5147, lon: 13.2395 },
  'Bernab': { lat: 40.4531, lon: -3.6883 },
  'Croke': { lat: 53.3607, lon: -6.2512 },
  'Corinthians': { lat: -23.5453, lon: -46.4742 }
};

const OPEN_METEO_CACHE = new Map();

async function fetchOpenMeteoWeather(lat, lon, isoTime) {
  if (lat === undefined || lon === undefined || !isoTime) return null;
  const cacheKey = `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
  try {
    let data = OPEN_METEO_CACHE.get(cacheKey);
    if (!data) {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,precipitation_probability,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=GMT&past_days=5&forecast_days=10`;
      const res = await fetch(url);
      if (!res.ok) return null;
      data = await res.json();
      OPEN_METEO_CACHE.set(cacheKey, data);
    }
    const times = data?.hourly?.time;
    if (!Array.isArray(times) || times.length === 0) return null;
    const targetPrefix = new Date(isoTime).toISOString().slice(0, 13);
    let idx = times.findIndex(t => t.startsWith(targetPrefix));
    if (idx === -1) {
      const targetMs = new Date(isoTime).getTime();
      let bestDiff = Infinity;
      times.forEach((t, i) => {
        const diff = Math.abs(new Date(t + 'Z').getTime() - targetMs);
        if (diff < bestDiff) { bestDiff = diff; idx = i; }
      });
    }
    if (idx === -1) return null;
    const temp = data.hourly.temperature_2m?.[idx];
    const wind = data.hourly.wind_speed_10m?.[idx];
    const pop = data.hourly.precipitation_probability?.[idx];
    if (temp === undefined || temp === null) return null;
    return `${Math.round(temp)}°F, ${Math.round(wind || 0)}mph Wind, ${Math.round(pop || 0)}% PoP`;
  } catch {
    return null;
  }
}

async function getNflStadium(teamName, compVenue, compWeather, isoTime) {
  const key = Object.keys(NFL_STADIUMS).find(k => (teamName || '').includes(k));
  const base = key ? NFL_STADIUMS[key] : { venue: compVenue?.fullName || 'NFL Stadium', city: compVenue?.address?.city || '', roof: compVenue?.indoor ? 'Indoor Dome' : 'Open-Air Stadium', surface: 'Natural Grass', weather: '55°F, 10mph Wind, 10% PoP' };

  const venueName = (compVenue?.fullName || base.venue).trim();
  const baseCity = (base.city || '').split(',')[0].trim().toLowerCase();
  const compCity = (compVenue?.address?.city || '').trim().toLowerCase();
  const isSameCity = Boolean(baseCity && compCity && baseCity === compCity);
  const isNeutralVenue = Boolean(compVenue?.fullName && key && !isSameCity && !venueName.toLowerCase().includes(base.venue.split(' ')[0].toLowerCase()));

  let roof = isNeutralVenue ? (compVenue?.indoor ? 'Indoor Stadium' : 'Open-Air Stadium') : base.roof;
  let surface = isNeutralVenue ? 'Natural Grass' : base.surface;
  let weather = isNeutralVenue ? (compVenue?.indoor ? 'Controlled 70°F Climate' : '58°F, 9mph Wind, 15% PoP') : base.weather;

  if (compWeather && compWeather.temperature !== undefined && compWeather.temperature !== null) {
    const gust = (compWeather.gust !== undefined && compWeather.gust !== null) ? `${compWeather.gust}mph Wind` : '10mph Wind';
    const pop = (compWeather.precipitation !== undefined && compWeather.precipitation !== null) ? `${compWeather.precipitation}% PoP` : '10% PoP';
    weather = `${compWeather.temperature}°F, ${gust}, ${pop}`;
  } else if (roof.includes('Open-Air') && isoTime) {
    let lat = isNeutralVenue ? null : base.lat;
    let lon = isNeutralVenue ? null : base.lon;
    if (isNeutralVenue) {
      const neutralKey = Object.keys(NEUTRAL_STADIUM_COORDS).find(nk => venueName.toLowerCase().includes(nk.toLowerCase()));
      if (neutralKey) {
        lat = NEUTRAL_STADIUM_COORDS[neutralKey].lat;
        lon = NEUTRAL_STADIUM_COORDS[neutralKey].lon;
      }
    }
    if (lat !== null && lon !== null) {
      const liveWeather = await fetchOpenMeteoWeather(lat, lon, isoTime);
      if (liveWeather) weather = liveWeather;
    }
  }
  const cityParts = [compVenue?.address?.city, compVenue?.address?.state || compVenue?.address?.country].map(s => (s || '').trim()).filter(Boolean);
  const cityName = cityParts.length > 0 ? cityParts.join(', ') : base.city;
  return {
    venue: venueName,
    city: cityName,
    fullVenue: cityName ? `${venueName}, ${cityName}` : venueName,
    roof,
    surface,
    weather
  };
}

function getEtHour(dt) {
  if (!dt || isNaN(dt.getTime())) return 13;
  const h = parseInt(dt.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit' }), 10);
  return Number.isNaN(h) ? 13 : (h % 24);
}

function getEtMinute(dt) {
  if (!dt || isNaN(dt.getTime())) return 0;
  const m = parseInt(dt.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', minute: '2-digit' }), 10);
  return Number.isNaN(m) ? 0 : m;
}

function isNflTimeTbd(isoTime, statusDetail = '', timeValid = true) {
  if (timeValid === false) return true;
  if (/^\s*tbd\s*$/i.test(String(statusDetail || ''))) return true;
  if (isoTime) {
    const dt = new Date(isoTime);
    if (!isNaN(dt.getTime())) {
      const h = getEtHour(dt);
      const m = getEtMinute(dt);
      if (h === 0 && m === 0) return true;
    }
  }
  return false;
}

function resolveNFLBroadcast(rawNetwork, date, opts = {}) {
  if (rawNetwork && typeof rawNetwork === 'object' && rawNetwork.network && rawNetwork.badgeTitle && rawNetwork.crew) {
    const netName = String(rawNetwork.network);
    const badge = String(rawNetwork.badgeTitle);
    const crewStr = String(rawNetwork.crew);
    return {
      network: netName,
      badgeTitle: badge,
      crew: crewStr,
      displayString: rawNetwork.displayString || `${netName} • ${crewStr} (${badge})`
    };
  }

  const net = String(rawNetwork || '').trim().toUpperCase();
  const dateStr = String(date || '');
  const isTbd = Boolean(opts.isTbd || isNflTimeTbd(date, opts.statusDetail, opts.timeValid));
  let day = '';
  let hour = 13;

  if (date) {
    const dt = new Date(date);
    if (!isNaN(dt.getTime())) {
      day = dt.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
      hour = getEtHour(dt);
    } else if (/\bmon/i.test(dateStr)) {
      day = 'Mon';
    } else if (/\bthu/i.test(dateStr)) {
      day = 'Thu';
    } else if (/\bsun/i.test(dateStr)) {
      day = 'Sun';
    }
  }

  if (isTbd && (!net || net === 'TBD')) {
    return {
      network: 'TBD',
      badgeTitle: 'Broadcast TBD',
      crew: 'Broadcast Crew TBD',
      displayString: 'TBD • Broadcast Crew TBD (Broadcast TBD)'
    };
  }

  const isMonday = !isTbd && (day === 'Mon' || /\bmonday\b|\bmon\b/i.test(dateStr));
  const isThursday = !isTbd && (day === 'Thu' || /\bthursday\b|\bthu\b/i.test(dateStr));
  const isSundayNight = !isTbd && ((day === 'Sun' && hour >= 20) || /\bsnf\b/i.test(dateStr));

  let network = 'CBS';
  let badgeTitle = 'NFL on CBS';
  let crew = 'Jim Nantz, Tony Romo, Tracy Wolfson';

  if (isMonday || net.includes('MNF')) {
    network = (net.includes('ABC') && !net.includes('ESPN')) ? 'ABC' : 'ESPN';
    badgeTitle = 'Monday Night Football';
    crew = 'Joe Buck, Troy Aikman, Lisa Salters';
  } else if (net.includes('ESPN') || net.includes('ABC')) {
    network = (net.includes('ABC') && !net.includes('ESPN')) ? 'ABC' : 'ESPN';
    badgeTitle = network === 'ABC' ? 'NFL on ABC' : 'NFL on ESPN';
    crew = 'Joe Buck, Troy Aikman, Lisa Salters';
  } else if (net.includes('PRIME') || net.includes('AMAZON') || net.includes('TNF') || (isThursday && !net.includes('NBC') && !net.includes('CBS') && !net.includes('FOX'))) {
    network = 'Prime Video';
    badgeTitle = isThursday || net.includes('TNF') ? 'Thursday Night Football' : 'NFL on Prime Video';
    crew = 'Al Michaels, Kirk Herbstreit, Kaylee Hartung';
  } else if (net.includes('NBC') || net.includes('PEACOCK') || net.includes('SNF') || isSundayNight) {
    network = 'NBC';
    badgeTitle = (isSundayNight || net.includes('SNF') || (!isTbd && day === 'Sun')) ? 'Sunday Night Football' : 'NFL on NBC';
    crew = 'Mike Tirico, Cris Collinsworth, Melissa Stark';
  } else if (net.includes('FOX')) {
    network = 'FOX';
    badgeTitle = 'NFL on FOX';
    crew = 'Kevin Burkhardt, Tom Brady, Erin Andrews';
  } else if (net.includes('NETFLIX')) {
    network = 'Netflix';
    badgeTitle = 'NFL Christmas Gameday';
    crew = 'Ian Eagle, Nate Burleson, J.J. Watt';
  } else if (net.includes('NFL')) {
    network = 'NFL Network';
    badgeTitle = 'NFL Network Exclusive';
    crew = 'Rich Eisen, Kurt Warner, Stacey Dales';
  } else {
    network = 'CBS';
    badgeTitle = 'NFL on CBS';
    crew = 'Jim Nantz, Tony Romo, Tracy Wolfson';
  }

  return {
    network,
    badgeTitle,
    crew,
    displayString: `${network} • ${crew} (${badgeTitle})`
  };
}

function getNflBroadcast(rawNet, homeName, awayName, isoTime, isBillsGame = false, opts = {}) {
  const resolved = resolveNFLBroadcast(rawNet, isoTime, opts);
  if (isBillsGame || (resolved.network !== 'CBS' && resolved.network !== 'FOX')) {
    const tagMap = {
      'ESPN': 'tv-espn',
      'ABC': 'tv-espn',
      'Prime Video': 'tv-prime',
      'NBC': 'tv-nbc',
      'FOX': 'tv-fox',
      'Netflix': 'tv-nfln',
      'NFL Network': 'tv-nfln',
      'CBS': 'tv-cbs',
      'TBD': 'tv-cbs'
    };
    return {
      ...resolved,
      tag: tagMap[resolved.network] || 'tv-cbs'
    };
  }

  const dt = new Date(isoTime);
  const hour = getEtHour(dt);
  const matchHash = ((homeName || '').length * 7 + (awayName || '').length * 13 + (homeName || '').charCodeAt(0) || 0);

  if (resolved.network === 'FOX') {
    if (hour >= 16 && (homeName.includes('Chiefs') || awayName.includes('Chiefs') || homeName.includes('Cowboys') || homeName.includes('49ers') || homeName.includes('Eagles'))) {
      return { ...resolved, tag: 'tv-fox' };
    }
    const foxCrews = [
      'Joe Davis, Greg Olsen',
      'Kenny Albert, Jonathan Vilma',
      'Adam Amin, Drew Brees',
      'Kevin Kugler, Daryl Johnston',
      'Chris Myers, Mark Schlereth',
      'Kevin Burkhardt, Tom Brady, Erin Andrews'
    ];
    const crew = foxCrews[matchHash % foxCrews.length];
    return {
      network: 'FOX',
      badgeTitle: 'NFL on FOX',
      crew,
      displayString: `FOX • ${crew} (NFL on FOX)`,
      tag: 'tv-fox'
    };
  }

  if (hour >= 16 && (homeName.includes('Chiefs') || awayName.includes('Chiefs') || homeName.includes('Ravens'))) {
    return { ...resolved, tag: 'tv-cbs' };
  }
  const cbsCrews = [
    'Ian Eagle, J.J. Watt',
    'Kevin Harlan, Trent Green',
    'Andrew Catalon, Tiki Barber, Jason McCourty',
    'Spero Dedes, Adam Archuleta',
    'Tom McCarthy, Ross Tucker'
  ];
  const crew = cbsCrews[matchHash % cbsCrews.length];
  return {
    network: 'CBS',
    badgeTitle: 'NFL on CBS',
    crew,
    displayString: `CBS • ${crew} (NFL on CBS)`,
    tag: 'tv-cbs'
  };
}

function getNflWindow(isoTime, opts = {}) {
  if (opts.isTbd || isNflTimeTbd(isoTime, opts.statusDetail, opts.timeValid)) {
    return { key: 'TBD', label: 'Flex / TBD Window', badge: 'Kickoff Time TBD', order: 8 };
  }
  const dt = new Date(isoTime);
  const day = dt.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
  const hour = getEtHour(dt);
  
  if (day === 'Thu') {
    return { key: 'TNF', label: 'Thursday Night Football', badge: 'Prime Video Exclusive', order: 1 };
  }
  if (day === 'Sun') {
    if (hour < 12) return { key: 'INTL', label: 'NFL International Series', badge: 'Morning London / Germany Slate', order: 2 };
    if (hour >= 12 && hour < 16) return { key: 'EARLY', label: 'Sunday 1:00 PM ET Early Window', badge: 'Regional CBS / FOX Lineups', order: 3 };
    if (hour >= 16 && hour < 20) return { key: 'LATE', label: 'Sunday 4:25 PM ET National Window', badge: "America's Game of the Week", order: 4 };
    return { key: 'SNF', label: 'Sunday Night Football', badge: 'NBC / Peacock Marquee', order: 5 };
  }
  if (day === 'Mon') {
    return { key: 'MNF', label: 'Monday Night Football', badge: 'ESPN / ABC Prime Time', order: 6 };
  }
  return { key: 'SPECIAL', label: `${day} Football Window`, badge: 'Marquee Broadcast', order: 7 };
}


function calculateNflOddsProb(comp) {
  const odds = comp?.odds?.[0];
  if (odds?.moneyline) {
    const mlHome = parseFloat(odds.moneyline.home?.close?.odds || odds.moneyline.home?.open?.odds);
    const mlAway = parseFloat(odds.moneyline.away?.close?.odds || odds.moneyline.away?.open?.odds);
    if (!isNaN(mlHome) && !isNaN(mlAway)) {
      const pH = mlHome < 0 ? (-mlHome) / (-mlHome + 100) : 100 / (mlHome + 100);
      const pA = mlAway < 0 ? (-mlAway) / (-mlAway + 100) : 100 / (mlAway + 100);
      const homeProb = Math.min(95, Math.max(5, Math.round((pH / (pH + pA)) * 100)));
      return { homeWinChance: homeProb, awayWinChance: 100 - homeProb };
    }
  }

  if (odds?.spread !== undefined && odds?.spread !== null) {
    const spread = parseFloat(odds.spread);
    if (!isNaN(spread)) {
      const homeProb = Math.min(95, Math.max(5, Math.round((1 / (1 + Math.pow(10, spread / 14))) * 100)));
      return { homeWinChance: homeProb, awayWinChance: 100 - homeProb };
    }
  }

  if (comp?.predictor?.homeTeam?.gameProjection) {
    const homeProj = parseFloat(comp.predictor.homeTeam.gameProjection);
    if (!isNaN(homeProj)) {
      const homeProb = Math.min(95, Math.max(5, Math.round(homeProj)));
      return { homeWinChance: homeProb, awayWinChance: 100 - homeProb };
    }
  }

  // Fallback to record-based estimation (Log5)
  const homeComp = comp?.competitors?.find(c => c.homeAway === 'home');
  const awayComp = comp?.competitors?.find(c => c.homeAway === 'away');
  const homeRec = homeComp?.records?.find(r => r.type === 'total')?.summary;
  const awayRec = awayComp?.records?.find(r => r.type === 'total')?.summary;

  if (homeRec && awayRec) {
    const [hW, hL] = homeRec.split('-').map(Number);
    const [aW, aL] = awayRec.split('-').map(Number);
    if (!isNaN(hW) && !isNaN(hL) && !isNaN(aW) && !isNaN(aL) && (hW + hL > 0) && (aW + aL > 0)) {
      const pHome = (hW + 1) / (hW + hL + 2);
      const pAway = (aW + 1) / (aW + aL + 2);
      const log5 = (pHome - pHome * pAway) / (pHome + pAway - 2 * pHome * pAway);
      const homeProb = Math.min(90, Math.max(10, Math.round((log5 + 0.04) * 100)));
      return { homeWinChance: homeProb, awayWinChance: 100 - homeProb };
    }
  }

  return { homeWinChance: 54, awayWinChance: 46 };
}

function calculateNhlOddsProb(homeName, awayName, standingsMap, comp) {
  const odds = comp?.odds?.[0];
  if (odds?.moneyline) {
    const mlHome = parseFloat(odds.moneyline.home?.close?.odds || odds.moneyline.home?.open?.odds);
    const mlAway = parseFloat(odds.moneyline.away?.close?.odds || odds.moneyline.away?.open?.odds);
    if (!isNaN(mlHome) && !isNaN(mlAway)) {
      const pH = mlHome < 0 ? (-mlHome) / (-mlHome + 100) : 100 / (mlHome + 100);
      const pA = mlAway < 0 ? (-mlAway) / (-mlAway + 100) : 100 / (mlAway + 100);
      const homeProb = Math.min(95, Math.max(5, Math.round((pH / (pH + pA)) * 100)));
      return { homeWinChance: homeProb, awayWinChance: 100 - homeProb };
    }
  }

  let homePct = standingsMap?.get(homeName);
  let awayPct = standingsMap?.get(awayName);

  if (homePct === undefined && standingsMap) {
    for (const [key, val] of standingsMap.entries()) {
      if (homeName.includes(key) || key.includes(homeName)) { homePct = val; break; }
    }
  }
  if (awayPct === undefined && standingsMap) {
    for (const [key, val] of standingsMap.entries()) {
      if (awayName.includes(key) || key.includes(awayName)) { awayPct = val; break; }
    }
  }

  const pH = Math.min(0.90, Math.max(0.10, homePct ?? 0.50));
  const pA = Math.min(0.90, Math.max(0.10, awayPct ?? 0.50));
  const log5 = (pH - pH * pA) / (pH + pA - 2 * pH * pA);
  const homeProb = Math.min(88, Math.max(12, Math.round((log5 + 0.035) * 100)));
  return { homeWinChance: homeProb, awayWinChance: 100 - homeProb };
}

function evaluateNflRooting({ awayName, homeName, awayScore, homeScore, awayMetric, homeMetric, statusState, billsDivClinched = false }) {
  const afcEastPriority = ['New England Patriots', 'Miami Dolphins', 'New York Jets'];
  const afcConferenceTeams = [
    'Kansas City Chiefs', 'Baltimore Ravens', 'Houston Texans', 'Pittsburgh Steelers',
    'Los Angeles Chargers', 'Denver Broncos', 'Indianapolis Colts', 'Cincinnati Bengals',
    'Jacksonville Jaguars', 'Las Vegas Raiders', 'Cleveland Browns', 'Tennessee Titans'
  ];

  let verdict = 'NFC MATCHUP';
  let impactClass = 'neutral';
  let target = 'Neutral Matchup';
  let why = 'Non-conference NFC matchup with zero direct AFC tiebreaker leverage.';

  const isAwayEast = afcEastPriority.includes(awayName);
  const isHomeEast = afcEastPriority.includes(homeName);
  const isAwayAfc = isAwayEast || afcConferenceTeams.includes(awayName);
  const isHomeAfc = isHomeEast || afcConferenceTeams.includes(homeName);
  const hasChiefs = awayName === 'Kansas City Chiefs' || homeName === 'Kansas City Chiefs';

  const aScore = parseInt(awayScore, 10);
  const hScore = parseInt(homeScore, 10);
  const isFinalTie = statusState === 'post' && !Number.isNaN(aScore) && !Number.isNaN(hScore) && aScore === hScore;

  if (!billsDivClinched && isAwayEast && isHomeEast) {
    const awayHigher = awayMetric.pct > homeMetric.pct || (awayMetric.pct === homeMetric.pct && awayMetric.wins > homeMetric.wins);
    const biggerThreat = awayHigher ? awayName : homeName;
    const underdog = biggerThreat === awayName ? homeName : awayName;

    target = `Root for ${underdog}`;
    why = `A ${biggerThreat} loss knocks down the higher-standing AFC East rival in the division race.`;

    if (isFinalTie) {
      verdict = 'TIED';
      impactClass = 'neutral';
      why = `${awayName} and ${homeName} finished tied (${awayScore}-${homeScore}), splitting the AFC East standings impact.`;
    } else if (statusState === 'post') {
      const biggerScore = biggerThreat === awayName ? aScore : hScore;
      const underScore = underdog === awayName ? aScore : hScore;

      if (underScore > biggerScore) {
        verdict = 'GOOD FOR BUFFALO';
        impactClass = 'good';
        why = `${underdog} beat ${biggerThreat}, pulling Buffalo further ahead in the division.`;
      } else {
        verdict = 'BAD FOR BUFFALO';
        impactClass = 'bad';
        why = `${biggerThreat} win keeps division pressure on the Bills.`;
      }
    } else {
      verdict = 'AFC EAST WATCH';
      impactClass = 'bad';
    }
  } else if (!billsDivClinched && hasChiefs && (isAwayEast || isHomeEast)) {
    const rival = isAwayEast ? awayName : homeName;
    const rivalMetric = isAwayEast ? awayMetric : homeMetric;
    if (rivalMetric.pct >= 0.45) {
      target = `Root for Kansas City Chiefs`;
      why = `AFC East division title takes precedence: A ${rival} loss widens Buffalo's division lead.`;
    } else {
      target = `Root for ${rival}`;
      why = `With ${rival} buried in the standings, a Chiefs loss directly boosts Buffalo's #1 AFC seed odds.`;
    }

    if (isFinalTie) {
      verdict = 'TIED';
      impactClass = 'neutral';
      why = `${awayName} and ${homeName} finished tied (${awayScore}-${homeScore}), splitting the standings impact.`;
    } else if (statusState === 'post') {
      const rivalScore = rival === awayName ? aScore : hScore;
      const kcScore = rival === awayName ? hScore : aScore;
      const wantedKc = rivalMetric.pct >= 0.45;
      const goodOutcome = wantedKc ? (kcScore > rivalScore) : (rivalScore > kcScore);

      if (goodOutcome) {
        verdict = 'GOOD FOR BUFFALO';
        impactClass = 'good';
        why = wantedKc
          ? `Kansas City defeated ${rival}, protecting Buffalo's lead in the AFC East.`
          : `${rival} upset Kansas City, boosting Buffalo's path to the AFC #1 seed.`;
      } else {
        verdict = 'BAD FOR BUFFALO';
        impactClass = 'bad';
        why = wantedKc
          ? `${rival} won, keeping division pressure on the Bills.`
          : `Kansas City won, maintaining pressure in the AFC #1 seed race.`;
      }
    } else {
      verdict = 'AFC EAST WATCH';
      impactClass = 'bad';
    }
  } else if (!billsDivClinched && (isAwayEast || isHomeEast)) {
    const rival = isAwayEast ? awayName : homeName;
    const opponent = isAwayEast ? homeName : awayName;

    target = `Root for ${opponent}`;
    why = `${rival} loss suppresses division pressure in the AFC East standings.`;

    if (isFinalTie) {
      verdict = 'TIED';
      impactClass = 'neutral';
      why = `${awayName} and ${homeName} finished tied (${awayScore}-${homeScore}), splitting the AFC East standings impact.`;
    } else if (statusState === 'post') {
      const rivalScore = rival === awayName ? aScore : hScore;
      const oppScore = rival === awayName ? hScore : aScore;

      if (rivalScore > oppScore) {
        verdict = 'BAD FOR BUFFALO';
        impactClass = 'bad';
        why = `${rival} win keeps pressure on Buffalo's AFC East lead.`;
      } else {
        verdict = 'GOOD FOR BUFFALO';
        impactClass = 'good';
        why = `${rival} dropped a game, widening Buffalo's division lead.`;
      }
    } else {
      verdict = 'AFC EAST WATCH';
      impactClass = 'bad';
    }
  } else if (isAwayAfc && isHomeAfc) {
    const awayHigher = awayMetric.pct > homeMetric.pct || (awayMetric.pct === homeMetric.pct && awayMetric.wins >= homeMetric.wins);
    const contender = awayHigher ? awayName : homeName;
    const opponent = contender === awayName ? homeName : awayName;

    target = `Root for ${opponent}`;
    why = billsDivClinched
      ? `With AFC East clinched, a ${contender} loss boosts Buffalo's #1 AFC seed and conference tiebreakers.`
      : `A ${contender} loss knocks down the higher-standing AFC team in conference tiebreakers.`;
    verdict = billsDivClinched ? '#1 SEED WATCH' : 'SEEDING WATCH';
    impactClass = 'good';

    if (isFinalTie) {
      verdict = 'TIED';
      impactClass = 'neutral';
      why = `${awayName} and ${homeName} finished tied (${awayScore}-${homeScore}), splitting the AFC seeding impact.`;
    } else if (statusState === 'post') {
      const contScore = contender === awayName ? aScore : hScore;
      const oppScore = contender === awayName ? hScore : aScore;

      if (oppScore > contScore) {
        verdict = 'GOOD FOR BUFFALO';
        impactClass = 'good';
        why = `${opponent} defeated ${contender}, improving Buffalo's AFC seeding cushion.`;
      } else {
        verdict = 'RIVAL WIN';
        impactClass = 'neutral';
        why = `${contender} won, keeping pace in the AFC playoff picture.`;
      }
    }
  } else if (isAwayAfc || isHomeAfc) {
    const afcTeam = isAwayAfc ? awayName : homeName;
    const nfcTeam = isAwayAfc ? homeName : awayName;

    target = `Root for ${nfcTeam}`;
    why = billsDivClinched
      ? `With AFC East clinched, an NFC win over ${afcTeam} strengthens Buffalo's #1 AFC seed position.`
      : `An NFC win over ${afcTeam} hands an AFC team a loss without adding a win to the AFC standings pool.`;
    verdict = billsDivClinched ? '#1 SEED WATCH' : 'SEEDING WATCH';
    impactClass = 'good';

    if (isFinalTie) {
      verdict = 'TIED';
      impactClass = 'neutral';
      why = `${awayName} and ${homeName} finished tied (${awayScore}-${homeScore}), leaving ${afcTeam} with a half-game split.`;
    } else if (statusState === 'post') {
      const afcScore = afcTeam === awayName ? aScore : hScore;
      const nfcScore = afcTeam === awayName ? hScore : aScore;

      if (nfcScore > afcScore) {
        verdict = 'GOOD FOR BUFFALO';
        impactClass = 'good';
        why = `${nfcTeam} defeated ${afcTeam}, knocking an AFC rival down a game in conference standings.`;
      } else {
        verdict = 'RIVAL WIN';
        impactClass = 'neutral';
        why = `${afcTeam} picked up an out-of-conference victory.`;
      }
    }
  }

  return { verdict, impactClass, target, why };
}

// Fetch live out-of-town scoreboard and rooting leverage tags
async function fetchNflScoreboard(billsDivClinchedOverride = null) {
  const outOfTownGames = [];
  let fetchedFromApi = false;
  try {
    const [res, standingsRes] = await Promise.all([
      fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard'),
      fetch('https://site.web.api.espn.com/apis/v2/sports/football/nfl/standings').catch(() => null)
    ]);
    if (!res.ok) {
      Object.defineProperty(outOfTownGames, '_fromApi', { value: false, enumerable: false });
      return outOfTownGames;
    }
    fetchedFromApi = true;
    const data = await res.json();
    const events = data.events || [];

    const nflStandingsMap = new Map();
    let espnBillsDivClinched = false;
    if (standingsRes && standingsRes.ok) {
      try {
        const standData = await standingsRes.json();
        function extractTeams(node) {
          if (node.standings?.entries) {
            node.standings.entries.forEach(entry => {
              const wlt = entry.stats?.find(s => s.name === 'overall')?.displayValue || '';
              const rawStreak = (entry.stats?.find(s => s.name === 'streak')?.displayValue || '').trim();
              const streak = rawStreak && !/^[-—]$/.test(rawStreak) ? rawStreak : '';
              const recStr = streak ? `${wlt}, ${streak}` : wlt;
              const name = entry.team?.displayName;
              const short = entry.team?.shortDisplayName;
              const tName = entry.team?.name;
              const id = entry.team?.id;
              if (String(id) === '2') {
                const clincher = String(entry.stats?.find(s => s.name === 'clincher')?.displayValue || '').trim().toLowerCase();
                if (['y', 'z', '*'].includes(clincher)) espnBillsDivClinched = true;
              }
              if (name) nflStandingsMap.set(name.toLowerCase().trim(), recStr);
              if (short) nflStandingsMap.set(short.toLowerCase().trim(), recStr);
              if (tName) nflStandingsMap.set(tName.toLowerCase().trim(), recStr);
              if (id) nflStandingsMap.set(String(id), recStr);
            });
          }
          if (node.children) node.children.forEach(extractTeams);
        }
        extractTeams(standData);
      } catch (err) {
        console.warn('NFL standings extract warning:', err.message);
      }
    }
    const billsDivClinched = billsDivClinchedOverride !== null ? Boolean(billsDivClinchedOverride) : espnBillsDivClinched;

    function getNflRecordStr(competitor, teamName) {
      const id = competitor?.team?.id ? String(competitor.team.id) : '';
      if (id && nflStandingsMap.has(id)) return nflStandingsMap.get(id);
      const cleanName = (teamName || '').toLowerCase().trim();
      if (cleanName && nflStandingsMap.has(cleanName)) return nflStandingsMap.get(cleanName);
      if (cleanName.length >= 4) {
        for (const [k, v] of nflStandingsMap.entries()) {
          if (k.length >= 4 && !/^\d+$/.test(k) && (cleanName.includes(k) || k.includes(cleanName))) return v;
        }
      }
      const totalRec = competitor?.records?.find(r => r.type === 'total')?.summary;
      return totalRec || '';
    }

    // Ensure we capture both current results and upcoming games
    const currentWeekNum = data.week?.number;
    const seasonType = data.season?.type || 2;
    const allFinished = events.length > 0 && events.every(e => e.competitions?.[0]?.status?.type?.state === 'post');
    const allUpcoming = events.length > 0 && events.every(e => e.competitions?.[0]?.status?.type?.state === 'pre');

    let extraEvents = [];
    if (allFinished && seasonType === 2 && currentWeekNum && currentWeekNum < 18) {
      try {
        const nextWeekRes = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?week=${currentWeekNum + 1}&seasontype=2`);
        if (nextWeekRes.ok) {
          const nextWeekData = await nextWeekRes.json();
          extraEvents = nextWeekData.events || [];
        }
      } catch (e) {
        console.warn('Next week fetch fallback:', e.message);
      }
    } else if (allUpcoming && seasonType === 2 && currentWeekNum && currentWeekNum > 1 && currentWeekNum <= 18) {
      try {
        const prevWeekRes = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?week=${currentWeekNum - 1}&seasontype=2`);
        if (prevWeekRes.ok) {
          const prevWeekData = await prevWeekRes.json();
          extraEvents = prevWeekData.events || [];
        }
      } catch (e) {
        console.warn('Prev week fetch fallback:', e.message);
      }
    }

    const combinedEvents = [...events, ...extraEvents];
    const afcEastPriority = ['New England Patriots', 'Miami Dolphins', 'New York Jets'];

    function parseNflStandingMetric(recStr, fallbackIdx = 99) {
      const m = String(recStr || '').match(/(\d+)-(\d+)(?:-(\d+))?/);
      if (!m) return { wins: 0, losses: 0, pct: 0.5 - fallbackIdx * 0.01 };
      const w = parseInt(m[1], 10);
      const l = parseInt(m[2], 10);
      const t = m[3] ? parseInt(m[3], 10) : 0;
      const total = w + l + t;
      return { wins: w, losses: l, pct: total > 0 ? (w + 0.5 * t) / total : 0.5 };
    }

    for (const ev of combinedEvents) {
      const comp = ev.competitions?.[0];
      if (!comp) continue;

      const competitors = comp.competitors || [];
      const home = competitors.find(c => c.homeAway === 'home');
      const away = competitors.find(c => c.homeAway === 'away');

      if (!home || !away) continue;

      const homeName = home.team?.displayName || 'Home Team';
      const awayName = away.team?.displayName || 'Away Team';

      if (homeName.includes('Bills') || awayName.includes('Bills')) continue;

      const homeScore = home.score || '0';
      const awayScore = away.score || '0';
      const statusState = comp.status?.type?.state;
      const statusDetail = comp.status?.type?.shortDetail || 'Scheduled';
      const timeValid = comp.timeValid !== false;
      const isTbd = isNflTimeTbd(ev.date, statusDetail, timeValid);
      const broadcast = (comp.broadcasts?.[0]?.media?.shortName || comp.broadcasts?.[0]?.names?.[0] || comp.geoBroadcasts?.[0]?.media?.shortName || '').trim();

      const awayRecordStr = getNflRecordStr(away, awayName);
      const homeRecordStr = getNflRecordStr(home, homeName);
      const awayMetric = parseNflStandingMetric(awayRecordStr, afcEastPriority.indexOf(awayName));
      const homeMetric = parseNflStandingMetric(homeRecordStr, afcEastPriority.indexOf(homeName));

      const d = new Date(ev.date);
      const slotDate = d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
      const slot = isTbd
        ? `${slotDate} • TBD`
        : slotDate + ' • ' + d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true }) + ' ET';

      const { verdict, impactClass, target, why } = evaluateNflRooting({
        awayName,
        homeName,
        awayScore,
        homeScore,
        awayMetric,
        homeMetric,
        statusState,
        billsDivClinched
      });

      const stadium = await getNflStadium(homeName, comp.venue, comp.weather, ev.date);
      const broadcastDetails = getNflBroadcast(broadcast, homeName, awayName, ev.date, false, { isTbd, statusDetail, timeValid });
      const windowInfo = getNflWindow(ev.date, { isTbd, statusDetail, timeValid });

      const nflOdds = calculateNflOddsProb(comp);

      outOfTownGames.push({
        isoTime: ev.date,
        slot,
        broadcast: broadcastDetails.network,
        announcers: broadcastDetails.crew,
        venue: stadium.fullVenue,
        roof: stadium.roof,
        surface: stadium.surface,
        weather: stadium.weather,
        window: windowInfo.key,
        windowLabel: windowInfo.label,
        windowBadge: windowInfo.badge,
        statusState,
        statusDetail,
        awayName,
        awayRecord: awayRecordStr,
        awayScore,
        homeName,
        homeRecord: homeRecordStr,
        homeScore,
        homeWinChance: nflOdds.homeWinChance,
        awayWinChance: nflOdds.awayWinChance,
        verdict,
        impactClass,
        target,
        why
      });
    }

    outOfTownGames.sort((a, b) => new Date(a.isoTime) - new Date(b.isoTime));
  } catch (err) {
    console.warn('NFL Scoreboard scrape fallback:', err.message);
  }

  if (outOfTownGames.length === 0) {
    outOfTownGames.push(
      {
        isoTime: '2026-10-23T00:15:00Z',
        slot: 'Thu, Oct 22 • 8:15 PM ET',
        broadcast: 'Prime Video',
        announcers: 'Al Michaels, Kirk Herbstreit',
        venue: 'SoFi Stadium, Inglewood, CA',
        roof: 'Indoor Canopy Stadium',
        surface: 'Matrix Turf',
        weather: 'Controlled 70°F Climate',
        window: 'TNF',
        windowLabel: 'Thursday Night Football',
        windowBadge: 'Prime Video National Showcase',
        statusState: 'pre',
        statusDetail: 'Thu, Oct 22 • 8:15 PM ET',
        awayName: 'Minnesota Vikings',
        awayRecord: '5-1, L1',
        awayScore: '',
        homeName: 'Los Angeles Rams',
        homeRecord: '2-4, W1',
        homeScore: '',
        homeWinChance: 48,
        awayWinChance: 52,
        verdict: 'NFC MATCHUP',
        impactClass: 'neutral',
        target: 'Cross-Conference Showcase',
        why: 'Non-conference contest with neutral AFC postseason leverage.'
      },
      {
        isoTime: '2026-10-25T17:00:00Z',
        slot: 'Sun, Oct 25 • 1:00 PM ET',
        broadcast: 'CBS',
        announcers: 'Kevin Harlan, Trent Green',
        venue: 'Lucas Oil Stadium, Indianapolis, IN',
        roof: 'Retractable Roof (Closed)',
        surface: 'Shaw Momentum Turf',
        weather: 'Controlled 72°F Climate',
        window: 'EARLY',
        windowLabel: 'Sunday 1:00 PM ET Early Window',
        windowBadge: 'Regional CBS / FOX Lineups',
        statusState: 'pre',
        statusDetail: 'Sun, Oct 25 • 1:00 PM ET',
        awayName: 'Miami Dolphins',
        awayRecord: '2-4, L1',
        awayScore: '',
        homeName: 'Indianapolis Colts',
        homeRecord: '4-3, W1',
        homeScore: '',
        homeWinChance: 56,
        awayWinChance: 44,
        verdict: 'DIVISION SUPPRESSION',
        impactClass: 'good',
        target: 'Root for Colts Win',
        why: 'A Miami Dolphins loss widens Buffalo\'s division lead in the AFC East standings.'
      },
      {
        isoTime: '2026-10-25T17:00:00Z',
        slot: 'Sun, Oct 25 • 1:00 PM ET',
        broadcast: 'CBS',
        announcers: 'Ian Eagle, Charles Davis',
        venue: 'Acrisure Stadium, Pittsburgh, PA',
        roof: 'Open-Air Stadium',
        surface: 'Natural Kentucky Bluegrass',
        weather: '52°F, 11mph Wind, 20% PoP',
        window: 'EARLY',
        windowLabel: 'Sunday 1:00 PM ET Early Window',
        windowBadge: 'Regional CBS / FOX Lineups',
        statusState: 'pre',
        statusDetail: 'Sun, Oct 25 • 1:00 PM ET',
        awayName: 'New York Jets',
        awayRecord: '2-5, L4',
        awayScore: '',
        homeName: 'Pittsburgh Steelers',
        homeRecord: '5-2, W2',
        homeScore: '',
        homeWinChance: 54,
        awayWinChance: 46,
        verdict: 'AFC EAST WATCH',
        impactClass: 'good',
        target: 'Root for Steelers Win',
        why: 'Keeps New York trailing Buffalo in division win percentage and conference tiebreakers.'
      },
      {
        isoTime: '2026-10-25T20:25:00Z',
        slot: 'Sun, Oct 25 • 4:25 PM ET',
        broadcast: 'CBS',
        announcers: 'Jim Nantz, Tony Romo',
        venue: "Levi's Stadium, Santa Clara, CA",
        roof: 'Open-Air Stadium',
        surface: 'Natural Bermuda Grass',
        weather: '68°F, 7mph Wind, 0% PoP',
        window: 'LATE',
        windowLabel: 'Sunday 4:25 PM ET National Window',
        windowBadge: "America's Game of the Week",
        statusState: 'pre',
        statusDetail: 'Sun, Oct 25 • 4:25 PM ET',
        awayName: 'Kansas City Chiefs',
        awayRecord: '6-0, W6',
        awayScore: '',
        homeName: 'San Francisco 49ers',
        homeRecord: '3-4, L1',
        homeScore: '',
        homeWinChance: 51,
        awayWinChance: 49,
        verdict: '#1 SEED LEVERAGE',
        impactClass: 'good',
        target: 'Root for 49ers Win',
        why: 'Chiefs loss directly boosts Buffalo\'s probability for the AFC #1 seed and lone first-round playoff bye.'
      },
      {
        isoTime: '2026-10-26T00:20:00Z',
        slot: 'Sun, Oct 25 • 8:20 PM ET',
        broadcast: 'NBC',
        announcers: 'Mike Tirico, Cris Collinsworth',
        venue: 'Empower Field at Mile High, Denver, CO',
        roof: 'Open-Air Stadium',
        surface: 'Natural Kentucky Bluegrass',
        weather: '52°F, 9mph Wind, 0% PoP',
        window: 'SNF',
        windowLabel: 'Sunday Night Football',
        windowBadge: 'NBC National Primetime',
        statusState: 'pre',
        statusDetail: 'Sun, Oct 25 • 8:20 PM ET',
        awayName: 'Los Angeles Chargers',
        awayRecord: '3-3, L1',
        awayScore: '',
        homeName: 'Denver Broncos',
        homeRecord: '4-3, W1',
        homeScore: '',
        homeWinChance: 46,
        awayWinChance: 54,
        verdict: 'WILD CARD LEVERAGE',
        impactClass: 'warning',
        target: 'Root for Chargers Win',
        why: 'Separates the AFC Wild Card tier and maintains Buffalo\'s buffer in conference standings.'
      },
      {
        isoTime: '2026-10-27T00:15:00Z',
        slot: 'Mon, Oct 26 • 8:15 PM ET',
        broadcast: 'ESPN',
        announcers: 'Joe Buck, Troy Aikman',
        venue: 'Raymond James Stadium, Tampa, FL',
        roof: 'Open-Air Stadium',
        surface: 'Natural Bermuda Grass',
        weather: '78°F, 6mph Wind, 15% PoP',
        window: 'MNF',
        windowLabel: 'Monday Night Football',
        windowBadge: 'ESPN National Primetime',
        statusState: 'pre',
        statusDetail: 'Mon, Oct 26 • 8:15 PM ET',
        awayName: 'Baltimore Ravens',
        awayScore: '',
        homeName: 'Tampa Bay Buccaneers',
        homeScore: '',
        homeWinChance: 47,
        awayWinChance: 53,
        verdict: 'CONFERENCE TIEBREAKER',
        impactClass: 'good',
        target: 'Root for Buccaneers Win',
        why: 'NFC win over an AFC playoff contender suppresses Baltimore in conference record tiebreaker math.'
      }
    );
  }
  Object.defineProperty(outOfTownGames, '_fromApi', { value: fetchedFromApi, enumerable: false });
  return outOfTownGames;
}

// NHL Arena, Broadcast, and Window Metadata Helpers
const NHL_ARENA_DATABASE = [
  { aliases: ['Sabres', 'Buffalo', 'BUF', 'Buffalo Sabres'], venue: 'KeyBank Center', city: 'Buffalo, NY' },
  { aliases: ['Panthers', 'Florida', 'FLA', 'Florida Panthers'], venue: 'Amerant Bank Arena', city: 'Sunrise, FL' },
  { aliases: ['Lightning', 'Tampa Bay', 'Tampa', 'TBL', 'Tampa Bay Lightning'], venue: 'Benchmark International Arena', city: 'Tampa, FL' },
  { aliases: ['Bruins', 'Boston', 'BOS', 'Boston Bruins'], venue: 'TD Garden', city: 'Boston, MA' },
  { aliases: ['Maple Leafs', 'Leafs', 'Toronto', 'TOR', 'Toronto Maple Leafs'], venue: 'Scotiabank Arena', city: 'Toronto, ON' },
  { aliases: ['Canadiens', 'Montreal', 'Montréal', 'MTL', 'Montreal Canadiens'], venue: 'Bell Centre', city: 'Montreal, QC' },
  { aliases: ['Senators', 'Sens', 'Ottawa', 'OTT', 'Ottawa Senators'], venue: 'Canadian Tire Centre', city: 'Ottawa, ON' },
  { aliases: ['Red Wings', 'Detroit', 'DET', 'Detroit Red Wings'], venue: 'Little Caesars Arena', city: 'Detroit, MI' },
  { aliases: ['Rangers', 'NY Rangers', 'New York Rangers', 'NYR'], venue: 'Madison Square Garden', city: 'New York, NY' },
  { aliases: ['Islanders', 'NY Islanders', 'New York Islanders', 'NYI'], venue: 'UBS Arena', city: 'Elmont, NY' },
  { aliases: ['Devils', 'New Jersey', 'NJD', 'New Jersey Devils'], venue: 'Prudential Center', city: 'Newark, NJ' },
  { aliases: ['Flyers', 'Philadelphia', 'PHI', 'Philadelphia Flyers'], venue: 'Xfinity Mobile Arena', city: 'Philadelphia, PA' },
  { aliases: ['Penguins', 'Pittsburgh', 'PIT', 'Pittsburgh Penguins'], venue: 'PPG Paints Arena', city: 'Pittsburgh, PA' },
  { aliases: ['Capitals', 'Washington', 'WSH', 'Washington Capitals'], venue: 'Capital One Arena', city: 'Washington, DC' },
  { aliases: ['Hurricanes', 'Carolina', 'CAR', 'Carolina Hurricanes'], venue: 'Lenovo Center', city: 'Raleigh, NC' },
  { aliases: ['Blue Jackets', 'Columbus', 'CBJ', 'Columbus Blue Jackets'], venue: 'Nationwide Arena', city: 'Columbus, OH' },
  { aliases: ['Blackhawks', 'Chicago', 'CHI', 'Chicago Blackhawks'], venue: 'United Center', city: 'Chicago, IL' },
  { aliases: ['Avalanche', 'Colorado', 'COL', 'Colorado Avalanche'], venue: 'Ball Arena', city: 'Denver, CO' },
  { aliases: ['Stars', 'Dallas', 'DAL', 'Dallas Stars'], venue: 'American Airlines Center', city: 'Dallas, TX' },
  { aliases: ['Wild', 'Minnesota', 'MIN', 'Minnesota Wild'], venue: 'Xcel Energy Center', city: 'St. Paul, MN' },
  { aliases: ['Predators', 'Nashville', 'NSH', 'Nashville Predators'], venue: 'Bridgestone Arena', city: 'Nashville, TN' },
  { aliases: ['Blues', 'St. Louis', 'Saint Louis', 'STL', 'St. Louis Blues'], venue: 'Enterprise Center', city: 'St. Louis, MO' },
  { aliases: ['Jets', 'Winnipeg', 'WPG', 'Winnipeg Jets'], venue: 'Canada Life Centre', city: 'Winnipeg, MB' },
  { aliases: ['Mammoth', 'Utah Mammoth', 'Utah', 'UTA', 'Utah Hockey Club'], venue: 'Delta Center', city: 'Salt Lake City, UT' },
  { aliases: ['Ducks', 'Anaheim', 'ANA', 'Anaheim Ducks'], venue: 'Honda Center', city: 'Anaheim, CA' },
  { aliases: ['Flames', 'Calgary', 'CGY', 'Calgary Flames'], venue: 'Scotiabank Saddledome', city: 'Calgary, AB' },
  { aliases: ['Oilers', 'Edmonton', 'EDM', 'Edmonton Oilers'], venue: 'Rogers Place', city: 'Edmonton, AB' },
  { aliases: ['Kings', 'Los Angeles', 'LA Kings', 'LAK', 'Los Angeles Kings'], venue: 'Crypto.com Arena', city: 'Los Angeles, CA' },
  { aliases: ['Sharks', 'San Jose', 'SJS', 'San Jose Sharks'], venue: 'SAP Center', city: 'San Jose, CA' },
  { aliases: ['Kraken', 'Seattle', 'SEA', 'Seattle Kraken'], venue: 'Climate Pledge Arena', city: 'Seattle, WA' },
  { aliases: ['Canucks', 'Vancouver', 'VAN', 'Vancouver Canucks'], venue: 'Rogers Arena', city: 'Vancouver, BC' },
  { aliases: ['Golden Knights', 'Vegas', 'VGK', 'Vegas Golden Knights'], venue: 'T-Mobile Arena', city: 'Las Vegas, NV' }
];

const NHL_ARENAS = Object.fromEntries(
  NHL_ARENA_DATABASE.map(item => [item.aliases[0], { venue: item.venue, city: item.city }])
);

function getNhlArena(homeName) {
  if (!homeName) return { venue: 'NHL Arena', city: '' };
  const raw = String(homeName).trim();
  const lower = raw.toLowerCase();

  if (lower.includes('islander') || raw.toUpperCase() === 'NYI') {
    return { venue: 'UBS Arena', city: 'Elmont, NY' };
  }
  if (lower.includes('ranger') || raw.toUpperCase() === 'NYR') {
    return { venue: 'Madison Square Garden', city: 'New York, NY' };
  }

  // 1. Exact match
  let found = NHL_ARENA_DATABASE.find(item =>
    item.aliases.some(alias => lower === alias.toLowerCase())
  );
  if (found) return { venue: found.venue, city: found.city };

  // 2. Contains match (length >= 4)
  found = NHL_ARENA_DATABASE.find(item =>
    item.aliases.some(alias => {
      const a = alias.toLowerCase();
      return a.length >= 4 && lower.includes(a);
    })
  );
  if (found) return { venue: found.venue, city: found.city };

  // 3. Word boundary match for short abbreviations
  const words = raw.toUpperCase().split(/[^A-Z0-9]+/);
  found = NHL_ARENA_DATABASE.find(item =>
    item.aliases.some(alias => alias.length <= 3 && words.includes(alias.toUpperCase()))
  );
  return found ? { venue: found.venue, city: found.city } : { venue: 'NHL Arena', city: '' };
}

function getNhlBroadcast(rawNet, homeName, awayName, isSabresGame = false, market = 'H') {
  const cleanRaw = (rawNet || 'ESPN+').trim();
  const net = cleanRaw.toUpperCase();
  const matchHash = ((homeName || '').length * 7 + (awayName || '').length * 13 + ((homeName || '').charCodeAt(0) || 0));
  const rsnTeam = market === 'A' ? (awayName || homeName || 'Away') : (homeName || awayName || 'Home');

  if (isSabresGame) {
    if (net.includes('TNT') || net.includes('MAX') || net.includes('TBS') || net.includes('TRU')) return { network: 'TNT', crew: 'Kenny Albert, Eddie Olczyk, Brian Boucher', tag: 'tv-tnt' };
    if (net.includes('ABC') || (net.includes('ESPN') && !net.includes('ESPN+'))) return { network: net.includes('ABC') ? 'ABC' : 'ESPN', crew: 'Sean McDonough, Ray Ferraro', tag: 'tv-espn' };
    if (net.includes('NHLN') || net.includes('NHL NET')) return { network: 'NHL Net', crew: 'E.J. Hradek, Kevin Weekes', tag: 'tv-nhln' };
    if ((net.includes('ESPN+') || net.includes('HULU')) && market === 'N') return { network: 'ESPN+ / Hulu', crew: 'Bob Wischusen, Ryan Callahan', tag: 'tv-espn' };
    return { network: 'MSG-B', crew: 'Dan Dunleavy, Rob Ray', tag: 'tv-msg' };
  }
  if (net.includes('TNT') || net.includes('MAX') || net.includes('TBS') || net.includes('TRU')) {
    const tntCrews = [
      'Kenny Albert, Eddie Olczyk, Brian Boucher',
      'Brendan Burke, Darren Pang, Jackie Redmond'
    ];
    return { network: 'TNT', crew: tntCrews[matchHash % tntCrews.length], tag: 'tv-tnt' };
  }
  if (net.includes('ABC')) return { network: 'ABC', crew: 'Sean McDonough, Ray Ferraro', tag: 'tv-espn' };
  if (net.includes('NHLN') || net.includes('NHL NET')) return { network: 'NHL Net', crew: 'E.J. Hradek, Kevin Weekes', tag: 'tv-nhln' };
  if (net.includes('ESPN+') || net.includes('HULU')) {
    const espnPlusCrews = [
      'Bob Wischusen, Kevin Weekes',
      'John Buccigross, Ryan Callahan',
      'Mike Monaco, A.J. Mleczko',
      'Roxy Bernstein, Cassie Campbell-Pascall',
      'Leah Hextall, Dominic Moore'
    ];
    return { network: 'ESPN+', crew: espnPlusCrews[matchHash % espnPlusCrews.length], tag: 'tv-espn' };
  }
  if (net.includes('ESPN')) return { network: 'ESPN', crew: 'Bob Wischusen, Ray Ferraro', tag: 'tv-espn' };
  if (net.includes('PRIME')) return { network: 'Prime Video', crew: 'John Forslund, Jody Shelley, Thomas Hickey', tag: 'tv-prime' };
  if (net === 'SNP' || net.includes('SPORTSNET PITTSBURGH')) {
    return { network: 'SportsNet Pittsburgh', crew: 'Josh Getzoff, Colby Armstrong', tag: 'tv-rsn' };
  }
  const SPORTSNET_EXACT = new Set(['SN', 'SN1', 'SN360', 'SNE', 'SNO', 'SNW', 'SNWL', 'SPORTSNET', 'CBC', 'CITY', 'CITYTV']);
  const netTokens = net.split(/[^A-Z0-9+]+/).filter(Boolean);
  const isSportsnet = netTokens.some(tok => SPORTSNET_EXACT.has(tok)) || (net.includes('SPORTSNET') && !net.includes('PITTSBURGH'));
  if (isSportsnet) {
    const snCrews = [
      'Chris Cuthbert, Craig Simpson',
      'John Bartlett, Garry Galley',
      'Rick Ball, Kelly Hrudey',
      'Harnarayan Singh, Louie DeBrusk'
    ];
    return { network: 'Sportsnet', crew: snCrews[matchHash % snCrews.length], tag: 'tv-sn' };
  }
  if (net.includes('TSN') || net.includes('RDS') || net.includes('TVAS')) {
    const tsnCrews = [
      'Gord Miller, Mike Johnson',
      'Bryan Mudryk, Frankie Corrado'
    ];
    return { network: cleanRaw.includes('TSN') ? cleanRaw : 'TSN', crew: tsnCrews[matchHash % tsnCrews.length], tag: 'tv-tsn' };
  }
  if (net.includes('NESN')) return { network: 'NESN', crew: 'Judd Sirott, Andy Brickley', tag: 'tv-nesn' };
  if (net.includes('MSG')) {
    if (rsnTeam.includes('Islanders')) return { network: 'MSGSN', crew: 'Brendan Burke, Butch Goring', tag: 'tv-msg' };
    if (rsnTeam.includes('Devils')) return { network: 'MSGSN', crew: 'Bill Spaulding, Ken Daneyko', tag: 'tv-msg' };
    if (rsnTeam.includes('Sabres')) return { network: 'MSG-B', crew: 'Dan Dunleavy, Rob Ray', tag: 'tv-msg' };
    return { network: cleanRaw, crew: 'Kenny Albert, Dave Maloney', tag: 'tv-msg' };
  }

  if (net === 'SCRIPPS' || net.includes('SCRIPPS')) {
    const rsnLower = rsnTeam.toLowerCase();
    if (rsnLower.includes('panthers') || rsnLower.includes('florida')) {
      return { network: 'Scripps Sports', crew: 'Steve Goldstein, Randy Moller', tag: 'tv-rsn' };
    }
    if (rsnLower.includes('golden knights') || rsnLower.includes('vegas')) {
      return { network: 'Scripps Sports', crew: 'Dave Goucher, Shane Hnidy', tag: 'tv-rsn' };
    }
    if (rsnLower.includes('mammoth') || rsnLower.includes('utah')) {
      return { network: 'Scripps Sports', crew: 'Matt McConnell, Dominic Moore', tag: 'tv-rsn' };
    }
    return { network: 'Scripps Sports', crew: 'Scripps Sports Broadcast Crew', tag: 'tv-rsn' };
  }

  const rsnMap = {
    'ALT': { network: 'Altitude', crew: 'Marc Moser, Mark Rycroft' },
    'ABTV': { network: 'Altitude', crew: 'Marc Moser, Mark Rycroft' },
    'CHSN': { network: 'CHSN', crew: 'Rick Ball, Darren Pang' },
    'MNMT': { network: 'Monumental', crew: 'Joe Beninati, Craig Laughlin' },
    'CARNHL': { network: 'FDSN South', crew: 'Mike Maniscalco, Tripp Tracy' },
    'HHN': { network: 'HHN', crew: 'Mike Maniscalco, Tripp Tracy' },
    'CBJNHL': { network: 'FDSN Ohio', crew: 'Steve Mears, Jody Shelley' },
    'CBJHN': { network: 'CBJHN', crew: 'Steve Mears, Jody Shelley' },
    'FDSNOH': { network: 'FDSN Ohio', crew: 'Steve Mears, Jody Shelley' },
    'FDSNSW': { network: 'FDSN Southwest', crew: 'Josh Bogorad, Daryl Reaugh' },
    'FDSNDET': { network: 'FDSN Detroit', crew: 'Ken Daniels, Mickey Redmond' },
    'FDSNWI': { network: 'FDSN North', crew: 'Anthony LaPanta, Ryan Carter' },
    'FDSNNO': { network: 'FDSN North', crew: 'Anthony LaPanta, Ryan Carter' },
    'FDSNSO': { network: 'FDSN South', crew: 'Willy Daunic, Chris Mason' },
    'FDSNFL': { network: 'FDSN Sun', crew: 'Dave Randorf, Brian Engblom' },
    'FDSNSUN': { network: 'FDSN Sun', crew: 'Dave Randorf, Brian Engblom' },
    'THE SPOT': { network: 'The Spot (WXPX)', crew: 'Dave Randorf, Brian Engblom' },
    'STLNHL': { network: 'FDSN Midwest', crew: 'John Kelly, Jamie Rivers' },
    'FDSNMW': { network: 'FDSN Midwest', crew: 'John Kelly, Jamie Rivers' },
    'FDSNW': { network: 'FDSN West', crew: 'Nick Nickson, Jim Fox' },
    'NBCSCA': { network: 'NBCS California', crew: 'Randy Hahn, Bret Hedican' },
    'NBCSP': { network: 'NBCS Philadelphia', crew: 'Jim Jackson, Keith Jones' },
    'SNP': { network: 'SportsNet Pittsburgh', crew: 'Josh Getzoff, Colby Armstrong' },
    'VICTORY+': { network: 'Victory+', crew: 'Josh Bogorad, Daryl Reaugh' },
    'KCOP': { network: 'Victory+ / KCOP', crew: 'John Ahlers, Brian Hayward' },
    'FOXLA+': { network: 'Victory+ / KCOP', crew: 'John Ahlers, Brian Hayward' },
    'KHN': { network: 'KHN / KONG', crew: 'John Forslund, JT Brown, Eddie Olczyk' },
    'KONG': { network: 'KHN / KONG', crew: 'John Forslund, JT Brown, Eddie Olczyk' },
    'MAMMOTH+': { network: 'Utah16 / Mammoth+', crew: 'Matt McConnell, Dominic Moore' },
    'SEG+': { network: 'Utah16 / SEG+', crew: 'Matt McConnell, Dominic Moore' }
  };
  if (rsnMap[net]) {
    return { network: rsnMap[net].network, crew: rsnMap[net].crew, tag: 'tv-rsn' };
  }
  return { network: cleanRaw || 'TV', crew: `${rsnTeam} Regional Broadcast Crew`, tag: 'tv-rsn' };
}

function getNhlWindow(isoTime) {
  const dt = new Date(isoTime);
  const day = dt.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
  
  if (day === 'Wed') return { key: 'WED', label: 'Wednesday Night Hockey Showcase', badge: 'TNT / Max / National Slate', order: 1 };
  if (day === 'Thu') return { key: 'THU', label: 'Thursday Prime NHL Slate', badge: 'ESPN+ / RSN Lineups', order: 2 };
  if (day === 'Fri') return { key: 'FRI', label: 'Friday Night NHL Matchups', badge: 'Regional & Streaming Lineup', order: 3 };
  if (day === 'Sat') return { key: 'SAT', label: 'Hockey Night in Canada & Saturday National', badge: 'CBC / Sportsnet / NHL Network', order: 4 };
  if (day === 'Sun') return { key: 'SUN', label: 'Sunday NHL Showcase Slate', badge: 'National & Matinee Window', order: 5 };
  if (day === 'Mon') return { key: 'MON', label: 'Monday Night NHL Action', badge: 'Early Week Matchups', order: 6 };
  return { key: 'TUE', label: 'Tuesday Night NHL Slate', badge: 'Frozen Frenzy / Regional Lineups', order: 7 };
}

// Fetch full weekly out-of-town NHL scoreboard and rooting leverage tags
async function fetchNhlScoreboard() {
  const outOfTownGames = [];
  const rawGamesMap = new Map();

  const atlanticPriority = [
    'Florida Panthers', 'Tampa Bay Lightning', 'Boston Bruins', 'Toronto Maple Leafs',
    'Ottawa Senators', 'Detroit Red Wings', 'Montreal Canadiens'
  ];
  const metroContenders = [
    'Carolina Hurricanes', 'New Jersey Devils', 'New York Rangers', 'New York Islanders',
    'Washington Capitals', 'Philadelphia Flyers', 'Pittsburgh Penguins', 'Columbus Blue Jackets'
  ];

  function normalizeName(name) {
    if (!name) return '';
    return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }

  try {
    const now = new Date();
    // Look back 2 days in America/New_York to capture recently completed results for the current weekly cycle
    const past = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    const pastStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(past);

    const [nowRes, pastRes, espnRes, standingsRes] = await Promise.allSettled([
      fetch('https://api-web.nhle.com/v1/schedule/now'),
      fetch(`https://api-web.nhle.com/v1/schedule/${pastStr}`),
      fetch('https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard'),
      fetch('https://api-web.nhle.com/v1/standings/now')
    ]);

    const standingsMap = new Map();
    const nhlRecordsMap = new Map();
    if (standingsRes.status === 'fulfilled' && standingsRes.value.ok) {
      try {
        const standingsData = await standingsRes.value.json();
        (standingsData.standings || []).forEach(t => {
          const ptPct = t.pointPctg ?? (t.gamesPlayed ? (t.points ?? 0) / (t.gamesPlayed * 2) : 0.50);
          if (t.teamName?.default) standingsMap.set(normalizeName(t.teamName.default), ptPct);
          if (t.teamCommonName?.default) standingsMap.set(normalizeName(t.teamCommonName.default), ptPct);
          if (t.teamAbbrev?.default) standingsMap.set(t.teamAbbrev.default, ptPct);

          const rec = `${t.wins}-${t.losses}-${t.otLosses}`;
          const streak = t.streakCode ? `${t.streakCode}${t.streakCount || ''}` : '';
          const recStr = streak ? `${rec}, ${streak}` : rec;
          const full = `${t.placeName?.default || t.teamName?.default || ''} ${t.teamCommonName?.default || ''}`.trim();
          if (full) nhlRecordsMap.set(normalizeName(full).toLowerCase(), recStr);
          if (t.teamCommonName?.default) nhlRecordsMap.set(normalizeName(t.teamCommonName.default).toLowerCase(), recStr);
          if (t.teamName?.default) nhlRecordsMap.set(normalizeName(t.teamName.default).toLowerCase(), recStr);
          if (t.teamAbbrev?.default) nhlRecordsMap.set(t.teamAbbrev.default.toLowerCase(), recStr);
        });
      } catch (err) {
        console.warn('NHL standings map build warning:', err.message);
      }
    }

    function getNhlRecordStr(teamName, comp) {
      const cleanName = normalizeName(teamName || '').toLowerCase().trim();
      if (cleanName && nhlRecordsMap.has(cleanName)) return nhlRecordsMap.get(cleanName);
      if (cleanName.length >= 4) {
        for (const [k, v] of nhlRecordsMap.entries()) {
          if (k.length >= 4 && (cleanName.includes(k) || k.includes(cleanName))) return v;
        }
      }
      const totalRec = comp?.records?.[0]?.summary;
      return totalRec || '';
    }

    const CANADIAN_NHL_ABBREVS = new Set(['TOR', 'MTL', 'OTT', 'WPG', 'CGY', 'EDM', 'VAN']);

    function processNhlScheduleData(data) {
      if (!data?.gameWeek) return;
      for (const week of data.gameWeek) {
        for (const g of (week.games || [])) {
          const awayRaw = `${g.awayTeam?.placeName?.default || ''} ${g.awayTeam?.commonName?.default || ''}`.trim() || g.awayTeam?.abbrev;
          const homeRaw = `${g.homeTeam?.placeName?.default || ''} ${g.homeTeam?.commonName?.default || ''}`.trim() || g.homeTeam?.abbrev;
          const awayName = normalizeName(awayRaw);
          const homeName = normalizeName(homeRaw);

          if (awayName.includes('Sabres') || homeName.includes('Sabres')) continue;

          const gameDate = g.startTimeUTC
            ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(g.startTimeUTC))
            : week.date;
          const key = `${gameDate}_${g.awayTeam?.abbrev}_${g.homeTeam?.abbrev}`;

          let statusState = 'pre';
          let statusDetail = 'Scheduled';
          const st = g.gameState;
          if (st === 'FINAL' || st === 'OFF') {
            statusState = 'post';
            const isOT = g.periodDescriptor?.periodType === 'OT';
            const isSO = g.periodDescriptor?.periodType === 'SO';
            statusDetail = isSO ? 'Final/SO' : isOT ? 'Final/OT' : 'Final';
          } else if (st === 'LIVE' || st === 'CRIT') {
            statusState = 'in';
            statusDetail = `Period ${g.periodDescriptor?.number || 1}`;
          }

          const broadcasts = Array.isArray(g.tvBroadcasts) ? g.tvBroadcasts : [];
          const hasCanadianTeam = CANADIAN_NHL_ABBREVS.has(g.homeTeam?.abbrev) || CANADIAN_NHL_ABBREVS.has(g.awayTeam?.abbrev);
          const usNat = broadcasts.find(b => b.market === 'N' && b.countryCode === 'US');
          const caNat = broadcasts.find(b => b.market === 'N' && b.countryCode === 'CA' && !String(b.network || '').toUpperCase().includes('TVAS'));
          const homeBc = broadcasts.find(b => b.market === 'H');
          const awayBc = broadcasts.find(b => b.market === 'A');
          const chosenBc = hasCanadianTeam
            ? (usNat || caNat || homeBc || awayBc || broadcasts[0])
            : (usNat || homeBc || awayBc || caNat || broadcasts[0]);
          const tvNet = chosenBc?.network || 'ESPN+';
          const tvMarket = chosenBc?.market || 'H';

          const d = new Date(g.startTimeUTC);
          const slot = d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' }) +
            ' • ' + d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true }) + ' ET';

          rawGamesMap.set(key, {
            id: g.id,
            isoTime: g.startTimeUTC,
            slot,
            awayName,
            homeName,
            awayScore: g.awayTeam?.score !== undefined ? String(g.awayTeam.score) : '',
            homeScore: g.homeTeam?.score !== undefined ? String(g.homeTeam.score) : '',
            statusState,
            statusDetail,
            broadcast: tvNet,
            broadcastMarket: tvMarket,
            venue: g.venue?.default || ''
          });
        }
      }
    }

    if (pastRes.status === 'fulfilled' && pastRes.value.ok) {
      processNhlScheduleData(await pastRes.value.json());
    }
    if (nowRes.status === 'fulfilled' && nowRes.value.ok) {
      processNhlScheduleData(await nowRes.value.json());
    }

    // Overlay real-time live ESPN status/scores for today's games
    if (espnRes.status === 'fulfilled' && espnRes.value.ok) {
      try {
        const espnData = await espnRes.value.json();
        for (const ev of (espnData.events || [])) {
          const comp = ev.competitions?.[0];
          if (!comp) continue;
          const h = comp.competitors?.find(c => c.homeAway === 'home');
          const a = comp.competitors?.find(c => c.homeAway === 'away');
          if (!h || !a) continue;
          const hName = normalizeName(h.team?.displayName);
          const aName = normalizeName(a.team?.displayName);
          if (hName.includes('Sabres') || aName.includes('Sabres')) continue;

          const evTimeMs = new Date(ev.date).getTime();
          let found = null;
          for (const [k, g] of rawGamesMap.entries()) {
            const gTimeMs = new Date(g.isoTime).getTime();
            const withinOneDay = !isNaN(evTimeMs) && !isNaN(gTimeMs) && Math.abs(evTimeMs - gTimeMs) <= 24 * 60 * 60 * 1000;
            if (withinOneDay &&
                (g.homeName.includes(hName) || hName.includes(g.homeName)) &&
                (g.awayName.includes(aName) || aName.includes(g.awayName))) {
              found = g;
              break;
            }
          }

          const espnState = comp.status?.type?.state;
          const espnDetail = comp.status?.type?.shortDetail || 'LIVE';
          const espnBroadcast = comp.broadcasts?.[0]?.names?.[0];

          if (found) {
            found.statusState = espnState;
            found.statusDetail = espnDetail;
            found.espnComp = comp;
            if (h.score !== undefined) found.homeScore = String(h.score);
            if (a.score !== undefined) found.awayScore = String(a.score);
            const upperEspnBc = String(espnBroadcast || '').toUpperCase();
            const isEspnUsNational = ['ABC', 'ESPN', 'TNT', 'TBS', 'TRU', 'NHLN', 'NHL NET'].some(n => upperEspnBc === n || upperEspnBc.startsWith(n + ' '));
            if (espnBroadcast && (!found.broadcast || found.broadcast === 'ESPN+' || isEspnUsNational)) {
              found.broadcast = espnBroadcast;
              if (isEspnUsNational) found.broadcastMarket = 'N';
            }
          } else {
            const d = new Date(ev.date);
            const slot = d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' }) +
              ' • ' + d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true }) + ' ET';
            rawGamesMap.set(`espn_${ev.id}`, {
              id: ev.id,
              isoTime: ev.date,
              slot,
              awayName: aName,
              homeName: hName,
              awayScore: a.score !== undefined ? String(a.score) : '',
              homeScore: h.score !== undefined ? String(h.score) : '',
              statusState: espnState,
              statusDetail: espnDetail,
              broadcast: espnBroadcast || 'TV',
              venue: comp.venue?.fullName || ''
            });
          }
        }
      } catch (e) {
        console.warn('ESPN scoreboard overlay fallback:', e.message);
      }
    }

    function getNhlStandingPct(teamName, recStr, fallbackIdx = 50) {
      let pct = standingsMap?.get(teamName);
      if (pct === undefined && standingsMap) {
        for (const [key, val] of standingsMap.entries()) {
          if ((teamName || '').includes(key) || key.includes(teamName || '')) {
            pct = val;
            break;
          }
        }
      }
      if (pct !== undefined) return pct;
      const m = String(recStr || '').match(/(\d+)-(\d+)-(\d+)/);
      if (m) {
        const w = parseInt(m[1], 10);
        const l = parseInt(m[2], 10);
        const otl = parseInt(m[3], 10);
        const gp = w + l + otl;
        if (gp > 0) return (w * 2 + otl) / (gp * 2);
      }
      return 0.55 - (fallbackIdx >= 0 ? fallbackIdx * 0.01 : 0);
    }

    // Calculate rooting verdicts and impact analysis for every matchup
    for (const g of rawGamesMap.values()) {
      const { awayName, homeName, awayScore, homeScore, statusState, statusDetail } = g;
      const matchesTeam = (name, list) => list.some(t => (name || '').toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes((name || '').toLowerCase()));
      const isAwayAtlantic = matchesTeam(awayName, atlanticPriority);
      const isHomeAtlantic = matchesTeam(homeName, atlanticPriority);
      const isAwayMetro = matchesTeam(awayName, metroContenders);
      const isHomeMetro = matchesTeam(homeName, metroContenders);
      const isOvertime = statusDetail.includes('OT') || statusDetail.includes('SO');

      // Filter out Western vs Western matchups during regular season (until playoffs)
      const isEastRelevant = isAwayAtlantic || isHomeAtlantic || isAwayMetro || isHomeMetro;
      if (!isEastRelevant) {
        continue;
      }

      const awayRecordStr = getNhlRecordStr(awayName, g.espnComp?.competitors?.find(c => c.homeAway === 'away'));
      const homeRecordStr = getNhlRecordStr(homeName, g.espnComp?.competitors?.find(c => c.homeAway === 'home'));
      const awayPct = getNhlStandingPct(awayName, awayRecordStr, atlanticPriority.indexOf(awayName));
      const homePct = getNhlStandingPct(homeName, homeRecordStr, atlanticPriority.indexOf(homeName));

      let verdict = 'NEUTRAL';
      let impactClass = 'neutral';
      let target = 'Neutral Matchup';
      let why = 'Non-conference or cross-division matchup with minimal Sabres playoff leverage.';

      if (isAwayAtlantic && isHomeAtlantic) {
        const biggerThreat = awayPct >= homePct ? awayName : homeName;
        const underdog = biggerThreat === awayName ? homeName : awayName;

        target = `Root for ${underdog} in Regulation`;
        why = `A regulation loss leaves higher-standing ${biggerThreat} with 0 points in the Atlantic race.`;

        if (statusState === 'post') {
          if (isOvertime) {
            verdict = '3-POINT GAME CONCEDED';
            impactClass = 'warning';
            why = `Overtime handed 3 total points to Atlantic rivals. Neither team walked away empty-handed.`;
          } else {
            const biggerScore = biggerThreat === awayName ? parseInt(awayScore) : parseInt(homeScore);
            const underScore = underdog === awayName ? parseInt(awayScore) : parseInt(homeScore);
            if (underScore > biggerScore) {
              verdict = 'REGULATION LOSS';
              impactClass = 'good';
              why = `${underdog} defeated ${biggerThreat} in regulation, keeping them at 0 points.`;
            } else {
              verdict = 'RIVAL WIN';
              impactClass = 'bad';
              why = `${biggerThreat} won in regulation, collecting 2 points in the division chase.`;
            }
          }
        } else {
          verdict = 'ATLANTIC WATCH';
          impactClass = 'warning';
        }
      } else if (isAwayAtlantic || isHomeAtlantic) {
        const rival = isAwayAtlantic ? awayName : homeName;
        const opponent = isAwayAtlantic ? homeName : awayName;

        target = `Root for ${opponent} in Regulation`;
        why = `A regulation loss leaves ${rival} with 0 standings points in the Atlantic Division.`;

        if (statusState === 'post') {
          const rivalScore = rival === awayName ? parseInt(awayScore) : parseInt(homeScore);
          const oppScore = rival === awayName ? parseInt(homeScore) : parseInt(awayScore);
          const rivalWon = rivalScore > oppScore;

          if (isOvertime) {
            if (rivalWon) {
              verdict = 'BAD: RIVAL OT WIN';
              impactClass = 'bad';
              why = `${rival} collected 2 standings points in overtime.`;
            } else {
              verdict = 'RIVAL STOLE OT POINT';
              impactClass = 'warning';
              why = `${opponent} won in overtime, but ${rival} salvaged a loser point.`;
            }
          } else {
            if (!rivalWon) {
              verdict = 'GOOD FOR BUFFALO';
              impactClass = 'good';
              why = `${opponent} handed ${rival} a regulation loss, keeping them at 0 points.`;
            } else {
              verdict = 'BAD FOR BUFFALO';
              impactClass = 'bad';
              why = `${rival} collected 2 standings points in the Atlantic race.`;
            }
          }
        } else {
          verdict = 'ATLANTIC WATCH';
          impactClass = 'warning';
        }
      } else if (isAwayMetro || isHomeMetro) {
        let metroRival;
        let opponent;
        if (isAwayMetro && isHomeMetro) {
          metroRival = awayPct >= homePct ? awayName : homeName;
          opponent = metroRival === awayName ? homeName : awayName;
        } else {
          metroRival = isAwayMetro ? awayName : homeName;
          opponent = isAwayMetro ? homeName : awayName;
        }

        target = `Root for ${opponent} in Regulation`;
        why = isAwayMetro && isHomeMetro
          ? `A regulation loss for higher-standing ${metroRival} prevents a 3-point overtime game in the Wild Card race.`
          : `Suppresses Eastern Conference Wild Card contenders from stacking points.`;

        if (statusState === 'post') {
          const rivalScore = metroRival === awayName ? parseInt(awayScore) : parseInt(homeScore);
          const oppScore = metroRival === awayName ? parseInt(homeScore) : parseInt(awayScore);
          const rivalWon = rivalScore > oppScore;

          if (isOvertime) {
            if (isAwayMetro && isHomeMetro) {
              verdict = '3-POINT GAME CONCEDED';
              impactClass = 'warning';
              why = `Overtime handed 3 total standings points to Metropolitan Wild Card contenders.`;
            } else if (rivalWon) {
              verdict = 'RIVAL OT WIN';
              impactClass = 'bad';
              why = `${metroRival} picked up 2 points in overtime.`;
            } else {
              verdict = 'WILDCARD OT POINT';
              impactClass = 'warning';
              why = `${opponent} won in overtime, but Wild Card contender ${metroRival} salvaged a point.`;
            }
          } else {
            if (!rivalWon) {
              verdict = 'GOOD FOR BUFFALO';
              impactClass = 'good';
              why = `${metroRival} suffered a regulation loss, freezing their wildcard point total.`;
            } else {
              verdict = 'RIVAL WIN';
              impactClass = 'neutral';
              why = `${metroRival} picked up 2 points in the Eastern playoff race.`;
            }
          }
        } else {
          verdict = 'WILD CARD WATCH';
          impactClass = 'neutral';
        }
      }

      const arena = getNhlArena(homeName);
      const broadcastDetails = getNhlBroadcast(g.broadcast, homeName, awayName, false, g.broadcastMarket || 'H');
      const windowInfo = getNhlWindow(g.isoTime);

      const nhlOdds = calculateNhlOddsProb(homeName, awayName, standingsMap, g.espnComp);

      outOfTownGames.push({
        isoTime: g.isoTime,
        slot: g.slot,
        broadcast: broadcastDetails.network,
        announcers: broadcastDetails.crew,
        venue: g.venue ? (g.venue.includes(',') ? g.venue : `${g.venue}${arena.city ? `, ${arena.city}` : ''}`.replace(/,\s*$/, '')) : (arena.city ? `${arena.venue}, ${arena.city}` : arena.venue),
        window: windowInfo.key,
        windowLabel: windowInfo.label,
        windowBadge: windowInfo.badge,
        statusState,
        statusDetail,
        awayName,
        awayRecord: awayRecordStr,
        awayScore,
        homeName,
        homeRecord: homeRecordStr,
        homeScore,
        homeWinChance: nhlOdds.homeWinChance,
        awayWinChance: nhlOdds.awayWinChance,
        verdict,
        impactClass,
        target,
        why
      });
    }

    outOfTownGames.sort((a, b) => new Date(a.isoTime) - new Date(b.isoTime));
  } catch (err) {
    console.warn('NHL Scoreboard scrape fallback:', err.message);
  }

  const nhlFromApi = rawGamesMap.size > 0;
  if (outOfTownGames.length === 0) {
    outOfTownGames.push(
      {
        isoTime: '2026-10-20T23:00:00Z',
        slot: 'Tue, Oct 20 • 7:00 PM ET',
        broadcast: 'ESPN+',
        announcers: 'Bob Wischusen, Kevin Weekes',
        venue: 'Amerant Bank Arena, Sunrise, FL',
        window: 'TUE',
        windowLabel: 'Tuesday Night NHL Slate',
        windowBadge: 'Frozen Frenzy / Regional Lineups',
        statusState: 'post',
        statusDetail: 'Final',
        awayName: 'Minnesota Wild',
        awayRecord: '5-0-2, W4',
        awayScore: '4',
        homeName: 'Florida Panthers',
        homeRecord: '4-3-1, L1',
        homeScore: '1',
        homeWinChance: 54,
        awayWinChance: 46,
        verdict: 'GOOD FOR BUFFALO',
        impactClass: 'good',
        target: 'Root for Minnesota Wild',
        why: 'Minnesota Wild handed Florida a regulation loss (0 standings points), slowing down the Atlantic leader.'
      },
      {
        isoTime: '2026-10-20T23:00:00Z',
        slot: 'Tue, Oct 20 • 7:00 PM ET',
        broadcast: 'NESN',
        announcers: 'Judd Sirott, Andy Brickley',
        venue: 'TD Garden, Boston, MA',
        window: 'TUE',
        windowLabel: 'Tuesday Night NHL Slate',
        windowBadge: 'Frozen Frenzy / Regional Lineups',
        statusState: 'post',
        statusDetail: 'Final/OT',
        awayName: 'Tampa Bay Lightning',
        awayRecord: '4-2-0, W1',
        awayScore: '3',
        homeName: 'Boston Bruins',
        homeRecord: '8-2-1, W1',
        homeScore: '2',
        homeWinChance: 52,
        awayWinChance: 48,
        verdict: '3-POINT GAME CONCEDED',
        impactClass: 'warning',
        target: 'Root for Tampa Bay Lightning in Regulation',
        why: 'Overtime awarded 3 total points to Atlantic rivals. Boston earned a point despite the loss.'
      },
      {
        isoTime: '2026-10-20T23:30:00Z',
        slot: 'Tue, Oct 20 • 7:30 PM ET',
        broadcast: 'TSN4',
        announcers: 'Gord Miller, Mike Johnson',
        venue: 'Scotiabank Arena, Toronto, ON',
        window: 'TUE',
        windowLabel: 'Tuesday Night NHL Slate',
        windowBadge: 'Frozen Frenzy / Regional Lineups',
        statusState: 'post',
        statusDetail: 'Final',
        awayName: 'New York Rangers',
        awayRecord: '5-0-1, W4',
        awayScore: '4',
        homeName: 'Toronto Maple Leafs',
        homeRecord: '6-4-2, W3',
        homeScore: '1',
        homeWinChance: 53,
        awayWinChance: 47,
        verdict: 'REGULATION LOSS',
        impactClass: 'good',
        target: 'Root for New York Rangers',
        why: 'Toronto suffered a regulation loss, keeping them from pulling ahead in the Atlantic standings.'
      },
      {
        isoTime: '2026-10-21T23:00:00Z',
        slot: 'Wed, Oct 21 • 7:00 PM ET',
        broadcast: 'TNT',
        announcers: 'Kenny Albert, Eddie Olczyk, Brian Boucher',
        venue: 'UBS Arena, Elmont, NY',
        window: 'WED',
        windowLabel: 'Wednesday Night Hockey Showcase',
        windowBadge: 'TNT / Max National Showcase',
        statusState: 'pre',
        statusDetail: 'Scheduled',
        awayName: 'Detroit Red Wings',
        awayRecord: '4-3-0, W1',
        awayScore: '0',
        homeName: 'New York Islanders',
        homeRecord: '5-3-2, OT1',
        homeScore: '0',
        homeWinChance: 51,
        awayWinChance: 49,
        verdict: 'ATLANTIC WATCH',
        impactClass: 'warning',
        target: 'Root for New York Islanders in Regulation',
        why: 'Detroit regulation loss prevents an Atlantic division rival from collecting points.'
      },
      {
        isoTime: '2026-10-22T23:00:00Z',
        slot: 'Thu, Oct 22 • 7:00 PM ET',
        broadcast: 'ESPN+',
        announcers: 'Bob Wischusen, Kevin Weekes',
        venue: 'TD Garden, Boston, MA',
        window: 'THU',
        windowLabel: 'Thursday Prime NHL Slate',
        windowBadge: 'ESPN+ / Regional Lineups',
        statusState: 'pre',
        statusDetail: 'Scheduled',
        awayName: 'Dallas Stars',
        awayScore: '0',
        homeName: 'Boston Bruins',
        homeScore: '0',
        homeWinChance: 50,
        awayWinChance: 50,
        verdict: 'WEST OVER EAST',
        impactClass: 'good',
        target: 'Root for Dallas Stars in Regulation',
        why: 'Western conference win keeps both standings points out of the Eastern playoff pool.'
      }
    );
  }

  Object.defineProperty(outOfTownGames, '_fromApi', { value: nhlFromApi, enumerable: false });
  return outOfTownGames;
}

// Dynamic NHL Starting Goaltenders and Injury Database
const NHL_STARTING_GOALIES = {
  'Sabres': { name: 'Ukko-Pekka Luukkonen', gaa: '2.78 GAA, .912 SV%' },
  'Capitals': { name: 'Charlie Lindgren', gaa: '2.67 GAA, .914 SV%' },
  'Washington': { name: 'Charlie Lindgren', gaa: '2.67 GAA, .914 SV%' },
  'WSH': { name: 'Charlie Lindgren', gaa: '2.67 GAA, .914 SV%' },
  'Panthers': { name: 'Sergei Bobrovsky', gaa: '2.45 GAA, .918 SV%' },
  'Florida': { name: 'Sergei Bobrovsky', gaa: '2.45 GAA, .918 SV%' },
  'FLA': { name: 'Sergei Bobrovsky', gaa: '2.45 GAA, .918 SV%' },
  'Lightning': { name: 'Andrei Vasilevskiy', gaa: '2.55 GAA, .915 SV%' },
  'Tampa Bay': { name: 'Andrei Vasilevskiy', gaa: '2.55 GAA, .915 SV%' },
  'TBL': { name: 'Andrei Vasilevskiy', gaa: '2.55 GAA, .915 SV%' },
  'Bruins': { name: 'Jeremy Swayman', gaa: '2.62 GAA, .913 SV%' },
  'Boston': { name: 'Jeremy Swayman', gaa: '2.62 GAA, .913 SV%' },
  'BOS': { name: 'Jeremy Swayman', gaa: '2.62 GAA, .913 SV%' },
  'Maple Leafs': { name: 'Anthony Stolarz', gaa: '2.32 GAA, .924 SV%' },
  'Toronto': { name: 'Anthony Stolarz', gaa: '2.32 GAA, .924 SV%' },
  'TOR': { name: 'Anthony Stolarz', gaa: '2.32 GAA, .924 SV%' },
  'Canadiens': { name: 'Sam Montembeault', gaa: '2.95 GAA, .904 SV%' },
  'Montreal': { name: 'Sam Montembeault', gaa: '2.95 GAA, .904 SV%' },
  'MTL': { name: 'Sam Montembeault', gaa: '2.95 GAA, .904 SV%' },
  'Senators': { name: 'Linus Ullmark', gaa: '2.68 GAA, .912 SV%' },
  'Ottawa': { name: 'Linus Ullmark', gaa: '2.68 GAA, .912 SV%' },
  'OTT': { name: 'Linus Ullmark', gaa: '2.68 GAA, .912 SV%' },
  'Red Wings': { name: 'Cam Talbot', gaa: '2.74 GAA, .910 SV%' },
  'Detroit': { name: 'Cam Talbot', gaa: '2.74 GAA, .910 SV%' },
  'DET': { name: 'Cam Talbot', gaa: '2.74 GAA, .910 SV%' },
  'Rangers': { name: 'Igor Shesterkin', gaa: '2.35 GAA, .926 SV%' },
  'NYR': { name: 'Igor Shesterkin', gaa: '2.35 GAA, .926 SV%' },
  'Islanders': { name: 'Ilya Sorokin', gaa: '2.50 GAA, .916 SV%' },
  'NYI': { name: 'Ilya Sorokin', gaa: '2.50 GAA, .916 SV%' },
  'Devils': { name: 'Jacob Markstrom', gaa: '2.60 GAA, .911 SV%' },
  'NJD': { name: 'Jacob Markstrom', gaa: '2.60 GAA, .911 SV%' },
  'Flyers': { name: 'Samuel Ersson', gaa: '2.98 GAA, .901 SV%' },
  'Philadelphia': { name: 'Samuel Ersson', gaa: '2.98 GAA, .901 SV%' },
  'PHI': { name: 'Samuel Ersson', gaa: '2.98 GAA, .901 SV%' },
  'Penguins': { name: 'Tristan Jarry', gaa: '2.92 GAA, .903 SV%' },
  'Pittsburgh': { name: 'Tristan Jarry', gaa: '2.92 GAA, .903 SV%' },
  'PIT': { name: 'Tristan Jarry', gaa: '2.92 GAA, .903 SV%' },
  'Hurricanes': { name: 'Pyotr Kochetkov', gaa: '2.40 GAA, .915 SV%' },
  'Carolina': { name: 'Pyotr Kochetkov', gaa: '2.40 GAA, .915 SV%' },
  'CAR': { name: 'Pyotr Kochetkov', gaa: '2.40 GAA, .915 SV%' },
  'Blue Jackets': { name: 'Elvis Merzlikins', gaa: '3.10 GAA, .899 SV%' },
  'Columbus': { name: 'Elvis Merzlikins', gaa: '3.10 GAA, .899 SV%' },
  'CBJ': { name: 'Elvis Merzlikins', gaa: '3.10 GAA, .899 SV%' },
  'Stars': { name: 'Jake Oettinger', gaa: '2.28 GAA, .922 SV%' },
  'DAL': { name: 'Jake Oettinger', gaa: '2.28 GAA, .922 SV%' },
  'Avalanche': { name: 'Mackenzie Blackwood', gaa: '2.54 GAA, .914 SV%' },
  'Colorado': { name: 'Mackenzie Blackwood', gaa: '2.54 GAA, .914 SV%' },
  'COL': { name: 'Mackenzie Blackwood', gaa: '2.54 GAA, .914 SV%' },
  'Oilers': { name: 'Stuart Skinner', gaa: '2.62 GAA, .908 SV%' },
  'Edmonton': { name: 'Stuart Skinner', gaa: '2.62 GAA, .908 SV%' },
  'EDM': { name: 'Stuart Skinner', gaa: '2.62 GAA, .908 SV%' },
  'Golden Knights': { name: 'Adin Hill', gaa: '2.50 GAA, .915 SV%' },
  'Vegas': { name: 'Adin Hill', gaa: '2.50 GAA, .915 SV%' },
  'VGK': { name: 'Adin Hill', gaa: '2.50 GAA, .915 SV%' },
  'Mammoth': { name: 'Karel Vejmelka', gaa: '2.64 GAA, .913 SV%' },
  'Utah': { name: 'Karel Vejmelka', gaa: '2.64 GAA, .913 SV%' },
  'UTA': { name: 'Karel Vejmelka', gaa: '2.64 GAA, .913 SV%' },
  'Jets': { name: 'Connor Hellebuyck', gaa: '2.10 GAA, .928 SV%' },
  'Winnipeg': { name: 'Connor Hellebuyck', gaa: '2.10 GAA, .928 SV%' },
  'WPG': { name: 'Connor Hellebuyck', gaa: '2.10 GAA, .928 SV%' },
  'Wild': { name: 'Filip Gustavsson', gaa: '2.25 GAA, .923 SV%' },
  'Minnesota': { name: 'Filip Gustavsson', gaa: '2.25 GAA, .923 SV%' },
  'MIN': { name: 'Filip Gustavsson', gaa: '2.25 GAA, .923 SV%' },
  'Predators': { name: 'Juuse Saros', gaa: '2.68 GAA, .911 SV%' },
  'Nashville': { name: 'Juuse Saros', gaa: '2.68 GAA, .911 SV%' },
  'NSH': { name: 'Juuse Saros', gaa: '2.68 GAA, .911 SV%' },
  'Blues': { name: 'Jordan Binnington', gaa: '2.76 GAA, .909 SV%' },
  'St. Louis': { name: 'Jordan Binnington', gaa: '2.76 GAA, .909 SV%' },
  'STL': { name: 'Jordan Binnington', gaa: '2.76 GAA, .909 SV%' },
  'Blackhawks': { name: 'Petr Mrazek', gaa: '2.98 GAA, .904 SV%' },
  'Chicago': { name: 'Petr Mrazek', gaa: '2.98 GAA, .904 SV%' },
  'CHI': { name: 'Petr Mrazek', gaa: '2.98 GAA, .904 SV%' },
  'Canucks': { name: 'Kevin Lankinen', gaa: '2.52 GAA, .914 SV%' },
  'Vancouver': { name: 'Kevin Lankinen', gaa: '2.52 GAA, .914 SV%' },
  'VAN': { name: 'Kevin Lankinen', gaa: '2.52 GAA, .914 SV%' },
  'Flames': { name: 'Dustin Wolf', gaa: '2.60 GAA, .915 SV%' },
  'Calgary': { name: 'Dustin Wolf', gaa: '2.60 GAA, .915 SV%' },
  'CGY': { name: 'Dustin Wolf', gaa: '2.60 GAA, .915 SV%' },
  'Kings': { name: 'Darcy Kuemper', gaa: '2.48 GAA, .914 SV%' },
  'Los Angeles': { name: 'Darcy Kuemper', gaa: '2.48 GAA, .914 SV%' },
  'LAK': { name: 'Darcy Kuemper', gaa: '2.48 GAA, .914 SV%' },
  'Kraken': { name: 'Joey Daccord', gaa: '2.58 GAA, .913 SV%' },
  'Seattle': { name: 'Joey Daccord', gaa: '2.58 GAA, .913 SV%' },
  'SEA': { name: 'Joey Daccord', gaa: '2.58 GAA, .913 SV%' },
  'Ducks': { name: 'Lukas Dostal', gaa: '2.72 GAA, .916 SV%' },
  'Anaheim': { name: 'Lukas Dostal', gaa: '2.72 GAA, .916 SV%' },
  'ANA': { name: 'Lukas Dostal', gaa: '2.72 GAA, .916 SV%' },
  'Sharks': { name: 'Yaroslav Askarov', gaa: '2.89 GAA, .907 SV%' },
  'San Jose': { name: 'Yaroslav Askarov', gaa: '2.89 GAA, .907 SV%' },
  'SJS': { name: 'Yaroslav Askarov', gaa: '2.89 GAA, .907 SV%' }
};

const ESPN_NHL_TEAM_IDS = {
  'BOS': '1', 'BUF': '2', 'CGY': '3', 'CHI': '4', 'DET': '5', 'EDM': '6', 'CAR': '7', 'LAK': '8',
  'DAL': '9', 'MTL': '10', 'NJD': '11', 'NYI': '12', 'NYR': '13', 'OTT': '14', 'PHI': '15', 'PIT': '16',
  'COL': '17', 'NSH': '18', 'STL': '19', 'VAN': '20', 'TOR': '21', 'WSH': '23', 'SJS': '24', 'ANA': '25',
  'FLA': '26', 'TBL': '27', 'WPG': '28', 'CBJ': '29', 'MIN': '30', 'VGK': '37', 'SEA': '124292', 'UTA': '129764'
};

async function fetchNhlGameInjuries(oppName, oppAbbrev) {
  const injuries = [];
  const cleanOpp = oppName || 'Opponent';
  const oppKey = Object.keys(NHL_STARTING_GOALIES).find(k => cleanOpp.includes(k) || (oppAbbrev && oppAbbrev.includes(k)));
  const fallbackOppGoalie = oppKey ? NHL_STARTING_GOALIES[oppKey] : { name: `${cleanOpp} Starter`, gaa: 'Expected Starter' };
  const fallbackBufGoalie = NHL_STARTING_GOALIES['Sabres'];
  const oppId = oppAbbrev ? ESPN_NHL_TEAM_IDS[oppAbbrev] : null;

  let bInj = [];
  let oInj = [];
  let bufGoalieData = null;
  let oppGoalieData = null;

  try {
    const [injRes, bufStatsRes, oppStatsRes] = await Promise.allSettled([
      fetch('https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/injuries'),
      fetch('https://api-web.nhle.com/v1/club-stats/BUF/now'),
      oppAbbrev ? fetch(`https://api-web.nhle.com/v1/club-stats/${oppAbbrev}/now`) : Promise.resolve(null)
    ]);

    if (injRes.status === 'fulfilled' && injRes.value && injRes.value.ok) {
      const data = await injRes.value.json();
      const teamBlocks = data.injuries || [];
      const mapTeamBlock = (block, label) => {
        if (!block || !Array.isArray(block.injuries)) return [];
        return block.injuries.map(item => ({
          player: item.athlete?.displayName || item.displayName || 'Player',
          pos: item.athlete?.position?.abbreviation || item.position || '',
          status: item.status || item.type || 'Questionable',
          injury: item.details?.type || item.injury || 'Undisclosed',
          team: label
        }));
      };
      const bufBlock = teamBlocks.find(t => String(t.id) === '2' || (t.displayName || '').includes('Sabres'));
      const oppBlock = teamBlocks.find(t => (oppId && String(t.id) === String(oppId)) || (t.displayName || '').toLowerCase().includes(cleanOpp.toLowerCase()));
      bInj = mapTeamBlock(bufBlock, 'Sabres');
      oInj = mapTeamBlock(oppBlock, cleanOpp);
    }

    if (bufStatsRes.status === 'fulfilled' && bufStatsRes.value && bufStatsRes.value.ok) {
      bufGoalieData = await bufStatsRes.value.json();
    }
    if (oppStatsRes.status === 'fulfilled' && oppStatsRes.value && oppStatsRes.value.ok) {
      oppGoalieData = await oppStatsRes.value.json();
    }
  } catch (err) {
    console.warn('NHL dynamic injury/goalie fetch fallback:', err.message);
  }

  function resolveExpectedStarter(clubStats, teamInjuries, fallbackObj) {
    const goalies = Array.isArray(clubStats?.goalies) ? clubStats.goalies : [];
    const unavailable = new Set(
      (teamInjuries || [])
        .filter(i => /out|injured reserve|ir|day-to-day|questionable|doubtful/i.test(i.status || ''))
        .map(i => (i.player || '').toLowerCase().trim())
    );
    if (goalies.length > 0) {
      const activePool = goalies.filter(g => {
        const fullName = `${g.firstName?.default || ''} ${g.lastName?.default || ''}`.trim().toLowerCase();
        return !unavailable.has(fullName);
      });
      const pool = activePool.length > 0 ? activePool : goalies;
      const sorted = [...pool].sort((a, b) =>
        ((b.gamesStarted || 0) - (a.gamesStarted || 0)) ||
        ((b.gamesPlayed || 0) - (a.gamesPlayed || 0)) ||
        ((b.timeOnIce || 0) - (a.timeOnIce || 0))
      );
      const top = sorted[0];
      if (top && (top.gamesPlayed || 0) > 0) {
        const fullName = `${top.firstName?.default || ''} ${top.lastName?.default || ''}`.trim();
        const gaa = Number(top.goalsAgainstAverage || 0).toFixed(2);
        const svp = Number(top.savePercentage || 0).toFixed(3).replace(/^0/, '');
        return {
          name: fullName,
          injury: `Expected Starter (${gaa} GAA, ${svp} SV%)`,
          isInjured: unavailable.has(fullName.toLowerCase())
        };
      }
    }
    return {
      name: fallbackObj.name,
      injury: fallbackObj.gaa.includes('GAA') ? `Expected Starter (${fallbackObj.gaa})` : fallbackObj.gaa,
      isInjured: unavailable.has((fallbackObj.name || '').toLowerCase().trim())
    };
  }

  const bufStarter = resolveExpectedStarter(bufGoalieData, bInj, fallbackBufGoalie);
  const oppStarter = resolveExpectedStarter(oppGoalieData, oInj, fallbackOppGoalie);

  const bInjNames = new Set(bInj.map(i => (i.player || '').toLowerCase().trim()));
  const oInjNames = new Set(oInj.map(i => (i.player || '').toLowerCase().trim()));

  if (!bufStarter.isInjured && !bInjNames.has(bufStarter.name.toLowerCase().trim())) {
    injuries.push({
      player: bufStarter.name,
      pos: 'G',
      status: 'Probable',
      injury: bufStarter.injury,
      team: 'Sabres'
    });
  }
  if (!oppStarter.isInjured && !oInjNames.has(oppStarter.name.toLowerCase().trim())) {
    injuries.push({
      player: oppStarter.name,
      pos: 'G',
      status: 'Probable',
      injury: oppStarter.injury,
      team: cleanOpp
    });
  }

  if (bInj.length > 0 || oInj.length > 0) {
    injuries.push(...bInj, ...oInj);
    return injuries;
  }

  // Baseline team injuries only if live API is unreachable
  injuries.push(
    { player: 'Zach Benson', pos: 'LW', status: 'Questionable', injury: 'Lower Body', team: 'Sabres' },
    { player: 'Mattias Samuelsson', pos: 'D', status: 'Injured Reserve', injury: 'Lower Body', team: 'Sabres' }
  );

  return injuries;
}

// Fetch complete official injuries & inactives from Game Summary or League Injury Wire
async function fetchGameInjuries(eventId, oppName, oppId) {
  const injuries = [];

  if (eventId) {
    try {
      const sumRes = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${eventId}`);
      if (sumRes.ok) {
        const sumData = await sumRes.json();
        const injuryGroups = sumData.injuries || [];
        for (const group of injuryGroups) {
          const teamLabel = (group.team?.abbreviation === 'BUF' || (group.team?.displayName || '').includes('Bills')) ? 'Bills' : oppName;
          for (const inj of (group.injuries || [])) {
            const name = inj.athlete?.displayName || inj.athlete?.shortName || 'Player';
            const pos = inj.athlete?.position?.abbreviation || '';
            const status = inj.status || inj.type || 'Inactive';
            const detail = inj.details?.type || inj.injury || inj.type?.detail || 'Undisclosed';

            injuries.push({
              player: name,
              pos: pos,
              status: status,
              injury: detail,
              team: teamLabel
            });
          }
        }
      }
    } catch (e) {
      console.warn('Game summary injury fetch fallback:', e.message);
    }
  }

  if (injuries.length === 0) {
    try {
      const res = await fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries');
      if (res.ok) {
        const data = await res.json();
        const teamBlocks = data.injuries || [];
        const mapTeamBlock = (block, label) => {
          if (!block || !Array.isArray(block.injuries)) return [];
          return block.injuries.map(item => ({
            player: item.athlete?.displayName || item.displayName || 'Player',
            pos: item.athlete?.position?.abbreviation || item.position || '',
            status: item.status || item.type || 'Questionable',
            injury: item.details?.type || item.injury || 'Undisclosed',
            team: label
          }));
        };
        const bufBlock = teamBlocks.find(t => String(t.id) === '2' || (t.displayName || '').includes('Bills'));
        const oppBlock = teamBlocks.find(t => (oppId && String(t.id) === String(oppId)) || (t.displayName || '').toLowerCase().includes((oppName || '').toLowerCase()));
        injuries.push(...mapTeamBlock(bufBlock, 'Bills'), ...mapTeamBlock(oppBlock, oppName || 'Opponent'));
      }
    } catch (e) {
      console.warn('League NFL injury fetch fallback:', e.message);
    }
  }

  if (injuries.length === 0) {
    return [
      { player: 'Josh Allen', pos: 'QB', status: 'Active', injury: 'Full Practice', team: 'Bills' },
      { player: 'James Cook', pos: 'RB', status: 'Active', injury: 'Toe (Full)', team: 'Bills' },
      { player: 'Matt Milano', pos: 'LB', status: 'Injured Reserve', injury: 'Biceps', team: 'Bills' },
      { player: 'Ed Oliver', pos: 'DT', status: 'Active', injury: 'Hamstring', team: 'Bills' },
      { player: 'Khalil Shakir', pos: 'WR', status: 'Active', injury: 'Ankle', team: 'Bills' },
      { player: 'Lamar Jackson', pos: 'QB', status: 'Active', injury: 'Full Practice', team: oppName || 'Ravens' },
      { player: 'Roquan Smith', pos: 'LB', status: 'Active', injury: 'Full Practice', team: oppName || 'Ravens' },
      { player: 'Derrick Henry', pos: 'RB', status: 'Active', injury: 'Rest', team: oppName || 'Ravens' }
    ];
  }

  return injuries;
}

function formatOrdinal(n) {
  const num = parseInt(n, 10);
  if (isNaN(num) || num <= 0) return '';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = num % 100;
  return num + (s[(v - 20) % 10] || s[v] || s[0]);
}

async function fetchNflTeamEfficiency(oppId, oppName, seasonYear = 2026) {
  try {
    const [bufRes, oppRes] = await Promise.all([
      fetch(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/${seasonYear}/types/2/teams/2/statistics`),
      fetch(`https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/${seasonYear}/types/2/teams/${oppId}/statistics`)
    ]);
    if (!bufRes.ok || !oppRes.ok) return null;
    const [bufData, oppData] = await Promise.all([bufRes.json(), oppRes.json()]);

    const findStat = (data, statName, prefCat = null) => {
      const cats = data?.splits?.categories || [];
      if (prefCat) {
        const c = cats.find(cat => cat.name === prefCat);
        const s = (c?.stats || []).find(st => st.name === statName);
        if (s) return s;
      }
      for (const c of cats) {
        const s = (c.stats || []).find(st => st.name === statName);
        if (s) return s;
      }
      return null;
    };

    const fmtStat = (data, statName, prefCat, isPct = false) => {
      const st = findStat(data, statName, prefCat);
      if (!st || st.value === undefined) return null;
      const valStr = `${Number(st.value).toFixed(1)}${isPct ? '%' : ''}`;
      const rankStr = st.rank ? formatOrdinal(st.rank) : (st.rankDisplayValue || '');
      return rankStr ? `${valStr} (${rankStr})` : valStr;
    };

    const fmtNetTotalYards = (data) => {
      const netTotal = findStat(data, 'netTotalYardsPerGame', 'passing')
        || findStat(data, 'netYardsPerGame', 'passing')
        || findStat(data, 'netTotalYardsPerGame', 'miscellaneous')
        || findStat(data, 'netYardsPerGame', 'miscellaneous');
      if (netTotal && netTotal.value !== undefined) {
        const valStr = Number(netTotal.value).toFixed(1);
        const rankStr = netTotal.rank ? formatOrdinal(netTotal.rank) : (netTotal.rankDisplayValue || '');
        return rankStr ? `${valStr} (${rankStr})` : valStr;
      }
      const netPass = findStat(data, 'netPassingYardsPerGame', 'passing');
      const rush = findStat(data, 'rushingYardsPerGame', 'rushing');
      if (netPass?.value !== undefined && rush?.value !== undefined) {
        return (Number(netPass.value) + Number(rush.value)).toFixed(1);
      }
      return fmtStat(data, 'yardsPerGame', 'passing', false);
    };

    const specs = [
      { metric: 'Points / Game', name: 'totalPointsPerGame', cat: 'scoring', pct: false },
      { metric: 'Total Yards / Game', custom: fmtNetTotalYards },
      { metric: 'Passing Yards / Game', name: 'netPassingYardsPerGame', cat: 'passing', pct: false },
      { metric: 'Rushing Yards / Game', name: 'rushingYardsPerGame', cat: 'rushing', pct: false },
      { metric: '3rd Down Conversion %', name: 'thirdDownConvPct', cat: 'miscellaneous', pct: true },
      { metric: 'Red Zone TD %', name: 'redzoneTouchdownPct', cat: 'miscellaneous', pct: true }
    ];

    const efficiency = specs.map(sp => {
      const bVal = sp.custom ? sp.custom(bufData) : fmtStat(bufData, sp.name, sp.cat, sp.pct);
      const oVal = sp.custom ? sp.custom(oppData) : fmtStat(oppData, sp.name, sp.cat, sp.pct);
      return bVal && oVal ? { metric: sp.metric, bills: bVal, opp: oVal } : null;
    }).filter(Boolean);

    let turnoverRatio = null;
    const bToDiff = findStat(bufData, 'turnOverDifferential', 'miscellaneous');
    const oToDiff = findStat(oppData, 'turnOverDifferential', 'miscellaneous');
    const bTake = findStat(bufData, 'totalTakeaways', 'miscellaneous');
    const oTake = findStat(oppData, 'totalTakeaways', 'miscellaneous');
    const bGive = findStat(bufData, 'totalGiveaways', 'miscellaneous');
    const oGive = findStat(oppData, 'totalGiveaways', 'miscellaneous');

    if (bToDiff && oToDiff) {
      const bDiffVal = Math.round(Number(bToDiff.value || 0));
      const oDiffVal = Math.round(Number(oToDiff.value || 0));
      const bSign = bDiffVal > 0 ? '+' : '';
      const oSign = oDiffVal > 0 ? '+' : '';
      const bTakeVal = Math.round(Number(bTake?.value || 0));
      const bGiveVal = Math.round(Number(bGive?.value || 0));
      const oTakeVal = Math.round(Number(oTake?.value || 0));
      const oGiveVal = Math.round(Number(oGive?.value || 0));
      const netMargin = bDiffVal - oDiffVal;

      let advantage = `Even Turnover Margin (${bSign}${bDiffVal} Each)`;
      if (netMargin > 0) {
        advantage = `Bills (+${netMargin} Differential Margin)`;
      } else if (netMargin < 0) {
        advantage = `${oppName} (+${Math.abs(netMargin)} Differential Margin)`;
      }

      turnoverRatio = {
        bills: `${bSign}${bDiffVal} (${bTakeVal} Takeaways / ${bGiveVal} Giveaways)`,
        opp: `${oSign}${oDiffVal} (${oTakeVal} Takeaways / ${oGiveVal} Giveaways)`,
        advantage
      };
    }

    return {
      efficiency: efficiency.length === 6 ? efficiency : null,
      turnoverRatio
    };
  } catch (err) {
    console.warn('NFL team efficiency fetch fallback:', err.message);
    return null;
  }
}

async function fetchNhlTeamEfficiency(oppAbbrev, oppName, allStandings = [], seasonId = 20262027) {
  try {
    const cayenne = encodeURIComponent(`seasonId=${seasonId} and gameTypeId=2`);
    const url = `https://api.nhle.com/stats/rest/en/team/summary?isAggregate=false&isGame=false&limit=50&cayenneExp=${cayenne}`;
    const res = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; OneBuffaloTracker/1.0)'
      }
    });
    if (!res.ok) {
      console.warn(`NHL team efficiency HTTP ${res.status} for season ${seasonId}`);
      return null;
    }
    const json = await res.json();
    const rows = Array.isArray(json?.data) ? json.data : [];
    if (rows.length < 16) {
      console.warn(`NHL team efficiency returned insufficient rows (${rows.length}) for season ${seasonId}`);
      return null;
    }

    const norm = (str) => String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const findTeamRow = (abbrev, fallbackName) => {
      const standEntry = (allStandings || []).find(s => s.teamAbbrev?.default === abbrev);
      const dbEntry = NHL_ARENA_DATABASE.find(item => item.aliases.some(a => a.toUpperCase() === String(abbrev || '').toUpperCase()));
      const candidates = [
        standEntry?.teamName?.default,
        standEntry?.teamCommonName?.default,
        ...(dbEntry ? dbEntry.aliases : []),
        fallbackName
      ].map(norm).filter(s => s.length >= 4);

      return rows.find(r => {
        if (abbrev && r.triCode && String(r.triCode).toUpperCase() === String(abbrev).toUpperCase()) return true;
        const rn = norm(r.teamFullName);
        return candidates.some(c => rn === c || rn.includes(c) || c.includes(rn));
      });
    };

    const bufRow = findTeamRow('BUF', 'Buffalo Sabres');
    const oppRow = findTeamRow(oppAbbrev, oppName);
    if (!bufRow || !oppRow) {
      console.warn(`NHL team efficiency could not match team row (BUF=${Boolean(bufRow)}, ${oppAbbrev || oppName}=${Boolean(oppRow)})`);
      return null;
    }

    const rankStat = (field, ascending = false) => {
      const getNum = (row) => {
        const n = Number(row?.[field]);
        return Number.isFinite(n) ? n : 0;
      };
      const sorted = [...rows].sort((a, b) => ascending
        ? (getNum(a) - getNum(b))
        : (getNum(b) - getNum(a))
      );
      const bIdx = sorted.findIndex(r => r.teamId === bufRow.teamId || r.teamFullName === bufRow.teamFullName);
      const oIdx = sorted.findIndex(r => r.teamId === oppRow.teamId || r.teamFullName === oppRow.teamFullName);
      return {
        bVal: getNum(bufRow),
        bRank: formatOrdinal(Math.max(1, bIdx + 1)),
        oVal: getNum(oppRow),
        oRank: formatOrdinal(Math.max(1, oIdx + 1))
      };
    };

    const gf = rankStat('goalsForPerGame', false);
    const ga = rankStat('goalsAgainstPerGame', true);
    const pp = rankStat('powerPlayPct', false);
    const pk = rankStat('penaltyKillPct', false);
    const sf = rankStat('shotsForPerGame', false);
    const fo = rankStat('faceoffWinPct', false);

    const toPct = (v) => (v > 0 && v <= 1 ? v * 100 : v);
    const bPP = toPct(pp.bVal);
    const oPP = toPct(pp.oVal);
    const bPK = toPct(pk.bVal);
    const oPK = toPct(pk.oVal);
    const bFO = toPct(fo.bVal);
    const oFO = toPct(fo.oVal);

    const efficiency = [
      { metric: 'Goals / Game', sabres: `${gf.bVal.toFixed(2)} (${gf.bRank})`, opp: `${gf.oVal.toFixed(2)} (${gf.oRank})` },
      { metric: 'Goals Against / Game', sabres: `${ga.bVal.toFixed(2)} (${ga.bRank})`, opp: `${ga.oVal.toFixed(2)} (${ga.oRank})` },
      { metric: 'Power Play %', sabres: `${bPP.toFixed(1)}% (${pp.bRank})`, opp: `${oPP.toFixed(1)}% (${pp.oRank})` },
      { metric: 'Penalty Kill %', sabres: `${bPK.toFixed(1)}% (${pk.bRank})`, opp: `${oPK.toFixed(1)}% (${pk.oRank})` },
      { metric: 'Shots / Game', sabres: `${sf.bVal.toFixed(1)} (${sf.bRank})`, opp: `${sf.oVal.toFixed(1)} (${sf.oRank})` },
      { metric: 'Faceoff Win %', sabres: `${bFO.toFixed(1)}% (${fo.bRank})`, opp: `${oFO.toFixed(1)}% (${fo.oRank})` }
    ];

    const netMargin = (bPP + bPK) - (oPP + oPK);
    let advantage = 'Even Special Teams Matchup';
    if (netMargin >= 0.1) {
      advantage = `Sabres Special Teams Edge (+${netMargin.toFixed(1)}% Net Margin)`;
    } else if (netMargin <= -0.1) {
      advantage = `${oppName} Special Teams Edge (+${Math.abs(netMargin).toFixed(1)}% Net Margin)`;
    }

    const specialTeams = {
      sabres: `PP: ${bPP.toFixed(1)}% (${pp.bRank}) | PK: ${bPK.toFixed(1)}% (${pk.bRank})`,
      opp: `PP: ${oPP.toFixed(1)}% (${pp.oRank}) | PK: ${oPK.toFixed(1)}% (${pk.oRank})`,
      advantage
    };

    return { efficiency, specialTeams };
  } catch (err) {
    console.warn('NHL team efficiency fetch fallback:', err.message);
    return null;
  }
}

// Fetch live game schedules, game win chance, ISO timestamps, team records, broadcast networks, and matchup intel
async function fetchNextGameSchedule() {
  const defaultBillsBroadcast = resolveNFLBroadcast('CBS', '2026-11-01T18:00:00Z');
  let billsSchedule = {
    opponent: 'vs. Ravens',
    oppShortName: 'Ravens',
    oppId: '33',
    oppCity: 'Baltimore',
    gameTime: 'Sun, Nov 1 • 1:00 PM ET',
    isoTime: '2026-11-01T18:00:00Z',
    winChance: 60,
    matchupRecords: 'Bills vs. Ravens',
    broadcast: defaultBillsBroadcast,
    announcers: defaultBillsBroadcast.crew,
    windowLabel: defaultBillsBroadcast.badgeTitle,
    windowBadge: defaultBillsBroadcast.badgeTitle,
    venue: 'Highmark Stadium, Orchard Park',
    restBills: 7,
    restOpp: 7,
    restDiff: 'Even Rest (Both on 7 Days Rest)',
    efficiency: [
      { metric: 'Points / Game', bills: '28.4 (4th)', opp: '24.5 (10th)' },
      { metric: 'Total Yards / Game', bills: '374.2 (5th)', opp: '360.2 (7th)' },
      { metric: 'Passing Yards / Game', bills: '248.5 (6th)', opp: '215.4 (15th)' },
      { metric: 'Rushing Yards / Game', bills: '125.7 (8th)', opp: '144.8 (3rd)' },
      { metric: '3rd Down Conversion %', bills: '46.8% (3rd)', opp: '41.2% (9th)' },
      { metric: 'Red Zone TD %', bills: '68.2% (4th)', opp: '58.0% (11th)' }
    ],
    turnoverRatio: {
      bills: '+4 (8 Takeaways / 4 Giveaways)',
      opp: '+1 (7 Takeaways / 6 Giveaways)',
      advantage: 'Bills (+3 Differential Margin)'
    },
    injuries: [
      { player: 'Josh Allen', pos: 'QB', status: 'Active', injury: 'Full Practice', team: 'Bills' },
      { player: 'James Cook', pos: 'RB', status: 'Active', injury: 'Toe (Full)', team: 'Bills' },
      { player: 'Matt Milano', pos: 'LB', status: 'Injured Reserve', injury: 'Biceps', team: 'Bills' },
      { player: 'Ed Oliver', pos: 'DT', status: 'Active', injury: 'Hamstring', team: 'Bills' },
      { player: 'Khalil Shakir', pos: 'WR', status: 'Active', injury: 'Ankle', team: 'Bills' },
      { player: 'Lamar Jackson', pos: 'QB', status: 'Active', injury: 'Full Practice', team: 'Ravens' },
      { player: 'Roquan Smith', pos: 'LB', status: 'Active', injury: 'Full Practice', team: 'Ravens' },
      { player: 'Derrick Henry', pos: 'RB', status: 'Active', injury: 'Rest', team: 'Ravens' }
    ]
  };

  let sabresSchedule = {
    opponent: '@ Washington',
    oppShortName: 'Washington',
    gameTime: 'Sat, Oct 24 • 7:00 PM ET',
    isoTime: '2026-10-24T23:00:00Z',
    winChance: 46,
    matchupRecords: 'Sabres (4-4-2, 10 pts, L1) vs. Washington (5-4-0, 10 pts, L1)',
    broadcast: 'MSG-B',
    venue: 'Capital One Arena, Washington, DC',
    restSabres: 2,
    restOpp: 2,
    restDiff: 'Even Rest (Both on 2 Days Rest)',
    specialTeams: {
      sabres: 'PP: 19.5% (17th) | PK: 81.2% (11th)',
      opp: 'PP: 15.6% (26th) | PK: 78.9% (19th)',
      advantage: 'Sabres Special Teams Edge (+6.2% Net Margin)'
    },
    efficiency: [
      { metric: 'Goals / Game', sabres: '3.12 (12th)', opp: '3.30 (10th)' },
      { metric: 'Goals Against / Game', sabres: '3.20 (18th)', opp: '2.90 (12th)' },
      { metric: 'Power Play %', sabres: '19.5% (17th)', opp: '15.6% (26th)' },
      { metric: 'Penalty Kill %', sabres: '81.2% (11th)', opp: '78.9% (19th)' },
      { metric: 'Shots / Game', sabres: '29.8 (15th)', opp: '28.5 (20th)' },
      { metric: 'Faceoff Win %', sabres: '48.2% (22nd)', opp: '49.8% (16th)' }
    ],
    injuries: [
      { player: 'Ukko-Pekka Luukkonen', pos: 'G', status: 'Probable', injury: 'Expected Starter (2.78 GAA, .912 SV%)', team: 'Sabres' },
      { player: 'Charlie Lindgren', pos: 'G', status: 'Probable', injury: 'Expected Starter (2.67 GAA, .914 SV%)', team: 'Washington' },
      { player: 'Zach Benson', pos: 'LW', status: 'Questionable', injury: 'Lower Body', team: 'Sabres' },
      { player: 'Mattias Samuelsson', pos: 'D', status: 'Injured Reserve', injury: 'Lower Body', team: 'Sabres' }
    ]
  };

  // 1. Bills (ESPN Schedule + Live Standings API)
  try {
    const [schedRes, standingsRes] = await Promise.all([
      fetch('https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/2/schedule'),
      fetch('https://site.web.api.espn.com/apis/v2/sports/football/nfl/standings')
    ]);

    if (schedRes.ok) {
      const data = await schedRes.json();
      const events = data.events || [];

      // Build Full 18-Week Bills Season Schedule
      const eventsByWeek = new Map();
      events.forEach(e => {
        const w = e.week?.number;
        if (w) eventsByWeek.set(w, e);
      });

      const billsSeasonSchedule = [];
      for (let w = 1; w <= 18; w++) {
        const ev = eventsByWeek.get(w);
        if (!ev) {
          billsSeasonSchedule.push({
            week: w,
            isBye: true,
            opponent: 'BYE WEEK',
            oppShortName: 'BYE',
            oppAbbrev: 'BYE',
            statusState: 'bye',
            statusDetail: 'Bye Week'
          });
          continue;
        }
        const evComp = ev.competitions?.[0] || {};
        const evBuf = evComp.competitors?.find(c => c.id === '2');
        const evOpp = evComp.competitors?.find(c => c.id !== '2');
        const evIsHome = evBuf?.homeAway === 'home';
        const evState = evComp.status?.type?.state || 'pre';
        const evBufScore = evBuf?.score?.value !== undefined ? Number(evBuf.score.value) : (evBuf?.score !== undefined ? Number(evBuf.score) : null);
        const evOppScore = evOpp?.score?.value !== undefined ? Number(evOpp.score.value) : (evOpp?.score !== undefined ? Number(evOpp.score) : null);

        let evResult = null;
        if (evState === 'post' && evBufScore !== null && evOppScore !== null) {
          if (evBufScore > evOppScore) evResult = 'W';
          else if (evBufScore < evOppScore) evResult = 'L';
          else evResult = 'T';
        }

        const evDt = new Date(ev.date);
        const evStatusDetail = evComp.status?.type?.shortDetail || 'Scheduled';
        const evTimeValid = evComp.timeValid !== false;
        const evIsTbd = isNflTimeTbd(ev.date, evStatusDetail, evTimeValid);
        const evDayOfWeek = evDt.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
        const evMonth = evDt.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short' });
        const evDay = evDt.toLocaleDateString('en-US', { timeZone: 'America/New_York', day: 'numeric' });
        const evTime = evIsTbd
          ? 'TBD'
          : evDt.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true }) + ' ET';

        const rawEvBroadcast = evComp.broadcasts?.[0]?.media?.shortName || evComp.broadcasts?.[0]?.names?.[0] || evComp.geoBroadcasts?.[0]?.media?.shortName || '';
        const evResolvedBroadcast = resolveNFLBroadcast(rawEvBroadcast, ev.date, { isTbd: evIsTbd, statusDetail: evStatusDetail, timeValid: evTimeValid });
        let evBroadcast = evResolvedBroadcast.network === 'Prime Video' ? 'Prime' : evResolvedBroadcast.network;

        let evPrimeTime = null;
        const evHour = getEtHour(evDt);
        if (!evIsTbd) {
          if (evMonth === 'Dec' && evDay === '25') evPrimeTime = 'Christmas';
          else if (evDayOfWeek === 'Thu') evPrimeTime = 'TNF';
          else if (evDayOfWeek === 'Mon') evPrimeTime = 'MNF';
          else if (evDayOfWeek === 'Sun' && evHour >= 20) evPrimeTime = 'SNF';
        }

        billsSeasonSchedule.push({
          week: w,
          isBye: false,
          date: ev.date,
          dayOfWeek: evDayOfWeek,
          dateFormatted: `${evMonth} ${evDay}`,
          timeFormatted: evTime,
          opponent: evOpp?.team?.displayName || 'Opponent',
          oppShortName: evOpp?.team?.shortDisplayName || evOpp?.team?.name || 'Opponent',
          oppAbbrev: evOpp?.team?.abbreviation || '',
          isHome: evIsHome,
          statusState: evState,
          statusDetail: evStatusDetail,
          bufScore: evBufScore,
          oppScore: evOppScore,
          result: evResult,
          broadcast: evBroadcast,
          primeTime: evPrimeTime
        });
      }
      billsSchedule.seasonSchedule = billsSeasonSchedule;
      billsSchedule._fromApi = true;

      const rawNextIdx = events.findIndex(e => e.competitions?.[0]?.status?.type?.state === 'pre' || e.competitions?.[0]?.status?.type?.state === 'in');
      const nextIdx = rawNextIdx !== -1 ? rawNextIdx : (events.length > 0 ? events.length - 1 : -1);
      const nextGame = nextIdx !== -1 ? events[nextIdx] : null;
      if (nextGame) {
        const comp = nextGame.competitions[0];
        const bufComp = comp.competitors.find(c => c.id === '2');
        const oppComp = comp.competitors.find(c => c.id !== '2');

        const isHome = bufComp?.homeAway === 'home';
        const oppName = oppComp?.team?.shortDisplayName || 'Opponent';
        const oppCity = oppComp?.team?.location || '';
        const oppId = oppComp?.id || '33';
        const d = new Date(nextGame.date);

        // Compute dynamic Bills & Opponent rest days (reset defaults so Week 1 never shows false Post-Bye)
        let bufRestComputed = false;
        let oppRestComputed = false;
        billsSchedule.restBills = 7;
        billsSchedule.restOpp = 7;
        if (nextIdx > 0 && events[nextIdx - 1]?.date) {
          const prevDate = new Date(events[nextIdx - 1].date);
          const diffDays = Math.round((d - prevDate) / (1000 * 60 * 60 * 24));
          if (diffDays > 0 && diffDays <= 21) {
            billsSchedule.restBills = diffDays;
            bufRestComputed = true;
          }
        }
        try {
          const oppSchedRes = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${oppId}/schedule`);
          if (oppSchedRes.ok) {
            const oppSchedData = await oppSchedRes.json();
            const oppEvents = oppSchedData.events || [];
            const oppNextIdx = oppEvents.findIndex(e => e.id === nextGame.id || Math.abs(new Date(e.date) - d) < 36 * 3600 * 1000);
            if (oppNextIdx > 0 && oppEvents[oppNextIdx - 1]?.date) {
              const oppPrevDate = new Date(oppEvents[oppNextIdx - 1].date);
              const oppDiffDays = Math.round((d - oppPrevDate) / (1000 * 60 * 60 * 24));
              if (oppDiffDays > 0 && oppDiffDays <= 21) {
                billsSchedule.restOpp = oppDiffDays;
                oppRestComputed = true;
              }
            }
          }
        } catch (_) {}

        if (!bufRestComputed && !oppRestComputed) {
          billsSchedule.restDiff = 'Season Opener (Both Teams Fresh)';
        } else {
          const restDelta = billsSchedule.restBills - billsSchedule.restOpp;
          if (restDelta > 0) {
            billsSchedule.restDiff = billsSchedule.restBills >= 13
              ? `Bills +${restDelta} (Post-Bye Week)`
              : `Bills +${restDelta} (${billsSchedule.restBills}d vs ${billsSchedule.restOpp}d Rest)`;
          } else if (restDelta < 0) {
            billsSchedule.restDiff = `${oppName} +${Math.abs(restDelta)} (${billsSchedule.restBills}d vs ${billsSchedule.restOpp}d Rest)`;
          } else {
            billsSchedule.restDiff = `Even Rest (Both on ${billsSchedule.restBills} Days Rest)`;
          }
        }

        const nextStatusDetailRaw = comp.status?.type?.shortDetail || '';
        const nextTimeValid = comp.timeValid !== false;
        const nextIsTbd = isNflTimeTbd(nextGame.date, nextStatusDetailRaw, nextTimeValid);
        const dateStr = d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
        const timeStr = nextIsTbd
          ? 'TBD'
          : d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true });
        const tvNetwork = comp.broadcasts?.[0]?.media?.shortName || comp.broadcasts?.[0]?.names?.[0] || comp.geoBroadcasts?.[0]?.media?.shortName || '';

        let bufRecord = '';
        let oppRecord = '';
        let bufWins = 5;
        let bufLosses = 1;
        let bufTies = 0;
        let oppWins = 4;
        let oppLosses = 2;

        if (standingsRes.ok) {
          const standData = await standingsRes.json();
          const allTeams = [];
          function extractTeams(node) {
            if (node.standings?.entries) allTeams.push(...node.standings.entries);
            if (node.children) node.children.forEach(extractTeams);
          }
          extractTeams(standData);

          const getStatVal = (entry, name) => {
            const st = entry?.stats?.find(s => s.name === name);
            return st?.value !== undefined ? parseFloat(st.value) : null;
          };

          const findStats = (id) => {
            const entry = allTeams.find(t => t.team?.id === id);
            if (!entry) return { display: '', w: 0, l: 0, t: 0, pf: null, pa: null, clincher: '' };
            const wlt = entry.stats?.find(s => s.name === 'overall')?.displayValue || '';
            const rawStreak = (entry.stats?.find(s => s.name === 'streak')?.displayValue || '').trim();
            const streak = rawStreak && !/^[-—]$/.test(rawStreak) ? rawStreak : '';
            const w = parseInt(entry.stats?.find(s => s.name === 'wins')?.value || '0', 10);
            const l = parseInt(entry.stats?.find(s => s.name === 'losses')?.value || '0', 10);
            const t = parseInt(entry.stats?.find(s => s.name === 'ties')?.value || '0', 10);
            const pf = getStatVal(entry, 'pointsFor');
            const pa = getStatVal(entry, 'pointsAgainst');
            const clincher = String(entry.stats?.find(s => s.name === 'clincher')?.displayValue || '').trim().toLowerCase();
            return { display: streak ? `${wlt}, ${streak}` : wlt, w, l, t, pf, pa, clincher };
          };

          const bufStats = findStats('2');
          const oppStats = findStats(oppId);

          bufRecord = bufStats.display;
          oppRecord = oppStats.display;
          billsSchedule.clincher = bufStats.clincher || '';
          if (bufStats.w + bufStats.l + bufStats.t > 0) { bufWins = bufStats.w; bufLosses = bufStats.l; bufTies = bufStats.t; }
          if (oppStats.w + oppStats.l + oppStats.t > 0) { oppWins = oppStats.w; oppLosses = oppStats.l; }

          const bufWinsEff = bufWins + 0.5 * bufTies;
          // Dynamically calculate AFC East & #1 Bye Magic Numbers from live records (Patriots=17, Dolphins=15, Jets=20)
          const eastRivalIds = ['17', '15', '20'];
          const rivalLossesEff = eastRivalIds
            .map(id => findStats(id))
            .filter(st => st.w + st.l + st.t > 0)
            .map(st => st.l + 0.5 * st.t);
          if (rivalLossesEff.length > 0) {
            const minRivalLossesEff = Math.min(...rivalLossesEff);
            const afcEastMagic = (['y', 'z', '*'].includes(bufStats.clincher))
              ? 0
              : Math.max(0, Math.ceil(18 - bufWinsEff - minRivalLossesEff));
            billsSchedule.afcEastMagic = afcEastMagic;
            billsSchedule.magicNumber = String(afcEastMagic);
          }

          const afcNode = (standData.children || []).find(c => /american/i.test(c.name || ''));
          const afcEntries = afcNode?.standings?.entries || [];
          const afcRivalLossesEff = afcEntries
            .filter(e => e.team?.id && e.team.id !== '2')
            .map(e => {
              const w = parseInt(e.stats?.find(s => s.name === 'wins')?.value || '0', 10);
              const l = parseInt(e.stats?.find(s => s.name === 'losses')?.value || '0', 10);
              const t = parseInt(e.stats?.find(s => s.name === 'ties')?.value || '0', 10);
              return w + l + t > 0 ? (l + 0.5 * t) : null;
            })
            .filter(v => v !== null);
          if (afcRivalLossesEff.length > 0) {
            const minAfcLossesEff = Math.min(...afcRivalLossesEff);
            billsSchedule.byeMagic = bufStats.clincher === '*'
              ? 0
              : Math.max(0, Math.ceil(18 - bufWinsEff - minAfcLossesEff));
          }

          // Dynamically compute Points/Game rank across all 32 NFL teams if pointsFor available
          const ppgList = allTeams
            .map(entry => {
              const w = parseInt(entry.stats?.find(s => s.name === 'wins')?.value || '0');
              const l = parseInt(entry.stats?.find(s => s.name === 'losses')?.value || '0');
              const t = parseInt(entry.stats?.find(s => s.name === 'ties')?.value || '0');
              const pf = getStatVal(entry, 'pointsFor');
              const gp = w + l + t;
              return gp > 0 && pf !== null ? { id: entry.team?.id, ppg: pf / gp } : null;
            })
            .filter(Boolean)
            .sort((a, b) => b.ppg - a.ppg);

          const ordinal = (n) => {
            const s = ['th', 'st', 'nd', 'rd'];
            const v = n % 100;
            return n + (s[(v - 20) % 10] || s[v] || s[0]);
          };

          const bufPpgIdx = ppgList.findIndex(x => x.id === '2');
          const oppPpgIdx = ppgList.findIndex(x => x.id === oppId);
          if (bufPpgIdx !== -1 && oppPpgIdx !== -1 && billsSchedule.efficiency?.[0]) {
            billsSchedule.efficiency[0] = {
              metric: 'Points / Game',
              bills: `${ppgList[bufPpgIdx].ppg.toFixed(1)} (${ordinal(bufPpgIdx + 1)})`,
              opp: `${ppgList[oppPpgIdx].ppg.toFixed(1)} (${ordinal(oppPpgIdx + 1)})`
            };
          }
        }

        const bufDisplay = bufRecord ? `Bills (${bufRecord})` : 'Bills (5-1, W2)';
        const oppDisplay = oppRecord ? `${oppName} (${oppRecord})` : `${oppName} (4-2, L1)`;

        const billsCompStatus = comp.status?.type?.state || 'pre';
        const billsStatusDetail = comp.status?.type?.shortDetail || (nextIsTbd ? 'TBD' : `${dateStr} • ${timeStr} ET`);
        const billsBufScore = bufComp?.score !== undefined ? String(bufComp.score) : '';
        const billsOppScore = oppComp?.score !== undefined ? String(oppComp.score) : '';

        let winChance = 60;
        if (comp.predictor?.homeTeam) {
          winChance = Math.round(isHome ? comp.predictor.homeTeam.gameProjection : (100 - comp.predictor.homeTeam.gameProjection));
        } else if (billsCompStatus === 'in' || billsCompStatus === 'post') {
          winChance = calculateLiveNflWinChance(billsBufScore, billsOppScore, billsStatusDetail, isHome ? 64 : 56);
        } else {
          const bufPct = bufWins / (bufWins + bufLosses || 1);
          const oppPct = oppWins / (oppWins + oppLosses || 1);
          const homeBonus = isHome ? 0.04 : -0.04;
          winChance = Math.min(88, Math.max(30, Math.round(((bufPct / (bufPct + oppPct || 1)) + homeBonus) * 100)));
        }

        billsSchedule.opponent = `${isHome ? 'vs.' : '@'} ${oppName}`;
        billsSchedule.oppShortName = oppName;
        billsSchedule.oppId = oppId;
        billsSchedule.oppCity = oppCity;
        billsSchedule.gameTime = nextIsTbd ? `${dateStr} • TBD` : `${dateStr} • ${timeStr} ET`;
        billsSchedule.isoTime = nextGame.date;
        billsSchedule.winChance = winChance;
        billsSchedule.matchupRecords = `${bufDisplay} vs. ${oppDisplay}`;
        billsSchedule.statusState = billsCompStatus;
        billsSchedule.statusDetail = billsStatusDetail;
        billsSchedule.bufScore = billsBufScore;
        billsSchedule.oppScore = billsOppScore;
        if (billsBufScore !== '' && billsOppScore !== '') {
          billsSchedule.liveScore = isHome ? `Bills ${billsBufScore} - ${billsOppScore} ${oppName}` : `${oppName} ${billsOppScore} - ${billsBufScore} Bills`;
        }
        const [billsStadium, matchupInjuries, nflEff] = await Promise.all([
          getNflStadium(isHome ? 'Buffalo Bills' : oppName, comp.venue, comp.weather, nextGame.date),
          fetchGameInjuries(nextGame.id, oppName, oppId),
          fetchNflTeamEfficiency(oppId, oppName, data.season?.year || 2026)
        ]);
        const billsBroadcast = resolveNFLBroadcast(tvNetwork, nextGame.date, { isTbd: nextIsTbd, statusDetail: billsStatusDetail, timeValid: nextTimeValid });
        const billsWindow = getNflWindow(nextGame.date, { isTbd: nextIsTbd, statusDetail: billsStatusDetail, timeValid: nextTimeValid });

        billsSchedule.broadcast = billsBroadcast;
        billsSchedule.announcers = billsBroadcast.crew;
        billsSchedule.venue = billsStadium.fullVenue;
        billsSchedule.roof = billsStadium.roof;
        billsSchedule.surface = billsStadium.surface;
        billsSchedule.weather = billsStadium.weather;
        billsSchedule.window = billsWindow.key;
        billsSchedule.windowLabel = billsBroadcast.badgeTitle;
        billsSchedule.windowBadge = billsBroadcast.badgeTitle;

        if (nflEff?.efficiency) {
          billsSchedule.efficiency = nflEff.efficiency;
        }
        if (nflEff?.turnoverRatio) {
          billsSchedule.turnoverRatio = nflEff.turnoverRatio;
        }
        if (matchupInjuries.length > 0) {
          billsSchedule.injuries = matchupInjuries;
        }
      }
    }
  } catch (err) {
    console.warn('Bills schedule fallback used:', err.message);
  }

  // 2. Sabres (Official NHL API)
  try {
    const [schedRes, standingsRes] = await Promise.all([
      fetch('https://api-web.nhle.com/v1/club-schedule-season/BUF/now'),
      fetch('https://api-web.nhle.com/v1/standings/now')
    ]);

    if (schedRes.ok) {
      const data = await schedRes.json();
      const games = data.games || [];

      // Build Full 82-Game Sabres Season Schedule
      const regGames = games.filter(g => g.gameType === 2);
      const sabresSeasonSchedule = regGames.map((g, idx) => {
        const gIsHome = g.homeTeam?.abbrev === 'BUF';
        const gBuf = gIsHome ? g.homeTeam : g.awayTeam;
        const gOpp = gIsHome ? g.awayTeam : g.homeTeam;
        const gIsPost = g.gameState === 'FINAL' || g.gameState === 'OFF';
        const gIsLive = g.gameState === 'LIVE' || g.gameState === 'CRIT';
        const gState = gIsLive ? 'in' : (gIsPost ? 'post' : 'pre');

        const gBufScore = gBuf?.score !== undefined ? Number(gBuf.score) : null;
        const gOppScore = gOpp?.score !== undefined ? Number(gOpp.score) : null;
        const gOutcome = g.gameOutcome?.lastPeriodType || 'REG';

        let gResult = null;
        if (gIsPost && gBufScore !== null && gOppScore !== null) {
          if (gBufScore > gOppScore) gResult = 'W';
          else if (gOutcome === 'OT' || gOutcome === 'SO') gResult = 'OTL';
          else gResult = 'L';
        }

        const gDt = new Date(g.startTimeUTC);
        const gDayOfWeek = gDt.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
        const gMonth = gDt.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short' });
        const gMonthUpper = gMonth.toUpperCase();
        const gDay = gDt.toLocaleDateString('en-US', { timeZone: 'America/New_York', day: 'numeric' });
        const gTime = gDt.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true }) + ' ET';
        const gMonthKey = g.gameDate?.slice(0, 7) || '2026-10';

        let gBroadcast = 'MSG-B';
        if (Array.isArray(g.tvBroadcasts) && g.tvBroadcasts.length > 0) {
          const msg = g.tvBroadcasts.find(b => b.network && (b.network.includes('MSG-B') || b.network === 'MSG'));
          if (msg) {
            gBroadcast = msg.network;
          } else {
            const nat = g.tvBroadcasts.find(b => b.network && /^(ESPN|ESPN\+|ABC|TNT|MAX|Prime)/i.test(b.network));
            if (nat) {
              gBroadcast = nat.network;
            } else {
              const hn = g.tvBroadcasts.find(b => b.market === 'H' || b.market === 'N') || g.tvBroadcasts[0];
              gBroadcast = hn.network || 'MSG-B';
            }
          }
        }

        const oppFullName = (gOpp.placeName?.default ? gOpp.placeName.default + ' ' : '') + (gOpp.commonName?.default || gOpp.abbrev);
        const oppShort = gOpp.commonName?.default || gOpp.placeName?.default || gOpp.abbrev;

        return {
          gameNumber: idx + 1,
          id: g.id,
          date: g.gameDate,
          isoTime: g.startTimeUTC,
          monthKey: gMonthKey,
          monthLabel: gMonthUpper,
          dayOfWeek: gDayOfWeek,
          dateFormatted: `${gMonth} ${gDay}`,
          timeFormatted: gTime,
          opponent: oppFullName,
          oppShortName: oppShort,
          oppAbbrev: gOpp.abbrev || '',
          isHome: gIsHome,
          statusState: gState,
          statusDetail: gIsPost ? (gOutcome === 'OT' ? 'Final/OT' : (gOutcome === 'SO' ? 'Final/SO' : 'Final')) : (gIsLive ? 'Live' : `${gMonth} ${gDay}`),
          bufScore: gBufScore,
          oppScore: gOppScore,
          result: gResult,
          outcome: gOutcome,
          broadcast: gBroadcast
        };
      });
      sabresSchedule.seasonSchedule = sabresSeasonSchedule;
      sabresSchedule._fromApi = true;

      const rawNextIdx = games.findIndex(g => g.gameState === 'LIVE' || g.gameState === 'CRIT' || (g.gameState !== 'FINAL' && g.gameState !== 'OFF' && (new Date(g.startTimeUTC) > new Date(Date.now() - 4 * 3600 * 1000))));
      const nextIdx = rawNextIdx !== -1 ? rawNextIdx : (games.length > 0 ? games.length - 1 : -1);
      const nextGame = nextIdx !== -1 ? games[nextIdx] : null;
      if (nextGame) {
        const isHome = nextGame.homeTeam.abbrev === 'BUF';
        const oppObj = isHome ? nextGame.awayTeam : nextGame.homeTeam;
        const oppAbbrev = oppObj.abbrev;
        const oppPlace = (oppObj.placeName?.default || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const oppCommon = (oppObj.commonName?.default || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const oppFullName = (oppPlace && oppCommon)
          ? `${oppPlace} ${oppCommon}`.replace(/^New York\s+(Rangers|Islanders)$/i, 'NY $1')
          : (oppCommon || oppPlace || oppAbbrev);
        const oppShortName = oppCommon || oppFullName;
        const oppName = oppFullName;
        const d = new Date(nextGame.startTimeUTC);

        // Compute dynamic Sabres & Opponent rest days
        if (nextIdx > 0 && games[nextIdx - 1]?.startTimeUTC) {
          const prevDate = new Date(games[nextIdx - 1].startTimeUTC);
          const diffDays = Math.max(1, Math.round((d - prevDate) / (1000 * 60 * 60 * 24)));
          if (diffDays <= 14) sabresSchedule.restSabres = diffDays;
        }
        try {
          const oppSchedRes = await fetch(`https://api-web.nhle.com/v1/club-schedule/${oppAbbrev}/week/now`);
          if (oppSchedRes.ok) {
            const oppSchedData = await oppSchedRes.json();
            const oppGames = oppSchedData.games || [];
            const oppNextIdx = oppGames.findIndex(g => g.id === nextGame.id || Math.abs(new Date(g.startTimeUTC) - d) < 20 * 3600 * 1000);
            if (oppNextIdx > 0 && oppGames[oppNextIdx - 1]?.startTimeUTC) {
              const oppPrevDate = new Date(oppGames[oppNextIdx - 1].startTimeUTC);
              const oppDiffDays = Math.max(1, Math.round((d - oppPrevDate) / (1000 * 60 * 60 * 24)));
              if (oppDiffDays <= 14) sabresSchedule.restOpp = oppDiffDays;
            }
          }
        } catch (_) {}

        const sRestDelta = sabresSchedule.restSabres - sabresSchedule.restOpp;
        if (sRestDelta > 0) {
          sabresSchedule.restDiff = sabresSchedule.restOpp === 1
            ? `Sabres +${sRestDelta} (${oppShortName} on Back-to-Back)`
            : `Sabres +${sRestDelta} (${sabresSchedule.restSabres}d vs ${sabresSchedule.restOpp}d Rest)`;
        } else if (sRestDelta < 0) {
          sabresSchedule.restDiff = sabresSchedule.restSabres === 1
            ? `${oppShortName} +${Math.abs(sRestDelta)} (Sabres on Back-to-Back)`
            : `${oppShortName} +${Math.abs(sRestDelta)} (${sabresSchedule.restSabres}d vs ${sabresSchedule.restOpp}d Rest)`;
        } else {
          sabresSchedule.restDiff = `Even Rest (Both on ${sabresSchedule.restSabres} Days Rest)`;
        }

        const dateStr = d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
        const timeStr = d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true });

        let tvNetwork = 'MSG-B';
        let tvMarket = isHome ? 'H' : 'A';
        if (Array.isArray(nextGame.tvBroadcasts) && nextGame.tvBroadcasts.length > 0) {
          const usNat = nextGame.tvBroadcasts.find(b => b.market === 'N' && b.countryCode === 'US');
          const sabresMarket = isHome ? 'H' : 'A';
          const sabresLocal = nextGame.tvBroadcasts.find(b => b.network && /MSG-B|^MSG$/i.test(b.network))
            || nextGame.tvBroadcasts.find(b => b.market === sabresMarket);
          const chosenBc = usNat || sabresLocal || nextGame.tvBroadcasts.find(b => b.market === 'N') || nextGame.tvBroadcasts[0];
          tvNetwork = chosenBc?.network || 'MSG-B';
          tvMarket = chosenBc?.market || sabresMarket;
        }

        let sabresPoints = 10;
        let oppPoints = 0;
        let sabresRecord = '';
        let oppRecord = '';
        let sabresStreak = '';
        let oppStreak = '';
        let allStandings = [];
        const nhlStandingsProbMap = new Map();

        if (standingsRes.ok) {
          const standingsData = await standingsRes.json();
          allStandings = standingsData.standings || [];
          allStandings.forEach(t => {
            const ptPct = t.pointPctg ?? (t.gamesPlayed ? (t.points ?? 0) / (t.gamesPlayed * 2) : 0.50);
            const normStr = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
            if (t.teamName?.default) {
              const tn = normStr(t.teamName.default);
              nhlStandingsProbMap.set(tn, ptPct);
              nhlStandingsProbMap.set(tn.replace(/^New York\s+(Rangers|Islanders)$/i, 'NY $1'), ptPct);
            }
            if (t.teamCommonName?.default) nhlStandingsProbMap.set(normStr(t.teamCommonName.default), ptPct);
            if (t.placeName?.default && !/^New York$/i.test(t.placeName.default.trim())) {
              nhlStandingsProbMap.set(normStr(t.placeName.default), ptPct);
            }
            if (t.teamAbbrev?.default) nhlStandingsProbMap.set(t.teamAbbrev.default, ptPct);
          });
          const bufStand = allStandings.find(s => s.teamAbbrev?.default === 'BUF');
          const oppStand = allStandings.find(s => s.teamAbbrev?.default === oppAbbrev);

          const ordinal = (n) => {
            const s = ['th', 'st', 'nd', 'rd'];
            const v = n % 100;
            return n + (s[(v - 20) % 10] || s[v] || s[0]);
          };

          // Dynamically compute Goals / Game and Goals Against / Game rankings across all 32 NHL teams
          const gfList = allStandings
            .filter(s => s.gamesPlayed > 0 && s.goalFor !== undefined)
            .map(s => ({ abbrev: s.teamAbbrev?.default, gpg: s.goalFor / s.gamesPlayed }))
            .sort((a, b) => b.gpg - a.gpg);
          const gaList = allStandings
            .filter(s => s.gamesPlayed > 0 && s.goalAgainst !== undefined)
            .map(s => ({ abbrev: s.teamAbbrev?.default, gapg: s.goalAgainst / s.gamesPlayed }))
            .sort((a, b) => a.gapg - b.gapg);

          const bufGfIdx = gfList.findIndex(x => x.abbrev === 'BUF');
          const oppGfIdx = gfList.findIndex(x => x.abbrev === oppAbbrev);
          if (bufGfIdx !== -1 && oppGfIdx !== -1 && sabresSchedule.efficiency?.[0]) {
            sabresSchedule.efficiency[0] = {
              metric: 'Goals / Game',
              sabres: `${gfList[bufGfIdx].gpg.toFixed(2)} (${ordinal(bufGfIdx + 1)})`,
              opp: `${gfList[oppGfIdx].gpg.toFixed(2)} (${ordinal(oppGfIdx + 1)})`
            };
          }

          const bufGaIdx = gaList.findIndex(x => x.abbrev === 'BUF');
          const oppGaIdx = gaList.findIndex(x => x.abbrev === oppAbbrev);
          if (bufGaIdx !== -1 && oppGaIdx !== -1 && sabresSchedule.efficiency?.[1]) {
            sabresSchedule.efficiency[1] = {
              metric: 'Goals Against / Game',
              sabres: `${gaList[bufGaIdx].gapg.toFixed(2)} (${ordinal(bufGaIdx + 1)})`,
              opp: `${gaList[oppGaIdx].gapg.toFixed(2)} (${ordinal(oppGaIdx + 1)})`
            };
          }

          const totalGames = sabresSchedule.seasonSchedule.length || 84;
          const lateSeasonThreshold = totalGames - 20;

          if (bufStand) {
            sabresPoints = bufStand.points;
            sabresRecord = `${bufStand.wins}-${bufStand.losses}-${bufStand.otLosses}`;
            sabresStreak = bufStand.streakCode ? `${bufStand.streakCode}${bufStand.streakCount || ''}` : '';
            if (bufStand.gamesPlayed && bufStand.gamesPlayed > 0) {
              const projPace = Math.round((sabresPoints / bufStand.gamesPlayed) * totalGames);
              sabresSchedule.projectedPoints = projPace;
              sabresSchedule.tragicNumber = `${projPace} PTS`;
            }

            // Compute live Eastern Conference Wild Card 2 cutline pace & late-season Magic / Elimination numbers
            const eastTeams = allStandings.filter(s => s.conferenceAbbrev === 'E' && s.gamesPlayed > 0);
            const wc2Team = eastTeams.find(s => s.wildcardSequence === 2) ||
              [...eastTeams].sort((a, b) => (b.pointPctg ?? 0) - (a.pointPctg ?? 0))[7];
            const wc3Team = eastTeams.find(s => s.wildcardSequence === 3) ||
              [...eastTeams].sort((a, b) => (b.pointPctg ?? 0) - (a.pointPctg ?? 0))[8];

            if (wc2Team && wc2Team.gamesPlayed >= 10) {
              const rawCutline = Math.round((wc2Team.points / wc2Team.gamesPlayed) * totalGames);
              sabresSchedule.cutlinePoints = Math.max(88, Math.min(106, rawCutline));
            } else {
              sabresSchedule.cutlinePoints = Math.round((95 / 82) * totalGames);
            }

            if (bufStand.gamesPlayed >= lateSeasonThreshold && wc2Team && wc3Team) {
              const inPlayoffSpot = (bufStand.divisionSequence >= 1 && bufStand.divisionSequence <= 3) ||
                (bufStand.wildcardSequence === 1 || bufStand.wildcardSequence === 2);
              if (inPlayoffSpot) {
                const chaserMaxPts = wc3Team.points + 2 * Math.max(0, totalGames - wc3Team.gamesPlayed);
                const ptsNeeded = Math.max(0, chaserMaxPts + 1 - sabresPoints);
                if (ptsNeeded > 0 && ptsNeeded <= 24) {
                  sabresSchedule.magicNumber = String(ptsNeeded);
                }
              } else {
                const bufMaxPts = sabresPoints + 2 * Math.max(0, totalGames - bufStand.gamesPlayed);
                const elimMargin = bufMaxPts - wc2Team.points;
                if (elimMargin <= 0) {
                  sabresSchedule.eliminated = true;
                } else if (elimMargin <= 16) {
                  sabresSchedule.tragicNumber = `E# ${elimMargin}`;
                }
              }
            }

            if (bufStand.clinchIndicator) {
              const ind = String(bufStand.clinchIndicator).toLowerCase();
              if (['x', 'y', 'p', 'z'].includes(ind)) {
                sabresSchedule.clinched = true;
                sabresSchedule.clinchAlert = { active: true, scenario: 'Buffalo Sabres have clinched an NHL playoff berth.' };
              } else if (ind === 'e') {
                sabresSchedule.eliminated = true;
                sabresSchedule.clinchAlert = { active: true, scenario: 'Buffalo Sabres are eliminated from playoff contention.' };
              }
            }
          }
          if (oppStand) {
            oppPoints = oppStand.points;
            oppRecord = `${oppStand.wins}-${oppStand.losses}-${oppStand.otLosses}`;
            oppStreak = oppStand.streakCode ? `${oppStand.streakCode}${oppStand.streakCount || ''}` : '';
          }
        }

        const bufInfo = sabresStreak ? `Sabres (${sabresRecord}, ${sabresPoints} pts, ${sabresStreak})` : `Sabres (${sabresRecord}, ${sabresPoints} pts)`;
        const oppInfo = oppStreak ? `${oppName} (${oppRecord}, ${oppPoints} pts, ${oppStreak})` : `${oppName} (${oppRecord}, ${oppPoints} pts)`;

        const sArena = getNhlArena(isHome ? 'Buffalo Sabres' : (oppName || oppAbbrev));
        const sBroadcast = getNhlBroadcast(tvNetwork, isHome ? 'Buffalo Sabres' : oppName, isHome ? oppName : 'Buffalo Sabres', true, tvMarket);
        const sWindow = getNhlWindow(nextGame.startTimeUTC);

        const isLive = nextGame.gameState === 'LIVE' || nextGame.gameState === 'CRIT';
        const isPost = nextGame.gameState === 'FINAL' || nextGame.gameState === 'OFF';
        const bufScore = isHome ? nextGame.homeTeam?.score : nextGame.awayTeam?.score;
        const oppScore = isHome ? nextGame.awayTeam?.score : nextGame.homeTeam?.score;
        const statusState = isLive ? 'in' : (isPost ? 'post' : 'pre');
        const periodNum = nextGame.periodDescriptor?.number || 1;
        const periodType = nextGame.periodDescriptor?.periodType || 'REG';
        const statusDetail = isLive
          ? (periodType === 'SO' ? 'Shootout' : (periodType === 'OT' ? 'Overtime' : `Period ${periodNum}`))
          : (isPost ? (periodType === 'SO' ? 'Final/SO' : (periodType === 'OT' ? 'Final/OT' : 'Final')) : `${dateStr} • ${timeStr} ET`);

        const preGameOdds = calculateNhlOddsProb(
          isHome ? 'Buffalo Sabres' : oppName,
          isHome ? oppName : 'Buffalo Sabres',
          nhlStandingsProbMap,
          null
        );
        let sabresWinProb = isHome ? preGameOdds.homeWinChance : preGameOdds.awayWinChance;
        if (isLive || isPost) {
          sabresWinProb = calculateLiveNhlWinChance(bufScore, oppScore, statusDetail, sabresWinProb);
        }

        const seasonId = allStandings[0]?.seasonId || nextGame.season || 20262027;
        const [sInjuries, nhlEff] = await Promise.all([
          fetchNhlGameInjuries(oppName, oppAbbrev),
          fetchNhlTeamEfficiency(oppAbbrev, oppName, allStandings, seasonId)
        ]);
        if (nhlEff?.efficiency) {
          sabresSchedule.efficiency = nhlEff.efficiency;
        }
        if (nhlEff?.specialTeams) {
          sabresSchedule.specialTeams = nhlEff.specialTeams;
        }

        sabresSchedule = {
          ...sabresSchedule,
          opponent: `${isHome ? 'vs.' : '@'} ${oppName}`,
          oppShortName,
          oppAbbrev,
          gameTime: `${dateStr} • ${timeStr} ET`,
          isoTime: nextGame.startTimeUTC,
          winChance: sabresWinProb,
          matchupRecords: `${bufInfo} vs. ${oppInfo}`,
          statusState,
          statusDetail,
          bufScore: bufScore !== undefined ? String(bufScore) : '',
          oppScore: oppScore !== undefined ? String(oppScore) : '',
          liveScore: (bufScore !== undefined && oppScore !== undefined) ? (isHome ? `Sabres ${bufScore} - ${oppScore} ${oppName}` : `${oppName} ${oppScore} - ${bufScore} Sabres`) : null,
          broadcast: sBroadcast.network,
          announcers: sBroadcast.crew,
          venue: sArena.city ? `${sArena.venue}, ${sArena.city}` : sArena.venue,
          arena: sArena.venue,
          city: sArena.city,
          window: sWindow.key,
          windowLabel: sWindow.label,
          windowBadge: sWindow.badge,
          injuries: sInjuries
        };
      }
    }
  } catch (err) {
    console.warn('Sabres schedule fallback used:', err.message);
  }

  return { billsSchedule, sabresSchedule };
}

const NLL_ARENAS = {
  'Buffalo Bandits': 'KeyBank Center, Buffalo, NY',
  'BUF': 'KeyBank Center, Buffalo, NY',
  'Calgary Roughnecks': 'Scotiabank Saddledome, Calgary, AB',
  'CGY': 'Scotiabank Saddledome, Calgary, AB',
  'Colorado Mammoth': 'Ball Arena, Denver, CO',
  'COL': 'Ball Arena, Denver, CO',
  'Georgia Swarm': 'Gas South Arena, Duluth, GA',
  'GA': 'Gas South Arena, Duluth, GA',
  'Halifax Thunderbirds': 'Scotiabank Centre, Halifax, NS',
  'HFX': 'Scotiabank Centre, Halifax, NS',
  'Las Vegas Desert Dogs': "Lee's Family Forum, Henderson, NV",
  'LV': "Lee's Family Forum, Henderson, NV",
  'Oshawa FireWolves': 'Tribute Communities Centre, Oshawa, ON',
  'OSH': 'Tribute Communities Centre, Oshawa, ON',
  'Rochester Knighthawks': 'Blue Cross Arena, Rochester, NY',
  'ROC': 'Blue Cross Arena, Rochester, NY',
  'San Diego Seals': 'Pechanga Arena, San Diego, CA',
  'SD': 'Pechanga Arena, San Diego, CA',
  'Saskatchewan Rush': 'SaskTel Centre, Saskatoon, SK',
  'SAS': 'SaskTel Centre, Saskatoon, SK',
  'Toronto Rock': 'TD Coliseum, Hamilton, ON',
  'TOR': 'TD Coliseum, Hamilton, ON',
  'Vancouver Warriors': 'Rogers Arena, Vancouver, BC',
  'VAN': 'Rogers Arena, Vancouver, BC'
};

function formatNllEtParts(isoStr) {
  const dt = new Date(isoStr);
  if (isNaN(dt.getTime())) {
    return {
      date: '',
      monthKey: '',
      monthLabel: '',
      dayOfWeek: '',
      dateFormatted: 'TBD',
      timeFormatted: 'TBD',
      gameTime: 'TBD'
    };
  }
  const nyDateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(dt); // YYYY-MM-DD
  const monthKey = nyDateParts.slice(0, 7);
  const monthLabel = dt.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short' }).toUpperCase();
  const dayOfWeek = dt.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
  const dateFormatted = dt.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });
  const time12 = dt.toLocaleTimeString('en-US', {
    timeZone: 'America/New_York',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
  const timeFormatted = `${time12} ET`;
  return {
    date: nyDateParts,
    monthKey,
    monthLabel,
    dayOfWeek,
    dateFormatted,
    timeFormatted,
    gameTime: `${dayOfWeek}, ${dateFormatted} • ${timeFormatted}`
  };
}

function formatOrdinalSimple(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function estimateNllWinChance(teamSt, oppSt, isHome) {
  const tGp = (teamSt?.wins || 0) + (teamSt?.losses || 0);
  const oGp = (oppSt?.wins || 0) + (oppSt?.losses || 0);
  const homeBoost = isHome ? 0.16 : -0.16;
  if (tGp === 0 && oGp === 0) {
    return isHome ? 54 : 46;
  }
  const tPct = tGp > 0 ? (teamSt.wins / tGp) : 0.5;
  const oPct = oGp > 0 ? (oppSt.wins / oGp) : 0.5;
  const tDiffPg = tGp > 0 ? (teamSt.diff / tGp) : 0;
  const oDiffPg = oGp > 0 ? (oppSt.diff / oGp) : 0;
  const z = homeBoost + (tPct - oPct) * 1.8 + (tDiffPg - oDiffPg) * 0.16;
  const prob = Math.round((1 / (1 + Math.exp(-z))) * 100);
  return Math.max(18, Math.min(82, prob));
}

function computeNllTeamForm(events, targetIsoTime, teamId, teamAbbrev) {
  let homeW = 0, homeL = 0, awayW = 0, awayL = 0;
  const completed = [];
  const targetMs = targetIsoTime ? new Date(targetIsoTime).getTime() : NaN;
  let lastGameMs = null;

  (events || []).forEach(ev => {
    const comp = ev.competitions?.[0] || {};
    const competitors = comp.competitors || [];
    const teamComp = competitors.find(c => String(c.id || c.team?.id) === String(teamId) || c.team?.abbreviation === teamAbbrev);
    const oppComp = competitors.find(c => c !== teamComp);
    if (!teamComp || !oppComp) return;

    const statusState = comp.status?.type?.state || 'pre';
    const evMs = new Date(ev.date).getTime();
    if (!isNaN(targetMs) && !isNaN(evMs) && evMs < targetMs - 3600000) {
      if (statusState === 'post' || evMs < Date.now()) {
        if (lastGameMs === null || evMs > lastGameMs) lastGameMs = evMs;
      }
    }

    if (statusState === 'post') {
      const tScore = Number(teamComp.score?.value ?? teamComp.score?.displayValue);
      const oScore = Number(oppComp.score?.value ?? oppComp.score?.displayValue);
      if (Number.isFinite(tScore) && Number.isFinite(oScore)) {
        const win = tScore > oScore;
        const isHome = teamComp.homeAway === 'home';
        if (isHome) {
          if (win) homeW++; else homeL++;
        } else {
          if (win) awayW++; else awayL++;
        }
        completed.push(win ? 'W' : 'L');
      }
    }
  });

  let streak = '—';
  if (completed.length > 0) {
    const last = completed[completed.length - 1];
    let cnt = 0;
    for (let i = completed.length - 1; i >= 0; i--) {
      if (completed[i] === last) cnt++;
      else break;
    }
    streak = `${last}${cnt}`;
  }

  const last5Arr = completed.slice(-5);
  const l5W = last5Arr.filter(r => r === 'W').length;
  const l5L = last5Arr.length - l5W;
  const restDays = (!isNaN(targetMs) && lastGameMs !== null)
    ? Math.max(1, Math.round((targetMs - lastGameMs) / (1000 * 60 * 60 * 24)))
    : null;

  return {
    homeRecord: `${homeW}-${homeL}`,
    awayRecord: `${awayW}-${awayL}`,
    last5: last5Arr.length > 0 ? `${l5W}-${l5L}` : '0-0',
    streak,
    restDays: (restDays !== null && restDays <= 35) ? restDays : null
  };
}

function buildNllLeagueRankMap(standings, getter, ascending = false) {
  const sorted = [...standings].sort((a, b) => ascending ? (getter(a) - getter(b)) : (getter(b) - getter(a)));
  const map = new Map();
  sorted.forEach((row, idx) => {
    map.set(row.abbrev || row.team, idx + 1);
  });
  return map;
}

async function fetchBanditsData() {
  const fallback = {
    team: 'Buffalo Bandits',
    record: '0-0',
    wins: 0,
    losses: 0,
    winPct: '.000',
    standingPosition: 1,
    standingSummary: '1st in NLL',
    playoffLineRank: 8,
    inPlayoffSpot: true,
    projectedWins: null,
    magicNumber: null,
    clinchAlert: {
      active: false,
      scenario: 'Top 8 of 12 NLL teams qualify for the postseason.'
    },
    goalsFor: 0,
    goalsAgainst: 0,
    goalDiff: 0,
    streak: '—',
    gamesPlayed: 0,
    gamesRemaining: 18,
    nextGame: {
      opponent: 'vs. Georgia Swarm',
      oppShortName: 'Swarm',
      oppFullName: 'Georgia Swarm',
      oppId: '125425',
      oppAbbrev: 'GA',
      isHome: true,
      gameTime: 'Sat, Nov 28 • 7:00 PM ET',
      isoTime: '2026-11-29T00:00Z',
      winChance: 54,
      matchupRecords: 'Bandits (0-0) vs. Swarm (0-0)',
      broadcast: 'ESPN+',
      venue: 'KeyBank Center, Buffalo, NY',
      statusState: 'pre',
      statusDetail: 'Sat, Nov 28 • 7:00 PM ET',
      bufScore: '',
      oppScore: '',
      liveScore: null,
      restAdvantage: {
        banditsDays: null,
        oppDays: null,
        summary: 'Season Opener (Both Teams Fresh)'
      },
      scoringEdge: {
        bandits: '0.0 GF/G | 0.0 GA/G',
        opp: '0.0 GF/G | 0.0 GA/G',
        advantage: 'Even Margin (Season Opener)'
      },
      efficiency: [
        { metric: 'Goals / Game', bandits: '0.0', opp: '0.0' },
        { metric: 'Goals Against / Game', bandits: '0.0', opp: '0.0' },
        { metric: 'Goal Diff / Game', bandits: '0.0', opp: '0.0' },
        { metric: 'Win %', bandits: '.000', opp: '.000' },
        { metric: 'Home / Road Split', bandits: '0-0 Home', opp: '0-0 Away' },
        { metric: 'Last 5 Form', bandits: '0-0 (Opener)', opp: '0-0 (Opener)' }
      ]
    },
    standings: [],
    seasonSchedule: [],
    seasonSeries: [],
    recentResults: [],
    leagueScoreboard: [],
    teamStats: []
  };

  try {
    const [schedRes, standRes, sbRes] = await Promise.all([
      fetch('https://site.api.espn.com/apis/site/v2/sports/lacrosse/nll/teams/125429/schedule', { signal: AbortSignal.timeout(10000) }).then(r => r.ok ? r.json() : null),
      fetch('https://site.api.espn.com/apis/v2/sports/lacrosse/nll/standings', { signal: AbortSignal.timeout(10000) }).then(r => r.ok ? r.json() : null),
      fetch('https://site.api.espn.com/apis/site/v2/sports/lacrosse/nll/scoreboard', { signal: AbortSignal.timeout(10000) }).then(r => r.ok ? r.json() : null)
    ]);

    // 1. Parse NLL Standings
    const standings = [];
    const entries = standRes?.standings?.entries || [];
    entries.forEach(entry => {
      const t = entry.team || {};
      const statsMap = {};
      (entry.stats || []).forEach(st => {
        statsMap[st.name] = st;
      });
      const wins = Number(statsMap.wins?.value ?? 0);
      const losses = Number(statsMap.losses?.value ?? 0);
      const gp = wins + losses;
      const winPctVal = Number(statsMap.winPercent?.value ?? 0);
      const winPct = statsMap.winPercent?.displayValue || '.000';
      const gf = Number(statsMap.pointsFor?.value ?? 0);
      const ga = Number(statsMap.pointsAgainst?.value ?? 0);
      const diff = Number(statsMap.pointDifferential?.value ?? (gf - ga));
      const streakStr = statsMap.streak?.displayValue || '—';
      standings.push({
        teamId: String(t.id || ''),
        team: t.displayName || t.name || 'Team',
        shortName: t.shortDisplayName || t.name || t.displayName || 'Team',
        abbrev: t.abbreviation || '',
        gp,
        wins,
        losses,
        winPctVal,
        winPct,
        gf,
        ga,
        diff,
        gfPerGame: gp > 0 ? Number((gf / gp).toFixed(1)) : 0,
        gaPerGame: gp > 0 ? Number((ga / gp).toFixed(1)) : 0,
        diffPerGame: gp > 0 ? Number((diff / gp).toFixed(1)) : 0,
        streak: streakStr,
        isBandits: t.id === '125429' || t.abbreviation === 'BUF'
      });
    });

    standings.sort((a, b) => {
      if (b.winPctVal !== a.winPctVal) return b.winPctVal - a.winPctVal;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.diff !== a.diff) return b.diff - a.diff;
      return b.gf - a.gf;
    });
    standings.forEach((row, idx) => {
      row.rank = idx + 1;
      row.inPlayoffs = row.rank <= 8;
    });

    const gfRanks = buildNllLeagueRankMap(standings, r => r.gfPerGame, false);
    const gaRanks = buildNllLeagueRankMap(standings, r => r.gaPerGame, true);
    const diffRanks = buildNllLeagueRankMap(standings, r => r.diffPerGame, false);
    const pctRanks = buildNllLeagueRankMap(standings, r => r.winPctVal, false);

    const standingsClean = standings.map(({ winPctVal, ...rest }) => rest);

    const banditsStanding = standingsClean.find(s => s.isBandits) || {
      teamId: '125429',
      rank: 1,
      team: 'Buffalo Bandits',
      shortName: 'Bandits',
      abbrev: 'BUF',
      gp: 0,
      wins: 0,
      losses: 0,
      winPct: '.000',
      gf: 0,
      ga: 0,
      diff: 0,
      gfPerGame: 0,
      gaPerGame: 0,
      diffPerGame: 0,
      streak: '—',
      inPlayoffs: true
    };

    // 2. Parse Bandits Season Schedule
    const events = schedRes?.events || [];
    const seasonSchedule = events.map((ev, idx) => {
      const comp = ev.competitions?.[0] || {};
      const competitors = comp.competitors || [];
      const bufComp = competitors.find(c => c.id === '125429' || c.team?.id === '125429' || c.team?.abbreviation === 'BUF') || {};
      const oppComp = competitors.find(c => c !== bufComp) || {};
      const isHome = bufComp.homeAway === 'home';
      const oppName = oppComp.team?.displayName || 'Opponent';
      const oppShortName = oppComp.team?.shortDisplayName || oppComp.team?.name || oppName;
      const oppAbbrev = oppComp.team?.abbreviation || '';
      const oppId = String(oppComp.team?.id || oppComp.id || '');
      const homeKey = isHome ? 'BUF' : (oppAbbrev || oppName);
      const venue = comp.venue?.fullName || NLL_ARENAS[homeKey] || NLL_ARENAS[oppName] || 'KeyBank Center, Buffalo, NY';
      const broadcast = comp.broadcasts?.[0]?.media?.shortName || 'ESPN+';
      const statusState = comp.status?.type?.state || 'pre';
      const bufScoreRaw = bufComp.score?.value ?? (bufComp.score?.displayValue !== undefined ? Number(bufComp.score.displayValue) : null);
      const oppScoreRaw = oppComp.score?.value ?? (oppComp.score?.displayValue !== undefined ? Number(oppComp.score.displayValue) : null);
      const bufScore = Number.isFinite(bufScoreRaw) ? bufScoreRaw : null;
      const oppScore = Number.isFinite(oppScoreRaw) ? oppScoreRaw : null;
      const result = (statusState === 'post' && bufScore !== null && oppScore !== null)
        ? (bufScore > oppScore ? 'W' : 'L')
        : null;

      const parts = formatNllEtParts(ev.date);
      let statusDetail = parts.timeFormatted;
      if (statusState === 'post') statusDetail = 'Final';
      else if (statusState === 'in') statusDetail = comp.status?.type?.shortDetail || comp.status?.type?.detail || 'Live';

      return {
        gameNumber: idx + 1,
        id: String(ev.id || idx + 1),
        date: parts.date,
        isoTime: ev.date,
        monthKey: parts.monthKey,
        monthLabel: parts.monthLabel,
        dayOfWeek: parts.dayOfWeek,
        dateFormatted: parts.dateFormatted,
        timeFormatted: parts.timeFormatted,
        opponent: oppName,
        oppShortName,
        oppAbbrev,
        oppId,
        isHome,
        venue,
        statusState,
        statusDetail,
        bufScore,
        oppScore,
        result,
        broadcast
      };
    });

    // Compute streak & played/remaining counts
    const totalGames = seasonSchedule.length || 18;
    const completedGames = seasonSchedule.filter(g => g.statusState === 'post' && g.result);
    const gamesPlayed = completedGames.length;
    const gamesRemaining = Math.max(0, totalGames - gamesPlayed);
    const banditsForm = computeNllTeamForm(events, null, '125429', 'BUF');
    const streak = banditsForm.streak !== '—' ? banditsForm.streak : (banditsStanding.streak || '—');
    if (banditsStanding.streak === '—' && streak !== '—') {
      banditsStanding.streak = streak;
    }

    const recentResults = completedGames.slice(-5).reverse();

    // 3. Determine Next Game + Fetch Opponent Schedule for Rest/Splits + Multi-Day League Slate
    const activeGame = seasonSchedule.find(g => g.statusState === 'in')
      || seasonSchedule.find(g => g.statusState === 'pre')
      || seasonSchedule[seasonSchedule.length - 1];

    const oppStandLookup = activeGame
      ? standingsClean.find(s => s.abbrev === activeGame.oppAbbrev || s.team === activeGame.opponent || (activeGame.oppId && s.teamId === activeGame.oppId))
      : null;
    const oppIdToFetch = activeGame?.oppId || oppStandLookup?.teamId || '';

    // Collect calendar dates in [now - 2 days, now + 8 days] for full weekly NLL slate
    const nowMs = Date.now();
    const minWindowMs = nowMs - (2 * 24 * 60 * 60 * 1000);
    const maxWindowMs = nowMs + (8 * 24 * 60 * 60 * 1000);
    const calendarDates = [];
    (sbRes?.leagues?.[0]?.calendar || []).forEach(iso => {
      const ms = new Date(iso).getTime();
      if (!isNaN(ms) && ms >= minWindowMs && ms <= maxWindowMs) {
        const ymd = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/New_York',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(new Date(ms)).replace(/-/g, '');
        if (!calendarDates.includes(ymd)) calendarDates.push(ymd);
      }
    });

    const [oppSchedRes, ...extraSbRes] = await Promise.all([
      oppIdToFetch
        ? fetch(`https://site.api.espn.com/apis/site/v2/sports/lacrosse/nll/teams/${oppIdToFetch}/schedule`, { signal: AbortSignal.timeout(8000) }).then(r => r.ok ? r.json() : null).catch(() => null)
        : Promise.resolve(null),
      ...calendarDates.slice(0, 6).map(ymd =>
        fetch(`https://site.api.espn.com/apis/site/v2/sports/lacrosse/nll/scoreboard?dates=${ymd}`, { signal: AbortSignal.timeout(8000) }).then(r => r.ok ? r.json() : null).catch(() => null)
      )
    ]);

    let nextGame = fallback.nextGame;
    let efficiency = fallback.nextGame.efficiency;
    let seasonSeries = [];

    if (activeGame) {
      const oppStanding = oppStandLookup || {
        teamId: oppIdToFetch,
        rank: 1,
        wins: 0,
        losses: 0,
        gp: 0,
        gf: 0,
        ga: 0,
        diff: 0,
        gfPerGame: 0,
        gaPerGame: 0,
        diffPerGame: 0,
        winPct: '.000',
        abbrev: activeGame.oppAbbrev
      };

      const banditsMatchupForm = computeNllTeamForm(events, activeGame.isoTime, '125429', 'BUF');
      const oppMatchupForm = computeNllTeamForm(oppSchedRes?.events || [], activeGame.isoTime, oppStanding.teamId || oppIdToFetch, oppStanding.abbrev || activeGame.oppAbbrev);

      const parts = formatNllEtParts(activeGame.isoTime);
      const prefix = activeGame.isHome ? 'vs.' : '@';
      const bufRecStr = `${banditsStanding.wins}-${banditsStanding.losses}`;
      const oppRecStr = `${oppStanding.wins}-${oppStanding.losses}`;
      const hasScore = activeGame.bufScore !== null && activeGame.oppScore !== null;
      const preProb = estimateNllWinChance(banditsStanding, oppStanding, activeGame.isHome);
      const winChance = (activeGame.statusState === 'post' && hasScore)
        ? (activeGame.bufScore > activeGame.oppScore ? 100 : (activeGame.bufScore < activeGame.oppScore ? 0 : 50))
        : preProb;

      // Rest Differential
      let restSummary = 'Season Opener (Both Teams Fresh)';
      if (banditsMatchupForm.restDays !== null && oppMatchupForm.restDays !== null) {
        const delta = banditsMatchupForm.restDays - oppMatchupForm.restDays;
        if (delta > 0) restSummary = `Bandits +${delta} (${banditsMatchupForm.restDays}d vs ${oppMatchupForm.restDays}d Rest)`;
        else if (delta < 0) restSummary = `${activeGame.oppShortName} +${Math.abs(delta)} (${banditsMatchupForm.restDays}d vs ${oppMatchupForm.restDays}d Rest)`;
        else restSummary = `Even Rest (Both on ${banditsMatchupForm.restDays} Days Rest)`;
      } else if (banditsMatchupForm.restDays !== null) {
        restSummary = `Bandits on ${banditsMatchupForm.restDays}d Rest`;
      } else if (oppMatchupForm.restDays !== null) {
        restSummary = `${activeGame.oppShortName} on ${oppMatchupForm.restDays}d Rest`;
      }

      const restAdvantage = {
        banditsDays: banditsMatchupForm.restDays,
        oppDays: oppMatchupForm.restDays,
        summary: restSummary
      };

      // Scoring & Goal Differential Edge
      const bufGp = banditsStanding.gp || 0;
      const oppGp = oppStanding.gp || 0;
      const hasAnyGames = bufGp > 0 || oppGp > 0;
      const bufDiffPg = bufGp > 0 ? (banditsStanding.diff / bufGp) : 0;
      const oppDiffPg = oppGp > 0 ? (oppStanding.diff / oppGp) : 0;
      const netEdge = bufDiffPg - oppDiffPg;
      let edgeSummary = 'Even Margin (Season Opener)';
      if (hasAnyGames) {
        if (Math.abs(netEdge) < 0.05) edgeSummary = 'Even Goal Margin';
        else if (netEdge > 0) edgeSummary = `Bandits +${netEdge.toFixed(1)} Goals/Gm Edge`;
        else edgeSummary = `${activeGame.oppShortName} +${Math.abs(netEdge).toFixed(1)} Goals/Gm Edge`;
      }

      const scoringEdge = {
        bandits: `${banditsStanding.gfPerGame.toFixed(1)} GF/G | ${banditsStanding.gaPerGame.toFixed(1)} GA/G`,
        opp: `${oppStanding.gfPerGame.toFixed(1)} GF/G | ${oppStanding.gaPerGame.toFixed(1)} GA/G`,
        advantage: edgeSummary
      };

      const bufKey = banditsStanding.abbrev || banditsStanding.team;
      const oppKey = oppStanding.abbrev || oppStanding.team;
      const fmtValWithRank = (valStr, rankMap, key, allowRank) => {
        if (!allowRank) return valStr;
        const rk = rankMap.get(key);
        return rk ? `${valStr} (${formatOrdinalSimple(rk)})` : valStr;
      };

      const bufSplitLabel = activeGame.isHome ? `${banditsMatchupForm.homeRecord} Home` : `${banditsMatchupForm.awayRecord} Away`;
      const oppSplitLabel = activeGame.isHome ? `${oppMatchupForm.awayRecord} Away` : `${oppMatchupForm.homeRecord} Home`;
      const bufFormLabel = banditsMatchupForm.last5 === '0-0' ? '0-0 (Opener)' : `${banditsMatchupForm.last5} (${banditsMatchupForm.streak})`;
      const oppFormLabel = oppMatchupForm.last5 === '0-0' ? '0-0 (Opener)' : `${oppMatchupForm.last5} (${oppMatchupForm.streak})`;

      efficiency = [
        {
          metric: 'Goals / Game',
          bandits: fmtValWithRank(banditsStanding.gfPerGame.toFixed(1), gfRanks, bufKey, hasAnyGames && bufGp > 0),
          opp: fmtValWithRank(oppStanding.gfPerGame.toFixed(1), gfRanks, oppKey, hasAnyGames && oppGp > 0)
        },
        {
          metric: 'Goals Against / Game',
          bandits: fmtValWithRank(banditsStanding.gaPerGame.toFixed(1), gaRanks, bufKey, hasAnyGames && bufGp > 0),
          opp: fmtValWithRank(oppStanding.gaPerGame.toFixed(1), gaRanks, oppKey, hasAnyGames && oppGp > 0)
        },
        {
          metric: 'Goal Diff / Game',
          bandits: fmtValWithRank((bufDiffPg > 0 ? `+${bufDiffPg.toFixed(1)}` : bufDiffPg.toFixed(1)), diffRanks, bufKey, hasAnyGames && bufGp > 0),
          opp: fmtValWithRank((oppDiffPg > 0 ? `+${oppDiffPg.toFixed(1)}` : oppDiffPg.toFixed(1)), diffRanks, oppKey, hasAnyGames && oppGp > 0)
        },
        {
          metric: 'Win %',
          bandits: fmtValWithRank(banditsStanding.winPct, pctRanks, bufKey, hasAnyGames && bufGp > 0),
          opp: fmtValWithRank(oppStanding.winPct, pctRanks, oppKey, hasAnyGames && oppGp > 0)
        },
        {
          metric: 'Home / Road Split',
          bandits: bufSplitLabel,
          opp: oppSplitLabel
        },
        {
          metric: 'Last 5 Form',
          bandits: bufFormLabel,
          opp: oppFormLabel
        }
      ];

      nextGame = {
        opponent: `${prefix} ${activeGame.opponent}`,
        oppShortName: activeGame.oppShortName,
        oppFullName: activeGame.opponent,
        oppId: oppIdToFetch,
        oppAbbrev: activeGame.oppAbbrev,
        isHome: activeGame.isHome,
        gameTime: parts.gameTime,
        isoTime: activeGame.isoTime,
        winChance,
        matchupRecords: `Bandits (${bufRecStr}) vs. ${activeGame.oppShortName} (${oppRecStr})`,
        broadcast: activeGame.broadcast,
        venue: activeGame.venue,
        statusState: activeGame.statusState,
        statusDetail: activeGame.statusState === 'pre' ? parts.gameTime : activeGame.statusDetail,
        bufScore: hasScore ? String(activeGame.bufScore) : '',
        oppScore: hasScore ? String(activeGame.oppScore) : '',
        liveScore: hasScore
          ? (activeGame.isHome
            ? `Bandits ${activeGame.bufScore} - ${activeGame.oppScore} ${activeGame.oppShortName}`
            : `${activeGame.oppShortName} ${activeGame.oppScore} - ${activeGame.bufScore} Bandits`)
          : null,
        restAdvantage,
        scoringEdge,
        efficiency
      };

      seasonSeries = seasonSchedule.filter(g =>
        (activeGame.oppAbbrev && g.oppAbbrev === activeGame.oppAbbrev) || g.opponent === activeGame.opponent
      );
    }

    // Playoff Picture, Clinching & Pace
    const projectedWins = gamesPlayed > 0 ? Math.round((banditsStanding.wins / gamesPlayed) * totalGames) : null;
    const ninthTeam = standingsClean[8];
    const eighthTeam = standingsClean[7];
    let magicNumber = null;
    let clinchAlert = {
      active: false,
      scenario: 'Top 8 of 12 NLL teams qualify for the playoffs.'
    };
    if (gamesPlayed > 0 && ninthTeam && eighthTeam) {
      const ninthMaxWins = ninthTeam.wins + Math.max(0, totalGames - ninthTeam.gp);
      const eighthMaxWins = eighthTeam.wins + Math.max(0, totalGames - eighthTeam.gp);
      const bufMaxWins = banditsStanding.wins + gamesRemaining;
      if (banditsStanding.inPlayoffs && banditsStanding.wins > ninthMaxWins) {
        magicNumber = '0';
        clinchAlert = { active: true, scenario: 'Buffalo Bandits have clinched a Top-8 NLL Playoff berth.' };
      } else if (!banditsStanding.inPlayoffs && bufMaxWins < eighthTeam.wins) {
        clinchAlert = { active: true, scenario: 'Buffalo Bandits are mathematically eliminated from NLL playoff contention.' };
      } else if (banditsStanding.inPlayoffs) {
        const needed = Math.max(1, ninthMaxWins + 1 - banditsStanding.wins);
        magicNumber = String(needed);
        clinchAlert = {
          active: false,
          scenario: `Currently in Top-8 playoff position • Magic # to clinch: ${needed}`
        };
      } else {
        const needed = Math.max(1, eighthMaxWins + 1 - banditsStanding.wins);
        magicNumber = String(needed);
        clinchAlert = {
          active: false,
          scenario: `Chasing Top-8 playoff cutline • Magic # vs #8: ${needed}`
        };
      }
    }

    // 4. Parse Full Weekly League Scoreboard (deduped across calendar dates)
    const rawSbEvents = [
      ...(sbRes?.events || []),
      ...extraSbRes.flatMap(res => res?.events || [])
    ];
    const seenEventIds = new Set();
    const leagueScoreboard = [];

    rawSbEvents.forEach(ev => {
      const id = String(ev.id || '');
      if (!id || seenEventIds.has(id)) return;
      seenEventIds.add(id);

      const comp = ev.competitions?.[0] || {};
      const competitors = comp.competitors || [];
      const home = competitors.find(c => c.homeAway === 'home') || competitors[0] || {};
      const away = competitors.find(c => c.homeAway === 'away') || competitors[1] || {};
      const homeAbbrev = home.team?.abbreviation || '';
      const awayAbbrev = away.team?.abbreviation || '';
      const homeName = home.team?.displayName || 'Home';
      const awayName = away.team?.displayName || 'Away';
      const parts = formatNllEtParts(ev.date);
      const statusState = comp.status?.type?.state || 'pre';
      let statusDetail = parts.timeFormatted;
      if (statusState === 'post') statusDetail = 'Final';
      else if (statusState === 'in') statusDetail = comp.status?.type?.shortDetail || comp.status?.type?.detail || 'Live';

      const homeSt = standingsClean.find(s => s.abbrev === homeAbbrev || s.team === homeName);
      const awaySt = standingsClean.find(s => s.abbrev === awayAbbrev || s.team === awayName);
      const homeRecord = homeSt ? `${homeSt.wins}-${homeSt.losses}` : '0-0';
      const awayRecord = awaySt ? `${awaySt.wins}-${awaySt.losses}` : '0-0';
      const homeRank = homeSt?.rank || null;
      const awayRank = awaySt?.rank || null;

      let homeWinChance = estimateNllWinChance(homeSt, awaySt, true);
      let awayWinChance = 100 - homeWinChance;
      const hSc = Number(home.score);
      const aSc = Number(away.score);
      if (statusState === 'post' && Number.isFinite(hSc) && Number.isFinite(aSc)) {
        homeWinChance = hSc > aSc ? 100 : (hSc < aSc ? 0 : 50);
        awayWinChance = 100 - homeWinChance;
      }

      const isBanditsGame = homeAbbrev === 'BUF' || awayAbbrev === 'BUF';
      let verdict = 'NLL SLATE';
      let impactClass = 'neutral';
      let target = 'League Watch';
      let why = '12-team unified NLL standings matchup.';

      if (isBanditsGame) {
        verdict = 'BANDITS GAME NIGHT';
        impactClass = 'good';
        target = 'Root for Buffalo Bandits';
        why = 'Direct NLL standings impact for Buffalo in the Top-8 playoff race.';
      } else if (homeSt && awaySt && (homeSt.gp > 0 || awaySt.gp > 0)) {
        const homeThreat = homeSt.rank <= banditsStanding.rank + 2;
        const awayThreat = awaySt.rank <= banditsStanding.rank + 2;
        if (homeThreat && !awayThreat) {
          verdict = 'SEEDING WATCH';
          impactClass = 'warning';
          target = `Root for ${awaySt.shortName}`;
          why = `A ${homeSt.shortName} (#${homeSt.rank}) loss helps Buffalo gain ground in the NLL standings.`;
        } else if (awayThreat && !homeThreat) {
          verdict = 'SEEDING WATCH';
          impactClass = 'warning';
          target = `Root for ${homeSt.shortName}`;
          why = `A ${awaySt.shortName} (#${awaySt.rank}) loss helps Buffalo gain ground in the NLL standings.`;
        } else if (homeSt.rank <= 8 && awaySt.rank <= 8) {
          verdict = 'TOP-8 CLASH';
          impactClass = 'neutral';
          target = `Watch #${awaySt.rank} @ #${homeSt.rank}`;
          why = 'Head-to-head battle between Top-8 NLL playoff contenders.';
        }
      } else if (homeSt && awaySt) {
        verdict = 'OPENING WEEK';
        impactClass = 'neutral';
        target = `${awaySt.shortName} @ ${homeSt.shortName}`;
        why = '2026-27 NLL opening week matchup; Top 8 of 12 teams qualify for playoffs.';
      }

      leagueScoreboard.push({
        id,
        isoTime: ev.date,
        dateFormatted: parts.dateFormatted,
        timeFormatted: parts.timeFormatted,
        statusState,
        statusDetail,
        awayTeam: awayName,
        awayShort: away.team?.shortDisplayName || awayName,
        awayAbbrev,
        awayRecord,
        awayRank,
        awayScore: away.score !== undefined ? String(away.score) : '',
        awayWinChance,
        homeTeam: homeName,
        homeShort: home.team?.shortDisplayName || homeName,
        homeAbbrev,
        homeRecord,
        homeRank,
        homeScore: home.score !== undefined ? String(home.score) : '',
        homeWinChance,
        broadcast: comp.broadcasts?.[0]?.media?.shortName || 'ESPN+',
        venue: comp.venue?.fullName || NLL_ARENAS[homeAbbrev] || NLL_ARENAS[homeName] || 'NLL Arena',
        isBanditsGame,
        verdict,
        impactClass,
        target,
        why
      });
    });

    leagueScoreboard.sort((a, b) => new Date(a.isoTime).getTime() - new Date(b.isoTime).getTime());

    const result = {
      team: 'Buffalo Bandits',
      record: `${banditsStanding.wins}-${banditsStanding.losses}`,
      wins: banditsStanding.wins,
      losses: banditsStanding.losses,
      winPct: banditsStanding.winPct,
      standingPosition: banditsStanding.rank,
      standingSummary: `${formatOrdinalSimple(banditsStanding.rank)} in NLL`,
      playoffLineRank: 8,
      inPlayoffSpot: banditsStanding.rank <= 8,
      projectedWins,
      magicNumber,
      clinchAlert,
      goalsFor: banditsStanding.gf,
      goalsAgainst: banditsStanding.ga,
      goalDiff: banditsStanding.diff,
      streak,
      gamesPlayed,
      gamesRemaining,
      nextGame,
      standings: standingsClean,
      seasonSchedule,
      seasonSeries,
      recentResults,
      leagueScoreboard,
      teamStats: efficiency
    };
    Object.defineProperty(result, '_fromApi', { value: true, enumerable: false });
    return result;
  } catch (err) {
    console.warn('Bandits data fetch fallback used:', err.message);
    Object.defineProperty(fallback, '_fromApi', { value: false, enumerable: false });
    return fallback;
  }
}

async function scrapePlayoffStatus() {
  console.log('Initiating matrix scrape from PlayoffStatus.com and ESPN NFL API...');

  const rootDir = path.resolve(__dirname, '..');
  const dataJsonPath = path.join(rootDir, 'data.json');
  let existingData = null;
  if (fs.existsSync(dataJsonPath)) {
    try {
      existingData = JSON.parse(fs.readFileSync(dataJsonPath, 'utf8'));
    } catch (e) {
      console.warn('Failed to parse existing data.json:', e.message);
    }
  }

  const [{ billsSchedule, sabresSchedule }, outOfTownGames, nhlOutOfTownGames, fetchedBanditsData] = await Promise.all([
    fetchNextGameSchedule(),
    fetchNflScoreboard(),
    fetchNhlScoreboard(),
    fetchBanditsData()
  ]);

  const banditsData = (!fetchedBanditsData._fromApi && existingData?.bandits?.standings?.length > 0)
    ? existingData.bandits
    : fetchedBanditsData;
  const resolvedNflOutOfTown = (!outOfTownGames._fromApi && Array.isArray(existingData?.bills?.outOfTownGames) && existingData.bills.outOfTownGames.length > 0)
    ? existingData.bills.outOfTownGames
    : outOfTownGames;
  const resolvedNhlOutOfTown = (!nhlOutOfTownGames._fromApi && Array.isArray(existingData?.sabres?.outOfTownGames) && existingData.sabres.outOfTownGames.length > 0)
    ? existingData.sabres.outOfTownGames
    : nhlOutOfTownGames;

  const billsUrl = 'http://www.playoffstatus.com/nfl/billsstandings.html';
  const sabresUrl = 'http://www.playoffstatus.com/nhl/sabresstandings.html';
  const billsClinchUrl = 'http://www.playoffstatus.com/nfl/billsclinch.html';
  const sabresClinchUrl = 'http://www.playoffstatus.com/nhl/sabresclinch.html';
  const billsMagicUrl = 'http://www.playoffstatus.com/nfl/afcwinmagicnumbers.html';

  let billsData = {
    team: 'Buffalo Bills',
    makePlayoffs: 79,
    winDivision: 53,
    seed1: 17,
    magicNumber: billsSchedule.magicNumber ?? '10',
    magicNumberLabel: 'For AFC East',
    magicNumberTitle: 'Magic number to clinch the AFC East division title',
    clinchAlert: { active: false, scenario: 'No clinching scenarios available this week.' },
    nextGame: {
      opponent: billsSchedule.opponent,
      oppShortName: billsSchedule.oppShortName,
      gameTime: billsSchedule.gameTime,
      isoTime: billsSchedule.isoTime || '2026-11-01T18:00:00Z',
      winChance: billsSchedule.winChance,
      matchupRecords: billsSchedule.matchupRecords,
      broadcast: billsSchedule.broadcast,
      announcers: billsSchedule.announcers,
      venue: billsSchedule.venue,
      roof: billsSchedule.roof,
      surface: billsSchedule.surface,
      weather: billsSchedule.weather,
      window: billsSchedule.window,
      windowLabel: billsSchedule.windowLabel,
      windowBadge: billsSchedule.windowBadge,
      statusState: billsSchedule.statusState || 'pre',
      statusDetail: billsSchedule.statusDetail || billsSchedule.gameTime,
      bufScore: billsSchedule.bufScore || '',
      oppScore: billsSchedule.oppScore || '',
      liveScore: billsSchedule.liveScore || null,
      ifWin: 85,
      ifLoss: 69,
      leverage: 16,
      restAdvantage: {
        billsDays: billsSchedule.restBills,
        oppDays: billsSchedule.restOpp,
        summary: billsSchedule.restDiff
      },
      efficiency: billsSchedule.efficiency,
      turnoverRatio: billsSchedule.turnoverRatio,
      injuries: billsSchedule.injuries
    },
    divisionRadar: [
      { team: 'Bills', pct: 53 },
      { team: 'Patriots', pct: 40 },
      { team: 'Jets', pct: 4 },
      { team: 'Dolphins', pct: 3 }
    ],
    seedDistribution: [
      { seed: '#1 Seed', pct: 17 },
      { seed: '#2 Seed', pct: 14 },
      { seed: '#3 Seed', pct: 14 },
      { seed: '#4 Seed', pct: 8 },
      { seed: '#5 Seed', pct: 10 },
      { seed: '#6 Seed', pct: 8 },
      { seed: '#7 Seed', pct: 8 }
    ],
    opponents: [
      { team: 'New England Patriots', pct: 10 },
      { team: 'Denver Broncos', pct: 7 },
      { team: 'Cleveland Browns', pct: 7 }
    ],
    seasonSchedule: billsSchedule._fromApi
      ? (billsSchedule.seasonSchedule || [])
      : (existingData?.bills?.seasonSchedule || billsSchedule.seasonSchedule || []),
    outOfTownGames: resolvedNflOutOfTown
  };
  if (!billsSchedule._fromApi && existingData?.bills?.nextGame) {
    billsData.nextGame = existingData.bills.nextGame;
  }
  if (existingData?.bills) {
    billsData.makePlayoffs = existingData.bills.makePlayoffs ?? billsData.makePlayoffs;
    billsData.winDivision = existingData.bills.winDivision ?? billsData.winDivision;
    billsData.seed1 = existingData.bills.seed1 ?? billsData.seed1;
    if (Array.isArray(existingData.bills.divisionRadar) && existingData.bills.divisionRadar.length > 0) billsData.divisionRadar = existingData.bills.divisionRadar;
    if (Array.isArray(existingData.bills.seedDistribution) && existingData.bills.seedDistribution.length > 0) billsData.seedDistribution = existingData.bills.seedDistribution;
    if (Array.isArray(existingData.bills.opponents) && existingData.bills.opponents.length > 0) billsData.opponents = existingData.bills.opponents;
  }

    let sabresData = {
    team: 'Buffalo Sabres',
    makePlayoffs: 42,
    winDivision: 28,
    wildcard: 14,
    tragicNumber: sabresSchedule.tragicNumber || '91 PTS',
    projectedPoints: sabresSchedule.projectedPoints || 91,
    cutlinePoints: sabresSchedule.cutlinePoints || 95,
    magicNumber: sabresSchedule.magicNumber || null,
    clinchAlert: sabresSchedule.clinchAlert || { active: false, scenario: 'No clinching scenarios available this week.' },
    nextGame: {
      opponent: sabresSchedule.opponent,
      oppShortName: sabresSchedule.oppShortName || 'Opponent',
      gameTime: sabresSchedule.gameTime,
      isoTime: sabresSchedule.isoTime || '2026-10-24T23:00:00Z',
      winChance: sabresSchedule.winChance || 52,
      matchupRecords: sabresSchedule.matchupRecords,
      broadcast: sabresSchedule.broadcast,
      announcers: sabresSchedule.announcers,
      venue: sabresSchedule.venue || 'KeyBank Center, Buffalo, NY',
      statusState: sabresSchedule.statusState || 'pre',
      statusDetail: sabresSchedule.statusDetail || sabresSchedule.gameTime,
      bufScore: sabresSchedule.bufScore || '',
      oppScore: sabresSchedule.oppScore || '',
      liveScore: sabresSchedule.liveScore || null,
      ifWin: 44,
      ifLoss: 33,
      leverage: 11,
      restAdvantage: {
        sabresDays: sabresSchedule.restSabres || 2,
        oppDays: sabresSchedule.restOpp || 1,
        summary: sabresSchedule.restDiff || 'Sabres +1 (Opp on Back-to-Back)'
      },
      specialTeams: sabresSchedule.specialTeams || {
        sabres: 'PP: 19.5% (17th) | PK: 81.2% (11th)',
        opp: 'PP: 14.2% (29th) | PK: 76.4% (23rd)',
        advantage: 'Sabres Special Teams Edge (+10.1% Net Margin)'
      },
      efficiency: sabresSchedule.efficiency || [
        { metric: 'Goals / Game', sabres: '3.12 (12th)', opp: '2.55 (24th)' },
        { metric: 'Goals Against / Game', sabres: '3.20 (18th)', opp: '3.60 (28th)' },
        { metric: 'Power Play %', sabres: '19.5% (17th)', opp: '14.2% (29th)' },
        { metric: 'Penalty Kill %', sabres: '81.2% (11th)', opp: '76.4% (23rd)' },
        { metric: 'Shots / Game', sabres: '29.8 (15th)', opp: '27.4 (25th)' },
        { metric: 'Faceoff Win %', sabres: '48.2% (22nd)', opp: '49.5% (18th)' }
      ],
      injuries: (Array.isArray(sabresSchedule.injuries) && sabresSchedule.injuries.length > 0)
        ? sabresSchedule.injuries
        : [
            { player: 'Ukko-Pekka Luukkonen', pos: 'G', status: 'Probable', injury: 'Expected Starter (2.78 GAA, .912 SV%)', team: 'Sabres' },
            { player: (NHL_STARTING_GOALIES[sabresSchedule.oppShortName]?.name || NHL_STARTING_GOALIES[sabresSchedule.oppAbbrev]?.name || `${sabresSchedule.oppShortName || 'Opponent'} Starter`), pos: 'G', status: 'Probable', injury: 'Expected Starter', team: sabresSchedule.oppShortName || 'Opponent' },
            { player: 'Zach Benson', pos: 'LW', status: 'Questionable', injury: 'Lower Body', team: 'Sabres' },
            { player: 'Mattias Samuelsson', pos: 'D', status: 'Injured Reserve', injury: 'Lower Body', team: 'Sabres' }
          ]
    },
    divisionRadar: [
      { team: 'Lightning', pct: 71 },
      { team: 'Bruins', pct: 65 },
      { team: 'Senators', pct: 59 },
      { team: 'Sabres', pct: 42 }
    ],
    seedDistribution: [
      { seed: 'Div 1', pct: 6 },
      { seed: 'Div 2', pct: 10 },
      { seed: 'Div 3', pct: 12 },
      { seed: 'Wildcard 1', pct: 7 },
      { seed: 'Wildcard 2', pct: 7 }
    ],
    opponents: [
      { team: 'Florida Panthers', pct: 24 },
      { team: 'Tampa Bay Lightning', pct: 18 },
      { team: 'Toronto Maple Leafs', pct: 14 }
    ],
    seasonSchedule: sabresSchedule._fromApi
      ? (sabresSchedule.seasonSchedule || [])
      : (existingData?.sabres?.seasonSchedule || sabresSchedule.seasonSchedule || []),
    outOfTownGames: resolvedNhlOutOfTown
  };
  if (!sabresSchedule._fromApi && existingData?.sabres?.nextGame) {
    sabresData.nextGame = existingData.sabres.nextGame;
    sabresData.tragicNumber = existingData.sabres.tragicNumber ?? sabresData.tragicNumber;
    sabresData.projectedPoints = existingData.sabres.projectedPoints ?? sabresData.projectedPoints;
    sabresData.cutlinePoints = existingData.sabres.cutlinePoints ?? sabresData.cutlinePoints;
    sabresData.magicNumber = existingData.sabres.magicNumber ?? sabresData.magicNumber;
  }
  if (existingData?.sabres) {
    sabresData.makePlayoffs = existingData.sabres.makePlayoffs ?? sabresData.makePlayoffs;
    sabresData.winDivision = existingData.sabres.winDivision ?? sabresData.winDivision;
    sabresData.wildcard = existingData.sabres.wildcard ?? sabresData.wildcard;
    if (Array.isArray(existingData.sabres.divisionRadar) && existingData.sabres.divisionRadar.length > 0) sabresData.divisionRadar = existingData.sabres.divisionRadar;
    if (Array.isArray(existingData.sabres.seedDistribution) && existingData.sabres.seedDistribution.length > 0) sabresData.seedDistribution = existingData.sabres.seedDistribution;
    if (Array.isArray(existingData.sabres.opponents) && existingData.sabres.opponents.length > 0) sabresData.opponents = existingData.sabres.opponents;
  }

  // 1. Scrape AFC Standings & AFC East Radar
  try {
    const html = await fetchHtml(billsUrl);
    const $ = cheerio.load(html);
    const afcEastTeams = ['Bills', 'Patriots', 'Dolphins', 'Jets'];
    const radarResults = [];
    let billsMatched = false;

    $('tr').each((_, el) => {
      const firstCell = $(el).find('td').first().text().trim();
      const foundTeam = afcEastTeams.find(t => firstCell === t || firstCell.startsWith(t));

      if (foundTeam) {
        const cells = $(el).find('td').map((_, td) => $(td).text().trim()).get();
        const pcts = cells.map(parseCellPct).filter(n => n >= 0 && n <= 100);

        if (pcts.length >= 8) {
          const seeds = pcts.slice(-8, -1);
          const winDiv = Math.min(100, Math.round(seeds.slice(0, 4).reduce((a, b) => a + b, 0)));

          if (!radarResults.some(r => r.team === foundTeam)) {
            radarResults.push({ team: foundTeam, pct: winDiv });
          }

          if (foundTeam === 'Bills' && !billsMatched) {
            billsMatched = true;
            billsData.seed1 = seeds[0];
            billsData.winDivision = winDiv;
            billsData.makePlayoffs = Math.min(100, Math.round(seeds.reduce((a, b) => a + b, 0)));
            
            billsData.seedDistribution = [
              { seed: '#1 Seed', pct: seeds[0] },
              { seed: '#2 Seed', pct: seeds[1] },
              { seed: '#3 Seed', pct: seeds[2] },
              { seed: '#4 Seed', pct: seeds[3] },
              { seed: '#5 Seed', pct: seeds[4] },
              { seed: '#6 Seed', pct: seeds[5] },
              { seed: '#7 Seed', pct: seeds[6] }
            ];
          }
        }
      }
    });

    if (radarResults.length === 4) {
      radarResults.sort((a, b) => (b.pct || 0) - (a.pct || 0));
      billsData.divisionRadar = radarResults;
    }

    // 2. Scrape Table (2) Bills 1st Round Playoff Matchup Probabilities
    const NFL_FULL_NAMES = {
      'Bills': 'Buffalo Bills', 'Dolphins': 'Miami Dolphins', 'Patriots': 'New England Patriots', 'Jets': 'New York Jets',
      'Ravens': 'Baltimore Ravens', 'Bengals': 'Cincinnati Bengals', 'Browns': 'Cleveland Browns', 'Steelers': 'Pittsburgh Steelers',
      'Texans': 'Houston Texans', 'Colts': 'Indianapolis Colts', 'Jaguars': 'Jacksonville Jaguars', 'Titans': 'Tennessee Titans',
      'Broncos': 'Denver Broncos', 'Chiefs': 'Kansas City Chiefs', 'Raiders': 'Las Vegas Raiders', 'Chargers': 'Los Angeles Chargers',
      'Cowboys': 'Dallas Cowboys', 'Giants': 'New York Giants', 'Eagles': 'Philadelphia Eagles', 'Commanders': 'Washington Commanders',
      'Bears': 'Chicago Bears', 'Lions': 'Detroit Lions', 'Packers': 'Green Bay Packers', 'Vikings': 'Minnesota Vikings',
      'Falcons': 'Atlanta Falcons', 'Panthers': 'Carolina Panthers', 'Saints': 'New Orleans Saints', 'Buccaneers': 'Tampa Bay Buccaneers',
      'Cardinals': 'Arizona Cardinals', 'Rams': 'Los Angeles Rams', '49ers': 'San Francisco 49ers', 'Seahawks': 'Seattle Seahawks'
    };
    const scrapedOpponents = [];
    $('tr').each((_, el) => {
      const firstTd = $(el).find('td').first().text().trim();
      const match = firstTd.match(/^\((\d+)\)\s*([A-Za-z0-9.\s]+)$/);
      if (match && !firstTd.includes('Bye') && !firstTd.includes('Elimination')) {
        const rawOpp = match[2].trim();
        const fullOpp = NFL_FULL_NAMES[rawOpp] || rawOpp;
        const cells = $(el).find('td').map((_, td) => $(td).text().trim()).get();
        const pctCell = cells.slice(1).find(c => c.includes('%'));
        const totalPct = pctCell ? parseCellPct(pctCell) : 0;
        if (totalPct > 0 && totalPct <= 100) {
          scrapedOpponents.push({ team: fullOpp, pct: totalPct });
        }
      }
    });

    if (billsData.seed1 === 100) {
      billsData.opponents = [];
    } else if (scrapedOpponents.length > 0) {
      scrapedOpponents.sort((a, b) => b.pct - a.pct);
      billsData.opponents = scrapedOpponents.slice(0, 3);
    }
  } catch (err) {
    console.warn('Bills standings parse fallback:', err.message);
  }

  // 3. Scrape Bills Magic Numbers from PlayoffStatus afcwinmagicnumbers.html
  let afcEastMagic = Number.isFinite(billsSchedule.afcEastMagic) ? billsSchedule.afcEastMagic : null;
  let byeMagic = Number.isFinite(billsSchedule.byeMagic) ? billsSchedule.byeMagic : null;
  try {
    const mnHtml = await fetchHtml(billsMagicUrl);
    const $mn = cheerio.load(mnHtml);
    $mn('tr').each((_, el) => {
      const cells = $mn(el).find('td').map((__, td) => $mn(td).text().replace(/\s+/g, ' ').trim()).get();
      if (cells.length >= 10 && /^Bills\b/i.test(cells[0])) {
        const parseMn = (v) => (/^\d+$/.test(v) ? parseInt(v, 10) : null);
        const parsedBye = parseMn(cells[6]);
        const parsedDiv = parseMn(cells[9]);
        if (parsedBye !== null) byeMagic = parsedBye;
        if (parsedDiv !== null) afcEastMagic = parsedDiv;
      }
    });
  } catch (err) {
    console.warn('Bills magic numbers scrape fallback:', err.message);
  }

  const clincher = (billsSchedule.clincher || '').toLowerCase();
  const isByeClinched = billsData.seed1 === 100 || byeMagic === 0 || clincher === '*';
  const isDivClinched = isByeClinched || billsData.winDivision === 100 || afcEastMagic === 0 || clincher === 'y' || clincher === 'z';
  const isPoClinched = isDivClinched || billsData.makePlayoffs === 100 || ['x', 'y', 'z', '*'].includes(clincher);

  // If Buffalo has already clinched the AFC East (e.g. winDivision === 100), re-tag out-of-town rooting for #1 seed priority
  if (isDivClinched && Array.isArray(billsData.outOfTownGames) && billsData.outOfTownGames.length > 0) {
    const parseRecMetric = (recStr) => {
      const m = String(recStr || '').match(/(\d+)-(\d+)(?:-(\d+))?/);
      if (!m) return { wins: 0, losses: 0, pct: 0.5 };
      const w = parseInt(m[1], 10);
      const l = parseInt(m[2], 10);
      const t = m[3] ? parseInt(m[3], 10) : 0;
      const tot = w + l + t;
      return { wins: w, losses: l, pct: tot > 0 ? (w + 0.5 * t) / tot : 0.5 };
    };
    billsData.outOfTownGames = billsData.outOfTownGames.map(g => {
      const updated = evaluateNflRooting({
        awayName: g.awayName,
        homeName: g.homeName,
        awayScore: g.awayScore,
        homeScore: g.homeScore,
        awayMetric: parseRecMetric(g.awayRecord),
        homeMetric: parseRecMetric(g.homeRecord),
        statusState: g.statusState,
        billsDivClinched: true
      });
      return { ...g, ...updated };
    });
  }

  if (isByeClinched) {
    billsData.magicNumber = '✓';
    billsData.magicNumberLabel = '#1 Bye Clinched';
    billsData.magicNumberTitle = 'Buffalo Bills have clinched the AFC #1 Seed and First-Round Bye';
  } else if (isDivClinched && byeMagic !== null) {
    billsData.magicNumber = String(byeMagic);
    billsData.magicNumberLabel = 'For #1 Bye';
    billsData.magicNumberTitle = 'AFC East clinched! Magic number to clinch the AFC #1 Seed and First-Round Bye';
  } else if (afcEastMagic !== null) {
    billsData.magicNumber = String(afcEastMagic);
    billsData.magicNumberLabel = 'For AFC East';
    billsData.magicNumberTitle = 'Magic number to clinch the AFC East division title';
  }

  // 4. Scrape Opponent Leverage from PlayoffStatus billsmig.html
  const migLeverage = await fetchBillsLeverage(
    billsSchedule.oppShortName,
    billsData.makePlayoffs,
    billsData.winDivision,
    billsData.seed1
  );
  billsData.nextGame.ifWin = migLeverage.ifWin;
  billsData.nextGame.ifLoss = migLeverage.ifLoss;
  billsData.nextGame.leverage = migLeverage.leverage;
  billsData.nextGame.leverageLabel = migLeverage.leverageLabel;
  billsData.nextGame.leverageShortLabel = migLeverage.leverageShortLabel;

  // 5. Bills Clinching Scenarios Scrape
  try {
    const clinchHtml = await fetchHtml(billsClinchUrl);
    const parsedClinch = parsePlayoffStatusClinch(clinchHtml);
    const priorityCases = parsedClinch.cases.filter(c => c.spotNum <= 4);
    const topCase = priorityCases[0] || parsedClinch.cases[0] || null;

    if (topCase) {
      const prefix = isDivClinched ? 'AFC East Clinched • ' : '';
      billsData.clinchAlert = {
        active: true,
        scenario: `${prefix}Clinch ${topCase.spotTitle}: ${topCase.caseText}`
      };
    } else if (isByeClinched) {
      billsData.clinchAlert = {
        active: true,
        scenario: 'Buffalo Bills have clinched the AFC #1 Seed & First-Round Bye!'
      };
    } else if (isDivClinched) {
      billsData.clinchAlert = {
        active: true,
        scenario: byeMagic !== null
          ? `Buffalo Bills have clinched the AFC East title! Chasing #1 Seed Bye (Magic #: ${byeMagic}).`
          : 'Buffalo Bills have clinched the AFC East title!'
      };
    } else if (isPoClinched) {
      billsData.clinchAlert = {
        active: true,
        scenario: 'Buffalo Bills have clinched a playoff berth!'
      };
    }
  } catch (err) {
    console.warn('Bills clinch check fallback:', err.message);
    if (isByeClinched) {
      billsData.clinchAlert = { active: true, scenario: 'Buffalo Bills have clinched the AFC #1 Seed & First-Round Bye!' };
    } else if (isDivClinched) {
      billsData.clinchAlert = {
        active: true,
        scenario: byeMagic !== null
          ? `Buffalo Bills have clinched the AFC East title! Chasing #1 Seed Bye (Magic #: ${byeMagic}).`
          : 'Buffalo Bills have clinched the AFC East title!'
      };
    }
  }

  // 6. Sabres Clinching Scenarios Scrape
  try {
    const clinchHtml = await fetchHtml(sabresClinchUrl);
    const parsedSabresClinch = parsePlayoffStatusClinch(clinchHtml);
    if (parsedSabresClinch.cases.length > 0 && !sabresSchedule.clinched && !sabresSchedule.eliminated) {
      const top = parsedSabresClinch.cases[0];
      sabresData.clinchAlert = {
        active: true,
        scenario: top.spotTitle && top.spotTitle !== 'Playoff Spot'
          ? `Clinch ${top.spotTitle}: ${top.caseText}`
          : top.caseText
      };
    }
  } catch (err) {
    console.warn('Sabres clinch check fallback:', err.message);
  }

  // 6. Sabres Standings & Atlantic Radar Scrape
  try {
    const html = await fetchHtml(sabresUrl);
    const $ = cheerio.load(html);
    const atlanticTeams = ['Panthers', 'Lightning', 'Bruins', 'Sabres', 'Maple Leafs', 'Senators', 'Canadiens', 'Red Wings'];
    const sabresRadar = [];
    let sabresMatched = false;

    $('tr').each((_, el) => {
      const firstCell = $(el).find('td').first().text().trim();
      const foundTeam = atlanticTeams.find(t => firstCell === t || firstCell.startsWith(t));

      if (foundTeam) {
        const cells = $(el).find('td').map((_, td) => $(td).text().trim()).get();
        const pcts = cells.map(parseCellPct).filter(n => n >= 0 && n <= 100);
        
        // Probability columns are at the end of the row (Div 1-3, WC 1-2, No POs)
        if (pcts.length >= 6) {
          const seeds = pcts.slice(-6, -1);
          const noPo = pcts[pcts.length - 1];
          const totalPlayoffs = Math.min(100, Math.round(seeds.reduce((a, b) => a + b, 0)));
          const isValidProbRow = (totalPlayoffs + noPo >= 85 && totalPlayoffs + noPo <= 115) || totalPlayoffs >= 10;

          if (isValidProbRow) {
            const displayTeam = foundTeam.replace('Maple Leafs', 'Leafs');
            if (sabresRadar.length < 4 && !sabresRadar.some(r => r.team === displayTeam)) {
              sabresRadar.push({ team: displayTeam, pct: totalPlayoffs });
            }

            if (foundTeam === 'Sabres' && !sabresMatched) {
              sabresMatched = true;
              sabresData.winDivision = Math.min(100, Math.round((seeds[0] || 0) + (seeds[1] || 0) + (seeds[2] || 0)));
              sabresData.wildcard = Math.min(100, Math.round((seeds[3] || 0) + (seeds[4] || 0)));
              sabresData.makePlayoffs = totalPlayoffs;

              sabresData.seedDistribution = [
                { seed: 'Div 1', pct: seeds[0] || 0 },
                { seed: 'Div 2', pct: seeds[1] || 0 },
                { seed: 'Div 3', pct: seeds[2] || 0 },
                { seed: 'Wildcard 1', pct: seeds[3] || 0 },
                { seed: 'Wildcard 2', pct: seeds[4] || 0 }
              ];
            }
          }
        }
      }
    });

    if (sabresRadar.length > 0) {
      if (!sabresRadar.some(r => r.team === 'Sabres')) {
        sabresRadar.pop();
        sabresRadar.push({ team: 'Sabres', pct: sabresData.makePlayoffs });
      }
      sabresRadar.sort((a, b) => (b.pct || 0) - (a.pct || 0));
      sabresData.divisionRadar = sabresRadar;
    }

    const NHL_FULL_NAMES = {
      'Sabres': 'Buffalo Sabres', 'Panthers': 'Florida Panthers', 'Lightning': 'Tampa Bay Lightning', 'Bruins': 'Boston Bruins',
      'Maple Leafs': 'Toronto Maple Leafs', 'Canadiens': 'Montreal Canadiens', 'Senators': 'Ottawa Senators', 'Red Wings': 'Detroit Red Wings',
      'Rangers': 'New York Rangers', 'Islanders': 'New York Islanders', 'Devils': 'New Jersey Devils', 'Flyers': 'Philadelphia Flyers',
      'Penguins': 'Pittsburgh Penguins', 'Capitals': 'Washington Capitals', 'Hurricanes': 'Carolina Hurricanes', 'Blue Jackets': 'Columbus Blue Jackets',
      'Blackhawks': 'Chicago Blackhawks', 'Avalanche': 'Colorado Avalanche', 'Stars': 'Dallas Stars', 'Wild': 'Minnesota Wild',
      'Predators': 'Nashville Predators', 'Blues': 'St. Louis Blues', 'Jets': 'Winnipeg Jets', 'Mammoth': 'Utah Mammoth',
      'Ducks': 'Anaheim Ducks', 'Flames': 'Calgary Flames', 'Oilers': 'Edmonton Oilers', 'Kings': 'Los Angeles Kings',
      'Sharks': 'San Jose Sharks', 'Kraken': 'Seattle Kraken', 'Canucks': 'Vancouver Canucks', 'Golden Knights': 'Vegas Golden Knights'
    };
    const scrapedSabresOpponents = [];
    $('tr').each((_, el) => {
      const firstTd = $(el).find('td').first().text().trim();
      const match = firstTd.match(/^\((\d+)\)\s*([A-Za-z0-9.\s]+)$/);
      if (match && !firstTd.includes('Bye') && !firstTd.includes('Elimination')) {
        const rawOpp = match[2].trim();
        const fullOpp = NHL_FULL_NAMES[rawOpp] || rawOpp;
        const cells = $(el).find('td').map((_, td) => $(td).text().trim()).get();
        const pctCell = cells.slice(1).find(c => c.includes('%'));
        const totalPct = pctCell ? parseCellPct(pctCell) : 0;
        if (totalPct > 0 && totalPct <= 100) {
          scrapedSabresOpponents.push({ team: fullOpp, pct: totalPct });
        }
      }
    });

    if (sabresData.makePlayoffs === 0) {
      sabresData.opponents = [];
    } else if (scrapedSabresOpponents.length > 0) {
      scrapedSabresOpponents.sort((a, b) => b.pct - a.pct);
      sabresData.opponents = scrapedSabresOpponents.slice(0, 3);
    }
  } catch (err) {
    console.warn('Sabres standings fallback:', err.message);
  }

  // 7. Scrape or dynamically anchor Sabres Opponent Leverage
  const sabresMig = await fetchSabresLeverage(sabresSchedule.oppShortName, sabresData.makePlayoffs);
  sabresData.nextGame.ifWin = sabresMig.ifWin;
  sabresData.nextGame.ifLoss = sabresMig.ifLoss;
  sabresData.nextGame.leverage = sabresMig.leverage;

  let currentTheme = 'regular';
  let currentBillsTheme = null;
  let currentSabresTheme = null;
  let currentBanditsTheme = null;
  let currentThemeUntil = null;
  if (existingData && existingData.theme) {
    currentTheme = existingData.theme;
    currentBillsTheme = existingData.billsTheme || null;
    currentSabresTheme = existingData.sabresTheme || null;
    currentBanditsTheme = existingData.banditsTheme || null;
    currentThemeUntil = existingData.themeUntil || null;
    if (currentThemeUntil && !isNaN(Date.parse(currentThemeUntil))) {
      if (Date.now() > Date.parse(currentThemeUntil)) {
        console.log(`Theme "${currentTheme}" expired at ${currentThemeUntil}. Reverting to "regular".`);
        currentTheme = 'regular';
        currentBillsTheme = null;
        currentSabresTheme = null;
        currentBanditsTheme = null;
        currentThemeUntil = null;
      }
    }
  }

  try {
    const { updateBillsUniforms } = require('./bills-uniforms-updater');
    await updateBillsUniforms(billsData);
  } catch (err) {
    console.warn('Warning: Bills uniform update skipped:', err.message);
  }

  const finalPayload = {
    updatedAt: new Date().toISOString(),
    source: 'http://www.playoffstatus.com and ESPN API',
    theme: currentTheme,
    billsTheme: currentBillsTheme,
    sabresTheme: currentSabresTheme,
    banditsTheme: currentBanditsTheme,
    themeUntil: currentThemeUntil,
    bills: billsData,
    sabres: sabresData,
    bandits: banditsData
  };

  const payloadStr = JSON.stringify(finalPayload, null, 2);
  fs.writeFileSync(dataJsonPath, payloadStr, 'utf-8');
  console.log('data.json successfully written with live 1st Round Matchup table.');

  syncHtmlFallbacks(finalPayload);
}

function buildTrimmedFallbackForFile(fileName, fullPayload) {
  const baseFallback = {
    updatedAt: fullPayload.updatedAt,
    source: fullPayload.source,
    theme: fullPayload.theme || 'regular',
    billsTheme: fullPayload.billsTheme || null,
    sabresTheme: fullPayload.sabresTheme || null,
    banditsTheme: fullPayload.banditsTheme || null,
    themeUntil: fullPayload.themeUntil || null
  };

  if (fileName === 'index.html') {
    const trimSport = (s) => {
      if (!s) return s;
      const { outOfTownGames, seasonSchedule, seasonSeries, standings, leagueScoreboard, teamStats, recentResults, ...rest } = s;
      const nextGame = rest.nextGame ? { ...rest.nextGame } : {};
      delete nextGame.efficiency;
      delete nextGame.injuries;
      delete nextGame.scoringEdge;
      delete nextGame.uniforms;
      return { ...rest, nextGame };
    };
    return {
      ...baseFallback,
      bills: trimSport(fullPayload.bills),
      sabres: trimSport(fullPayload.sabres),
      bandits: trimSport(fullPayload.bandits)
    };
  }
  if (fileName === 'bills.html') {
    return {
      ...baseFallback,
      bills: fullPayload.bills,
      sabres: {
        team: fullPayload.sabres?.team,
        makePlayoffs: fullPayload.sabres?.makePlayoffs,
        winDivision: fullPayload.sabres?.winDivision,
        wildcard: fullPayload.sabres?.wildcard
      }
    };
  }
  if (fileName === 'sabres.html') {
    return {
      ...baseFallback,
      bills: {
        team: fullPayload.bills?.team,
        makePlayoffs: fullPayload.bills?.makePlayoffs,
        winDivision: fullPayload.bills?.winDivision,
        seed1: fullPayload.bills?.seed1
      },
      sabres: fullPayload.sabres
    };
  }
  if (fileName === 'bandits.html') {
    return {
      ...baseFallback,
      bandits: fullPayload.bandits
    };
  }
  return fullPayload;
}

function syncHtmlFallbacks(fullPayload) {
  const rootDir = path.resolve(__dirname, '..');
  const files = ['index.html', 'bills.html', 'sabres.html', 'bandits.html'].map(f => path.join(rootDir, f));
  const startMarker = 'const FALLBACK_DATA =';
  const endMarker = 'try {';

  files.forEach(filePath => {
    if (!fs.existsSync(filePath)) return;
    try {
      const baseName = path.basename(filePath);
      const content = fs.readFileSync(filePath, 'utf8');
      const startIdx = content.indexOf(startMarker);
      const endIdx = content.indexOf(endMarker, startIdx);

      if (startIdx !== -1 && endIdx !== -1) {
        const trimmedPayload = buildTrimmedFallbackForFile(baseName, fullPayload);
        const dataStr = JSON.stringify(trimmedPayload, null, 2);
        const newFallback = `const FALLBACK_DATA = ${dataStr};\n\n      `;
        let updatedContent = content.slice(0, startIdx) + newFallback + content.slice(endIdx);

        // Compute effective themes
        const globalTheme = trimmedPayload.theme || 'regular';
        const effectiveBills = trimmedPayload.billsTheme || (
          globalTheme === '90s-nostalgia' ? 'red-helmet' :
          globalTheme === 'the-aud-era' ? 'standing-buffalo' :
          globalTheme
        );
        const effectiveSabres = trimmedPayload.sabresTheme || (
          globalTheme === '90s-nostalgia' ? 'goathead' :
          globalTheme === 'the-aud-era' ? 'french-connection' :
          globalTheme
        );
        const effectiveBandits = trimmedPayload.banditsTheme || globalTheme;

        let activeHtmlTheme = globalTheme;
        if (baseName === 'bills.html') {
          activeHtmlTheme = effectiveBills;
        } else if (baseName === 'sabres.html') {
          activeHtmlTheme = effectiveSabres;
        } else if (baseName === 'bandits.html') {
          activeHtmlTheme = effectiveBandits;
        }

        // Keep root data-theme and data-global-theme attributes in sync with payload theme
        updatedContent = updatedContent.replace(/<html([^>]*)>/i, (match, attrs) => {
          let nextAttrs = /data-theme="[^"]*"/.test(attrs)
            ? attrs.replace(/data-theme="[^"]*"/, `data-theme="${activeHtmlTheme}"`)
            : `${attrs} data-theme="${activeHtmlTheme}"`;
          nextAttrs = /data-global-theme="[^"]*"/.test(nextAttrs)
            ? nextAttrs.replace(/data-global-theme="[^"]*"/, `data-global-theme="${globalTheme}"`)
            : `${nextAttrs} data-global-theme="${globalTheme}"`;
          return `<html${nextAttrs}>`;
        });

        // For index.html, also stamp data-team-theme onto bills-card, sabres-card, and bandits-card
        if (baseName === 'index.html') {
          updatedContent = updatedContent.replace(/(<article[^>]*class="[^"]*card-bills[^"]*"[^>]*)>/i, (match, before) => {
            if (/data-team-theme="[^"]*"/.test(before)) {
              return before.replace(/data-team-theme="[^"]*"/, `data-team-theme="${effectiveBills}"`) + '>';
            }
            return `${before} data-team-theme="${effectiveBills}">`;
          });
          updatedContent = updatedContent.replace(/(<article[^>]*class="[^"]*card-sabres[^"]*"[^>]*)>/i, (match, before) => {
            if (/data-team-theme="[^"]*"/.test(before)) {
              return before.replace(/data-team-theme="[^"]*"/, `data-team-theme="${effectiveSabres}"`) + '>';
            }
            return `${before} data-team-theme="${effectiveSabres}">`;
          });
          updatedContent = updatedContent.replace(/(<article[^>]*class="[^"]*card-bandits[^"]*"[^>]*)>/i, (match, before) => {
            if (/data-team-theme="[^"]*"/.test(before)) {
              return before.replace(/data-team-theme="[^"]*"/, `data-team-theme="${effectiveBandits}"`) + '>';
            }
            return `${before} data-team-theme="${effectiveBandits}">`;
          });
        }

        fs.writeFileSync(filePath, updatedContent, 'utf8');
        console.log(`Synced FALLBACK_DATA and data-theme in ${baseName}`);
      } else {
        console.warn(`Could not find FALLBACK_DATA markers in ${baseName}`);
      }
    } catch (err) {
      console.warn(`Failed to sync fallback in ${path.basename(filePath)}:`, err.message);
    }
  });
}

if (require.main === module) {
  scrapePlayoffStatus();
}

module.exports = {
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
  evaluateNflRooting,
  scrapePlayoffStatus,
  syncHtmlFallbacks,
  buildTrimmedFallbackForFile
};
