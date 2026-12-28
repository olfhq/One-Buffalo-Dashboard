// scripts/build-bills-uniform-history.js
// One-time historical builder: fetches Buffalo Bills seasons (1960–2025) from
// The Gridiron Uniform Database (GUD), samples helmet/jersey/pants colors from
// each unique uniform thumbnail PNG using built-in zlib, and writes
// data/bills-uniform-history.json.
//
// Usage: node scripts/build-bills-uniform-history.js

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
let cheerio;
try { cheerio = require('cheerio'); } catch (_) { cheerio = null; }

const START_YEAR = 1960;
const END_YEAR = 2025;
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// Standard NFL team abbreviation normalization (historical + modern GUD codes)
const TEAM_NAMES = {
  ARI: 'Cardinals', ATL: 'Falcons', BAL: 'Ravens', BOS: 'Patriots', BUF: 'Bills',
  CAR: 'Panthers', CHI: 'Bears', CIN: 'Bengals', CLE: 'Browns', DAL: 'Cowboys',
  DEN: 'Broncos', DET: 'Lions', GB: 'Packers', HOU: 'Texans', IND: 'Colts',
  JAX: 'Jaguars', KC: 'Chiefs', LA: 'Rams', LAC: 'Chargers', LAR: 'Rams',
  LV: 'Raiders', MIA: 'Dolphins', MIN: 'Vikings', NE: 'Patriots', NO: 'Saints',
  NYG: 'Giants', NYJ: 'Jets', NYT: 'Titans (NY)', OAK: 'Raiders', PHI: 'Eagles',
  PHX: 'Cardinals', PIT: 'Steelers', SD: 'Chargers', SEA: 'Seahawks', SF: '49ers',
  STL: 'Rams', TB: 'Buccaneers', TEN: 'Titans', WAS: 'Commanders', OIL: 'Oilers',
  DTX: 'Texans (DAL)', BALT: 'Colts', STLC: 'Cardinals'
};

function normalizeTeamCode(code, year) {
  const c = (code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (c === 'HOUO' || c === 'OIL' || c === 'TNO' || (c === 'HOU' && year <= 1996)) return { code: 'TEN', name: 'Oilers' };
  if (c === 'TEN') return { code: 'TEN', name: 'Titans' };
  if (c === 'BOS') return { code: 'NE', name: 'Patriots' };
  if (c === 'NYT') return { code: 'NYJ', name: 'Titans (NY)' };
  if (c === 'DTX' || c === 'DLT') return { code: 'KC', name: 'Texans (DAL)' };
  if (c === 'SD' || c === 'LC') return { code: 'LAC', name: 'Chargers' };
  if (c === 'OAK' || c === 'RAI' || c === 'LR' || (c === 'LAR' && year <= 1994)) return { code: 'LV', name: 'Raiders' };
  if (c === 'RAM' || (c === 'STL' && year >= 1995)) return { code: 'LAR', name: 'Rams' };
  if (c === 'SLC' || (c === 'STL' && year < 1988)) return { code: 'ARI', name: 'Cardinals' };
  if (c === 'PHX') return { code: 'ARI', name: 'Cardinals' };
  if (c === 'BLT' || (c === 'BAL' && year <= 1983)) return { code: 'IND', name: 'Colts' };
  if (c === 'LA' && year <= 1994) return { code: 'LAR', name: 'Rams' };
  if (c === 'WFT' || c === 'WSH' || c === 'WAS') return { code: 'WAS', name: 'Commanders' };
  if (c === 'JAC') return { code: 'JAX', name: 'Jaguars' };
  if (c === 'ARZ') return { code: 'ARI', name: 'Cardinals' };
  return { code: c, name: TEAM_NAMES[c] || c };
}

function getBillsEra(year) {
  if (year <= 1961) return 'afl-60s';
  if (year <= 1973) return 'standing-buf';
  if (year <= 1983) return 'charging-70s';
  if (year <= 2001) return 'red-helmet-kelly';
  if (year <= 2010) return 'navy-00s';
  return 'modern';
}

// Pure-Node GIF87a/GIF89a decoder (first frame, global or local color table)
function decodeGif(buf) {
  if (buf.length < 13 || buf.toString('ascii', 0, 3) !== 'GIF') {
    throw new Error('Not a GIF');
  }
  const w = buf.readUInt16LE(6);
  const h = buf.readUInt16LE(8);
  const packed = buf[10];
  let off = 13;
  let gct = null;
  if (packed & 0x80) {
    const gctSize = 3 * (1 << ((packed & 0x07) + 1));
    gct = buf.subarray(off, off + gctSize);
    off += gctSize;
  }

  let imgLeft = 0, imgTop = 0, imgW = w, imgH = h, interlaced = false, ct = gct;
  while (off < buf.length) {
    const intro = buf[off++];
    if (intro === 0x21) { // Extension block
      off++; // label
      while (off < buf.length && buf[off] !== 0) off += buf[off] + 1;
      off++; // terminator
    } else if (intro === 0x2C) { // Image descriptor
      imgLeft = buf.readUInt16LE(off);
      imgTop = buf.readUInt16LE(off + 2);
      imgW = buf.readUInt16LE(off + 4);
      imgH = buf.readUInt16LE(off + 6);
      const ip = buf[off + 8];
      interlaced = !!(ip & 0x40);
      off += 9;
      if (ip & 0x80) {
        const lctSize = 3 * (1 << ((ip & 0x07) + 1));
        ct = buf.subarray(off, off + lctSize);
        off += lctSize;
      }
      break;
    } else {
      break;
    }
  }

  const minCodeSize = buf[off++];
  const blocks = [];
  while (off < buf.length && buf[off] !== 0) {
    const len = buf[off++];
    blocks.push(buf.subarray(off, off + len));
    off += len;
  }
  const data = Buffer.concat(blocks);

  // LZW decode
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = [];
  const resetDict = () => {
    dict = new Array(4096);
    for (let i = 0; i < clearCode; i++) dict[i] = [i];
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };
  resetDict();

  const out = [];
  let bitPos = 0;
  const readCode = () => {
    let val = 0;
    for (let i = 0; i < codeSize; i++) {
      const byteIdx = bitPos >> 3;
      if (byteIdx >= data.length) return eoiCode;
      if ((data[byteIdx] >> (bitPos & 7)) & 1) val |= (1 << i);
      bitPos++;
    }
    return val;
  };

  let prev = null;
  while (out.length < imgW * imgH) {
    const code = readCode();
    if (code === eoiCode) break;
    if (code === clearCode) { resetDict(); prev = null; continue; }
    let entry;
    if (dict[code]) {
      entry = dict[code];
    } else if (code === nextCode && prev) {
      entry = prev.concat(prev[0]);
    } else {
      break;
    }
    for (let i = 0; i < entry.length; i++) out.push(entry[i]);
    if (prev && nextCode < 4096) {
      dict[nextCode++] = prev.concat(entry[0]);
      if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
    }
    prev = entry;
  }

  // Handle interlacing
  const rowMap = new Array(imgH);
  if (interlaced) {
    let srcRow = 0;
    for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) {
      for (let y = start; y < imgH; y += step) rowMap[y] = srcRow++;
    }
  } else {
    for (let y = 0; y < imgH; y++) rowMap[y] = y;
  }

  return {
    w,
    h,
    getRgb: (x, y) => {
      const lx = Math.max(0, Math.min(imgW - 1, x - imgLeft));
      const ly = Math.max(0, Math.min(imgH - 1, y - imgTop));
      const idx = out[rowMap[ly] * imgW + lx] || 0;
      if (!ct || idx * 3 + 2 >= ct.length) return [255, 255, 255];
      return [ct[idx * 3], ct[idx * 3 + 1], ct[idx * 3 + 2]];
    }
  };
}

function decodeImage(buf) {
  if (buf.length >= 4 && buf.toString('ascii', 0, 3) === 'GIF') return decodeGif(buf);
  return decodePng(buf);
}

// Pure-Node PNG decoder (supports 8-bit RGB, RGBA, and indexed PLTE)
function decodePng(buf) {
  if (buf.length < 26 || buf.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error('Not a PNG');
  }
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const colorType = buf[25];
  let off = 8;
  const idats = [];
  let palette = null;

  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'PLTE') palette = data;
    if (type === 'IDAT') idats.push(data);
    if (type === 'IEND') break;
    off += 12 + len;
  }

  const raw = zlib.inflateSync(Buffer.concat(idats));
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 3 ? 1 : 2;
  const stride = w * bpp;
  const pixels = Buffer.alloc(h * stride);

  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? pixels[y * stride + x - bpp] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = (x >= bpp && y > 0) ? pixels[(y - 1) * stride + x - bpp] : 0;
      let val = raw[y * (stride + 1) + 1 + x];
      if (filter === 1) val = (val + a) & 255;
      else if (filter === 2) val = (val + b) & 255;
      else if (filter === 3) val = (val + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        val = (val + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      pixels[y * stride + x] = val;
    }
  }

  const getRgb = (x, y) => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    const i = cy * stride + cx * bpp;
    if (colorType === 3 && palette) {
      const idx = pixels[i] * 3;
      return [palette[idx], palette[idx + 1], palette[idx + 2]];
    }
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };

  return { w, h, getRgb };
}

// Classify a sampled RGB triple into a clean uniform color token
function classifyRgb(r, g, b, isBills = false, year = 2025) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;

  // White / Ice White
  if (lum >= 218 && sat < 0.15) return 'white';
  // Silver / Gray
  if (sat < 0.16 && lum >= 105 && lum < 218) return 'gray';
  // Black / Charcoal
  if (lum < 38 && sat < 0.30) return 'black';

  // Purple (Vikings, Ravens) & Dark Brown (Browns) must be checked BEFORE blue/navy
  if (!isBills) {
    if (b > 60 && r > g + 8 && b > g + 20 && r >= b * 0.25 && b >= r * 0.85) return 'purple';
    if (r >= 35 && r < 185 && g >= 18 && g < 125 && b < 80 && r > g + 6 && g > b + 5 && r > b + 15 && g >= r * 0.42) return 'brown';
  }

  // Hue-based classification
  if (b > r + 15 && b >= g) {
    // Blue family
    if (isBills) {
      if (year >= 2002 && year <= 2010) return 'navy';
      return 'royal';
    }
    if (lum < 70) return 'navy';
    if (g > 110 && b > 140 && r < 80) return 'teal';
    return 'blue';
  }
  if (g > r + 15 && g > b + 10) {
    if (b > 110 && g > 110) return 'teal';
    return 'green';
  }
  if (r > b + 35 && r > g + 30) {
    if (g > 95 && b < 60) return 'orange';
    if (!isBills && lum < 85 && b > 35) return 'maroon';
    return 'red';
  }
  if (r > 130 && g > 95 && b < 90) {
    if (g < 120 && r < 185) return 'brown';
    if (lum > 180) return 'gold';
    return 'tan';
  }
  if (r > 80 && b > 80 && g < r - 15 && g < b - 15) return 'purple';
  if (lum < 85) return 'navy';
  return 'gray';
}

// Sample the dominant non-background color inside a region of the 134x168 GUD thumbnail
function sampleRegion(png, x1, y1, x2, y2, isBills, year, allowBlack = false) {
  const counts = {};
  const rgbTotals = {};
  let total = 0;

  for (let y = y1; y <= y2; y++) {
    for (let x = x1; x <= x2; x++) {
      const [r, g, b] = png.getRgb(x, y);
      // Skip the exact GUD neutral gray background (231,231,231)
      if (Math.abs(r - 231) <= 3 && Math.abs(g - 231) <= 3 && Math.abs(b - 231) <= 3) continue;
      if (!allowBlack && r < 25 && g < 25 && b < 25) continue; // skip outer outline lines when sampling wider boxes
      const token = classifyRgb(r, g, b, isBills, year);
      counts[token] = (counts[token] || 0) + 1;
      if (!rgbTotals[token]) rgbTotals[token] = [0, 0, 0];
      rgbTotals[token][0] += r;
      rgbTotals[token][1] += g;
      rgbTotals[token][2] += b;
      total++;
    }
  }

  if (total === 0) return 'white';
  // Return most frequent color token
  let best = 'white', bestCnt = -1;
  for (const [tok, cnt] of Object.entries(counts)) {
    if (cnt > bestCnt) {
      bestCnt = cnt;
      best = tok;
    }
  }
  return best;
}

function capitalize(s) {
  if (!s) return '';
  const map = {
    royal: 'Royal Blue', navy: 'Navy', blue: 'Blue', white: 'White',
    red: 'Red', gray: 'Gray', black: 'Black', green: 'Green',
    gold: 'Gold', orange: 'Orange', purple: 'Purple', teal: 'Teal',
    brown: 'Brown', tan: 'Tan', maroon: 'Maroon',
    'blue-charge': 'Blue Helmet', 'cold-front': 'Cold Front', 'ice-white': 'Ice White'
  };
  return map[s] || (s.charAt(0).toUpperCase() + s.slice(1));
}

function buildBillsLabel(h, j, p, year, code) {
  const tags = [];
  const c = (code || '').toUpperCase();
  const suffix = c.split('_').slice(2).join('_');
  // 2025 Week 5 Cold Front (Rivalries) debut: 2025_BUF_L
  if (year === 2025 && suffix === 'L') {
    return {
      hOverride: 'cold-front',
      jOverride: 'ice-white',
      pOverride: 'ice-white',
      label: 'Cold Front (Rivalries)',
      tags: ['rivalries', 'alternate', 'monochrome']
    };
  }
  if (suffix.includes('TB') || suffix.includes('AFL')) tags.push('throwback');
  if (suffix.includes('CR') || (j === 'red' && year >= 2015)) tags.push('color-rush', 'alternate');

  // Monochrome check
  const jBase = (j === 'royal' || j === 'navy') ? 'blue' : j;
  const pBase = (p === 'royal' || p === 'navy') ? 'blue' : p;
  if (jBase === pBase) tags.push('monochrome');
  else tags.push('contrast');

  // Clean human label
  const hPrefix = h === 'red' ? 'Red Helmet · ' : (h === 'blue-charge' ? 'Blue Helmet · ' : (h === 'gray' ? 'Silver Helmet · ' : ''));
  if (j === 'white' && p === 'white') return { label: `${hPrefix}All White`, tags };
  if (j === 'royal' && p === 'royal') return { label: `${hPrefix}All Blue`, tags };
  if (j === 'navy' && p === 'navy') return { label: `${hPrefix}All Navy`, tags };
  if (j === 'red' && p === 'red') return { label: `${hPrefix}All Red (Color Rush)`, tags };
  if (j === 'gray' && p === 'gray') return { label: `${hPrefix}All Gray`, tags };
  return { label: `${hPrefix}${capitalize(j)} on ${capitalize(p)}`, tags };
}

function classifyOpponentTags(oppUni, oppIsHome, code) {
  const tags = [];
  // Only inspect the uniform suffix after YEAR_TEAM_ (avoids matching Tampa Bay's "TB" prefix!)
  const suffix = (code || '').toUpperCase().replace(/\.(PNG|GIF)$/i, '').split('_').slice(2).join('_');
  const isWhite = oppUni.j === 'white';

  if (isWhite && oppIsHome) tags.push('white-at-home');
  else if (isWhite) tags.push('road-white');
  else tags.push('primary-dark');

  if (!suffix.includes('TBA')) {
    if (/TB(?!A)|AFL/.test(suffix)) tags.push('throwback', 'alternate');
    else if (suffix.includes('CR')) tags.push('color-rush', 'alternate');
    else if (suffix.includes('RIV') || suffix.includes('ALT')) tags.push('alternate');
  }

  return tags;
}

async function fetchWithRetry(url, binary = false, retries = 3) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return binary ? Buffer.from(await res.arrayBuffer()) : await res.text();
    } catch (err) {
      if (i === retries - 1) throw err;
      await new Promise(r => setTimeout(r, 400 * (i + 1)));
    }
  }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      results[cur] = await fn(items[cur], cur);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

function parseSeasonPage(html, year) {
  const $ = cheerio.load(html);
  const games = [];
  const seenGameIds = new Set();

  $('.weekly-single-unis').each((_, el) => {
    const $unis = $(el);
    const links = $unis.find('a[href*="action=single-weekly"]');
    if (links.length < 2) return;

    const href = $(links[0]).attr('href') || '';
    const mId = href.match(/game_id=([^&]+)/);
    if (!mId) return;
    const gameId = mId[1];
    if (seenGameIds.has(gameId)) return;

    // Parse gameId: e.g. 2025_BAL-BUF^1 or 2025_BUF-DEN^div or 1993_DAL-BUF^sb
    const parts = gameId.match(/^(\d{4})_([A-Z0-9]+)-([A-Z0-9]+)\^(.+)$/i);
    if (!parts) return;
    const awayCodeRaw = parts[2].toUpperCase();
    const homeCodeRaw = parts[3].toUpperCase();
    const weekToken = parts[4].toLowerCase();

    // Skip preseason (^p0, ^p1..^p6) and All-Star / Pro Bowl games
    if (/^p\d/.test(weekToken) || weekToken.includes('asg') || weekToken.includes('pb')) return;

    const isPlayoff = !/^\d+$/.test(weekToken);
    const weekNum = isPlayoff ? weekToken : parseInt(weekToken, 10);

    // Must involve BUF
    const bufIsHome = homeCodeRaw === 'BUF';
    const bufIsAway = awayCodeRaw === 'BUF';
    if (!bufIsHome && !bufIsAway) return;

    seenGameIds.add(gameId);

    const awayImg = $(links[0]).find('img').attr('src') || '';
    const homeImg = $(links[1]).find('img').attr('src') || '';
    const awayFile = awayImg.split('/').pop();
    const homeFile = homeImg.split('/').pop();
    if (!awayFile || !homeFile) return;

    const bufFile = bufIsHome ? homeFile : awayFile;
    const oppFile = bufIsHome ? awayFile : homeFile;
    const oppNorm = normalizeTeamCode(bufIsHome ? awayCodeRaw : homeCodeRaw, year);

    // Extract score & date from enclosing card
    const cardText = $unis.parent().text().replace(/\s+/g, ' ').trim();
    // Score pattern: "(0-1) Baltimore Ravens 40 vs (1-0) Buffalo Bills 41" or "Buffalo Bills 24 vs Miami Dolphins 17"
    let awayPts = null, homePts = null;
    const scoreMatch = cardText.match(/(?:\([^)]*\)\s*)?[A-Za-z0-9 .'-]+?\s+(\d+)\s+vs\.?\s+(?:\([^)]*\)\s*)?[A-Za-z0-9 .'-]+?\s+(\d+)(?:\s*\(?\d*OT\)?)?\s+(?:at\b|@|\(|$)/i);
    if (scoreMatch) {
      awayPts = parseInt(scoreMatch[1], 10);
      homePts = parseInt(scoreMatch[2], 10);
    }

    const bufPts = bufIsHome ? homePts : awayPts;
    const oppPts = bufIsHome ? awayPts : homePts;
    let res = null;
    if (bufPts !== null && oppPts !== null) {
      res = bufPts > oppPts ? 'W' : (bufPts < oppPts ? 'L' : 'T');
    }

    const dateMatch = cardText.match(/(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday),\s+([A-Za-z]+\s+\d+,\s+\d{4})/);
    const dateStr = dateMatch ? dateMatch[2] : `${year}`;

    games.push({
      s: year,
      w: weekNum,
      po: isPlayoff,
      home: bufIsHome,
      date: dateStr,
      opp: oppNorm.code,
      oppName: oppNorm.name,
      res,
      pts: bufPts,
      oppPts,
      era: getBillsEra(year),
      _bufFile: bufFile,
      _oppFile: oppFile
    });
  });

  return games;
}

async function main() {
  console.log(`Building Bills uniform history (${START_YEAR}–${END_YEAR}) from GUD...`);
  const years = [];
  for (let y = START_YEAR; y <= END_YEAR; y++) years.push(y);

  const seasonArrays = await runPool(years, 6, async (yr) => {
    const url = `https://www.gridiron-uniforms.com/GUD/controller/controller.php?action=teams-season&team_id=BUF&year=${yr}`;
    const html = await fetchWithRetry(url, false);
    const games = parseSeasonPage(html, yr);
    process.stdout.write(`  ${yr}: ${games.length} games\r`);
    return games;
  });
  console.log('\nFinished fetching season pages.');

  const allGames = seasonArrays.flat();
  console.log(`Total historical regular + playoff games parsed: ${allGames.length}`);

  // Collect unique PNG filenames (separate Bills vs Opponent metadata)
  const pngMeta = new Map();
  for (const g of allGames) {
    if (!pngMeta.has(g._bufFile)) pngMeta.set(g._bufFile, { file: g._bufFile, isBills: true, year: g.s });
    if (!pngMeta.has(g._oppFile)) pngMeta.set(g._oppFile, { file: g._oppFile, isBills: false, year: g.s });
  }
  const uniquePngs = Array.from(pngMeta.values());
  console.log(`Sampling colors from ${uniquePngs.length} unique uniform PNGs...`);

  const pngColors = new Map();
  let done = 0;
  await runPool(uniquePngs, 12, async (item) => {
    try {
      const url = `https://www.gridiron-uniforms.com/GUD/images/singles/th/${item.file}`;
      const buf = await fetchWithRetry(url, true);
      const png = decodeImage(buf);
      // Sample standardized 134x168 GUD thumbnail:
      // Helmet crown: (22..38, 14..28)
      // Jersey lower torso below numbers (avoids shoulder yokes like 2002-2010 white road!): (20..44, 77..82)
      // Pants thighs: (18..46, 92..114)
      const h = sampleRegion(png, 24, 15, 36, 26, item.isBills, item.year, true);
      const j = sampleRegion(png, 24, 78, 40, 81, item.isBills, item.year, true);
      const p = sampleRegion(png, 20, 94, 44, 112, item.isBills, item.year, true);
      pngColors.set(item.file, { h, j, p });
    } catch (err) {
      pngColors.set(item.file, { h: 'white', j: item.isBills ? 'royal' : 'white', p: 'white' });
    }
    done++;
    if (done % 50 === 0 || done === uniquePngs.length) {
      process.stdout.write(`  PNGs sampled: ${done}/${uniquePngs.length}\r`);
    }
  });
  console.log('\nFinished sampling PNG colors.');

  // Assemble clean final game records
  const finalGames = allGames.map((g) => {
    const bufCol = pngColors.get(g._bufFile) || { h: 'white', j: 'royal', p: 'white' };
    const oppCol = pngColors.get(g._oppFile) || { h: 'white', j: 'white', p: 'white' };

    // Bills historical helmet sanity guard (1984-2010 Bills primarily wore red helmets except 2002-2010 Standing Buffalo throwbacks)
    const bufCode = g._bufFile.replace(/\.(png|gif)$/i, '');
    const oppCode = g._oppFile.replace(/\.(png|gif)$/i, '');
    const builtBuf = buildBillsLabel(bufCol.h, bufCol.j, bufCol.p, g.s, bufCode);
    const finalBufCol = {
      h: builtBuf.hOverride || bufCol.h,
      j: builtBuf.jOverride || bufCol.j,
      p: builtBuf.pOverride || bufCol.p
    };
    const bufLabel = builtBuf.label;
    const bufTags = [...builtBuf.tags];
    const oppTags = classifyOpponentTags(oppCol, !g.home, oppCode);

    // Color vs Color tag
    if (finalBufCol.j !== 'white' && finalBufCol.j !== 'ice-white' && oppCol.j !== 'white') {
      bufTags.push('color-vs-color');
      oppTags.push('color-vs-color');
    }

    const oppBucketLabel = oppTags.includes('white-at-home')
      ? 'White at Home'
      : oppTags.includes('throwback')
        ? `${capitalize(oppCol.j)} Throwback`
        : oppTags.includes('color-rush')
          ? `${capitalize(oppCol.j)} Color Rush`
          : oppTags.includes('alternate')
            ? `${capitalize(oppCol.j)} Alternate`
            : oppCol.j === 'white'
              ? 'Road White'
              : `${capitalize(oppCol.j)} Primary`;

    return {
      s: g.s,
      w: g.w,
      po: g.po,
      home: g.home,
      date: g.date,
      opp: g.opp,
      oppName: g.oppName,
      res: g.res,
      pts: g.pts,
      oppPts: g.oppPts,
      status: 'confirmed',
      era: g.era,
      buf: {
        h: finalBufCol.h,
        j: finalBufCol.j,
        p: finalBufCol.p,
        label: bufLabel,
        tags: Array.from(new Set(bufTags)),
        code: bufCode
      },
      oppUni: {
        h: oppCol.h,
        j: oppCol.j,
        p: oppCol.p,
        label: oppBucketLabel,
        tags: Array.from(new Set(oppTags)),
        code: oppCode
      }
    };
  });

  // Sort chronologically
  const poOrder = { wc: 20, div: 21, conf: 22, aflc: 22, sb: 23 };
  finalGames.sort((a, b) => {
    if (a.s !== b.s) return a.s - b.s;
    const wa = typeof a.w === 'number' ? a.w : (poOrder[a.w] || 25);
    const wb = typeof b.w === 'number' ? b.w : (poOrder[b.w] || 25);
    return wa - wb;
  });

  const outPath = path.join(__dirname, '..', 'data', 'bills-uniform-history.json');
  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'The Gridiron Uniform Database (1960–2025)',
    team: 'BUF',
    sport: 'nfl',
    count: finalGames.length,
    games: finalGames
  };
  fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8');
  console.log(`Wrote ${finalGames.length} games to ${outPath} (${Math.round(fs.statSync(outPath).size / 1024)} KB)`);

  // Print quick sanity summary for Josh Allen era (2018-2025)
  const allen = finalGames.filter(g => g.s >= 2018 && g.res);
  const byLabel = {};
  for (const g of allen) {
    const k = g.buf.label;
    if (!byLabel[k]) byLabel[k] = { w: 0, l: 0, t: 0 };
    if (g.res === 'W') byLabel[k].w++;
    else if (g.res === 'L') byLabel[k].l++;
    else byLabel[k].t++;
  }
  console.log('Josh Allen Era (2018–2025) Bills Uniform Summary:', byLabel);
}

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  normalizeTeamCode,
  classifyRgb,
  buildBillsLabel
};
