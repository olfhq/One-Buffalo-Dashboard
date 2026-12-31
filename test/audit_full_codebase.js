const fs = require('fs');
const cheerio = require('cheerio');

console.log('=== FULL CODEBASE AUDIT ===\n');
let issues = [];

const pages = ['index.html', 'bills.html', 'sabres.html', 'bandits.html'];

// 1. Check Links and Navigation
pages.forEach(page => {
  const content = fs.readFileSync(page, 'utf8');
  const $ = cheerio.load(content);

  // Check <a> links
  $('a').each((_, el) => {
    const href = $(el).attr('href');
    if (!href) return;
    if (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('#') || href.startsWith('mailto:')) {
      return;
    }
    const cleanHref = href.split('?')[0].split('#')[0];
    if (cleanHref && !fs.existsSync(cleanHref)) {
      issues.push(`Broken link in ${page}: href="${href}" file does not exist!`);
    }
  });

  // Check <img> sources
  $('img').each((_, el) => {
    const src = $(el).attr('src');
    if (!src) {
      issues.push(`Image without src in ${page}: ${$.html(el).slice(0, 50)}`);
      return;
    }
    if (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('data:')) {
      return;
    }
    const cleanSrc = src.split('?')[0].split('#')[0];
    if (cleanSrc && !fs.existsSync(cleanSrc)) {
      issues.push(`Broken local image in ${page}: src="${src}" file does not exist!`);
    }
  });

  // Check stylesheet and meta links
  $('link').each((_, el) => {
    const rel = $(el).attr('rel');
    const href = $(el).attr('href');
    if (href && !href.startsWith('http') && !href.startsWith('data:')) {
      const cleanHref = href.split('?')[0].split('#')[0];
      if (cleanHref && !fs.existsSync(cleanHref)) {
        issues.push(`Broken link[rel="${rel}"] in ${page}: href="${href}" file does not exist!`);
      }
    }
  });
});

console.log('Link & Asset Audit complete. Issues so far:', issues.length);

// 2. Check CSS Syntax & Balance in <style>
pages.forEach(page => {
  const content = fs.readFileSync(page, 'utf8');
  const $ = cheerio.load(content);
  $('style').each((i, el) => {
    const css = $(el).html();
    const openBraces = (css.match(/\{/g) || []).length;
    const closeBraces = (css.match(/\}/g) || []).length;
    if (openBraces !== closeBraces) {
      issues.push(`Mismatched braces in ${page} <style> #${i+1}: { = ${openBraces}, } = ${closeBraces}`);
    }
  });
});

console.log('CSS Balance Audit complete. Issues so far:', issues.length);

// 3. Check for raw undefined, NaN, or null in HTML templates
pages.forEach(page => {
  const content = fs.readFileSync(page, 'utf8');
  const $ = cheerio.load(content);
  $('script, style').remove();
  const text = $('body').text();
  const rawUndefined = text.match(/\bundefined\b/gi);
  const rawNaN = text.match(/\bNaN\b/g);
  const rawNull = text.match(/\bnull\b/g);

  if (rawUndefined) issues.push(`Found "undefined" text in static body of ${page}`);
  if (rawNaN) issues.push(`Found "NaN" text in static body of ${page}`);
  if (rawNull) issues.push(`Found "null" text in static body of ${page}`);

  const footerText = $('footer').text();
  if (/Pegula Sports\s*&\s*Entertainment/i.test(footerText)) {
    issues.push(`${page} footer still references dissolved Pegula Sports & Entertainment`);
  }
  ['Buffalo Bills', 'Buffalo Sabres', 'Buffalo Bandits', 'NFL', 'NHL', 'NLL'].forEach(entity => {
    if (!footerText.includes(entity)) {
      issues.push(`${page} footer legal disclaimer is missing "${entity}"`);
    }
  });
});

console.log('Static text audit complete. Issues so far:', issues.length);

// 4. Shared Architecture, Service Worker & WAI-ARIA Accessibility Audit
if (!fs.existsSync('assets/shared.css')) {
  issues.push('Missing shared stylesheet: assets/shared.css');
}
if (!fs.existsSync('assets/shared.js')) {
  issues.push('Missing shared script: assets/shared.js');
}

const swContent = fs.readFileSync('sw.js', 'utf8');
if (!swContent.includes('./assets/shared.css') || !swContent.includes('./assets/shared.js')) {
  issues.push('sw.js PRECACHE_ASSETS must include ./assets/shared.css and ./assets/shared.js');
}

const workflowContent = fs.readFileSync('.github/workflows/update.yml', 'utf8');
if (!workflowContent.includes('npm ci') || !workflowContent.includes("cache: 'npm'")) {
  issues.push('.github/workflows/update.yml must use npm ci and npm caching');
}

const gitignoreContent = fs.readFileSync('.gitignore', 'utf8');
if (gitignoreContent.includes('package-lock.json')) {
  issues.push('.gitignore should not ignore package-lock.json');
}

const dataJson = JSON.parse(fs.readFileSync('data.json', 'utf8'));
if (dataJson.bills?.rootingGuide || dataJson.sabres?.rootingGuide) {
  issues.push('data.json still contains deprecated rootingGuide arrays');
}
if (!dataJson.sabres?.cutlinePoints) {
  issues.push('data.json sabres object is missing cutlinePoints');
}

pages.forEach(page => {
  const content = fs.readFileSync(page, 'utf8');
  const $ = cheerio.load(content);

  if ($('link[href="./assets/shared.css"]').length === 0) {
    issues.push(`${page} is missing <link rel="stylesheet" href="./assets/shared.css">`);
  }
  if ($('script[src="./assets/shared.js"]').length === 0) {
    issues.push(`${page} is missing <script src="./assets/shared.js">`);
  }
  if ($('#update-status').attr('aria-live') !== 'polite') {
    issues.push(`${page} #update-status is missing aria-live="polite"`);
  }

  if (page === 'bills.html' || page === 'sabres.html' || page === 'bandits.html') {
    const tablist = $('[role="tablist"]');
    if (tablist.length === 0) {
      issues.push(`${page} is missing [role="tablist"] navigation`);
    }
    const tabs = $('.tab-bar [role="tab"]');
    const expectedTabs = page === 'bills.html' ? 5 : 4;
    if (tabs.length !== expectedTabs) {
      issues.push(`${page} should have ${expectedTabs} [role="tab"] buttons, found ${tabs.length}`);
    }
    const activeTab = $('.tab-bar [role="tab"][aria-selected="true"]');
    if (activeTab.attr('tabindex') !== '0') {
      issues.push(`${page} active tab must have tabindex="0"`);
    }
    $('.tab-bar [role="tab"][aria-selected="false"]').each((_, el) => {
      if ($(el).attr('tabindex') !== '-1') {
        issues.push(`${page} inactive tab ${$(el).attr('id')} must have tabindex="-1"`);
      }
    });
    $('.slate-filter-btn').each((_, el) => {
      const pressed = $(el).attr('aria-pressed');
      if (pressed !== 'true' && pressed !== 'false') {
        issues.push(`${page} .slate-filter-btn ${$(el).attr('id')} is missing aria-pressed attribute`);
      }
    });
  }
});

// 5. Verify Tale of the Tape & Proportional Seed Distribution Helpers in assets/shared.js
try {
  const sharedJs = fs.readFileSync('assets/shared.js', 'utf8');
  const fnCompare = sharedJs.match(/function compareEfficiencyRow\([\s\S]*?^    \}/m)[0];
  const fnRenderEff = sharedJs.match(/function renderEfficiencyRows\([\s\S]*?^    \}/m)[0];
  const fnFormatOddsPct = sharedJs.match(/function formatOddsPct\([\s\S]*?^    \}/m)[0];
  const fnRenderDist = sharedJs.match(/function renderSeedDistribution\([\s\S]*?^    \}/m)[0];
  eval(fnCompare);
  eval(fnRenderEff);
  eval(fnFormatOddsPct);
  eval(fnRenderDist);

  const effHtml = renderEfficiencyRows([
    { metric: 'Points Per Game', bills: '26.9 PPG (6th)', opp: '23.8 PPG (14th)' },
    { metric: 'Points Allowed', bills: '21.5 PPG (12th)', opp: '17.9 PPG (2nd)' }
  ], 'bills');
  if (!effHtml.includes('intel-col-buf intel-edge-win') || !effHtml.includes('intel-col-opp intel-edge-win')) {
    issues.push('renderEfficiencyRows failed to highlight statistical leader on each row');
  }

  const banditsEffHtml = renderEfficiencyRows([
    { metric: 'Goals / Game', bandits: '12.5 (2nd)', opp: '10.1 (8th)' },
    { metric: 'Goals Against / Game', bandits: '9.8 (4th)', opp: '8.9 (1st)' }
  ], 'bandits');
  if (!banditsEffHtml.includes('intel-col-buf intel-edge-win') || !banditsEffHtml.includes('intel-col-opp intel-edge-win')) {
    issues.push('renderEfficiencyRows failed to highlight Bandits statistical leader on each row');
  }

  const fnNllProb = sharedJs.match(/function calculateLiveNllWinChance\([\s\S]*?^    \}/m)[0];
  eval(fnNllProb);
  if (calculateLiveNllWinChance(12, 8, '4th Qtr 2:00', 54) <= 75 || calculateLiveNllWinChance(8, 12, 'Final', 54) !== 0) {
    issues.push('calculateLiveNllWinChance returned unexpected win probability');
  }

  const distHtml = renderSeedDistribution([
    { seed: 'Seed #1', pct: 3 },
    { seed: 'Seed #2', pct: 10 }
  ], 'dist-fill-sabres');
  if (!distHtml.includes('width: 40%') || !distHtml.includes('dist-row-leader')) {
    issues.push('renderSeedDistribution failed to proportionally scale low-percentage bars');
  }
} catch (err) {
  issues.push(`Failed evaluating shared.js helpers: ${err.message}`);
}

console.log('Accessibility & Shared Architecture Audit complete. Issues so far:', issues.length);

// 6. Global Canned Themes & Central Control Verification (Tier #3)
try {
  const sharedCss = fs.readFileSync('assets/shared.css', 'utf8');
  const sharedJs = fs.readFileSync('assets/shared.js', 'utf8');
  const expectedThemes = ['regular', '90s-nostalgia', 'the-aud-era', 'snow-game', 'gameday', 'halloween', 'thanksgiving', 'christmas', 'new-years', 'bandits-jersey'];
  const expectedTeamOverrides = [
    '[data-team-theme="red-helmet"]',
    '[data-team-theme="standing-buffalo"]',
    '[data-team-theme="cold-front"]',
    '[data-team-theme="goathead"]',
    '[data-team-theme="french-connection"]'
  ];
  const requiredTokens = [
    '--bg-canvas',
    '--surface-card',
    '--surface-inset',
    '--border-subtle',
    '--radius-card',
    '--font-display',
    '--font-data',
    '--bills-accent',
    '--sabres-accent'
  ];

  expectedThemes.forEach(theme => {
    const selector = `html[data-theme="${theme}"]`;
    if (!sharedCss.includes(selector)) {
      issues.push(`assets/shared.css missing required theme selector: ${selector}`);
    }
  });

  expectedTeamOverrides.forEach(sel => {
    if (!sharedCss.includes(sel)) {
      issues.push(`assets/shared.css missing required team override selector: ${sel}`);
    }
  });

  requiredTokens.forEach(token => {
    if (!sharedCss.includes(token)) {
      issues.push(`assets/shared.css missing required theme design token: ${token}`);
    }
  });

  // Verify atmospheric and telemetry animations
  const requiredKeyframes = [
    'live-radar-ping',
    'snow-drift',
    'stadium-lights-sway',
    'crt-beam-sweep',
    'spooky-flicker',
    'witch-patrol',
    'harvest-glow',
    'holiday-twinkle',
    'gold-shimmer-sweep',
    'meter-sweep-in',
    'card-bootup'
  ];
  requiredKeyframes.forEach(kf => {
    if (!sharedCss.includes(`@keyframes ${kf}`)) {
      issues.push(`assets/shared.css missing required animation @keyframes: ${kf}`);
    }
  });

  if (!sharedCss.includes('prefers-reduced-motion: reduce')) {
    issues.push('assets/shared.css missing prefers-reduced-motion accessibility media query');
  }

  const dataJson = JSON.parse(fs.readFileSync('data.json', 'utf8'));
  if (!('theme' in dataJson)) {
    issues.push('data.json missing "theme" attribute');
  }
  if (!('billsTheme' in dataJson)) {
    issues.push('data.json missing "billsTheme" attribute');
  }
  if (!('sabresTheme' in dataJson)) {
    issues.push('data.json missing "sabresTheme" attribute');
  }
  if (!('banditsTheme' in dataJson)) {
    issues.push('data.json missing "banditsTheme" attribute');
  }
  if (!('themeUntil' in dataJson)) {
    issues.push('data.json missing "themeUntil" attribute');
  }

  pages.forEach(page => {
    const html = fs.readFileSync(page, 'utf8');
    const $ = cheerio.load(html);
    const rootTheme = $('html').attr('data-theme');
    if (!rootTheme) {
      issues.push(`${page} <html> tag is missing data-theme attribute`);
    }

    const fontsLink = $('link[href*="Barlow+Condensed"][href*="JetBrains+Mono"]');
    if (fontsLink.length === 0) {
      issues.push(`${page} is missing Google Fonts link for Barlow Condensed and JetBrains Mono`);
    }

    if (!html.includes('applyTheme(data.theme, data.billsTheme, data.sabresTheme, data.themeUntil')) {
      issues.push(`${page} does not call applyTheme(data.theme, data.billsTheme, data.sabresTheme, data.themeUntil, data.banditsTheme) in loadData()`);
    }

    if (page === 'index.html') {
      if (!$('#bills-card').attr('data-team-theme')) {
        issues.push('index.html #bills-card is missing data-team-theme attribute');
      }
      if (!$('#sabres-card').attr('data-team-theme')) {
        issues.push('index.html #sabres-card is missing data-team-theme attribute');
      }
      if (!$('#bandits-card').attr('data-team-theme')) {
        issues.push('index.html #bandits-card is missing data-team-theme attribute');
      }
    }

    // Constraint: NO client-side switcher UI or localStorage overrides
    if ($('#theme-select').length > 0 || $('.theme-switcher').length > 0 || $('#theme-toggle').length > 0) {
      issues.push(`${page} contains forbidden client-side theme switcher UI elements`);
    }
    if (html.includes("localStorage.getItem('theme')") || html.includes('localStorage.setItem("theme"')) {
      issues.push(`${page} contains forbidden localStorage theme overrides`);
    }
  });

  // Verify applyTheme functional execution
  const applyThemeMatch = sharedJs.match(/(const VALID_THEMES =[\s\S]*?function applyTheme\([\s\S]*?^    \})/m);
  if (!applyThemeMatch) {
    issues.push('assets/shared.js missing applyTheme function');
  } else {
    // Mock environment for testing applyTheme logic
    let mockRootTheme = null;
    let mockMetaColor = null;
    let mockBillsCardTheme = null;
    let mockSabresCardTheme = null;
    let mockBanditsCardTheme = null;
    const mockDocument = {
      documentElement: {
        setAttribute: (attr, val) => { if (attr === 'data-theme') mockRootTheme = val; },
        getAttribute: (attr) => attr === 'data-theme' ? mockRootTheme : null
      },
      getElementById: (id) => {
        if (id === 'bills-card') return { setAttribute: (a, v) => { mockBillsCardTheme = v; } };
        if (id === 'sabres-card') return { setAttribute: (a, v) => { mockSabresCardTheme = v; } };
        if (id === 'bandits-card') return { setAttribute: (a, v) => { mockBanditsCardTheme = v; } };
        return null;
      },
      querySelector: (sel) => {
        if (sel === 'meta[name="theme-color"]') {
          return {
            setAttribute: (attr, val) => { if (attr === 'content') mockMetaColor = val; },
            getAttribute: (attr) => attr === 'content' ? mockMetaColor : null
          };
        }
        return null;
      }
    };

    const fnText = applyThemeMatch[1];
    const testApplyTheme = new Function('document', 'Date', `${fnText}; return applyTheme;`)(mockDocument, Date);

    // 1. Paired era resolution (90s-nostalgia)
    const era90s = testApplyTheme('90s-nostalgia');
    if (era90s.billsTheme !== 'red-helmet' || era90s.sabresTheme !== 'goathead' || mockRootTheme !== '90s-nostalgia') {
      issues.push(`applyTheme('90s-nostalgia') failed paired era defaults: got bills=${era90s.billsTheme}, sabres=${era90s.sabresTheme}`);
    }

    // 2. Paired era resolution (the-aud-era)
    const audEra = testApplyTheme('the-aud-era');
    if (audEra.billsTheme !== 'standing-buffalo' || audEra.sabresTheme !== 'french-connection' || mockRootTheme !== 'the-aud-era') {
      issues.push(`applyTheme('the-aud-era') failed paired era defaults: got bills=${audEra.billsTheme}, sabres=${audEra.sabresTheme}`);
    }

    // 3. Team overrides take precedence
    const overrideResult = testApplyTheme('regular', 'red-helmet', 'goathead', null, 'gameday');
    if (overrideResult.billsTheme !== 'red-helmet' || overrideResult.sabresTheme !== 'goathead' || overrideResult.banditsTheme !== 'gameday' || mockRootTheme !== 'regular') {
      issues.push(`applyTheme team overrides failed: got bills=${overrideResult.billsTheme}, sabres=${overrideResult.sabresTheme}, bandits=${overrideResult.banditsTheme}`);
    }

    // 3b. Cold Front Bills override resolves independently
    const coldFrontResult = testApplyTheme('regular', 'cold-front', null);
    if (coldFrontResult.billsTheme !== 'cold-front' || coldFrontResult.sabresTheme !== 'regular' || mockRootTheme !== 'regular') {
      issues.push(`applyTheme('regular', 'cold-front') failed: got bills=${coldFrontResult.billsTheme}, sabres=${coldFrontResult.sabresTheme}`);
    }

    // 3c. Bandits Jersey global theme resolves site-wide across all teams
    const banditsJerseyResult = testApplyTheme('bandits-jersey');
    if (banditsJerseyResult.globalTheme !== 'bandits-jersey' || banditsJerseyResult.billsTheme !== 'bandits-jersey' || banditsJerseyResult.sabresTheme !== 'bandits-jersey' || banditsJerseyResult.banditsTheme !== 'bandits-jersey' || mockRootTheme !== 'bandits-jersey') {
      issues.push(`applyTheme('bandits-jersey') failed site-wide resolution: got global=${banditsJerseyResult.globalTheme}, bills=${banditsJerseyResult.billsTheme}, sabres=${banditsJerseyResult.sabresTheme}, bandits=${banditsJerseyResult.banditsTheme}`);
    }

    // 4. Fallback on invalid theme
    const fallbackResult = testApplyTheme('non-existent-theme');
    if (mockRootTheme !== 'regular') {
      issues.push(`applyTheme('non-existent-theme') did not fallback to "regular", got "${mockRootTheme}"`);
    }

    // 5. Total reset on expired timestamp
    const expiredResult = testApplyTheme('snow-game', 'red-helmet', 'goathead', '2020-01-01T00:00:00Z', 'gameday');
    if (mockRootTheme !== 'regular' || expiredResult.billsTheme !== 'regular' || expiredResult.sabresTheme !== 'regular' || expiredResult.banditsTheme !== 'regular') {
      issues.push(`applyTheme with expired timestamp did not perform total reset: root="${mockRootTheme}", bills="${expiredResult.billsTheme}", sabres="${expiredResult.sabresTheme}", bandits="${expiredResult.banditsTheme}"`);
    }

    // 6. Dev / preview URL query parameters override data.json and survive updates
    const mockWindow = {
      location: {
        pathname: '/',
        search: '?theme=thanksgiving&billsTheme=standing-buffalo&banditsTheme=gameday'
      }
    };
    const urlOverrideApplyTheme = new Function('document', 'Date', 'window', `${fnText}; return applyTheme;`)(mockDocument, Date, mockWindow);
    const urlResult = urlOverrideApplyTheme('regular', null, null, null, null);
    if (urlResult.globalTheme !== 'thanksgiving' || urlResult.billsTheme !== 'standing-buffalo' || urlResult.banditsTheme !== 'gameday' || mockRootTheme !== 'thanksgiving') {
      issues.push(`applyTheme failed to respect URL search params during auto-update: got global=${urlResult.globalTheme}, bills=${urlResult.billsTheme}, bandits=${urlResult.banditsTheme}`);
    }
  }

  // 7. Verify GitHub Actions workflow defaults to keep-current so auto-updates never reset themes
  const updateYml = fs.readFileSync('.github/workflows/update.yml', 'utf8');
  if (!updateYml.includes("default: 'keep-current'")) {
    issues.push('.github/workflows/update.yml theme input must default to "keep-current" to prevent auto-updates from resetting themes');
  }
  if (!updateYml.includes('inputTheme !== "keep-current"')) {
    issues.push('.github/workflows/update.yml Apply Theme Selection step must check for "keep-current"');
  }
  if (!/if\s*\(\s*!teamOverrideChanged\s*\)\s*\{\s*data\.billsTheme\s*=\s*null;\s*data\.sabresTheme\s*=\s*null;\s*data\.banditsTheme\s*=\s*null;\s*\}/.test(updateYml)) {
    issues.push('.github/workflows/update.yml must reset data.billsTheme, data.sabresTheme, and data.banditsTheme to null when changing global theme without explicit team overrides');
  }
} catch (err) {
  issues.push(`Theme architecture test failed: ${err.message}`);
}

console.log('Global Canned Themes Audit complete. Issues so far:', issues.length);

if (issues.length > 0) {
  console.error('\nIssues found:');
  issues.forEach(i => console.error('  [!] ' + i));
  process.exit(1);
} else {
  console.log('\nAll codebase structural checks passed successfully!');
}
