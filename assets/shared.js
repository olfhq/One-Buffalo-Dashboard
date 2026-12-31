/* ==========================================================================
   ONE BUFFALO DASHBOARD — SHARED RUNTIME UTILITIES
   Shared across index.html, bills.html, sabres.html, and bandits.html
   ========================================================================== */

    // Unified Countdown Manager (Single Interval for All Timers)
    const activeCountdowns = new Map();
    let globalCountdownInterval = null;

    // Schedule heavy DOM work after the browser paints visual button feedback (INP optimization)
    function runAfterNextPaint(callback) {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          setTimeout(callback, 0);
        });
      } else {
        setTimeout(callback, 0);
      }
    }

    // Defer non-critical background fetches/tasks until main thread is idle
    function scheduleWhenIdle(callback, timeoutMs = 1500) {
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(callback, { timeout: timeoutMs });
      } else {
        setTimeout(callback, 250);
      }
    }

    function updateAllCountdowns() {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (activeCountdowns.size === 0) {
        if (globalCountdownInterval) {
          clearInterval(globalCountdownInterval);
          globalCountdownInterval = null;
        }
        return;
      }
      const now = Date.now();
      for (const [id, targetMs] of activeCountdowns.entries()) {
        const el = document.getElementById(id);
        if (!el) {
          activeCountdowns.delete(id);
          continue;
        }
        const diff = targetMs - now;
        if (isNaN(diff)) {
          activeCountdowns.delete(id);
          continue;
        }
        if (diff <= 0) {
          const labelEl = typeof document !== 'undefined' ? document.getElementById(`${id}-label`) : null;
          if (diff <= -4 * 3600 * 1000) {
            el.classList.remove('is-live');
            if (el.textContent !== 'FINAL') {
              el.textContent = 'FINAL';
              el.style.color = 'var(--text-main, #fff)';
            }
            if (labelEl) {
              labelEl.textContent = 'FINAL SCORE';
              labelEl.style.color = 'var(--text-muted)';
            }
          } else {
            el.classList.add('is-live');
            if (el.innerHTML !== '<span class="live-dot"></span> LIVE NOW') {
              el.innerHTML = '<span class="live-dot"></span> LIVE NOW';
              el.style.color = 'var(--status-good, #10b981)';
            }
            if (labelEl && labelEl.textContent !== 'LIVE GAME CLOCK') {
              labelEl.textContent = 'LIVE GAME CLOCK';
              labelEl.style.color = 'var(--status-good, #10b981)';
            }
          }
          activeCountdowns.delete(id);
          continue;
        }

        el.classList.remove('is-live');
        if (el.style.color) {
          el.style.color = '';
        }

        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const mins = Math.floor((diff / 1000 / 60) % 60);
        const secs = Math.floor((diff / 1000) % 60);

        const txt = days > 0
          ? `${days}d ${hours}h ${mins}m`
          : `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

        if (el.textContent !== txt) {
          el.textContent = txt;
        }
      }
      if (activeCountdowns.size === 0 && globalCountdownInterval) {
        clearInterval(globalCountdownInterval);
        globalCountdownInterval = null;
      }
    }

    function getDefaultCountdownLabel(elementId) {
      const id = String(elementId || '').toLowerCase();
      if (id.includes('bills')) return 'Kickoff In';
      if (id.includes('sabres')) return 'Puck Drop In';
      if (id.includes('bandits')) return 'Faceoff In';
      return '';
    }

    function startCountdown(elementId, targetIso, defaultLabel) {
      if (!elementId || !targetIso) return;
      const targetMs = new Date(targetIso).getTime();
      if (isNaN(targetMs)) return;
      if (typeof document !== 'undefined' && targetMs > Date.now()) {
        const el = document.getElementById(elementId);
        if (el) {
          el.classList.remove('is-live');
          el.style.color = '';
        }
        const labelEl = document.getElementById(`${elementId}-label`);
        if (labelEl) {
          labelEl.style.color = '';
          const fallbackLabel = defaultLabel || getDefaultCountdownLabel(elementId);
          if (fallbackLabel) {
            labelEl.textContent = fallbackLabel;
          }
        }
      }
      activeCountdowns.set(elementId, targetMs);
      updateAllCountdowns();
      if (!globalCountdownInterval && activeCountdowns.size > 0) {
        globalCountdownInterval = setInterval(updateAllCountdowns, 1000);
      }
    }

    function stopCountdown(elementId) {
      activeCountdowns.delete(elementId);
      if (activeCountdowns.size === 0 && globalCountdownInterval) {
        clearInterval(globalCountdownInterval);
        globalCountdownInterval = null;
      }
    }

    // Dynamic US Eastern DST Offset Helper (returns "GMT-0400" in EDT or "GMT-0500" in EST)
    function getEasternOffset(datePartOrCandidate, year) {
      try {
        const probe = (datePartOrCandidate instanceof Date)
          ? datePartOrCandidate
          : (datePartOrCandidate && year ? new Date(`${datePartOrCandidate}, ${year} 12:00:00 UTC`) : new Date());
        const validProbe = isNaN(probe.getTime()) ? new Date() : probe;
        const tzPart = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York',
          timeZoneName: 'shortOffset'
        }).formatToParts(validProbe).find(p => p.type === 'timeZoneName');
        if (tzPart && tzPart.value) {
          const m = tzPart.value.match(/GMT([+-]\d+)/);
          if (m) {
            const hrs = parseInt(m[1], 10);
            const sign = hrs < 0 ? '-' : '+';
            return `GMT${sign}${String(Math.abs(hrs)).padStart(2, '0')}00`;
          }
        }
      } catch (e) {}
      return 'GMT-0500';
    }

    // Derive a valid ISO timestamp from a game object
    function resolveGameIso(game) {
      if (!game) return null;
      if (game.isoTime) {
        const t = new Date(game.isoTime).getTime();
        if (!isNaN(t)) return game.isoTime;
      }
      if (game.gameTime) {
        try {
          const clean = game.gameTime.replace(/^[A-Za-z]+,\s*/, '');
          const parts = clean.split('•').map(s => s.trim());
          if (parts.length === 2) {
            const now = new Date();
            const curYear = now.getFullYear();
            const timePart = parts[1].replace(/\s*ET$/, '');
            const hasExplicitYear = /\b\d{4}\b/.test(parts[0]);
            const buildCandidate = (yr) => {
              const offset = getEasternOffset(parts[0], yr);
              const dateWithYear = hasExplicitYear ? parts[0] : `${parts[0]}, ${yr}`;
              return new Date(`${dateWithYear} ${timePart} ${offset}`);
            };
            let candidate = buildCandidate(curYear);
            if (!isNaN(candidate.getTime()) && !hasExplicitYear) {
              const diffDays = (candidate.getTime() - now.getTime()) / (24 * 3600 * 1000);
              if (diffDays < -150) {
                const nextYearCandidate = buildCandidate(curYear + 1);
                if (!isNaN(nextYearCandidate.getTime())) candidate = nextYearCandidate;
              } else if (diffDays > 210 || (game.statusState === 'post' && diffDays > 2)) {
                const prevYearCandidate = buildCandidate(curYear - 1);
                if (!isNaN(prevYearCandidate.getTime())) candidate = prevYearCandidate;
              }
            }
            if (!isNaN(candidate.getTime())) {
              return candidate.toISOString();
            }
          }
        } catch (e) {}
      }
      return null;
    }

    // Real-Time In-Game Win Probability Engine (NFL Logistic Model)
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
      if (detail.includes('ot') || detail.includes('overtime')) {
        minsRemaining = 5.0;
      } else if (detail.includes('4') || detail.includes('4th')) {
        const match = detail.match(/(\d+):(\d+)/);
        minsRemaining = match ? Math.max(0.2, parseInt(match[1]) + parseInt(match[2]) / 60) : 7.5;
      } else if (detail.includes('3') || detail.includes('3rd')) {
        const match = detail.match(/(\d+):(\d+)/);
        minsRemaining = match ? Math.max(15.2, 15 + parseInt(match[1]) + parseInt(match[2]) / 60) : 22.5;
      } else if (detail.includes('2') || detail.includes('2nd') || detail.includes('half')) {
        minsRemaining = 30;
      } else if (detail.includes('1') || detail.includes('1st')) {
        minsRemaining = 45;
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

    // Real-Time In-Game Win Probability Engine (NLL Box Lacrosse Logistic Model)
    function calculateLiveNllWinChance(bufScore, oppScore, statusDetail, preGameProb = 55) {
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
      if (detail.includes('ot') || detail.includes('overtime')) {
        minsRemaining = 5.0;
      } else if (detail.includes('4') || detail.includes('4th')) {
        const match = detail.match(/(\d+):(\d+)/);
        minsRemaining = match ? Math.max(0.2, parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 7.5;
      } else if (detail.includes('3') || detail.includes('3rd')) {
        const match = detail.match(/(\d+):(\d+)/);
        minsRemaining = match ? Math.max(15.2, 15 + parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 22.5;
      } else if (detail.includes('2') || detail.includes('2nd') || detail.includes('half')) {
        const match = detail.match(/(\d+):(\d+)/);
        minsRemaining = match ? Math.max(30.2, 30 + parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 37.5;
      } else if (detail.includes('1') || detail.includes('1st')) {
        const match = detail.match(/(\d+):(\d+)/);
        minsRemaining = match ? Math.max(45.2, 45 + parseInt(match[1], 10) + parseInt(match[2], 10) / 60) : 52.5;
      }

      if (diff === 0 && minsRemaining <= 1.0) return 50;

      const frac = Math.max(0.005, minsRemaining / 60);
      const p0 = Math.min(0.95, Math.max(0.05, (preGameProb || 55) / 100));
      const baselineLogit = Math.log(p0 / (1 - p0));
      const sigma = Math.max(1.0, 4.8 * Math.sqrt(frac));
      const z = (baselineLogit * frac * 0.45) + (diff * 1.45 / sigma);
      const prob = 1 / (1 + Math.exp(-z));

      return Math.min(99, Math.max(1, Math.round(prob * 100)));
    }

    // Real-Time In-Game Win Probability Engine (NHL Logistic Model)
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
      if (detail.includes('ot') || detail.includes('overtime') || detail.includes('so') || detail.includes('shootout')) {
        minsRemaining = 2.0;
      } else if (detail.includes('end of 2') || detail.includes('end of the 2')) {
        minsRemaining = 20.0;
      } else if (detail.includes('end of 1') || detail.includes('end of the 1')) {
        minsRemaining = 40.0;
      } else if (detail.includes('3') || detail.includes('3rd')) {
        const match = detail.match(/(\d+):(\d+)/);
        minsRemaining = match ? Math.max(0.1, parseInt(match[1]) + parseInt(match[2]) / 60) : 10;
      } else if (detail.includes('2') || detail.includes('2nd')) {
        const match = detail.match(/(\d+):(\d+)/);
        minsRemaining = match ? Math.max(20.1, 20 + parseInt(match[1]) + parseInt(match[2]) / 60) : 30;
      } else if (detail.includes('1') || detail.includes('1st')) {
        const match = detail.match(/(\d+):(\d+)/);
        minsRemaining = match ? Math.max(40.1, 40 + parseInt(match[1]) + parseInt(match[2]) / 60) : 50;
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

    // Adaptive 4th KPI Tile for Sabres (Clinched / Eliminated / Magic # / Tragic # / 82-Game Pace)
    function updateSabresProjectionTile(s) {
      if (!s) return;
      const valEl = document.getElementById('sabres-tragic-num');
      const labelEl = document.getElementById('sabres-pace-label');
      const sublabelEl = document.getElementById('sabres-pace-sublabel');
      const cardEl = document.getElementById('sabres-projection-card');
      if (!valEl) return;

      const magicNum = s.magicNumber;
      const rawTragic = s.tragicNumber || '91 PTS';
      const clinchScenario = (s.clinchAlert && s.clinchAlert.scenario) ? s.clinchAlert.scenario.toLowerCase() : '';
      const isClinched = s.clinched || clinchScenario.includes('clinched');
      const isEliminated = s.eliminated || clinchScenario.includes('eliminated');

      // 1. Clinched postseason
      if (isClinched) {
        valEl.textContent = 'IN';
        valEl.style.color = '#34d399';
        if (labelEl) labelEl.textContent = 'Playoffs';
        if (sublabelEl) sublabelEl.textContent = 'Clinched';
        if (cardEl) cardEl.title = 'Buffalo has clinched an NHL playoff berth!';
        return;
      }

      // 2. Eliminated from contention
      if (isEliminated) {
        valEl.textContent = 'OUT';
        valEl.style.color = '#f87171';
        if (labelEl) labelEl.textContent = 'Playoffs';
        if (sublabelEl) sublabelEl.textContent = 'Eliminated';
        if (cardEl) cardEl.title = 'Buffalo is mathematically eliminated from playoff contention.';
        return;
      }

      // 3. Late-season Clinching Hunt (Magic Number active)
      const hasValidMagic = magicNum !== undefined && magicNum !== null && magicNum !== '' && !String(magicNum).includes('PTS');
      if (hasValidMagic) {
        const cleanMagic = String(magicNum).replace(/[^0-9]/g, '') || magicNum;
        valEl.textContent = cleanMagic;
        valEl.style.color = '#34d399';
        if (labelEl) labelEl.textContent = 'Magic #';
        if (sublabelEl) sublabelEl.textContent = 'To Clinch';
        if (cardEl) cardEl.title = 'Combined Sabres wins and chaser losses required to mathematically clinch a playoff berth.';
        return;
      }

      // 4. Late-season Elimination Danger (Tragic / Elimination Number)
      const isTragicNumber = !rawTragic.includes('PTS') && !rawTragic.includes('Pace') && (rawTragic.startsWith('E#') || (!isNaN(parseInt(rawTragic, 10)) && parseInt(rawTragic, 10) <= 16));
      if (isTragicNumber) {
        valEl.textContent = rawTragic.startsWith('E#') ? rawTragic : `E# ${rawTragic}`;
        valEl.style.color = '#f87171';
        if (labelEl) labelEl.textContent = 'Tragic #';
        if (sublabelEl) sublabelEl.textContent = 'To Elim.';
        if (cardEl) cardEl.title = 'Combined Sabres dropped points and competitor points gained before mathematical elimination.';
        return;
      }

      // 5. Early & Mid-Season Default: Projected Finish (82-Game Pace)
      const paceMatch = rawTragic.match(/\d+/);
      const pacePts = paceMatch ? parseInt(paceMatch[0], 10) : 91;
      const cutline = Number(s.cutlinePoints) || 95;
      valEl.innerHTML = `${pacePts}<span class="stat-unit"> PTS</span>`;

      if (pacePts >= cutline) {
        valEl.style.color = '#34d399';
      } else if (pacePts >= cutline - 4) {
        valEl.style.color = '#FCB514';
      } else {
        valEl.style.color = '#f87171';
      }

      if (labelEl) labelEl.textContent = 'Proj. Finish';
      if (sublabelEl) {
        const diff = pacePts - cutline;
        sublabelEl.textContent = diff >= 0 ? `Cut: ~${cutline} (+${diff})` : `Cut: ~${cutline} (${diff})`;
      }
      if (cardEl) {
        cardEl.title = `Projected 82-game regular season finish (${pacePts} pts) based on current points pace. Eastern Conference playoff cutline is ~${cutline} pts.`;
      }
    }

    // Centralized Multi-Tier Canned Theme Engine (Global Atmosphere + Independent Team Overrides)
    const VALID_THEMES = [
      'regular',
      '90s-nostalgia',
      'the-aud-era',
      'snow-game',
      'gameday',
      'halloween',
      'thanksgiving',
      'christmas',
      'new-years',
      'bandits-jersey',
      // Backward-compatibility aliases
      'goathead',
      'heritage'
    ];

    const VALID_BILLS_OVERRIDES = ['regular', 'red-helmet', 'standing-buffalo', 'cold-front', 'gameday'];
    const VALID_SABRES_OVERRIDES = ['regular', 'goathead', 'french-connection', 'gameday'];
    const VALID_BANDITS_OVERRIDES = ['regular', 'gameday', 'bandits-jersey'];

    const THEME_COLORS = {
      'regular': '#080a0f',
      '90s-nostalgia': '#060606',
      'the-aud-era': '#051329',
      'snow-game': '#060f1c',
      'gameday': '#020617',
      'halloween': '#09050e',
      'thanksgiving': '#150a04',
      'christmas': '#121C29',
      'new-years': '#070b18',
      'bandits-jersey': '#08080a',
      'goathead': '#060606',
      'heritage': '#051329',
      'red-helmet': '#060b14',
      'standing-buffalo': '#05101f',
      'cold-front': '#e2e8f0',
      'french-connection': '#051329'
    };

    let lastTrackedThemeKey = null;

    function applyTheme(globalTheme, billsOverride, sabresOverride, themeUntil, banditsOverride) {
      if (typeof document === 'undefined') return { globalTheme: 'regular' };

      let targetGlobal = (globalTheme || '').toLowerCase().trim();
      let targetBills = billsOverride ? (billsOverride || '').toLowerCase().trim() : null;
      let targetSabres = sabresOverride ? (sabresOverride || '').toLowerCase().trim() : null;
      let targetBandits = banditsOverride ? (banditsOverride || '').toLowerCase().trim() : null;

      // Auto-revert check: Total reset if expired
      if (themeUntil) {
        const exp = new Date(themeUntil).getTime();
        if (!isNaN(exp) && Date.now() > exp) {
          targetGlobal = 'regular';
          targetBills = null;
          targetSabres = null;
          targetBandits = null;
        }
      }

      // Respect URL query parameter overrides (?theme=..., ?billsTheme=..., ?sabresTheme=..., ?banditsTheme=...) so dev/preview and shared links do not reset during auto updates
      if (typeof window !== 'undefined' && window.location && window.location.search) {
        try {
          const urlParams = new URLSearchParams(window.location.search);
          const qTheme = urlParams.get('theme');
          const qBills = urlParams.get('billsTheme');
          const qSabres = urlParams.get('sabresTheme');
          const qBandits = urlParams.get('banditsTheme');
          if (qTheme && VALID_THEMES.includes(qTheme.toLowerCase().trim())) {
            targetGlobal = qTheme.toLowerCase().trim();
          }
          if (qBills && VALID_BILLS_OVERRIDES.includes(qBills.toLowerCase().trim())) {
            targetBills = qBills.toLowerCase().trim();
          }
          if (qSabres && VALID_SABRES_OVERRIDES.includes(qSabres.toLowerCase().trim())) {
            targetSabres = qSabres.toLowerCase().trim();
          }
          if (qBandits && VALID_BANDITS_OVERRIDES.includes(qBandits.toLowerCase().trim())) {
            targetBandits = qBandits.toLowerCase().trim();
          }
        } catch (e) {}
      }

      if (!VALID_THEMES.includes(targetGlobal)) {
        targetGlobal = 'regular';
      }

      if (targetBills && !VALID_BILLS_OVERRIDES.includes(targetBills)) {
        targetBills = null;
      }

      if (targetSabres && !VALID_SABRES_OVERRIDES.includes(targetSabres)) {
        targetSabres = null;
      }

      if (targetBandits && !VALID_BANDITS_OVERRIDES.includes(targetBandits)) {
        targetBandits = null;
      }

      // Resolve effective team themes (paired era defaults if override is null)
      const is90sEra = targetGlobal === '90s-nostalgia' || targetGlobal === 'goathead';
      const isAudEra = targetGlobal === 'the-aud-era' || targetGlobal === 'heritage';

      const effectiveBills = targetBills || (
        is90sEra ? 'red-helmet' :
        isAudEra ? 'standing-buffalo' :
        targetGlobal
      );

      const effectiveSabres = targetSabres || (
        is90sEra ? 'goathead' :
        isAudEra ? 'french-connection' :
        targetGlobal
      );

      const effectiveBandits = targetBandits || targetGlobal;

      // Detect current page context (supports .html, extensionless /bills, /sabres, /bandits, and body classes)
      const path = (typeof window !== 'undefined' && window.location) ? (window.location.pathname || '').toLowerCase() : '';
      const isBillsHub = /(?:^|\/)bills(?:\.html)?\/?$/.test(path) || Boolean(document.body?.classList?.contains('bills-theme'));
      const isSabresHub = /(?:^|\/)sabres(?:\.html)?\/?$/.test(path) || Boolean(document.body?.classList?.contains('sabres-theme'));
      const isBanditsHub = /(?:^|\/)bandits(?:\.html)?\/?$/.test(path) || Boolean(document.body?.classList?.contains('bandits-theme'));

      document.documentElement.setAttribute('data-global-theme', targetGlobal);

      if (isBillsHub) {
        // Full page adoption for bills.html
        document.documentElement.setAttribute('data-theme', effectiveBills);
      } else if (isSabresHub) {
        // Full page adoption for sabres.html
        document.documentElement.setAttribute('data-theme', effectiveSabres);
      } else if (isBanditsHub) {
        // Full page adoption for bandits.html
        document.documentElement.setAttribute('data-theme', effectiveBandits);
      } else {
        // index.html: Canvas runs globalTheme, cards run team-specific themes
        document.documentElement.setAttribute('data-theme', targetGlobal);
        const billsCard = document.getElementById('bills-card') || document.querySelector('.card-bills');
        if (billsCard) {
          billsCard.setAttribute('data-team-theme', effectiveBills);
        }
        const sabresCard = document.getElementById('sabres-card') || document.querySelector('.card-sabres');
        if (sabresCard) {
          sabresCard.setAttribute('data-team-theme', effectiveSabres);
        }
        const banditsCard = document.getElementById('bandits-card') || document.querySelector('.card-bandits');
        if (banditsCard) {
          banditsCard.setAttribute('data-team-theme', effectiveBandits);
        }
      }

      const activeThemeForMeta = isBillsHub ? effectiveBills : isSabresHub ? effectiveSabres : isBanditsHub ? effectiveBandits : targetGlobal;
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', THEME_COLORS[activeThemeForMeta] || '#080a0f');
      }

      try {
        const themeTrackKey = `${targetGlobal}|${effectiveBills}|${effectiveSabres}|${effectiveBandits}`;
        if (typeof window !== 'undefined' && window.umami && typeof window.umami.track === 'function' && targetGlobal !== 'regular' && lastTrackedThemeKey !== themeTrackKey) {
          lastTrackedThemeKey = themeTrackKey;
          window.umami.track('theme_view', { theme: targetGlobal, bills: effectiveBills, sabres: effectiveSabres, bandits: effectiveBandits });
        }
      } catch (e) {}

      try {
        if (typeof syncWitchElement === 'function') {
          syncWitchElement(activeThemeForMeta);
        }
        if (typeof syncThanksgivingTurkeyDrop === 'function') {
          syncThanksgivingTurkeyDrop(activeThemeForMeta);
        }
        if (typeof syncChristmasDecorations === 'function') {
          syncChristmasDecorations(activeThemeForMeta);
        }
        if (typeof syncNewYearsDecorations === 'function') {
          syncNewYearsDecorations(activeThemeForMeta);
        }
      } catch (e) {}

      return {
        globalTheme: targetGlobal,
        billsTheme: effectiveBills,
        sabresTheme: effectiveSabres,
        banditsTheme: effectiveBandits
      };
    }

    // ==========================================================================
    // NEW YEAR'S — Buffalo Electric Tower midnight gala: sky layer + ball-drop countdown
    // Preview: ?nyeMode=countdown|midnight
    // ==========================================================================
    let nyeCountdownInterval = null;

    const NYE_FIREWORK_SVG = (c1, c2) => {
      let rays = '';
      for (let i = 0; i < 16; i++) {
        const a = i * 22.5;
        const col = i % 2 ? c2 : c1;
        rays += '<line x1="90" y1="90" x2="90" y2="' + (i % 2 ? 30 : 14) + '" stroke="' + col + '" stroke-width="2" stroke-linecap="round" transform="rotate(' + a + ' 90 90)"/>' +
          '<circle cx="90" cy="' + (i % 2 ? 22 : 6) + '" r="2.2" fill="' + col + '" transform="rotate(' + a + ' 90 90)"/>';
      }
      return '<svg viewBox="0 0 180 180" width="100%" height="100%" aria-hidden="true">' + rays + '</svg>';
    };

    const NYE_BALL_ICON = '<svg class="nye-pill-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#10182b" stroke="#e8c468" stroke-width="1.5"/><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" stroke="#e8c468" stroke-width="0.8" opacity="0.7"/><circle cx="12" cy="12" r="2.4" fill="#fff6d6"/></svg>';

    const NYE_TOWER_SVG =
      '<svg viewBox="0 0 140 360" aria-hidden="true">' +
      '<g fill="#9fb0cc">' +
      '<rect x="20" y="260" width="100" height="100"/>' +
      '<rect x="32" y="200" width="76" height="62"/>' +
      '<rect x="44" y="150" width="52" height="52"/>' +
      '<rect x="54" y="110" width="32" height="42"/>' +
      '<path d="M58 110 L70 80 L82 110 Z"/>' +
      '<rect x="69" y="44" width="2" height="38"/>' +
      '</g>' +
      '<g fill="#e8c468" opacity="0.8">' +
      '<rect x="30" y="280" width="4" height="10"/><rect x="46" y="280" width="4" height="10"/><rect x="90" y="280" width="4" height="10"/><rect x="106" y="280" width="4" height="10"/>' +
      '<rect x="42" y="220" width="4" height="10"/><rect x="94" y="220" width="4" height="10"/>' +
      '<rect x="58" y="170" width="4" height="10"/><rect x="78" y="170" width="4" height="10"/>' +
      '</g>' +
      '<g class="nye-ball"><circle cx="70" cy="36" r="10" fill="#fff6d6"/><circle cx="70" cy="36" r="10" fill="none" stroke="#e8c468" stroke-width="1"/><path d="M70 26v20M60 36h20" stroke="#e8c468" stroke-width="0.7"/></g>' +
      '</svg>';

    function teardownNewYearsDecorations() {
      if (nyeCountdownInterval) {
        clearInterval(nyeCountdownInterval);
        nyeCountdownInterval = null;
      }
      if (typeof document === 'undefined') return;
      document.querySelectorAll('#nye-sky-layer, #nye-countdown-pill').forEach(el => el.remove());
    }

    function getNyeEasternParts(nowDate) {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', hour12: false,
        year: 'numeric', month: 'numeric', day: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
      }).formatToParts(nowDate);
      const g = t => parseInt(parts.find(p => p.type === t)?.value || '0', 10);
      return { year: g('year'), month: g('month'), day: g('day'), hour: g('hour') % 24, minute: g('minute'), second: g('second') };
    }

    function renderNyePill(pill) {
      let mode = '';
      try { mode = new URLSearchParams(window.location.search).get('nyeMode') || ''; } catch (e) {}
      const et = getNyeEasternParts(new Date());
      const pad = n => String(n).padStart(2, '0');
      const isNewYear = mode === 'midnight' || (mode !== 'countdown' && et.month === 1 && et.day <= 7);
      let html;
      if (isNewYear) {
        const yr = (mode === 'midnight' && et.month === 12) ? et.year + 1 : et.year;
        html = NYE_BALL_ICON + '<span>Happy New Year ' + yr + '</span><span class="nye-pill-sep"></span><span class="nye-pill-time">Go Buffalo</span>';
      } else {
        const nextYear = et.month === 12 ? et.year + 1 : et.year;
        // Seconds elapsed since the start of the ET day; midnight arrives at 86400.
        let remaining = 86400 - (et.hour * 3600 + et.minute * 60 + et.second);
        if (et.month === 12) {
          remaining += (31 - et.day) * 86400;
        } else {
          remaining += 86400 * 30; // preview fallback outside December
        }
        const d = Math.floor(remaining / 86400);
        const h = Math.floor((remaining % 86400) / 3600);
        const m = Math.floor((remaining % 3600) / 60);
        const s = remaining % 60;
        const time = (d > 0 ? d + 'd ' : '') + pad(h) + ':' + pad(m) + ':' + pad(s) + ' ET';
        html = NYE_BALL_ICON + '<span>Buffalo ' + nextYear + ' ball drop</span><span class="nye-pill-sep"></span><span class="nye-pill-time">' + time + '</span>';
      }
      pill.classList.toggle('is-new-year', isNewYear);
      if (pill.dataset.nyeHtml !== html) {
        pill.dataset.nyeHtml = html;
        pill.innerHTML = html;
      }
    }

    function syncNewYearsDecorations(theme) {
      if (typeof document === 'undefined') return;
      const mount = () => {
        if (!document.body) return;
        const activeTheme = document.documentElement.getAttribute('data-theme') || theme;
        if (activeTheme !== 'new-years') {
          teardownNewYearsDecorations();
          return;
        }
        if (!document.getElementById('nye-sky-layer')) {
          const sky = document.createElement('div');
          sky.id = 'nye-sky-layer';
          sky.className = 'nye-sky-layer';
          sky.setAttribute('aria-hidden', 'true');
          sky.innerHTML =
            '<div class="nye-spotlight nye-spotlight-l"></div><div class="nye-spotlight nye-spotlight-r"></div>' +
            '<div class="nye-firework nye-fw-1">' + NYE_FIREWORK_SVG('#e8c468', '#dce8f7') + '</div>' +
            '<div class="nye-firework nye-fw-2">' + NYE_FIREWORK_SVG('#38bdf8', '#dce8f7') + '</div>' +
            '<div class="nye-firework nye-fw-3">' + NYE_FIREWORK_SVG('#e8c468', '#ef4444') + '</div>' +
            '<div class="nye-firework nye-fw-4">' + NYE_FIREWORK_SVG('#fb923c', '#e8c468') + '</div>' +
            '<div class="nye-firework nye-fw-5">' + NYE_FIREWORK_SVG('#dce8f7', '#e8c468') + '</div>' +
            '<div class="nye-tower-wrap">' + NYE_TOWER_SVG + '</div>';
          document.body.insertBefore(sky, document.body.firstChild);
        }
        let pill = document.getElementById('nye-countdown-pill');
        if (!pill) {
          const header = document.querySelector('header');
          if (header) {
            pill = document.createElement('div');
            pill.id = 'nye-countdown-pill';
            pill.setAttribute('role', 'timer');
            const metaBar = header.querySelector('.meta-bar');
            const wrap = document.createElement('div');
            wrap.style.textAlign = 'center';
            wrap.id = 'nye-countdown-wrap';
            wrap.appendChild(pill);
            if (metaBar && metaBar.parentNode === header) {
              metaBar.insertAdjacentElement('afterend', wrap);
            } else {
              header.appendChild(wrap);
            }
          }
        }
        if (pill) {
          renderNyePill(pill);
          if (!nyeCountdownInterval) {
            nyeCountdownInterval = setInterval(() => {
              if (document.hidden) return;
              const p = document.getElementById('nye-countdown-pill');
              if (p) renderNyePill(p);
            }, 1000);
          }
        }
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount, { once: true });
      } else {
        mount();
      }
    }

    function syncWitchElement(theme) {
      if (typeof document === 'undefined') return;
      const mount = () => {
        if (!document.body) return;
        const activeTheme = document.documentElement.getAttribute('data-theme') || theme;
        let witch = document.getElementById('halloween-witch');
        if (activeTheme === 'halloween') {
          if (!witch) {
            witch = document.createElement('div');
            witch.id = 'halloween-witch';
            witch.setAttribute('aria-hidden', 'true');
            witch.className = 'halloween-witch';
            witch.innerHTML = '<div class="witch-sprite"></div><div class="broom-trail"><span class="spark sp1"></span><span class="spark sp2"></span><span class="spark sp3"></span><span class="smoke sm1"></span><span class="smoke sm2"></span></div>';
            document.body.appendChild(witch);
          }
        } else if (witch) {
          witch.remove();
        }
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount, { once: true });
      } else {
        mount();
      }
    }

    function syncThanksgivingTurkeyDrop(theme) {
      if (typeof document === 'undefined') return;
      const mount = () => {
        if (!document.body) return;
        const activeTheme = document.documentElement.getAttribute('data-theme') || theme;
        let turkeyDrop = document.getElementById('thanksgiving-turkey-drop');
        if (activeTheme === 'thanksgiving') {
          if (!turkeyDrop) {
            turkeyDrop = document.createElement('div');
            turkeyDrop.id = 'thanksgiving-turkey-drop';
            turkeyDrop.setAttribute('aria-hidden', 'true');
            const turkeyInner = '<div class="turkey-chute"></div><div class="turkey-bird"></div>';
            turkeyDrop.innerHTML =
              '<div class="turkey-chopper"><div class="chopper-rotor-blur"></div><div class="chopper-sprite"></div></div>' +
              '<div class="para-turkey pt1">' + turkeyInner + '</div>' +
              '<div class="para-turkey pt2">' + turkeyInner + '</div>' +
              '<div class="para-turkey pt3">' + turkeyInner + '</div>' +
              '<div class="para-turkey pt4">' + turkeyInner + '</div>' +
              '<div class="para-turkey pt5">' + turkeyInner + '</div>';
            document.body.appendChild(turkeyDrop);
          }
        } else if (turkeyDrop) {
          turkeyDrop.remove();
        }
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount, { once: true });
      } else {
        mount();
      }
    }

    // Christmas: snow caps, glowing light strings and little helpers (all decorative, aria-hidden, pointer-events: none via CSS)
    const XMAS_SKIN = '#F2C9A0';
    const XMAS_OUT = '#0d1520';

    const XMAS_SNOW_CAPS = [
      // Organic drift A: fuller left & right mounds, gentle saddle in the middle
      '<svg viewBox="0 0 400 36" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
      '<path d="M-2 17 C2 6, 18 0, 38 4 C54 7, 68 1, 90 5 C112 9, 134 11, 162 11 C188 11, 206 7, 224 9 C244 12, 266 10, 290 6 C312 2, 332 0, 354 4 C374 7, 392 3, 402 14 L402 22 C398 31, 386 30, 380 22 C370 19, 356 26, 342 20 C324 14, 304 22, 286 18 C264 14, 240 20, 218 17 C194 14, 174 22, 152 17 C130 13, 108 21, 88 19 C66 17, 46 27, 28 21 C14 17, 8 30, -2 25 Z" fill="#F4F9FF"/>' +
      '<path d="M8 10 C22 3, 42 5, 58 7 C76 3, 98 7, 118 10 C98 11, 74 10, 52 11 C32 12, 18 12, 8 10 Z M296 8 C318 2, 344 3, 368 6 C380 7, 390 8, 396 12 C376 11, 348 11, 322 10 C310 10, 302 9, 296 8 Z" fill="#FFFFFF" opacity="0.85"/>' +
      '<path d="M-2 22 C6 28, 15 20, 28 21 C46 27, 66 17, 88 19 C108 21, 130 13, 152 17 C174 22, 194 14, 218 17 C240 20, 264 14, 286 18 C304 22, 324 14, 342 20 C356 26, 370 19, 380 22 C386 30, 398 31, 402 22 L402 18 C394 26, 386 24, 378 18 C368 16, 356 22, 342 17 C324 12, 304 19, 286 15 C264 12, 240 17, 218 14 C194 12, 174 18, 152 14 C130 11, 108 18, 88 16 C66 14, 46 22, 28 18 C14 16, 8 24, -2 19 Z" fill="#B7D5EE" opacity="0.72"/>' +
      '</svg>',
      // Organic drift B: lush central-right pillow for the Spooler to sit on
      '<svg viewBox="0 0 400 36" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
      '<path d="M-2 16 C6 5, 22 2, 42 7 C62 12, 86 10, 114 10 C138 10, 156 2, 186 2 C216 2, 236 5, 258 9 C280 13, 304 8, 326 4 C350 0, 378 1, 402 13 L402 24 C394 33, 382 28, 374 21 C356 17, 338 25, 318 19 C294 13, 272 22, 248 18 C222 14, 198 20, 170 16 C142 13, 118 22, 92 17 C68 13, 44 26, 22 20 C10 17, 4 29, -2 23 Z" fill="#F4F9FF"/>' +
      '<path d="M148 6 C172 2, 206 2, 234 7 C208 9, 178 9, 148 6 Z M314 7 C340 2, 370 3, 392 9 C368 10, 340 10, 314 7 Z" fill="#FFFFFF" opacity="0.88"/>' +
      '<path d="M-2 20 C5 27, 12 18, 22 20 C44 26, 68 13, 92 17 C118 22, 142 13, 170 16 C198 20, 222 14, 248 18 C272 22, 294 13, 318 19 C338 25, 356 17, 374 21 C382 28, 394 33, 402 24 L402 19 C393 27, 383 22, 374 17 C356 14, 338 21, 318 16 C294 11, 272 19, 248 15 C222 12, 198 17, 170 13 C142 11, 118 19, 92 14 C68 11, 44 21, 22 17 C12 15, 5 22, -2 17 Z" fill="#B7D5EE" opacity="0.72"/>' +
      '</svg>',
      // Organic drift C: heavier right bank with delicate bridge on the left
      '<svg viewBox="0 0 400 36" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
      '<path d="M-2 15 C8 3, 28 1, 52 5 C76 9, 96 3, 120 7 C144 11, 166 13, 196 12 C226 11, 250 11, 278 6 C302 2, 326 0, 352 3 C376 6, 394 2, 402 15 L402 25 C395 34, 384 30, 372 22 C354 16, 332 28, 310 21 C286 14, 260 22, 236 18 C210 14, 184 21, 160 17 C134 13, 108 24, 84 19 C60 15, 36 25, 18 20 C8 18, 2 28, -2 22 Z" fill="#F4F9FF"/>' +
      '<path d="M12 8 C34 3, 62 4, 86 7 C62 10, 36 10, 12 8 Z M282 7 C312 1, 348 2, 384 7 C354 10, 316 10, 282 7 Z" fill="#FFFFFF" opacity="0.86"/>' +
      '<path d="M-2 19 C4 26, 10 17, 18 20 C36 25, 60 15, 84 19 C108 24, 134 13, 160 17 C184 21, 210 14, 236 18 C260 22, 286 14, 310 21 C332 28, 354 16, 372 22 C384 30, 395 34, 402 25 L402 20 C394 28, 384 24, 372 18 C354 13, 332 23, 310 17 C286 12, 260 19, 236 15 C210 12, 184 18, 160 14 C134 11, 108 20, 84 16 C60 13, 36 21, 18 17 C10 15, 4 21, -2 16 Z" fill="#B7D5EE" opacity="0.72"/>' +
      '</svg>'
    ];

    // Shared pieces for characters
    function xmasHead(cx, cy, hat, trim) {
      return '<circle cx="' + cx + '" cy="' + cy + '" r="8" fill="' + XMAS_SKIN + '" stroke="' + XMAS_OUT + '" stroke-width="1.2"/>' +
        '<circle cx="' + (cx - 3) + '" cy="' + (cy + 1) + '" r="1" fill="' + XMAS_OUT + '"/><circle cx="' + (cx + 3) + '" cy="' + (cy + 1) + '" r="1" fill="' + XMAS_OUT + '"/>' +
        '<path d="M' + (cx - 8.5) + ' ' + (cy - 2) + ' a8.5 8.5 0 0 1 17 0 z" fill="' + hat + '" stroke="' + XMAS_OUT + '" stroke-width="1.2"/>' +
        '<rect x="' + (cx - 9) + '" y="' + (cy - 4) + '" width="18" height="4.5" rx="2" fill="' + trim + '" stroke="' + XMAS_OUT + '" stroke-width="1"/>' +
        '<circle cx="' + cx + '" cy="' + (cy - 11.5) + '" r="3" fill="#fff" stroke="' + XMAS_OUT + '" stroke-width="1"/>';
    }

    const XMAS_WORKER_SVGS = {
      ladder:
        '<svg viewBox="0 0 78 112" aria-hidden="true" focusable="false">' +
        '<ellipse cx="38" cy="109" rx="30" ry="3" fill="#0b121b" opacity="0.55"/>' +
        '<g stroke="#8a5a2b" stroke-width="3.2" stroke-linecap="round"><line x1="10" y1="108" x2="26" y2="44"/><line x1="40" y1="108" x2="56" y2="44"/></g>' +
        '<g stroke="#b9823f" stroke-width="2.6" stroke-linecap="round"><line x1="14" y1="92" x2="44" y2="92"/><line x1="18" y1="76" x2="48" y2="76"/><line x1="22" y1="60" x2="52" y2="60"/><line x1="12" y1="100" x2="42" y2="100"/></g>' +
        '<g class="xw-body-shift">' +
        '<rect x="26" y="64" width="7" height="24" rx="3" fill="#243447" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="36" y="64" width="7" height="24" rx="3" fill="#243447" stroke="' + XMAS_OUT + '" stroke-width="1"/>' +
        '<rect x="24" y="85" width="10" height="6" rx="2.5" fill="#6b3f1d"/><rect x="35" y="85" width="10" height="6" rx="2.5" fill="#6b3f1d"/>' +
        '<line x1="26" y1="50" x2="19" y2="60" stroke="#3d6fa8" stroke-width="5.5" stroke-linecap="round"/><circle cx="18.5" cy="61" r="3" fill="#c0392b"/>' +
        '<rect x="24" y="40" width="22" height="28" rx="7" fill="#3d6fa8" stroke="' + XMAS_OUT + '" stroke-width="1.2"/>' +
        '<rect x="25" y="38" width="20" height="6" rx="3" fill="#e04b4b" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="38" y="42" width="5" height="12" rx="2.5" fill="#e04b4b"/>' +
        xmasHead(35, 30, '#d63b3b', '#f1f5f9') +
        '<g class="xw-arm-reach"><line x1="44" y1="46" x2="56" y2="26" stroke="#3d6fa8" stroke-width="5.5" stroke-linecap="round"/><circle cx="57" cy="24" r="3.2" fill="#c0392b"/>' +
        '<circle cx="61" cy="18" r="9" fill="#FFD166" opacity="0.25" class="xw-glow-bulb"/><ellipse cx="61" cy="19" rx="3.6" ry="5" fill="#FFD166" class="xw-glow-bulb"/></g>' +
        '</g></svg>',

      spooler:
        '<svg viewBox="0 0 148 145" aria-hidden="true" focusable="false">' +
        '<g class="xw-wire">' +
        '<path d="M40 48 C18 62, 16 86, 46 88 C74 90, 96 72, 114 88 C128 100, 126 120, 112 132" fill="none" stroke="#16211c" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M98 46 C122 50, 138 64, 132 82 C126 98, 108 98, 106 84" fill="none" stroke="#16211c" stroke-width="1.6" stroke-linecap="round"/>' +
        '<circle cx="24" cy="70" r="7" fill="#FFD166" opacity="0.28" class="xw-glow-bulb"/><ellipse cx="24" cy="70" rx="2.8" ry="3.9" fill="#FFD166" class="xw-glow-bulb"/>' +
        '<circle cx="48" cy="88" r="7" fill="#FF5A5F" opacity="0.28" class="xw-glow-bulb"/><ellipse cx="48" cy="88" rx="2.8" ry="3.9" fill="#FF5A5F" class="xw-glow-bulb"/>' +
        '<circle cx="80" cy="80" r="7" fill="#4ECDC4" opacity="0.26" class="xw-glow-bulb"/><ellipse cx="80" cy="80" rx="2.8" ry="3.9" fill="#4ECDC4" class="xw-glow-bulb"/>' +
        '<circle cx="114" cy="88" r="8" fill="#FFD166" opacity="0.3" class="xw-glow-bulb"/><ellipse cx="114" cy="88" rx="3" ry="4.2" fill="#FFD166" class="xw-glow-bulb"/>' +
        '<circle cx="126" cy="110" r="7" fill="#64B5F6" opacity="0.28" class="xw-glow-bulb"/><ellipse cx="126" cy="110" rx="2.8" ry="3.9" fill="#64B5F6" class="xw-glow-bulb"/>' +
        '<circle cx="112" cy="132" r="8" fill="#FFD166" opacity="0.32" class="xw-glow-bulb"/><ellipse cx="112" cy="132" rx="3" ry="4.2" fill="#FFD166" class="xw-glow-bulb"/>' +
        '<circle cx="131" cy="71" r="6" fill="#FF5A5F" opacity="0.25" class="xw-glow-bulb"/><ellipse cx="131" cy="71" rx="2.4" ry="3.4" fill="#FF5A5F" class="xw-glow-bulb"/>' +
        '</g>' +
        '<g class="xw-boot-a"><rect x="74" y="54" width="7" height="18" rx="3" fill="#2d4a6f" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="72" y="69" width="11" height="7" rx="3" fill="#6b3f1d" stroke="' + XMAS_OUT + '" stroke-width="1"/></g>' +
        '<g class="xw-boot-b"><rect x="82" y="54" width="7" height="18" rx="3" fill="#2d4a6f" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="80" y="69" width="11" height="7" rx="3" fill="#6b3f1d" stroke="' + XMAS_OUT + '" stroke-width="1"/></g>' +
        '<rect x="60" y="50" width="28" height="8" rx="4" fill="#2d4a6f" stroke="' + XMAS_OUT + '" stroke-width="1"/>' +
        '<rect x="58" y="26" width="24" height="30" rx="8" fill="#3f9d6b" stroke="' + XMAS_OUT + '" stroke-width="1.2"/>' +
        '<rect x="60" y="24" width="20" height="6" rx="3" fill="#FFD166" stroke="' + XMAS_OUT + '" stroke-width="1"/>' +
        xmasHead(70, 16, '#b5333f', '#f1f5f9') +
        '<line x1="81" y1="36" x2="96" y2="45" stroke="#3f9d6b" stroke-width="5" stroke-linecap="round"/><circle cx="97" cy="46" r="3" fill="#c0392b"/>' +
        '<g class="xw-reel"><circle cx="46" cy="44" r="9.5" fill="#d9a441" stroke="' + XMAS_OUT + '" stroke-width="1.2"/><circle cx="46" cy="44" r="3.2" fill="#7a5320"/>' +
        '<path d="M46 35.5 L46 52.5 M37.5 44 L54.5 44" stroke="#7a5320" stroke-width="1.4"/></g>' +
        '<line x1="60" y1="38" x2="50" y2="44" stroke="#3f9d6b" stroke-width="5" stroke-linecap="round"/>' +
        '<g class="xw-crank"><line x1="46" y1="44" x2="46" y2="34.5" stroke="#7a5320" stroke-width="2"/><circle cx="46" cy="33.5" r="2.4" fill="#c0392b"/></g>' +
        '<circle cx="49" cy="45" r="3" fill="#c0392b"/>' +
        '</svg>',

      plug:
        '<svg viewBox="0 0 74 86" aria-hidden="true" focusable="false">' +
        '<ellipse cx="40" cy="83" rx="26" ry="3" fill="#0b121b" opacity="0.55"/>' +
        '<path d="M30 54 Q14 62 8 52 Q4 46 10 40" fill="none" stroke="#0d1812" stroke-width="2" stroke-linecap="round"/>' +
        '<g class="xw-lean">' +
        '<rect x="34" y="62" width="8" height="16" rx="3" fill="#243447" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="46" y="64" width="8" height="14" rx="3" fill="#243447" stroke="' + XMAS_OUT + '" stroke-width="1"/>' +
        '<rect x="32" y="75" width="12" height="7" rx="3" fill="#6b3f1d"/><rect x="45" y="75" width="12" height="7" rx="3" fill="#6b3f1d"/>' +
        '<rect x="32" y="40" width="26" height="28" rx="8" fill="#c0392b" stroke="' + XMAS_OUT + '" stroke-width="1.2"/>' +
        '<rect x="34" y="38" width="22" height="6" rx="3" fill="#FFD166" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="48" y="42" width="5" height="12" rx="2.5" fill="#FFD166"/>' +
        xmasHead(42, 29, '#4a86b8', '#f1f5f9') +
        '<line x1="33" y1="52" x2="18" y2="50" stroke="#c0392b" stroke-width="5.5" stroke-linecap="round"/>' +
        '<circle cx="16" cy="50" r="3.2" fill="#2d6d5f"/>' +
        '<rect x="9" y="45" width="8" height="9" rx="2" fill="#e8e3d3" stroke="' + XMAS_OUT + '" stroke-width="1"/><line x1="6" y1="47" x2="9" y2="47" stroke="#aaa" stroke-width="1.6"/><line x1="6" y1="52" x2="9" y2="52" stroke="#aaa" stroke-width="1.6"/>' +
        '</g>' +
        '<circle cx="5" cy="49" r="9" fill="#FFD166" opacity="0.3" class="xw-plug-glow"/>' +
        '<g fill="#FFE9A8"><path class="xw-spark" d="M3 38 l1.5 3.5 3.5 1.5 -3.5 1.5 -1.5 3.5 -1.5 -3.5 -3.5 -1.5 3.5 -1.5z"/>' +
        '<path class="xw-spark xw-spark-2" d="M12 33 l1 2.4 2.4 1 -2.4 1 -1 2.4 -1 -2.4 -2.4 -1 2.4 -1z"/>' +
        '<path class="xw-spark xw-spark-3" d="M-2 46 l1 2.4 2.4 1 -2.4 1 -1 2.4 -1 -2.4 -2.4 -1 2.4 -1z"/></g>' +
        '</svg>',

      puller:
        '<svg viewBox="0 0 118 118" aria-hidden="true" focusable="false">' +
        '<ellipse cx="78" cy="113" rx="34" ry="3" fill="#0b121b" opacity="0.55"/>' +
        '<g><rect x="90" y="100" width="22" height="12" rx="2" fill="#9a6a33" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="97" y="96.5" width="8" height="4.5" rx="2" fill="none" stroke="#6b4521" stroke-width="1.6"/><rect x="90" y="104.5" width="22" height="1.6" fill="#6b4521"/></g>' +
        '<path d="M48 66 C34 62, 22 44, 10 20" fill="none" stroke="#16211c" stroke-width="2" stroke-linecap="round"/>' +
        '<path d="M48 66 C34 78, 22 92, 6 98" fill="none" stroke="#16211c" stroke-width="1.8" stroke-linecap="round"/>' +
        '<circle cx="30" cy="52" r="7" fill="#4ECDC4" opacity="0.28" class="xw-glow-bulb"/><ellipse cx="30" cy="52" rx="2.6" ry="3.7" fill="#4ECDC4" class="xw-glow-bulb"/>' +
        '<circle cx="14" cy="28" r="8" fill="#FFD166" opacity="0.32" class="xw-glow-bulb"/><ellipse cx="14" cy="28" rx="2.8" ry="4" fill="#FFD166" class="xw-glow-bulb"/>' +
        '<circle cx="24" cy="84" r="7" fill="#FF5A5F" opacity="0.28" class="xw-glow-bulb"/><ellipse cx="24" cy="84" rx="2.6" ry="3.7" fill="#FF5A5F" class="xw-glow-bulb"/>' +
        '<circle cx="8" cy="98" r="7" fill="#64B5F6" opacity="0.28" class="xw-glow-bulb"/><ellipse cx="8" cy="98" rx="2.6" ry="3.7" fill="#64B5F6" class="xw-glow-bulb"/>' +
        '<g class="xw-lean2">' +
        '<rect x="70" y="84" width="8" height="24" rx="3" fill="#243447" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="82" y="84" width="8" height="24" rx="3" fill="#243447" stroke="' + XMAS_OUT + '" stroke-width="1"/>' +
        '<rect x="67" y="105" width="12" height="7" rx="3" fill="#6b3f1d"/><rect x="81" y="105" width="12" height="7" rx="3" fill="#6b3f1d"/>' +
        '<rect x="68" y="58" width="26" height="30" rx="8" fill="#3d6fa8" stroke="' + XMAS_OUT + '" stroke-width="1.2"/>' +
        '<rect x="70" y="56" width="22" height="6" rx="3" fill="#e0a43a" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="84" y="60" width="5" height="14" rx="2.5" fill="#e0a43a"/>' +
        xmasHead(81, 47, '#e0a43a', '#f1f5f9') +
        '<g class="xw-loop">' +
        '<ellipse cx="101" cy="79" rx="11" ry="15" fill="none" stroke="#16211c" stroke-width="2" transform="rotate(-12 101 79)"/>' +
        '<ellipse cx="99" cy="81" rx="8" ry="13" fill="none" stroke="#16211c" stroke-width="1.6" transform="rotate(10 99 81)"/>' +
        '<ellipse cx="104" cy="82" rx="9" ry="12" fill="none" stroke="#16211c" stroke-width="1.5" transform="rotate(-24 104 82)"/>' +
        '<circle cx="108" cy="72" r="7" fill="#FFD166" opacity="0.32" class="xw-glow-bulb"/><ellipse cx="108" cy="72" rx="2.6" ry="3.7" fill="#FFD166" class="xw-glow-bulb"/>' +
        '<circle cx="111" cy="86" r="7" fill="#FF5A5F" opacity="0.28" class="xw-glow-bulb"/><ellipse cx="111" cy="86" rx="2.6" ry="3.7" fill="#FF5A5F" class="xw-glow-bulb"/>' +
        '<circle cx="96" cy="93" r="7" fill="#4ECDC4" opacity="0.28" class="xw-glow-bulb"/><ellipse cx="96" cy="93" rx="2.5" ry="3.5" fill="#4ECDC4" class="xw-glow-bulb"/>' +
        '<circle cx="94" cy="70" r="6" fill="#64B5F6" opacity="0.28" class="xw-glow-bulb"/><ellipse cx="94" cy="70" rx="2.3" ry="3.3" fill="#64B5F6" class="xw-glow-bulb"/>' +
        '<circle cx="104" cy="91" r="6" fill="#FFD166" opacity="0.3" class="xw-glow-bulb"/><ellipse cx="104" cy="91" rx="2.4" ry="3.4" fill="#FFD166" class="xw-glow-bulb"/>' +
        '</g>' +
        '<g class="xw-tug"><line x1="70" y1="68" x2="52" y2="66" stroke="#3d6fa8" stroke-width="5.5" stroke-linecap="round"/><circle cx="49" cy="66" r="3.3" fill="#c0392b"/></g>' +
        '</g>' +
        '</svg>',

      screwer:
        '<svg viewBox="0 0 76 94" aria-hidden="true" focusable="false">' +
        '<ellipse cx="34" cy="91" rx="26" ry="3" fill="#0b121b" opacity="0.55"/>' +
        '<rect x="24" y="62" width="8" height="24" rx="3" fill="#243447" stroke="' + XMAS_OUT + '" stroke-width="1"/><rect x="35" y="62" width="8" height="24" rx="3" fill="#243447" stroke="' + XMAS_OUT + '" stroke-width="1"/>' +
        '<rect x="21" y="83" width="12" height="7" rx="3" fill="#6b3f1d"/><rect x="34" y="83" width="12" height="7" rx="3" fill="#6b3f1d"/>' +
        '<rect x="20" y="36" width="26" height="30" rx="8" fill="#d6454a" stroke="' + XMAS_OUT + '" stroke-width="1.2"/>' +
        '<rect x="22" y="34" width="22" height="6" rx="3" fill="#f1f5f9" stroke="' + XMAS_OUT + '" stroke-width="1"/>' +
        '<line x1="22" y1="48" x2="14" y2="58" stroke="#d6454a" stroke-width="5.5" stroke-linecap="round"/><circle cx="13" cy="59" r="3" fill="#2d6d5f"/>' +
        '<g class="xw-head">' + xmasHead(33, 25, '#f1f5f9', '#d6454a') + '</g>' +
        '<g class="xw-twist"><line x1="45" y1="46" x2="60" y2="30" stroke="#d6454a" stroke-width="5.5" stroke-linecap="round"/><circle cx="61" cy="28" r="3.2" fill="#2d6d5f"/></g>' +
        '<g class="xw-bulb-adj"><circle cx="66" cy="22" r="9" fill="#64B5F6" opacity="0.3"/><ellipse cx="66" cy="23" rx="3.6" ry="5" fill="#64B5F6"/></g>' +
        '</svg>'
    };

    let xmasResizeObserver = null;

    function buildXmasHorizontalEdge(isTop) {
      const W = 400;
      const colors = ['gold', 'red', 'green', 'blue'];
      const swags = isTop
        ? [
            { p0: [9, 10], p1: [57, 25], p2: [105, 10], count: 3 },
            { p0: [105, 10], p1: [154, 22], p2: [203, 11], count: 3 },
            { p0: [203, 11], p1: [252, 25], p2: [301, 10], count: 3 },
            { p0: [301, 10], p1: [346, 23], p2: [391, 10], count: 3 }
          ]
        : [
            { p0: [9, 14], p1: [57, 26], p2: [105, 14], count: 3 },
            { p0: [105, 14], p1: [154, 24], p2: [203, 15], count: 3 },
            { p0: [203, 15], p1: [252, 26], p2: [301, 14], count: 3 },
            { p0: [301, 14], p1: [346, 25], p2: [391, 14], count: 3 }
          ];

      const evalQuad = (p0, p1, p2, t) => {
        const u = 1 - t;
        return [
          u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
          u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]
        ];
      };

      let pathD = '';
      let bulbsHtml = '';
      let n = isTop ? 0 : 2;
      swags.forEach((s, idx) => {
        if (idx === 0) pathD += `M${s.p0[0]} ${s.p0[1]}`;
        pathD += ` Q${s.p1[0]} ${s.p1[1]} ${s.p2[0]} ${s.p2[1]}`;
        for (let j = 0; j < s.count; j++) {
          const t = (j + 0.5) / s.count;
          const [bx, by] = evalQuad(s.p0, s.p1, s.p2, t);
          const tilt = ((n % 5) - 2) * 14;
          bulbsHtml += '<span class="xmas-bulb xmas-bulb-' + colors[n % 4] + ' xmas-t' + (((n * 3) % 4) + 1) +
            '" style="left:' + (bx / W * 100).toFixed(2) + '%;top:' + by.toFixed(1) + 'px;--xr:' + tilt + 'deg"></span>';
          n++;
        }
      });

      const cls = isTop ? 'xmas-edge-top' : 'xmas-edge-bottom';
      return '<div class="' + cls + '">' +
        '<svg viewBox="0 0 ' + W + ' 26" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
        '<path d="' + pathD + '" fill="none" stroke="#16211c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
        '</svg>' + bulbsHtml + '</div>';
    }

    function syncXmasSideBulbs(card) {
      const frame = card.querySelector(':scope > .xmas-lights-frame');
      if (!frame) return;
      const h = card.offsetHeight || 0;
      if (h === 0) return;
      const prevH = parseInt(frame.dataset.xmasSideH || '0', 10);
      if (prevH && Math.abs(h - prevH) <= 24) return;
      frame.dataset.xmasSideH = String(h);

      const leftEl = frame.querySelector('.xmas-edge-left');
      const rightEl = frame.querySelector('.xmas-edge-right');
      if (!leftEl || !rightEl) return;

      const colors = ['gold', 'red', 'green', 'blue'];
      const usableH = Math.max(40, h + 8); // matches top: 8px; bottom: 8px inside inset: -12px frame
      const count = Math.max(3, Math.floor(usableH / 46));
      const step = usableH / count;

      const buildSide = (seedOffset, flip) => {
        let html = '';
        for (let i = 0; i < count; i++) {
          const y = (i + 0.5) * step;
          const phase = y % 120;
          let x;
          if (phase < 60) {
            const t = phase / 60;
            x = 11 + 18 * t * (1 - t);
          } else {
            const t = (phase - 60) / 60;
            x = 11 - 18 * t * (1 - t);
          }
          if (flip) x = 22 - x;
          const n = i + seedOffset;
          const tilt = (flip ? 70 : -70) + (((n % 3) - 1) * 14);
          html += '<span class="xmas-bulb xmas-bulb-' + colors[n % 4] + ' xmas-t' + (((n * 3) % 4) + 1) +
            '" style="left:' + x.toFixed(1) + 'px;top:' + y.toFixed(1) + 'px;--xr:' + tilt + 'deg"></span>';
        }
        return html;
      };

      leftEl.innerHTML = buildSide(3, false);
      rightEl.innerHTML = buildSide(1, true);
    }

    function buildXmasLightsFrame() {
      return buildXmasHorizontalEdge(true) +
        buildXmasHorizontalEdge(false) +
        '<div class="xmas-edge-left"></div>' +
        '<div class="xmas-edge-right"></div>';
    }

    function pickXmasWorkers(card, index) {
      const id = card.id || '';
      if (id === 'bills-card') return ['ladder', 'screwer'];
      if (id === 'sabres-card') return ['spooler', 'plug'];
      if (id === 'bandits-card') return ['puller'];
      const slots = [['ladder', 'spooler'], ['plug', 'puller'], ['screwer']];
      return slots[index % 3];
    }

    function syncChristmasDecorations(theme) {
      if (typeof document === 'undefined') return;
      const mount = () => {
        if (!document.body) return;
        const activeTheme = document.documentElement.getAttribute('data-theme') || theme;
        const isChristmas = activeTheme === 'christmas';
        if (!isChristmas) {
          if (xmasResizeObserver) {
            xmasResizeObserver.disconnect();
            xmasResizeObserver = null;
          }
          document.querySelectorAll('.xmas-decor').forEach(el => el.remove());
          syncXmasHoliday(false);
          return;
        }
        if (typeof ResizeObserver === 'function' && !xmasResizeObserver) {
          xmasResizeObserver = new ResizeObserver(entries => {
            entries.forEach(entry => syncXmasSideBulbs(entry.target));
          });
        }
        document.querySelectorAll('.card').forEach((card, index) => {
          const cardTeamTheme = card.getAttribute('data-team-theme');
          if (cardTeamTheme && cardTeamTheme !== 'christmas') {
            card.querySelectorAll(':scope > .xmas-decor').forEach(el => el.remove());
            return;
          }
          if (card.querySelector(':scope > .xmas-decor')) {
            syncXmasSideBulbs(card);
            return;
          }
          const make = (cls, inner) => {
            const el = document.createElement('div');
            el.className = 'xmas-decor ' + cls;
            el.setAttribute('aria-hidden', 'true');
            el.innerHTML = inner;
            card.appendChild(el);
          };
          make('xmas-snow-cap', XMAS_SNOW_CAPS[index % XMAS_SNOW_CAPS.length]);
          make('xmas-lights-frame', buildXmasLightsFrame());
          syncXmasSideBulbs(card);
          if (xmasResizeObserver) {
            xmasResizeObserver.observe(card);
          }
          pickXmasWorkers(card, index).forEach(kind => {
            make('xmas-worker xmas-worker-' + (kind === 'ladder' ? 'ladder' : kind === 'spooler' ? 'spooler' : kind === 'plug' ? 'plug' : kind === 'puller' ? 'puller' : 'screwer'), XMAS_WORKER_SVGS[kind]);
          });
        });
        syncXmasHoliday(true);
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount, { once: true });
      } else {
        mount();
      }
    }

    // ==========================================================================
    // CHRISTMAS EVE (Dec 24) & CHRISTMAS DAY (Dec 25) — date-gated holiday layers
    // Reuses the Christmas theme's outline/skin palette. Every node is aria-hidden,
    // pointer-events: none (via .xmas-decor) and removed again when the theme changes.
    // Overrides for previews/testing: ?xmasDate=12-24|12-25, ?xmasScene=1-4,
    // or data-xmas-date / data-xmas-day-scene attributes on <html>.
    // ==========================================================================
    const XMAS_BUFFALO_COLORS = ['#00338D', '#C60C30', '#F15D22', '#FFB81C'];
    const XMAS_GIFT_STROKE = 'stroke="' + XMAS_OUT + '" stroke-width="1.2" stroke-linejoin="round"';

    const XMAS_GIFTS = [
      { // Classic Square Box (Bills)
        id: 'bills-box', team: 'bills', spark: '#00338D', w: 40, h: 40,
        inner:
          '<g class="xmas-gift-body"><rect x="4" y="15" width="32" height="23" rx="2" fill="#00338D" ' + XMAS_GIFT_STROKE + '/>' +
          '<rect x="4.6" y="32" width="30.8" height="5.4" fill="#C60C30"/><rect x="17" y="15" width="6" height="23" fill="#F1F5F9"/></g>' +
          '<g class="xmas-gift-lid"><rect x="2" y="9" width="36" height="8" rx="2" fill="#00338D" ' + XMAS_GIFT_STROKE + '/>' +
          '<rect x="2.6" y="14.4" width="34.8" height="2.4" fill="#C60C30"/><rect x="17" y="9" width="6" height="8" fill="#F1F5F9"/>' +
          '<ellipse cx="14" cy="6.5" rx="6" ry="3.6" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + ' transform="rotate(-18 14 6.5)"/>' +
          '<ellipse cx="26" cy="6.5" rx="6" ry="3.6" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + ' transform="rotate(18 26 6.5)"/>' +
          '<circle cx="20" cy="8" r="2.6" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + '/></g>' +
          '<rect class="xmas-gift-sheen" x="17" y="15" width="6" height="23" fill="#FFF3C4"/>'
      },
      { // Long Rectangular Box (Sabres)
        id: 'sabres-box', team: 'sabres', spark: '#FFB81C', w: 64, h: 32,
        inner:
          '<g class="xmas-gift-body"><rect x="3" y="12" width="58" height="18" rx="2" fill="#002654" ' + XMAS_GIFT_STROKE + '/>' +
          '<rect x="3.6" y="18" width="56.8" height="4.4" fill="#FFB81C"/><rect x="29" y="12" width="6" height="18" fill="#F1F5F9"/></g>' +
          '<g class="xmas-gift-lid"><rect x="1" y="7" width="62" height="7" rx="2" fill="#002654" ' + XMAS_GIFT_STROKE + '/>' +
          '<rect x="1.6" y="9.6" width="60.8" height="2.4" fill="#FFB81C"/><rect x="29" y="7" width="6" height="7" fill="#F1F5F9"/>' +
          '<ellipse cx="26" cy="4.6" rx="6" ry="3.2" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + ' transform="rotate(-16 26 4.6)"/>' +
          '<ellipse cx="38" cy="4.6" rx="6" ry="3.2" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + ' transform="rotate(16 38 4.6)"/>' +
          '<circle cx="32" cy="6" r="2.5" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + '/></g>' +
          '<rect class="xmas-gift-sheen" x="3.6" y="18" width="56.8" height="4.4" fill="#FFF3C4"/>'
      },
      { // Cylindrical Tube / Hatbox (Bandits)
        id: 'bandits-tube', team: 'bandits', spark: '#F15D22', w: 34, h: 46,
        inner:
          '<g class="xmas-gift-body"><ellipse cx="17" cy="40" rx="12" ry="4.6" fill="#F15D22" ' + XMAS_GIFT_STROKE + '/>' +
          '<rect x="5" y="12" width="24" height="28" fill="#F15D22"/><rect x="5" y="22" width="24" height="9" fill="#111111"/>' +
          '<path d="M5 12 V40 M29 12 V40" stroke="' + XMAS_OUT + '" stroke-width="1.2" fill="none"/>' +
          '<path d="M5.6 40 A11.4 4.2 0 0 0 28.4 40" fill="none" stroke="#FFB81C" stroke-width="2.2"/></g>' +
          '<g class="xmas-gift-lid"><ellipse cx="17" cy="12" rx="12.6" ry="4.8" fill="#FFB81C" ' + XMAS_GIFT_STROKE + '/>' +
          '<ellipse cx="17" cy="11.6" rx="8.4" ry="3" fill="#F1F5F9" stroke="' + XMAS_OUT + '" stroke-width="0.8"/></g>' +
          '<rect class="xmas-gift-sheen" x="5" y="22" width="24" height="9" fill="#FFF3C4"/>'
      },
      { // Flat Wide Parcel (Bills / Ice)
        id: 'ice-parcel', team: 'bills', spark: '#C60C30', w: 66, h: 26,
        inner:
          '<g class="xmas-gift-body"><rect x="2" y="10" width="62" height="14" rx="3" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + '/>' +
          '<rect x="27.5" y="10.6" width="3.4" height="12.8" fill="#00338D"/><rect x="33" y="10.6" width="2.6" height="12.8" fill="#C60C30"/>' +
          '<path d="M4 17 H62" stroke="#C9D8EA" stroke-width="1" stroke-dasharray="2 3"/></g>' +
          '<g class="xmas-gift-lid"><rect x="1" y="7" width="64" height="5" rx="2" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + '/>' +
          '<ellipse cx="27" cy="4.4" rx="6" ry="3.2" fill="#00338D" ' + XMAS_GIFT_STROKE + ' transform="rotate(-16 27 4.4)"/>' +
          '<ellipse cx="39" cy="4.4" rx="6" ry="3.2" fill="#C60C30" ' + XMAS_GIFT_STROKE + ' transform="rotate(16 39 4.4)"/>' +
          '<circle cx="33" cy="6" r="2.5" fill="#00338D" ' + XMAS_GIFT_STROKE + '/></g>' +
          '<rect class="xmas-gift-sheen" x="27.5" y="10.6" width="8" height="12.8" fill="#FFF3C4"/>'
      },
      { // Tied Gift Sack / Candy-Wrapped Roll (Sabres / Bandits)
        id: 'candy-sack', team: 'bandits', spark: '#FFB81C', w: 52, h: 44,
        inner:
          '<g class="xmas-gift-body"><path d="M12 14 L3 6 L3 38 L12 30 Z" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + '/>' +
          '<path d="M40 14 L49 6 L49 38 L40 30 Z" fill="#F1F5F9" ' + XMAS_GIFT_STROKE + '/>' +
          '<rect x="11" y="10" width="30" height="24" rx="10" fill="#002654" ' + XMAS_GIFT_STROKE + '/>' +
          '<rect x="17" y="12" width="4" height="20" fill="#F15D22"/><rect x="25" y="12" width="4" height="20" fill="#F1F5F9"/>' +
          '<rect x="33" y="12" width="4" height="20" fill="#F15D22"/></g>' +
          '<g class="xmas-gift-lid"><rect x="9" y="12" width="4" height="20" rx="1.5" fill="#FFB81C" ' + XMAS_GIFT_STROKE + '/>' +
          '<rect x="39" y="12" width="4" height="20" rx="1.5" fill="#FFB81C" ' + XMAS_GIFT_STROKE + '/>' +
          '<path d="M11 12 q-5 -8 -9 -3 q3 4 9 3z M41 12 q5 -8 9 -3 q-3 4 -9 3z" fill="#FFB81C" ' + XMAS_GIFT_STROKE + '/></g>' +
          '<rect class="xmas-gift-sheen" x="25" y="12" width="4" height="20" fill="#FFF3C4"/>'
      }
    ];

    function xmasGiftSvg(g) {
      return '<svg viewBox="0 0 ' + g.w + ' ' + g.h + '" width="' + g.w + '" height="' + g.h + '" aria-hidden="true" focusable="false">' + g.inner + '</svg>';
    }

    // ---- State ----
    let xmasHolidayKey = '';
    let xmasHolidayStarted = false;
    let xmasHolidayTimers = [];
    let xmasPassTimers = [];
    let xmasHolidayInterval = null;
    let xmasGiftCursor = 0;
    let xmasLastDayGift = '';
    let xmasTabListenerBound = false;

    function xmasPrefersReducedMotion() {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch (e) { return false; }
    }

    function xmasLater(fn, ms) {
      const id = setTimeout(() => {
        const idx = xmasHolidayTimers.indexOf(id);
        if (idx !== -1) xmasHolidayTimers.splice(idx, 1);
        fn();
      }, ms);
      xmasHolidayTimers.push(id);
      return id;
    }

    function xmasPassLater(fn, ms) {
      const id = setTimeout(() => {
        const idx = xmasPassTimers.indexOf(id);
        if (idx !== -1) xmasPassTimers.splice(idx, 1);
        fn();
      }, ms);
      xmasPassTimers.push(id);
      return id;
    }

    function xmasRand(min, max) { return min + Math.random() * (max - min); }

    // Date gate: 'eve' on Dec 24, 'day' on Dec 25 (America/New_York), else 'standard'.
    function resolveXmasHolidayMode() {
      let raw = '';
      try {
        if (typeof window !== 'undefined' && window.location && window.location.search) {
          raw = new URLSearchParams(window.location.search).get('xmasDate') || '';
        }
      } catch (e) {}
      if (!raw) raw = document.documentElement.getAttribute('data-xmas-date') || '';
      raw = raw.toLowerCase().trim();
      if (raw === '12-24' || raw === 'eve') return 'eve';
      if (raw === '12-25' || raw === 'day') return 'day';
      const key = (typeof getEasternDateKey === 'function' ? getEasternDateKey(new Date()) : '') || '';
      if (/-12-24$/.test(key)) return 'eve';
      if (/-12-25$/.test(key)) return 'day';
      return 'standard';
    }

    // Random scene per page load; stays stable across repeated applyTheme() calls.
    function resolveXmasDayScene() {
      let q = '';
      try {
        if (typeof window !== 'undefined' && window.location && window.location.search) {
          q = new URLSearchParams(window.location.search).get('xmasScene') || '';
        }
      } catch (e) {}
      if (/^[1-4]$/.test(q)) return q;
      const existing = document.documentElement.getAttribute('data-xmas-day-scene') || '';
      if (/^[1-4]$/.test(existing)) return existing;
      return String(Math.floor(Math.random() * 4) + 1);
    }

    function xmasHolidayTeardown() {
      xmasHolidayTimers.forEach(clearTimeout);
      xmasPassTimers.forEach(clearTimeout);
      xmasHolidayTimers = [];
      xmasPassTimers = [];
      if (xmasHolidayInterval) {
        clearInterval(xmasHolidayInterval);
        xmasHolidayInterval = null;
      }
      document.querySelectorAll('.xmas-holiday').forEach(el => el.remove());
      document.querySelectorAll('.xmas-worker-react, .xmas-worker-peek').forEach(el => {
        el.classList.remove('xmas-worker-react', 'xmas-worker-peek');
      });
      document.querySelectorAll('.xmas-gift-popping, .xmas-gift-cascade-open').forEach(el => {
        el.classList.remove('xmas-gift-popping', 'xmas-gift-cascade-open');
      });
      document.documentElement.removeAttribute('data-xmas-mode');
      document.documentElement.removeAttribute('data-xmas-day-scene');
      if (document.body) document.body.removeAttribute('data-xmas-day-scene');
      xmasHolidayKey = '';
      xmasHolidayStarted = false;
    }

    function xmasWorkerCue(card, cls, ms, refX) {
      const workers = Array.from(card.querySelectorAll(':scope > .xmas-worker'));
      if (!workers.length) return;
      let pick = workers[Math.floor(Math.random() * workers.length)];
      if (typeof refX === 'number') {
        let best = Infinity;
        workers.forEach(w => {
          const r = w.getBoundingClientRect();
          const d = Math.abs(r.left + r.width / 2 - refX);
          if (d < best) { best = d; pick = w; }
        });
      }
      pick.classList.remove(cls);
      void pick.offsetWidth;
      pick.classList.add(cls);
      xmasLater(() => pick.classList.remove(cls), ms);
    }

    // Tiny particle burst: snowflakes + confetti + optional glint star
    function xmasBurst(parent, opts) {
      const box = document.createElement('span');
      box.className = 'xmas-burst';
      let html = '';
      const spread = opts.spread || 46;
      for (let i = 0; i < (opts.confetti || 0); i++) {
        const c = XMAS_BUFFALO_COLORS[i % 4];
        html += '<span class="xmas-confetti" style="--c:' + c + ';--dx:' + xmasRand(-spread, spread).toFixed(0) + 'px;--dy:' +
          (-xmasRand(26, 70)).toFixed(0) + 'px;--rot:' + xmasRand(-320, 320).toFixed(0) + 'deg;animation-delay:' + (i * 0.02).toFixed(2) + 's"></span>';
      }
      for (let i = 0; i < (opts.flakes || 0); i++) {
        html += '<span class="xmas-flake" style="--dx:' + xmasRand(-spread, spread).toFixed(0) + 'px;--dy:' +
          (-xmasRand(8, opts.flakeRise || 46)).toFixed(0) + 'px;animation-delay:' + (i * 0.03).toFixed(2) + 's"></span>';
      }
      if (opts.glint) html += '<span class="xmas-glint" style="--c:' + opts.glint + '"></span>';
      box.innerHTML = html;
      parent.appendChild(box);
      xmasLater(() => box.remove(), 2200);
    }

    // ---------------- Christmas Eve ----------------
    function xmasBisonSvg(tx, ty, lead, delay) {
      const O = XMAS_OUT;
      const nose = lead
        ? '<circle class="xmas-nose-glow" cx="86" cy="41.5" r="8.5" fill="#FF3B30" opacity="0.4"/><circle cx="86" cy="41.5" r="3.2" fill="#FF3B30" stroke="' + O + '" stroke-width="0.8"/>'
        : '';
      return '<g transform="translate(' + tx + ' ' + ty + ')"><g class="xmas-bison" style="animation-delay:' + delay + 's">' +
        '<path d="M10 28 C3 26 -2 30 -6 36" fill="none" stroke="' + O + '" stroke-width="4.4" stroke-linecap="round"/>' +
        '<path d="M10 28 C3 26 -2 30 -6 36" fill="none" stroke="#633C22" stroke-width="2.4" stroke-linecap="round"/>' +
        '<path d="M-5 34 C-9 36 -11 40 -7 43 C-4 41 -3 38 -5 34 Z" fill="#4A2E1B" stroke="' + O + '" stroke-width="0.9" stroke-linejoin="round"/>' +
        '<g class="xmas-bison-legs-b" style="animation-delay:' + delay + 's">' +
        '<path d="M16 36 L10 47 L15 55 L19 56 L17 47 L23 39 Z" fill="#362012" stroke="' + O + '" stroke-width="1" stroke-linejoin="round"/>' +
        '<path d="M23 37 L21 48 L29 57 L35 58 L31 53 L26 47 L29 39 Z" fill="#4A2E1B" stroke="' + O + '" stroke-width="1" stroke-linejoin="round"/></g>' +
        '<g class="xmas-bison-legs-a" style="animation-delay:' + delay + 's">' +
        '<path d="M51 39 C49 46 52 50 54 57 L60 57 L59 49 L59 40 Z" fill="#362012" stroke="' + O + '" stroke-width="1" stroke-linejoin="round"/>' +
        '<path d="M45 38 C43 46 46 51 47 57 L53 57 L53 49 C55 46 56 43 56 39 Z" fill="#4A2E1B" stroke="' + O + '" stroke-width="1" stroke-linejoin="round"/></g>' +
        '<path d="M8 31 C11 22 22 14 32 9 C42 4 53 4 62 11 C66 13 69 12 73 12 C83 12 91 20 91 31 C91 36 88 39 85 41 C84 44 81 45 77 44 C75 47 73 49 71 48 C70 46 71 44 70 42 C66 43 60 44 55 43 C46 41 37 40 31 42 C25 41 18 42 12 39 C8 37 7 34 8 31 Z" fill="#4A2E1B" stroke="' + O + '" stroke-width="1.2" stroke-linejoin="round"/>' +
        '<path d="M44 8 C54 7 63 12 69 15 C78 15 86 21 86 30 C82 35 73 37 64 38 C56 33 49 24 44 8 Z" fill="#633C22" opacity="0.72"/>' +
        '<path d="M56 17 q4 4 2 10 M62 19 q4 5 1 11 M68 23 q3 4 0 8" fill="none" stroke="#362012" stroke-width="1" stroke-linecap="round"/>' +
        '<path d="M58 14 C64 23 65 32 61 42" fill="none" stroke="#C60C30" stroke-width="2.6" stroke-linecap="round"/>' +
        '<circle cx="62" cy="42" r="2.1" fill="#FFB81C" stroke="' + O + '" stroke-width="0.8"/>' +
        '<ellipse cx="81" cy="34.5" rx="2.1" ry="2.4" fill="#F8FAFC" stroke="' + O + '" stroke-width="0.6" transform="rotate(-14 81 34.5)"/>' +
        nose + '</g></g>';
    }

    function xmasTrailParticles() {
      let out = '';
      const flake = 'M0 -3.2V3.2M-2.8 -1.6L2.8 1.6M-2.8 1.6L2.8 -1.6';
      const star = 'M0 -3.6 L1 -1 L3.6 0 L1 1 L0 3.6 L-1 1 L-3.6 0 L-1 -1Z';
      for (let i = 0; i < 20; i++) {
        const x = 18 + (i * 12.2) % 232;
        const y = 66 + ((i * 37) % 50);
        const delay = -((i * 0.37) % 1.9).toFixed(2);
        if (i % 2 === 0) {
          out += '<g transform="translate(' + x.toFixed(0) + ' ' + y + ')"><g class="xmas-trail-p" style="animation-delay:' + delay + 's">' +
            '<path d="' + flake + '" stroke="#E2F0FF" stroke-width="0.95" stroke-linecap="round" fill="none"/></g></g>';
        } else {
          const c = XMAS_BUFFALO_COLORS[(i >> 1) % 4];
          out += '<g transform="translate(' + x.toFixed(0) + ' ' + y + ')"><g class="xmas-trail-p xmas-trail-spark" style="animation-delay:' + delay + 's">' +
            '<circle r="5" fill="' + c + '" opacity="0.28"/><path d="' + star + '" fill="' + c + '" stroke="#fff" stroke-width="0.35"/></g></g>';
        }
      }
      return out;
    }

    function buildXmasSleighRig() {
      const O = XMAS_OUT;
      return '<svg viewBox="0 0 720 140" aria-hidden="true" focusable="false">' +
        '<g>' + xmasTrailParticles() + '</g>' +
        '<g fill="none" stroke="#FFB81C" stroke-width="1" stroke-linecap="round" opacity="0.85">' +
        '<path d="M367 87 Q430 74 458 100"/><path d="M367 87 Q470 66 560 100"/><path d="M367 87 Q520 58 662 100"/></g>' +
        xmasBisonSvg(396, 62, false, -0.34) +
        xmasBisonSvg(498, 62, false, -0.17) +
        xmasBisonSvg(600, 62, true, 0) +
        '<g transform="translate(262 40)">' +
        '<path d="M6 44 C-3 26 13 9 30 15 C43 21 41 36 39 44 Z" fill="#8a5a2b" stroke="' + O + '" stroke-width="1.2"/>' +
        '<path d="M21 15 q5 -8 11 -3" fill="none" stroke="#FFB81C" stroke-width="2.2" stroke-linecap="round"/>' +
        '<rect x="12" y="30" width="10" height="12" fill="#00338D" stroke="' + O + '" stroke-width="1"/><rect x="26" y="26" width="9" height="16" fill="#F15D22" stroke="' + O + '" stroke-width="1"/>' +
        '<g class="xmas-santa-wave"><line x1="66" y1="28" x2="55" y2="9" stroke="#d63b3b" stroke-width="5.5" stroke-linecap="round"/>' +
        '<circle cx="54" cy="7" r="3.3" fill="#f1f5f9" stroke="' + O + '" stroke-width="1"/></g>' +
        '<rect x="62" y="22" width="28" height="28" rx="9" fill="#d63b3b" stroke="' + O + '" stroke-width="1.2"/>' +
        '<line x1="86" y1="30" x2="104" y2="46" stroke="#d63b3b" stroke-width="5.5" stroke-linecap="round"/>' +
        '<circle cx="105" cy="47" r="3.2" fill="#f1f5f9" stroke="' + O + '" stroke-width="1"/>' +
        xmasHead(76, 14, '#d63b3b', '#f1f5f9') +
        '<path d="M68.5 16 C69 27 83 27 83.5 16 C80 20.5 72 20.5 68.5 16 Z" fill="#fff" stroke="' + O + '" stroke-width="1"/>' +
        '<path d="M4 44 L116 44 C118 66 104 74 84 74 L30 74 C12 74 4 62 4 44 Z" fill="#C60C30" stroke="' + O + '" stroke-width="1.2"/>' +
        '<path d="M10 53 L110 53" stroke="#F1F5F9" stroke-width="2.6" stroke-linecap="round"/>' +
        '<path d="M12 61 L108 61" stroke="#00338D" stroke-width="4.4" stroke-linecap="round"/>' +
        '<path d="M4 44 L116 44" stroke="#FFB81C" stroke-width="3.6" stroke-linecap="round"/>' +
        '<path d="M116 44 C128 44 132 34 124 28" fill="none" stroke="#FFB81C" stroke-width="3.4" stroke-linecap="round"/>' +
        '<path d="M-2 78 C-2 85 8 85 14 83 L112 83 C130 83 134 70 126 63" fill="none" stroke="#FFB81C" stroke-width="3.2" stroke-linecap="round"/>' +
        '<path d="M30 74 V83 M90 74 V83" stroke="#FFB81C" stroke-width="2.4" stroke-linecap="round"/>' +
        '</g></svg>';
    }

    function xmasSpawnDrop(card, gift, dx, leftPct, fall, workerRefX) {
      const wrap = document.createElement('div');
      wrap.className = 'xmas-decor xmas-holiday xmas-drop-wrap';
      wrap.setAttribute('aria-hidden', 'true');
      const spins = [540, -420, 720, -600, 480];
      const rests = [-6, 5, -3, 7, 4];
      const idx = XMAS_GIFTS.indexOf(gift);
      const spin = spins[idx % 5] * xmasRand(0.9, 1.1);
      const spinDur = (0.85 + (idx % 5) * 0.06).toFixed(2);
      wrap.style.cssText = 'left:' + leftPct.toFixed(1) + '%;--dx:' + dx.toFixed(0) + 'px;--fall:' + fall.toFixed(0) +
        'px;--spin:' + spin.toFixed(0) + 'deg;--rest:' + rests[idx % 5] + 'deg;--spin-dur:' + spinDur + 's';
      wrap.innerHTML =
        '<div class="xmas-drop-x"><div class="xmas-drop-y">' +
        '<svg class="xmas-drop-ribbon" viewBox="0 0 38 18" width="38" height="18" aria-hidden="true" focusable="false"><path d="M38 9 C30 1 24 17 16 9 S6 5 0 11" fill="none" stroke="' + gift.spark + '" stroke-width="2.6" stroke-linecap="round"/>' +
        '<path d="M38 9 C30 1 24 17 16 9 S6 5 0 11" fill="none" stroke="#F1F5F9" stroke-width="0.9" stroke-linecap="round" stroke-dasharray="3 4"/></svg>' +
        '<div class="xmas-drop-spin" style="left:' + (-gift.w / 2) + 'px;width:' + gift.w + 'px;height:' + gift.h + 'px">' + xmasGiftSvg(gift) + '</div>' +
        '</div></div>';
      card.appendChild(wrap);
      // Impact: squash + bounce is CSS; puff + glint + worker cameo fire at touchdown
      xmasPassLater(() => {
        xmasBurst(wrap, { flakes: 4, flakeRise: 26, spread: 22, glint: gift.spark });
        xmasWorkerCue(card, 'xmas-worker-react', 1900, workerRefX);
      }, 1050);
      xmasPassLater(() => wrap.remove(), 5300);
    }

    function runXmasEvePass() {
      const layer = document.getElementById('xmas-eve-sleigh-layer');
      if (!layer || (typeof document !== 'undefined' && document.hidden)) return;
      const rig = layer.querySelector('.xmas-sleigh-rig');
      if (!rig) return;
      xmasPassTimers.forEach(clearTimeout);
      xmasPassTimers = [];
      document.querySelectorAll('.xmas-drop-wrap').forEach(el => el.remove());
      rig.classList.remove('is-flying');
      void rig.offsetWidth;
      rig.classList.add('is-flying');

      const T = 9000;
      const FALL = 1050;
      const vw = window.innerWidth;
      const rigW = rig.offsetWidth || 720;
      const santaOff = rigW * (330 / 720);
      const speed = (vw + rigW) / T; // px per ms
      const santaX = t => -rigW + santaOff + speed * t;

      const cards = Array.from(document.querySelectorAll('.card')).filter(c => {
        const cardTeamTheme = c.getAttribute('data-team-theme');
        if (cardTeamTheme && cardTeamTheme !== 'christmas') return false;
        const r = c.getBoundingClientRect();
        return r.width > 40 && r.height > 40 && r.bottom > 60 && r.top < window.innerHeight - 40 && r.right > 0 && r.left < vw;
      }).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left || a.getBoundingClientRect().top - b.getBoundingClientRect().top);

      cards.slice(0, 4).forEach((card, i) => {
        const r = card.getBoundingClientRect();
        const landFrac = xmasRand(0.3, 0.7);
        const landXEst = Math.min(vw - 30, Math.max(30, r.left + r.width * landFrac));
        let t = (landXEst - speed * FALL + rigW - santaOff) / speed;
        t = Math.min(T - 600, Math.max(500, t)) + i * 160;
        const gift = XMAS_GIFTS[xmasGiftCursor++ % XMAS_GIFTS.length];
        xmasPassLater(() => {
          if (!document.body || !document.body.contains(card)) return;
          const rNow = card.getBoundingClientRect();
          const curVw = window.innerWidth;
          if (rNow.width <= 40 || rNow.height <= 40 || rNow.bottom <= 60 || rNow.top >= window.innerHeight - 40 || rNow.right <= 0 || rNow.left >= curVw) {
            return;
          }
          const landX = Math.min(curVw - 30, Math.max(30, rNow.left + rNow.width * landFrac));
          const dx = Math.max(40, landX - santaX(t));
          const leftPct = Math.min(88, Math.max(12, ((landX - rNow.left) / rNow.width) * 100));
          const fall = Math.max(90, rNow.top - 55);
          xmasSpawnDrop(card, gift, dx, leftPct, fall, landX);
        }, t);
      });
    }

    function xmasEnsureEve() {
      if (xmasPrefersReducedMotion()) return;
      if (!document.getElementById('xmas-eve-sleigh-layer')) {
        const layer = document.createElement('div');
        layer.id = 'xmas-eve-sleigh-layer';
        layer.className = 'xmas-decor xmas-holiday xmas-eve-sleigh-layer';
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = '<div class="xmas-sleigh-rig">' + buildXmasSleighRig() + '</div>';
        document.body.appendChild(layer);
      }
      if (!xmasHolidayStarted) {
        xmasHolidayStarted = true;
        xmasLater(runXmasEvePass, 1200);
        xmasHolidayInterval = setInterval(() => { if (!document.hidden) runXmasEvePass(); }, 16000);
      }
    }

    // ---------------- Christmas Day ----------------
    const XMAS_GIFT_SLOTS = {
      1: [40],
      2: [22, 66],
      3: [20, 52, 82],
      5: [14, 30, 52, 70, 86]
    };

    function xmasBuildSanta() {
      const O = XMAS_OUT;
      return '<svg viewBox="0 0 96 84" width="96" height="84" aria-hidden="true" focusable="false">' +
        '<rect x="24" y="40" width="48" height="46" rx="16" fill="#d63b3b" stroke="' + O + '" stroke-width="1.2"/>' +
        '<rect x="26" y="38" width="44" height="7" rx="3.5" fill="#f1f5f9" stroke="' + O + '" stroke-width="1"/>' +
        '<line x1="28" y1="52" x2="21" y2="51" stroke="#d63b3b" stroke-width="5.5" stroke-linecap="round"/>' +
        '<rect x="13" y="44" width="9" height="9" rx="1.6" fill="#f1f5f9" stroke="' + O + '" stroke-width="1"/>' +
        '<path d="M13 47 q-4.4 1.6 0 5" fill="none" stroke="' + O + '" stroke-width="1.2" stroke-linecap="round"/>' +
        '<path class="xmas-steam" d="M16.5 42 q-3 -4 0 -7 q3 -3 0 -7" fill="none" stroke="#E2F0FF" stroke-width="1.1" stroke-linecap="round"/>' +
        '<path class="xmas-steam xmas-steam-2" d="M20 42 q-3 -4 0 -7 q3 -3 0 -7" fill="none" stroke="#E2F0FF" stroke-width="1.1" stroke-linecap="round"/>' +
        xmasHead(48, 27, '#d63b3b', '#f1f5f9') +
        '<path d="M39.5 29 C40 41 56 41 56.5 29 C53 33.5 43 33.5 39.5 29 Z" fill="#fff" stroke="' + O + '" stroke-width="1"/>' +
        '<g class="xmas-santa-hand"><line x1="68" y1="50" x2="84" y2="31" stroke="#d63b3b" stroke-width="5.5" stroke-linecap="round"/>' +
        '<circle cx="85.5" cy="29" r="3.4" fill="#f1f5f9" stroke="' + O + '" stroke-width="1"/></g>' +
        '<path d="M2 84 C12 73 30 71 48 75 C66 71 84 73 94 84 Z" fill="#F4F9FF"/>' +
        '<path d="M2 84 C12 76 26 76 40 79 C58 76 80 77 94 84 Z" fill="#B7D5EE" opacity="0.72"/></svg>';
    }

    function xmasEnsureDay(scene) {
      const cards = Array.from(document.querySelectorAll('.card')).filter(c => {
        const cardTeamTheme = c.getAttribute('data-team-theme');
        if (cardTeamTheme && cardTeamTheme !== 'christmas') return false;
        const r = c.getBoundingClientRect();
        return r.width > 40 && r.height > 40;
      }).slice(0, 3);
      const n = cards.length;
      if (!n) return;
      const counts = n === 1 ? [5] : n === 2 ? [3, 2] : [2, 2, 1];
      let offset = 0;
      cards.forEach((card, ci) => {
        const count = counts[ci];
        if (!card.querySelector(':scope > .xmas-day-gifts')) {
          const box = document.createElement('div');
          box.className = 'xmas-decor xmas-holiday xmas-day-gifts';
          box.setAttribute('aria-hidden', 'true');
          const slots = XMAS_GIFT_SLOTS[count] || XMAS_GIFT_SLOTS[2];
          const tilts = [-2, 1.5, -1, 2.2, -1.6];
          let html = '';
          for (let k = 0; k < count; k++) {
            const g = XMAS_GIFTS[(offset + k) % XMAS_GIFTS.length];
            html += '<div class="xmas-perched-gift" data-gift="' + g.id + '" data-team="' + g.team + '" data-spark="' + g.spark +
              '" style="left:' + slots[k] + '%;--tilt:' + tilts[(offset + k) % 5] + 'deg"><div class="xmas-perched-inner">' + xmasGiftSvg(g) + '</div></div>';
          }
          const sparkCols = ['#FFB81C', '#F15D22', '#00338D', '#C60C30'];
          for (let s = 0; s < 3; s++) {
            html += '<span class="xmas-day-sparkle" style="left:' + (12 + s * 38 + (ci * 7) % 11) + '%;--c:' + sparkCols[(ci + s) % 4] +
              ';animation-delay:' + (-(ci * 4 + s * 5.3)).toFixed(1) + 's"></span>';
          }
          box.innerHTML = html;
          card.appendChild(box);
        }
        offset += count;
      });
      if (scene === '3') {
        const existingSanta = document.querySelector('.xmas-santa-checkin');
        const existingHost = existingSanta ? existingSanta.closest('.card') : null;
        const existingRect = existingHost ? existingHost.getBoundingClientRect() : null;
        const existingVisible = Boolean(existingRect && existingRect.width > 40 && existingRect.height > 40);
        if (!existingVisible) {
          if (existingSanta) existingSanta.remove();
          const billsCard = document.getElementById('bills-card');
          const first = billsCard && cards.indexOf(billsCard) !== -1 ? billsCard : cards[0];
          const santa = document.createElement('div');
          santa.className = 'xmas-decor xmas-holiday xmas-santa-checkin';
          santa.setAttribute('aria-hidden', 'true');
          santa.innerHTML = xmasBuildSanta();
          first.appendChild(santa);
        }
      }
    }

    function runXmasDayEffect() {
      if (typeof document === 'undefined' || document.hidden) return;
      const scene = document.documentElement.getAttribute('data-xmas-day-scene');
      if (scene !== '1' && scene !== '4') return;
      const gifts = Array.from(document.querySelectorAll('.xmas-perched-gift')).filter(g => {
        const r = g.getBoundingClientRect();
        return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && !g.classList.contains('xmas-gift-popping') && !g.classList.contains('xmas-gift-cascade-open');
      });
      if (!gifts.length) return;
      const pool = gifts.length > 1
        ? gifts.filter(g => g.getAttribute('data-gift') !== xmasLastDayGift)
        : gifts;
      const choices = pool.length ? pool : gifts;
      const gift = choices[Math.floor(Math.random() * choices.length)];
      xmasLastDayGift = gift.getAttribute('data-gift') || '';
      const card = gift.closest('.card');
      const refX = gift.getBoundingClientRect().left;
      if (scene === '1') {
        gift.classList.add('xmas-gift-popping');
        xmasLater(() => xmasBurst(gift, { confetti: 12, flakes: 7, spread: 52 }), 520);
        if (card) xmasWorkerCue(card, 'xmas-worker-peek', 2300, refX);
        xmasLater(() => gift.classList.remove('xmas-gift-popping'), 2400);
      } else {
        gift.classList.add('xmas-gift-cascade-open');
        const star = document.createElement('span');
        star.className = 'xmas-star-rise';
        star.style.setProperty('--c', gift.getAttribute('data-spark') || '#FFB81C');
        xmasLater(() => gift.appendChild(star), 700);
        xmasLater(() => { star.remove(); gift.classList.remove('xmas-gift-cascade-open'); }, 4300);
      }
    }

    function xmasStartDayTimers(scene) {
      if (xmasHolidayStarted || xmasPrefersReducedMotion()) { xmasHolidayStarted = true; return; }
      xmasHolidayStarted = true;
      if (scene === '1') {
        const loop = () => { runXmasDayEffect(); xmasLater(loop, xmasRand(5000, 8000)); };
        xmasLater(loop, 1800);
      } else if (scene === '4') {
        const loop = () => { runXmasDayEffect(); xmasLater(loop, xmasRand(5000, 8000)); };
        xmasLater(loop, 1800);
      }
    }

    function syncXmasHoliday(active) {
      if (typeof document === 'undefined' || !document.body) return;
      const root = document.documentElement;
      const mode = active ? resolveXmasHolidayMode() : 'standard';
      if (mode === 'standard') {
        if (xmasHolidayKey) xmasHolidayTeardown();
        return;
      }
      const scene = mode === 'day' ? resolveXmasDayScene() : '';
      const key = mode + ':' + scene;
      if (key !== xmasHolidayKey) {
        xmasHolidayTeardown();
        xmasHolidayKey = key;
        root.setAttribute('data-xmas-mode', mode);
        if (scene) {
          root.setAttribute('data-xmas-day-scene', scene);
          document.body.setAttribute('data-xmas-day-scene', scene);
        }
      }
      if (mode === 'eve') {
        xmasEnsureEve();
      } else {
        xmasEnsureDay(scene);
        xmasStartDayTimers(scene);
        if (!xmasTabListenerBound) {
          xmasTabListenerBound = true;
          document.addEventListener('click', e => {
            if (xmasHolidayKey.indexOf('day:') === 0 && e.target && e.target.closest && e.target.closest('.tab-btn')) {
              xmasLater(() => xmasEnsureDay(document.documentElement.getAttribute('data-xmas-day-scene')), 300);
            }
          });
        }
      }
    }

    if (typeof window !== 'undefined') {
      // Preview / QA helpers
      window.triggerXmasEvePass = runXmasEvePass;
      window.triggerXmasDayEffect = runXmasDayEffect;
    }

    if (typeof document !== 'undefined') {
      const rootEl = document.documentElement;
      const bakedTheme = (rootEl.getAttribute('data-theme') || '').toLowerCase().trim();
      const bakedGlobal = (rootEl.getAttribute('data-global-theme') || '').toLowerCase().trim();
      const initialGlobal = VALID_THEMES.includes(bakedGlobal)
        ? bakedGlobal
        : (VALID_THEMES.includes(bakedTheme) ? bakedTheme : 'regular');
      const path = (typeof window !== 'undefined' && window.location) ? (window.location.pathname || '').toLowerCase() : '';
      const isBillsPath = /(?:^|\/)bills(?:\.html)?\/?$/.test(path);
      const isSabresPath = /(?:^|\/)sabres(?:\.html)?\/?$/.test(path);
      const isBanditsPath = /(?:^|\/)bandits(?:\.html)?\/?$/.test(path);
      const hasBakedOverride = Boolean(bakedTheme && bakedTheme !== initialGlobal);
      const initialBills = (isBillsPath && hasBakedOverride && VALID_BILLS_OVERRIDES.includes(bakedTheme)) ? bakedTheme : null;
      const initialSabres = (isSabresPath && hasBakedOverride && VALID_SABRES_OVERRIDES.includes(bakedTheme)) ? bakedTheme : null;
      const initialBandits = (isBanditsPath && hasBakedOverride && VALID_BANDITS_OVERRIDES.includes(bakedTheme)) ? bakedTheme : null;
      applyTheme(initialGlobal, initialBills, initialSabres, null, initialBandits);
    }

    // WAI-ARIA Accessible Tab Switching & URL Hash Deep-Linking
    const VALID_TAB_IDS = ['intel', 'rooting', 'radar', 'schedule', 'uniforms'];

    function switchTab(tabId, focusTab = false) {
      if (!VALID_TAB_IDS.includes(tabId)) return;
      const targetBtn = document.getElementById(`tab-btn-${tabId}`);
      if (!targetBtn) return;

      document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active');
        btn.setAttribute('aria-selected', 'false');
        btn.setAttribute('tabindex', '-1');
      });
      targetBtn.classList.add('active');
      targetBtn.setAttribute('aria-selected', 'true');
      targetBtn.setAttribute('tabindex', '0');
      if (focusTab) targetBtn.focus();

      runAfterNextPaint(() => {
        document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
        const targetTab = document.getElementById(`tab-${tabId}`);
        if (targetTab) targetTab.classList.add('active');
        if (tabId === 'uniforms' && typeof window !== 'undefined' && window.BillsUniforms && typeof window.BillsUniforms.ensureLoaded === 'function') {
          window.BillsUniforms.ensureLoaded();
        }
        if (xmasHolidayKey && xmasHolidayKey.indexOf('day:') === 0) {
          const dayScene = document.documentElement.getAttribute('data-xmas-day-scene');
          if (dayScene) xmasEnsureDay(dayScene);
        }

        try {
          if (typeof window !== 'undefined' && window.history && window.history.replaceState) {
            const targetHash = `#${tabId}`;
            if (window.location.hash !== targetHash) {
              window.history.replaceState(null, '', targetHash);
            }
          }
        } catch (e) {}

        try {
          if (typeof window !== 'undefined' && window.umami && typeof window.umami.track === 'function') {
            window.umami.track('tab_switch', { tab: tabId });
          }
        } catch (e) {}
      });
    }

    function initAccessibleTabs() {
      const tablist = document.querySelector('[role="tablist"]');
      if (tablist && !tablist.dataset.a11yBound) {
        tablist.dataset.a11yBound = 'true';
        tablist.addEventListener('keydown', (e) => {
          const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
          if (tabs.length === 0) return;
          const currentIndex = tabs.findIndex(t => t.classList.contains('active') || t.getAttribute('aria-selected') === 'true');
          let nextIndex = -1;

          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            nextIndex = (currentIndex + 1) % tabs.length;
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
          } else if (e.key === 'Home') {
            nextIndex = 0;
          } else if (e.key === 'End') {
            nextIndex = tabs.length - 1;
          }

          if (nextIndex !== -1) {
            e.preventDefault();
            const targetBtn = tabs[nextIndex];
            const tabId = (targetBtn.id || '').replace('tab-btn-', '');
            if (tabId) switchTab(tabId, true);
          }
        });
      }

      const rawHash = (window.location.hash || '').replace(/^#/, '').toLowerCase();
      if (VALID_TAB_IDS.includes(rawHash)) {
        switchTab(rawHash, false);
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('DOMContentLoaded', initAccessibleTabs);
      window.addEventListener('hashchange', () => {
        const rawHash = (window.location.hash || '').replace(/^#/, '').toLowerCase();
        if (VALID_TAB_IDS.includes(rawHash)) {
          switchTab(rawHash, false);
        }
      });
    }

    // Accessible Slate Filter Toggle
    let currentSlateFilter = 'all';

    function setSlateFilter(filter, gridId) {
      currentSlateFilter = filter;
      document.querySelectorAll('.slate-filter-btn').forEach(btn => {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
      });
      const activeBtn = document.getElementById(`filter-btn-${filter}`);
      if (activeBtn) {
        activeBtn.classList.add('active');
        activeBtn.setAttribute('aria-pressed', 'true');
      }
      runAfterNextPaint(() => {
        const grid = gridId
          ? document.getElementById(gridId)
          : (document.getElementById('bills-scoreboard-grid') || document.getElementById('sabres-scoreboard-grid') || document.getElementById('bandits-scoreboard-grid'));
        if (grid) grid.setAttribute('data-filter', filter);
      });
    }

    // Tale of the Tape: Parse rank or numeric metric value and highlight the statistical leader
    function compareEfficiencyRow(bufValStr, oppValStr, metricName) {
      const bStr = String(bufValStr || '');
      const oStr = String(oppValStr || '');
      const rankRegex = /\((\d+)(?:st|nd|rd|th)\)/i;
      const bRankMatch = bStr.match(rankRegex);
      const oRankMatch = oStr.match(rankRegex);

      if (bRankMatch && oRankMatch) {
        const bRank = parseInt(bRankMatch[1], 10);
        const oRank = parseInt(oRankMatch[1], 10);
        if (bRank < oRank) return 'buf';
        if (oRank < bRank) return 'opp';
        return 'tie';
      }

      // Support W-L record comparisons (e.g. "4-1" vs "2-3")
      const wlRegex = /^(\d+)-(\d+)(?:\s|$)/;
      const bWlMatch = bStr.match(wlRegex);
      const oWlMatch = oStr.match(wlRegex);
      if (bWlMatch && oWlMatch) {
        const bW = parseInt(bWlMatch[1], 10);
        const bL = parseInt(bWlMatch[2], 10);
        const oW = parseInt(oWlMatch[1], 10);
        const oL = parseInt(oWlMatch[2], 10);
        const bTot = bW + bL;
        const oTot = oW + oL;
        if (bTot === 0 && oTot === 0) return 'tie';
        const bPct = bTot > 0 ? bW / bTot : 0;
        const oPct = oTot > 0 ? oW / oTot : 0;
        if (bPct > oPct) return 'buf';
        if (oPct > bPct) return 'opp';
        if (bW > oW) return 'buf';
        if (oW > bW) return 'opp';
        return 'tie';
      }

      const numRegex = /([+-]?\d+(?:\.\d+)?)/;
      const bNumMatch = bStr.match(numRegex);
      const oNumMatch = oStr.match(numRegex);
      if (bNumMatch && oNumMatch) {
        const bNum = parseFloat(bNumMatch[1]);
        const oNum = parseFloat(oNumMatch[1]);
        const mLower = String(metricName || '').toLowerCase();
        const lowerIsBetter = mLower.includes('against') || mLower.includes('allowed') || mLower.includes('ga/gp') || mLower.includes('standings');
        if (lowerIsBetter) {
          if (bNum < oNum) return 'buf';
          if (oNum < bNum) return 'opp';
        } else {
          if (bNum > oNum) return 'buf';
          if (oNum > bNum) return 'opp';
        }
      }
      return 'tie';
    }

    function renderEfficiencyRows(efficiencyData, teamKey = 'bills') {
      if (!Array.isArray(efficiencyData) || efficiencyData.length === 0) return '';
      return efficiencyData.map(row => {
        const bufVal = row[teamKey] ?? row.bills ?? row.sabres ?? row.bandits ?? '--';
        const oppVal = row.opp ?? '--';
        const winner = compareEfficiencyRow(bufVal, oppVal, row.metric);

        const bufClass = winner === 'buf'
          ? 'intel-col-buf intel-edge-win'
          : (winner === 'opp' ? 'intel-col-buf intel-col-trailing' : 'intel-col-buf');
        const oppClass = winner === 'opp'
          ? 'intel-col-opp intel-edge-win'
          : (winner === 'buf' ? 'intel-col-opp intel-col-trailing' : 'intel-col-opp');

        const bufBadge = winner === 'buf' ? ' <span class="intel-edge-badge" title="Statistical Edge">EDGE</span>' : '';
        const oppBadge = winner === 'opp' ? ' <span class="intel-edge-badge" title="Statistical Edge">EDGE</span>' : '';

        return `
          <tr>
            <td class="intel-col-metric">${row.metric}</td>
            <td class="${bufClass}">${bufVal}${bufBadge}</td>
            <td class="${oppClass}">${oppVal}${oppBadge}</td>
          </tr>
        `;
      }).join('');
    }

    // Format PlayoffStatus odds where 0.5 encodes "<1%" and 99.5 encodes ">99%"
    function formatOddsPct(val) {
      if (val === null || val === undefined || val === '' || Number.isNaN(Number(val))) return '--%';
      const num = Number(val);
      if (num > 0 && num < 1) return '<1%';
      if (num > 99 && num < 100) return '>99%';
      return `${num}%`;
    }

    // Proportional Seeding Distribution Bars
    function renderSeedDistribution(seedDistribution, fillClass = 'dist-fill-bills') {
      if (!Array.isArray(seedDistribution) || seedDistribution.length === 0) return '';
      const pcts = seedDistribution.map(d => Number(d.pct) || 0);
      const maxPct = Math.max(...pcts, 0);
      const scaleDenom = Math.max(maxPct, 25);

      return seedDistribution.map(item => {
        const pct = Number(item.pct) || 0;
        const scaledWidth = pct > 0
          ? Math.max(4, Math.min(100, Math.round((pct / scaleDenom) * 100)))
          : 0;
        const isLeader = maxPct > 0 && pct === maxPct;
        return `
          <div class="dist-row${isLeader ? ' dist-row-leader' : ''}">
            <span class="dist-name">${item.seed}</span>
            <div class="dist-track">
              <div class="${fillClass}" style="width: ${scaledWidth}%"></div>
            </div>
            <span class="dist-pct">${formatOddsPct(pct)}</span>
          </div>
        `;
      }).join('');
    }

    // Verify whether a live scoreboard feed event actually corresponds to the target scheduled game
    function isSameTeamGame(event, targetGame, homeTeamAbbr = 'BUF') {
      if (!event || !targetGame) return false;
      const comp = event.competitions?.[0];
      if (!comp) return false;

      const buf = comp.competitors?.find(c => {
        const abbrev = (c.team?.abbreviation || '').toUpperCase();
        const id = String(c.team?.id || '');
        const name = (c.team?.displayName || '').toLowerCase();
        return abbrev === homeTeamAbbr.toUpperCase() || id === '2' || name.includes('buffalo');
      });
      const opp = comp.competitors?.find(c => c !== buf);
      if (!buf || !opp) return false;

      // 1. Date proximity check: if both event and targetGame provide date information, verify they are within 48 hours
      const evDateStr = event.date || comp.date;
      const targetDateStr = targetGame.isoTime;
      if (evDateStr && targetDateStr) {
        const evTime = new Date(evDateStr).getTime();
        const targetTime = new Date(targetDateStr).getTime();
        if (!isNaN(evTime) && !isNaN(targetTime)) {
          const diffHours = Math.abs(evTime - targetTime) / (1000 * 60 * 60);
          if (diffHours > 48) {
            return false;
          }
        }
      }

      // 2. Opponent check
      const targetOpp = (targetGame.oppShortName || targetGame.opponent || '').toLowerCase().replace(/^(vs\.?|@|at)\s*/i, '').trim();
      const oppId = String(targetGame.oppId || '');
      const evOppId = String(opp.team?.id || opp.id || '');

      if (oppId && evOppId && oppId === evOppId) {
        return true;
      }

      const evOppDisplay = (opp.team?.displayName || '').toLowerCase().trim();
      const evOppShort = (opp.team?.shortDisplayName || '').toLowerCase().trim();
      const evOppName = (opp.team?.name || '').toLowerCase().trim();
      const evOppAbbr = (opp.team?.abbreviation || '').toLowerCase().trim();

      if (!targetOpp) return false;

      const matches = evOppDisplay.includes(targetOpp) ||
        targetOpp.includes(evOppDisplay) ||
        evOppShort.includes(targetOpp) ||
        targetOpp.includes(evOppShort) ||
        evOppName.includes(targetOpp) ||
        targetOpp.includes(evOppName) ||
        (evOppAbbr && (evOppAbbr === targetOpp || targetOpp.includes(evOppAbbr)));

      return Boolean(matches);
    }

    // Format any Date or ISO timestamp into YYYY-MM-DD in America/New_York (handles EST/EDT)
    function getEasternDateKey(input) {
      try {
        const d = input instanceof Date ? input : new Date(input);
        if (isNaN(d.getTime())) return null;
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).formatToParts(d);
        const y = parts.find(p => p.type === 'year')?.value;
        const m = parts.find(p => p.type === 'month')?.value;
        const day = parts.find(p => p.type === 'day')?.value;
        return (y && m && day) ? `${y}-${m}-${day}` : null;
      } catch (e) {
        return null;
      }
    }

    // Keep completed game results until Midnight Eastern Time of game day, then expire to next game
    function isGameResultExpiredEt(game, nowDate = new Date()) {
      if (!game || game.statusState === 'in') return false;
      const iso = resolveGameIso(game);
      if (!iso) return false;
      const gameEt = getEasternDateKey(iso);
      const todayEt = getEasternDateKey(nowDate);
      if (!gameEt || !todayEt || todayEt <= gameEt) return false;

      if (game.statusState === 'post') return true;
      const startMs = new Date(iso).getTime();
      if (!isNaN(startMs) && (nowDate.getTime() - startMs) > 4 * 3600 * 1000) {
        return true;
      }
      return false;
    }

    // Only allow live scoreboard 'post' events to override the hero card through 11:59:59 PM Eastern Time on game day
    function shouldDisplayLiveEvent(event, nowDate = new Date()) {
      if (!event) return false;
      const comp = event.competitions?.[0];
      const state = comp?.status?.type?.state;
      if (state === 'in') return true;
      if (state === 'post') {
        const evDate = event.date || comp?.date;
        if (!evDate) return true;
        const evEt = getEasternDateKey(evDate);
        const todayEt = getEasternDateKey(nowDate);
        return Boolean(evEt && todayEt && todayEt <= evEt);
      }
      return false;
    }

    // Resolve active hero game: keep completed results until Midnight Eastern Time, then flip to next scheduled game
    function resolveTeamNextGame(teamData, teamKind = 'bills', nowDate = new Date()) {
      if (!teamData || !teamData.nextGame) return teamData?.nextGame || null;
      if (!isGameResultExpiredEt(teamData.nextGame, nowDate)) {
        return teamData.nextGame;
      }

      if (teamData.upcomingGame && !isGameResultExpiredEt(teamData.upcomingGame, nowDate)) {
        return {
          ...teamData.nextGame,
          ...teamData.upcomingGame,
          statusState: teamData.upcomingGame.statusState || 'pre',
          bufScore: '',
          oppScore: '',
          liveScore: null
        };
      }

      if (Array.isArray(teamData.seasonSchedule)) {
        const nextSched = teamData.seasonSchedule.find(g => {
          if (!g || g.isBye || g.statusState === 'post') return false;
          const candidateIso = g.isoTime || g.date;
          return !isGameResultExpiredEt({ ...g, isoTime: candidateIso, statusState: g.statusState || 'pre' }, nowDate);
        });
        if (nextSched) {
          const iso = nextSched.isoTime || nextSched.date;
          const prefix = nextSched.isHome ? 'vs.' : '@';
          const oppDisplay = teamKind === 'bandits'
            ? (nextSched.opponent || nextSched.oppShortName || 'Opponent')
            : (nextSched.oppShortName || nextSched.opponent || 'Opponent');
          const gameTime = (nextSched.dayOfWeek && nextSched.dateFormatted && nextSched.timeFormatted)
            ? `${nextSched.dayOfWeek}, ${nextSched.dateFormatted} • ${nextSched.timeFormatted}`
            : (nextSched.gameTime || '');
          const bufHalf = (teamData.nextGame.matchupRecords || '').split(/\s+vs\.?\s+/i)[0];
          const matchupRecords = bufHalf
            ? `${bufHalf} vs. ${nextSched.oppShortName || nextSched.opponent || oppDisplay}`
            : '';

          return {
            ...teamData.nextGame,
            opponent: `${prefix} ${oppDisplay}`,
            oppShortName: nextSched.oppShortName || nextSched.opponent || teamData.nextGame.oppShortName,
            oppFullName: nextSched.opponent || nextSched.oppShortName || teamData.nextGame.oppFullName,
            oppId: nextSched.oppId || '',
            oppAbbrev: nextSched.oppAbbrev || '',
            isHome: Boolean(nextSched.isHome),
            gameTime,
            isoTime: iso,
            matchupRecords,
            broadcast: nextSched.broadcast || teamData.nextGame.broadcast,
            venue: nextSched.venue || teamData.nextGame.venue,
            uniforms: nextSched.uniforms ? { week: nextSched.week, ...nextSched.uniforms } : teamData.nextGame.uniforms,
            statusState: 'pre',
            statusDetail: gameTime || 'Scheduled',
            bufScore: '',
            oppScore: '',
            liveScore: null
          };
        }
      }

      return teamData.nextGame;
    }

    function getMsUntilEasternMidnight(nowDate = new Date()) {
      try {
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York',
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        }).formatToParts(nowDate);
        const h = parseInt(parts.find(p => p.type === 'hour')?.value || '0', 10) % 24;
        const m = parseInt(parts.find(p => p.type === 'minute')?.value || '0', 10);
        const s = parseInt(parts.find(p => p.type === 'second')?.value || '0', 10);
        const elapsedMs = ((h * 3600) + (m * 60) + s) * 1000 + nowDate.getMilliseconds();
        const remainingMs = (24 * 3600 * 1000) - elapsedMs;
        return Math.max(1000, remainingMs + 750);
      } catch (e) {
        return 60 * 1000;
      }
    }

    let easternMidnightTimer = null;
    function scheduleEasternMidnightRollover(onRollover) {
      if (typeof onRollover !== 'function') return;
      if (easternMidnightTimer) clearTimeout(easternMidnightTimer);
      const waitMs = getMsUntilEasternMidnight(new Date());
      easternMidnightTimer = setTimeout(() => {
        try {
          onRollover();
        } finally {
          scheduleEasternMidnightRollover(onRollover);
        }
      }, waitMs);
    }

    if (typeof module !== 'undefined' && module.exports) {
      module.exports = {
        isSameTeamGame,
        resolveGameIso,
        getEasternDateKey,
        isGameResultExpiredEt,
        shouldDisplayLiveEvent,
        resolveTeamNextGame,
        getMsUntilEasternMidnight,
        startCountdown,
        stopCountdown,
        updateAllCountdowns,
        compareEfficiencyRow,
        renderEfficiencyRows,
        formatOddsPct,
        renderSeedDistribution,
        calculateLiveNllWinChance,
        applyTheme,
        switchTab,
        initAccessibleTabs,
        scheduleEasternMidnightRollover
      };
    }
