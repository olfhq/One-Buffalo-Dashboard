// scripts/bills-uniforms-updater.js
// Modular 2026 Bills & Opponent uniform scraper + historical merger.
// Called by scripts/scrape.js to produce bills-uniforms.json and enrich
// data.json (bills.nextGame.uniforms + bills.seasonSchedule[i].uniforms).

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
let cheerio;
try { cheerio = require('cheerio'); } catch (_) { cheerio = null; }

const ROOT = path.join(__dirname, '..');
const HISTORY_PATH = path.join(ROOT, 'data', 'bills-uniform-history.json');
const OVERRIDES_PATH = path.join(ROOT, 'data', 'bills-uniform-overrides.json');
const OUTPUT_PATH = path.join(ROOT, 'bills-uniforms.json');

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const COLORWAY_URL = 'https://www.colorwaysports.com/stories/bills-uniform-schedule-2026';
const GUD_2026_URL = 'https://www.gridiron-uniforms.com/GUD/controller/controller.php?action=teams-season&team_id=BUF&year=2026';

function decodePng(buf) {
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
  return {
    w,
    h,
    getRgb: (x, y) => {
      const cx = Math.max(0, Math.min(w - 1, x));
      const cy = Math.max(0, Math.min(h - 1, y));
      const i = cy * stride + cx * bpp;
      if (colorType === 3 && palette) {
        const idx = pixels[i] * 3;
        return [palette[idx], palette[idx + 1], palette[idx + 2]];
      }
      return [pixels[i], pixels[i + 1], pixels[i + 2]];
    }
  };
}

function classifyRgb(r, g, b, isBills = false) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum >= 218 && sat < 0.15) return 'white';
  if (sat < 0.16 && lum >= 105 && lum < 218) return 'gray';
  if (lum < 38 && sat < 0.30) return 'black';
  if (!isBills) {
    // Purple (Vikings, Ravens) must be checked BEFORE blue/navy
    if (b > 60 && r > g + 8 && b > g + 20 && r >= b * 0.25 && b >= r * 0.85) return 'purple';
    // Dark brown (Browns) must be checked BEFORE navy/black
    if (r >= 35 && r < 185 && g >= 18 && g < 125 && b < 80 && r > g + 6 && g > b + 5 && r > b + 15 && g >= r * 0.42) return 'brown';
  }
  if (b > r + 15 && b >= g) {
    if (isBills) return 'royal';
    if (lum < 70) return 'navy';
    if (g > 110 && b > 140 && r < 80) return 'teal';
    return 'blue';
  }
  if (g > r + 15 && g > b + 10) return (b > 110 && g > 110) ? 'teal' : 'green';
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

function sampleRegion(png, x1, y1, x2, y2, isBills, allowBlack = true) {
  const counts = {};
  let total = 0;
  for (let y = y1; y <= y2; y++) {
    for (let x = x1; x <= x2; x++) {
      const [r, g, b] = png.getRgb(x, y);
      if (Math.abs(r - 231) <= 3 && Math.abs(g - 231) <= 3 && Math.abs(b - 231) <= 3) continue;
      if (!allowBlack && r < 25 && g < 25 && b < 25) continue;
      const tok = classifyRgb(r, g, b, isBills);
      counts[tok] = (counts[tok] || 0) + 1;
      total++;
    }
  }
  if (total === 0) return 'white';
  let best = 'white', bestCnt = -1;
  for (const [tok, cnt] of Object.entries(counts)) {
    if (cnt > bestCnt) { bestCnt = cnt; best = tok; }
  }
  return best;
}

function capColor(c) {
  const map = {
    royal: 'Royal Blue', navy: 'Navy', blue: 'Blue', white: 'White',
    'ice-white': 'Ice White', 'cold-front': 'Cold Front', 'blue-charge': 'Blue Helmet',
    red: 'Red', gray: 'Gray', black: 'Black', green: 'Green', gold: 'Gold',
    orange: 'Orange', purple: 'Purple', teal: 'Teal', brown: 'Brown', tan: 'Tan', maroon: 'Maroon'
  };
  return map[c] || (c ? c.charAt(0).toUpperCase() + c.slice(1) : '');
}

function buildBillsComboFromText(rawText, isHomeHint = null) {
  const t = (rawText || '').toLowerCase();
  if (t.includes('nickel city')) {
    return { h: 'blue-charge', j: 'gray', p: 'gray', label: 'Nickel City (All Gray)', tags: ['alternate', 'monochrome'] };
  }
  if (t.includes('cold front') || t.includes('rivalr')) {
    return { h: 'cold-front', j: 'ice-white', p: 'ice-white', label: 'Cold Front (Rivalries)', tags: ['rivalries', 'alternate', 'monochrome'] };
  }
  if (t.includes('red helmet') && (t.includes('all red') || t.includes('red alternate') || t.includes('color rush'))) {
    return { h: 'red', j: 'red', p: 'red', label: 'Red Helmet · All Red', tags: ['alternate', 'color-rush', 'monochrome'] };
  }
  if (t.includes('red helmet') && t.includes('blue')) {
    const allBlue = t.includes('all blue') || t.includes('blue pants');
    return allBlue
      ? { h: 'red', j: 'royal', p: 'royal', label: 'Red Helmet · All Blue', tags: ['alternate', 'monochrome'] }
      : { h: 'red', j: 'royal', p: 'white', label: 'Red Helmet · Royal Blue on White', tags: ['alternate', 'contrast'] };
  }
  if (t.includes('red helmet') && t.includes('white')) {
    return { h: 'red', j: 'white', p: 'white', label: 'Red Helmet · All White', tags: ['alternate', 'monochrome'] };
  }
  if (t.includes('red helmet')) {
    // Infer jersey from home/away context when ColorWay only specifies "Red Helmet"
    const isHome = isHomeHint !== null ? isHomeHint : /^vs\b/i.test(t.trim());
    return isHome
      ? { h: 'red', j: 'royal', p: 'white', label: 'Red Helmet · Royal Blue on White', tags: ['alternate', 'contrast'] }
      : { h: 'red', j: 'white', p: 'white', label: 'Red Helmet · All White', tags: ['alternate', 'monochrome'] };
  }
  if (t.includes('red alternate') || t.includes('color rush') || t.includes('all red')) {
    return { h: 'red', j: 'red', p: 'red', label: 'Red Helmet · All Red', tags: ['alternate', 'color-rush', 'monochrome'] };
  }
  if (t.includes('all white')) {
    return { h: 'white', j: 'white', p: 'white', label: 'All White', tags: ['monochrome'] };
  }
  if (t.includes('white on royal') || t.includes('white on blue') || (t.includes('white') && (t.includes('blue pants') || t.includes('royal pants')))) {
    return { h: 'white', j: 'white', p: 'royal', label: 'White on Royal Blue', tags: ['contrast'] };
  }
  if (t.includes('all blue') || (t.includes('blue') && t.includes('blue pants'))) {
    return { h: 'white', j: 'royal', p: 'royal', label: 'All Blue', tags: ['monochrome'] };
  }
  if (t.includes('blue') && t.includes('white pants')) {
    return { h: 'white', j: 'royal', p: 'white', label: 'Royal Blue on White', tags: ['contrast'] };
  }
  if (t.includes('blue primary')) {
    return { h: 'white', j: 'royal', p: 'white', label: 'Royal Blue on White', tags: ['contrast'] };
  }
  if (t.includes('white road') || t.includes('white')) {
    return { h: 'white', j: 'white', p: 'white', label: 'All White', tags: ['monochrome'] };
  }
  return null;
}

function buildBillsComboFromColors(h, j, p, code) {
  const tags = [];
  const c = (code || '').toUpperCase();
  if (j === 'gray' && p === 'gray') {
    return { h: 'blue-charge', j: 'gray', p: 'gray', label: 'Nickel City (All Gray)', tags: ['alternate', 'monochrome'], code };
  }
  if (c.includes('RIV') || c.includes('CF')) {
    return { h: 'cold-front', j: 'ice-white', p: 'ice-white', label: 'Cold Front (Rivalries)', tags: ['rivalries', 'alternate', 'monochrome'], code };
  }
  if (j === 'red') tags.push('color-rush', 'alternate');
  const jBase = (j === 'royal' || j === 'navy') ? 'blue' : j;
  const pBase = (p === 'royal' || p === 'navy') ? 'blue' : p;
  tags.push(jBase === pBase ? 'monochrome' : 'contrast');

  const hPrefix = h === 'red' ? 'Red Helmet · ' : (h === 'blue-charge' ? 'Blue Helmet · ' : '');
  let label;
  if (j === 'white' && p === 'white') label = `${hPrefix}All White`;
  else if (j === 'royal' && p === 'royal') label = `${hPrefix}All Blue`;
  else if (j === 'red' && p === 'red') label = `${hPrefix}All Red`;
  else label = `${hPrefix}${capColor(j)} on ${capColor(p)}`;

  return { h, j, p, label, tags: Array.from(new Set(tags)), code };
}

const COLORWAY_WEEK_REGEX = /WEEK\s+(\d+)\s*((?:at|vs|Bye)[\s\S]*?)(?=WEEK\s+\d+|$)/gi;

function parseColorWayWeeks(blockText) {
  const byWeek = {};
  const regex = new RegExp(COLORWAY_WEEK_REGEX.source, 'gi');
  let m;
  while ((m = regex.exec(blockText || '')) !== null) {
    const week = parseInt(m[1], 10);
    const body = m[2].trim();
    if (/^bye/i.test(body)) continue;
    const combo = buildBillsComboFromText(body);
    if (combo) {
      const isConfirmed = body.includes('★') || /confirmed/i.test(body);
      byWeek[week] = {
        buf: combo,
        status: isConfirmed ? 'confirmed' : 'expected',
        sourceText: body.slice(0, 120)
      };
    }
  }
  return byWeek;
}

async function fetchColorWay2026() {
  const res = await fetch(COLORWAY_URL, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`ColorWay HTTP ${res.status}`);
  const html = await res.text();
  const $ = cheerio.load(html);
  let byWeek = {};

  // Parse Week-by-Week section text blocks
  const wkHdr = $('h2, h3').filter((_, el) => $(el).text().includes('Week by Week')).first();
  if (wkHdr.length) {
    const blockText = wkHdr.nextAll().slice(0, 4).text().replace(/\s+/g, ' ');
    byWeek = parseColorWayWeeks(blockText);
  }

  // Also check special confirmed notes (e.g. Week 16 Red Helmet at Denver, Week 18 Red Alternate)
  const fullText = $('body').text().replace(/\s+/g, ' ');
  if (/red helmet.*week\s*16|week\s*16.*red helmet/i.test(fullText) && (!byWeek[16] || byWeek[16].buf.h !== 'red')) {
    byWeek[16] = {
      buf: { h: 'red', j: 'white', p: 'white', label: 'Red Helmet · All White', tags: ['alternate', 'monochrome'] },
      status: 'confirmed',
      sourceText: 'Red Helmet confirmed for Christmas Day (Week 16)'
    };
  }
  if (/red alternate.*week\s*18|week\s*18.*red alternate/i.test(fullText)) {
    byWeek[18] = {
      buf: { h: 'red', j: 'red', p: 'red', label: 'Red Helmet · All Red', tags: ['alternate', 'color-rush', 'monochrome'] },
      status: 'confirmed',
      sourceText: 'Red Alternate confirmed for Week 18'
    };
  }

  return byWeek;
}

async function fetchGud2026() {
  const res = await fetch(GUD_2026_URL, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`GUD 2026 HTTP ${res.status}`);
  const html = await res.text();
  const $ = cheerio.load(html);

  const rawGames = [];
  const seen = new Set();
  $('.weekly-single-unis').each((_, el) => {
    const links = $(el).find('a[href*="action=single-weekly"]');
    if (links.length < 2) return;
    const href = $(links[0]).attr('href') || '';
    const mId = href.match(/game_id=([^&]+)/);
    if (!mId || seen.has(mId[1])) return;
    const parts = mId[1].match(/^2026_([A-Z0-9]+)-([A-Z0-9]+)\^(.+)$/i);
    if (!parts) return;
    const away = parts[1].toUpperCase();
    const home = parts[2].toUpperCase();
    const wkTok = parts[3].toLowerCase();
    if (/^p\d/.test(wkTok)) return; // skip preseason
    if (away !== 'BUF' && home !== 'BUF') return;
    seen.add(mId[1]);

    const bufIsHome = home === 'BUF';
    const awayFile = ($(links[0]).find('img').attr('src') || '').split('/').pop();
    const homeFile = ($(links[1]).find('img').attr('src') || '').split('/').pop();
    if (!awayFile || !homeFile) return;

    const isPlayoff = !/^\d+$/.test(wkTok);
    const oppCodeRaw = bufIsHome ? away : home;
    rawGames.push({
      w: isPlayoff ? wkTok : parseInt(wkTok, 10),
      po: isPlayoff,
      home: bufIsHome,
      opp: oppCodeRaw,
      bufFile: bufIsHome ? homeFile : awayFile,
      oppFile: bufIsHome ? awayFile : homeFile
    });
  });

  // Sample unique PNGs from GUD 2026
  const uniqueFiles = new Map();
  for (const g of rawGames) {
    if (!uniqueFiles.has(g.bufFile)) uniqueFiles.set(g.bufFile, true);
    if (!uniqueFiles.has(g.oppFile)) uniqueFiles.set(g.oppFile, false);
  }
  const colorMap = new Map();
  for (const [file, isBills] of uniqueFiles.entries()) {
    try {
      const r = await fetch(`https://www.gridiron-uniforms.com/GUD/images/singles/th/${file}`, { headers: { 'User-Agent': USER_AGENT } });
      if (!r.ok) continue;
      const png = decodePng(Buffer.from(await r.arrayBuffer()));
      colorMap.set(file, {
        h: sampleRegion(png, 24, 15, 36, 26, isBills, true),
        j: sampleRegion(png, 24, 78, 40, 81, isBills, true),
        p: sampleRegion(png, 20, 94, 44, 112, isBills, true)
      });
    } catch (_) { /* ignore single PNG failure */ }
  }

  const byWeek = {};
  for (const g of rawGames) {
    const bc = colorMap.get(g.bufFile);
    const oc = colorMap.get(g.oppFile);
    const bufCode = g.bufFile.replace(/\.png$/i, '');
    const oppCode = g.oppFile.replace(/\.png$/i, '');

    let buf = bc ? buildBillsComboFromColors(bc.h, bc.j, bc.p, bufCode) : null;
    let oppUni = null;
    if (oc) {
      const oppTags = [];
      const oppIsHome = !g.home;
      const isWhite = oc.j === 'white';
      const oppSuffix = oppCode.toUpperCase().replace(/\.(PNG|GIF)$/i, '').split('_').slice(2).join('_');
      const isTbaPlaceholder = oppSuffix.includes('TBA');
      if (isWhite && oppIsHome) oppTags.push('white-at-home');
      else if (isWhite) oppTags.push('road-white');
      else oppTags.push('primary-dark');
      if (!isTbaPlaceholder) {
        if (/TB(?!A)|AFL/.test(oppSuffix)) oppTags.push('throwback', 'alternate');
        else if (oppSuffix.includes('CR')) oppTags.push('color-rush', 'alternate');
        else if (oppSuffix.includes('RIV') || oppSuffix.includes('ALT')) oppTags.push('alternate');
      }

      const oppLabel = oppTags.includes('white-at-home')
        ? 'White at Home'
        : oppTags.includes('throwback')
          ? `${capColor(oc.j)} Throwback`
          : oppTags.includes('color-rush')
            ? `${capColor(oc.j)} Color Rush`
            : oppTags.includes('alternate')
              ? `${capColor(oc.j)} Alternate`
              : isWhite
                ? 'Road White'
                : `${capColor(oc.j)} Primary`;

      oppUni = { h: oc.h, j: oc.j, p: oc.p, label: oppLabel, tags: Array.from(new Set(oppTags)), code: oppCode };
    }

    const bufSuffix = bufCode.toUpperCase().replace(/\.(PNG|GIF)$/i, '').split('_').slice(2).join('_');
    const isGudConfirmed = !bufSuffix.includes('TBA');
    byWeek[g.w] = { buf, oppUni, status: isGudConfirmed ? 'confirmed' : 'expected', po: g.po, home: g.home, opp: g.opp };
  }
  return byWeek;
}

function computeComboRecord(allGames, bufUni, minSeason = 2018) {
  if (!bufUni || !bufUni.j) return null;
  let w = 0, l = 0, t = 0;
  for (const g of allGames) {
    if (g.s < minSeason || !g.res || !g.buf) continue;
    if (g.buf.h === bufUni.h && g.buf.j === bufUni.j && g.buf.p === bufUni.p) {
      if (g.res === 'W') w++;
      else if (g.res === 'L') l++;
      else t++;
    }
  }
  const gp = w + l + t;
  if (gp === 0) return { w: 0, l: 0, t: 0, gp: 0, pct: 0, text: '0-0 (Debut)' };
  const pct = Math.round(((w + 0.5 * t) / gp) * 1000) / 10;
  return { w, l, t, gp, pct, text: `${w}-${l}${t ? `-${t}` : ''}` };
}

async function updateBillsUniforms(billsData) {
  // 1. Load static historical baseline (1960–2025)
  let historyGames = [];
  if (fs.existsSync(HISTORY_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8'));
      historyGames = Array.isArray(parsed.games) ? parsed.games : [];
    } catch (e) {
      console.warn('Warning: could not parse bills-uniform-history.json:', e.message);
    }
  }

  // 2. Load optional manual overrides
  let overrides = {};
  if (fs.existsSync(OVERRIDES_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8'));
      overrides = parsed.overrides || {};
    } catch (e) {
      console.warn('Warning: could not parse bills-uniform-overrides.json:', e.message);
    }
  }

  // 3. Fetch live 2026 sources (non-fatal)
  let cw2026 = {};
  let gud2026 = {};
  try {
    cw2026 = await fetchColorWay2026();
    console.log(`ColorWay 2026 uniforms parsed: ${Object.keys(cw2026).length} weeks`);
  } catch (e) {
    console.warn('ColorWay 2026 scrape skipped:', e.message);
  }
  try {
    gud2026 = await fetchGud2026();
    console.log(`GUD 2026 uniforms parsed: ${Object.keys(gud2026).length} weeks`);
  } catch (e) {
    console.warn('GUD 2026 scrape skipped:', e.message);
  }

  // 4. Build 2026 season game entries aligned with billsData.seasonSchedule
  const schedule = Array.isArray(billsData.seasonSchedule) ? billsData.seasonSchedule : [];
  const season2026Games = [];

  for (const schedGame of schedule) {
    if (schedGame.isBye) continue;
    const wk = schedGame.week;
    const ovr = overrides[`2026-W${wk}`];
    const cw = cw2026[wk];
    const gud = gud2026[wk];

    let buf = null;
    let oppUni = null;
    let status = 'tbd';

    // Priority: override > ColorWay special/confirmed + GUD confirmed > ColorWay expected > TBD
    if (ovr && ovr.buf) {
      buf = ovr.buf;
      status = ovr.status || 'confirmed';
    } else if (cw && cw.buf && (cw.buf.tags.includes('alternate') || cw.buf.tags.includes('rivalries'))) {
      // ColorWay accurately labels 2026 special looks (Nickel City, Cold Front, Red Helmet)
      buf = cw.buf;
      status = (gud && gud.status === 'confirmed') ? 'confirmed' : cw.status;
    } else if (gud && gud.buf) {
      buf = gud.buf;
      status = gud.status || 'confirmed';
    } else if (cw && cw.buf) {
      buf = cw.buf;
      status = cw.status;
    }

    if (ovr && ovr.oppUni) {
      oppUni = ovr.oppUni;
    } else if (gud && gud.oppUni) {
      oppUni = gud.oppUni;
    }

    // Add color-vs-color tag if both confirmed & non-white
    if (buf && oppUni && buf.j !== 'white' && buf.j !== 'ice-white' && oppUni.j !== 'white') {
      if (!buf.tags.includes('color-vs-color')) buf.tags = [...buf.tags, 'color-vs-color'];
      if (!oppUni.tags.includes('color-vs-color')) oppUni.tags = [...oppUni.tags, 'color-vs-color'];
    }

    const isPlayed = schedGame.statusState === 'post' && schedGame.result;
    let gameYear = '2026';
    if (schedGame.date) {
      const dt = new Date(schedGame.date);
      if (!isNaN(dt.getTime())) {
        gameYear = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(dt);
      }
    }
    const entry = {
      s: 2026,
      w: wk,
      po: false,
      home: !!schedGame.isHome,
      date: schedGame.dateFormatted ? `${schedGame.dateFormatted}, ${gameYear}` : gameYear,
      opp: schedGame.oppAbbrev || 'OPP',
      oppName: schedGame.oppShortName || schedGame.opponent || 'Opponent',
      res: isPlayed ? schedGame.result : null,
      pts: isPlayed ? Number(schedGame.bufScore) : null,
      oppPts: isPlayed ? Number(schedGame.oppScore) : null,
      status: isPlayed && buf ? 'confirmed' : status,
      era: 'modern',
      buf,
      oppUni
    };
    season2026Games.push(entry);

    // Attach lightweight uniform swatch payload onto data.json schedule row
    schedGame.uniforms = {
      status: entry.status,
      buf: buf ? { h: buf.h, j: buf.j, p: buf.p, label: buf.label } : null,
      opp: oppUni ? { h: oppUni.h, j: oppUni.j, p: oppUni.p, label: oppUni.label } : null
    };
  }

  // 4b. Append any 2026 playoff uniform games from GUD or overrides (wc, div, conf, sb)
  const poKeys = ['wc', 'div', 'conf', 'sb'];
  for (const poKey of poKeys) {
    const ovr = overrides[`2026-PO-${poKey}`] || overrides[`2026-${poKey}`];
    const gud = gud2026[poKey];
    if (!ovr && !gud) continue;
    const buf = (ovr && ovr.buf) || (gud && gud.buf) || null;
    const oppUni = (ovr && ovr.oppUni) || (gud && gud.oppUni) || null;
    if (!buf && !oppUni) continue;
    if (buf && oppUni && buf.j !== 'white' && buf.j !== 'ice-white' && oppUni.j !== 'white') {
      if (!buf.tags.includes('color-vs-color')) buf.tags = [...buf.tags, 'color-vs-color'];
      if (!oppUni.tags.includes('color-vs-color')) oppUni.tags = [...oppUni.tags, 'color-vs-color'];
    }
    season2026Games.push({
      s: 2026,
      w: poKey,
      po: true,
      home: ovr?.home !== undefined ? !!ovr.home : Boolean(gud?.home),
      date: ovr?.date || 'Jan 2027',
      opp: ovr?.opp || gud?.opp || 'OPP',
      oppName: ovr?.oppName || ovr?.opp || gud?.opp || 'Opponent',
      res: ovr?.res || null,
      pts: ovr?.pts ?? null,
      oppPts: ovr?.oppPts ?? null,
      status: ovr?.status || gud?.status || 'confirmed',
      era: 'modern',
      buf,
      oppUni
    });
  }

  // 5. Merge historical + 2026
  const allGames = [...historyGames, ...season2026Games];

  // 6. Enrich billsData.nextGame.uniforms
  const nextSched = schedule.find(g => !g.isBye && (g.statusState === 'in' || g.statusState === 'pre'))
    || schedule.filter(g => !g.isBye).slice(-1)[0];
  if (nextSched && billsData.nextGame) {
    const nextUniGame = season2026Games.find(g => g.w === nextSched.week);
    if (nextUniGame) {
      const allenRec = computeComboRecord(allGames, nextUniGame.buf, 2018);
      const seasonRec = computeComboRecord(allGames, nextUniGame.buf, 2026);
      billsData.nextGame.uniforms = {
        week: nextUniGame.w,
        status: nextUniGame.status,
        buf: nextUniGame.buf,
        opp: nextUniGame.oppUni,
        oppName: nextUniGame.oppName,
        allenEraRecord: allenRec,
        seasonRecord: seasonRec
      };
    }
  }

  // 7. Build 2026 special wardrobe tracker
  const findWeeks = (pred) => season2026Games.filter(pred).map(g => ({
    week: g.w,
    opp: g.oppName,
    home: g.home,
    res: g.res,
    played: !!g.res
  }));

  const redHelmetGames = findWeeks(g => g.buf && g.buf.h === 'red');
  const wardrobe2026 = [
    {
      id: 'nickel-city',
      name: 'Nickel City (Gray Alternate)',
      max: 2,
      kit: { h: 'blue-charge', j: 'gray', p: 'gray', label: 'Nickel City' },
      games: findWeeks(g => g.buf && g.buf.j === 'gray')
    },
    {
      id: 'cold-front',
      name: 'Cold Front (Rivalries)',
      max: 1,
      kit: { h: 'cold-front', j: 'ice-white', p: 'ice-white', label: 'Cold Front' },
      games: findWeeks(g => g.buf && (g.buf.h === 'cold-front' || (g.buf.tags || []).includes('rivalries')))
    },
    {
      id: 'red-helmet',
      name: 'Red Alternate Helmet',
      max: Math.max(3, redHelmetGames.length),
      kit: { h: 'red', j: 'white', p: 'white', label: 'Red Helmet' },
      games: redHelmetGames
    }
  ];

  let existingPayload = null;
  if (fs.existsSync(OUTPUT_PATH)) {
    try {
      existingPayload = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
    } catch (_) {
      existingPayload = null;
    }
  }

  const semanticChanged = !existingPayload ||
    JSON.stringify({ wardrobe2026, games: allGames }) !==
    JSON.stringify({ wardrobe2026: existingPayload.wardrobe2026, games: existingPayload.games });

  if (!semanticChanged) {
    console.log(`bills-uniforms.json unchanged (${allGames.length} games); preserving updatedAt ${existingPayload.updatedAt}`);
    return existingPayload;
  }

  const payload = {
    updatedAt: new Date().toISOString(),
    team: 'BUF',
    sport: 'nfl',
    sources: ['The Gridiron Uniform Database', 'ColorWay Sports'],
    wardrobe2026,
    totalGames: allGames.length,
    games: allGames
  };

  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(payload), 'utf8');
  console.log(`Wrote bills-uniforms.json (${allGames.length} games, ${Math.round(fs.statSync(OUTPUT_PATH).size / 1024)} KB)`);
  return payload;
}

module.exports = {
  updateBillsUniforms,
  classifyRgb,
  buildBillsComboFromText,
  parseColorWayWeeks,
  COLORWAY_WEEK_REGEX
};
