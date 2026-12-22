/* ==========================================================================
   ONE BUFFALO DASHBOARD — SHARED RUNTIME UTILITIES
   Shared across index.html, bills.html, and sabres.html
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
            if (el.textContent !== 'FINAL') {
              el.textContent = 'FINAL';
              el.style.color = '#fff';
            }
            if (labelEl) {
              labelEl.textContent = 'FINAL SCORE';
              labelEl.style.color = 'var(--text-muted)';
            }
          } else {
            if (el.innerHTML !== '<span class="live-dot"></span> LIVE NOW') {
              el.innerHTML = '<span class="live-dot"></span> LIVE NOW';
              el.style.color = '#10b981';
            }
            if (labelEl && labelEl.textContent !== 'LIVE GAME CLOCK') {
              labelEl.textContent = 'LIVE GAME CLOCK';
              labelEl.style.color = '#10b981';
            }
          }
          activeCountdowns.delete(id);
          continue;
        }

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
        if (el) el.style.color = '';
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
            const curYear = new Date().getFullYear();
            const timePart = parts[1].replace(/\s*ET$/, '');
            const offset = getEasternOffset(parts[0], curYear);
            const candidateStr = `${parts[0]}, ${curYear} ${timePart} ${offset}`;
            const candidate = new Date(candidateStr);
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
      'new-years': '#0a0907',
      'bandits-jersey': '#08080a',
      'goathead': '#060606',
      'heritage': '#051329',
      'red-helmet': '#060b14',
      'standing-buffalo': '#05101f',
      'cold-front': '#e2e8f0',
      'french-connection': '#051329'
    };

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
      const effectiveBills = targetBills || (
        targetGlobal === '90s-nostalgia' ? 'red-helmet' :
        targetGlobal === 'the-aud-era' ? 'standing-buffalo' :
        targetGlobal
      );

      const effectiveSabres = targetSabres || (
        targetGlobal === '90s-nostalgia' ? 'goathead' :
        targetGlobal === 'the-aud-era' ? 'french-connection' :
        targetGlobal
      );

      const effectiveBandits = targetBandits || targetGlobal;

      // Detect current page context
      const path = (typeof window !== 'undefined' && window.location) ? window.location.pathname : '';
      const isBillsHub = path.includes('bills.html') || document.body?.classList.contains('bills-theme');
      const isSabresHub = path.includes('sabres.html') || document.body?.classList.contains('sabres-theme');
      const isBanditsHub = path.includes('bandits.html') || document.body?.classList.contains('bandits-theme');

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
        if (typeof window !== 'undefined' && window.umami && typeof window.umami.track === 'function' && targetGlobal !== 'regular') {
          window.umami.track('theme_view', { theme: targetGlobal, bills: effectiveBills, sabres: effectiveSabres, bandits: effectiveBandits });
        }
      } catch (e) {}

      try {
        if (typeof syncWitchElement === 'function') {
          syncWitchElement(targetGlobal);
        }
        if (typeof syncThanksgivingTurkeyDrop === 'function') {
          syncThanksgivingTurkeyDrop(targetGlobal);
        }
        if (typeof syncChristmasDecorations === 'function') {
          syncChristmasDecorations(targetGlobal);
        }
      } catch (e) {}

      return {
        globalTheme: targetGlobal,
        billsTheme: effectiveBills,
        sabresTheme: effectiveSabres,
        banditsTheme: effectiveBandits
      };
    }

    function syncWitchElement(theme) {
      if (typeof document === 'undefined') return;
      const mount = () => {
        if (!document.body) return;
        const activeTheme = document.documentElement.getAttribute('data-global-theme') ||
          document.documentElement.getAttribute('data-theme') || theme;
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
        const activeTheme = document.documentElement.getAttribute('data-global-theme') ||
          document.documentElement.getAttribute('data-theme') || theme;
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
        const activeTheme = document.documentElement.getAttribute('data-global-theme') ||
          document.documentElement.getAttribute('data-theme') || theme;
        const isChristmas = document.documentElement.getAttribute('data-theme') === 'christmas' || activeTheme === 'christmas';
        if (!isChristmas) {
          if (xmasResizeObserver) {
            xmasResizeObserver.disconnect();
            xmasResizeObserver = null;
          }
          document.querySelectorAll('.xmas-decor').forEach(el => el.remove());
          return;
        }
        if (typeof ResizeObserver === 'function' && !xmasResizeObserver) {
          xmasResizeObserver = new ResizeObserver(entries => {
            entries.forEach(entry => syncXmasSideBulbs(entry.target));
          });
        }
        document.querySelectorAll('.card').forEach((card, index) => {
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
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mount, { once: true });
      } else {
        mount();
      }
    }

    if (typeof document !== 'undefined') {
      const initialTheme = document.documentElement.getAttribute('data-theme') || 'regular';
      applyTheme(initialTheme);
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
            <span class="dist-pct">${pct}%</span>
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
        renderSeedDistribution,
        calculateLiveNllWinChance
      };
    }
