// assets/bills-uniforms.js
// Client-side engine for the Buffalo Bills Uniform Tracker (V1):
// - Compact Next Game Uniform Matchup Strip (Matchup Intel tab)
// - Full switchable Uniforms tab (Timeframes, Reg/Playoffs, Exact Era vs Base Colors,
//   4-card Superstition KPIs, 4-mode Breakdown Table with expandable game logs,
//   vs. Opponent Uniforms + Team filter, and 2026 Special Wardrobe Tracker).
(function (global) {
  'use strict';

  const state = {
    data: null,
    loading: false,
    error: null,
    timeframe: 'allen',       // '2026' | 'allen' | 'modern' | 'all'
    gameType: 'all',          // 'all' | 'reg' | 'playoffs'
    grouping: 'exact',        // 'exact' | 'base'
    mode: 'combos',           // 'combos' | 'components' | 'style' | 'opponent'
    oppFilter: 'ALL',         // 'ALL' or team abbrev like 'MIA'
    expandedKey: null
  };

  function escHtml(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function formatPct(w, l, t) {
    const gp = w + l + t;
    if (!gp) return '.000';
    const pct = (w + 0.5 * t) / gp;
    return pct === 1 ? '1.000' : pct.toFixed(3).replace(/^0/, '');
  }

  function formatRec(w, l, t) {
    return `${w}-${l}${t > 0 ? `-${t}` : ''}`;
  }

  function baseColor(tok) {
    const t = (tok || 'white').toLowerCase();
    if (t === 'royal' || t === 'navy' || t === 'blue-charge' || t === 'blue') return 'blue';
    if (t === 'ice-white' || t === 'cold-front' || t === 'white') return 'white';
    if (t === 'silver' || t === 'gray') return 'gray';
    return t;
  }

  function niceColorName(tok) {
    const m = {
      royal: 'Royal Blue', navy: 'Navy', blue: 'Blue', 'blue-charge': 'Blue "Charge"',
      white: 'White', 'ice-white': 'Ice White', 'cold-front': 'Cold Front',
      red: 'Red', gray: 'Gray', silver: 'Silver', black: 'Black',
      green: 'Green', gold: 'Gold', orange: 'Orange', purple: 'Purple',
      teal: 'Teal', brown: 'Brown', tan: 'Tan', maroon: 'Maroon'
    };
    return m[tok] || (tok ? tok.charAt(0).toUpperCase() + tok.slice(1) : 'Unknown');
  }

  function getComboGroup(g, grouping) {
    if (!g.buf || !g.buf.j) return null;
    if (grouping === 'base') {
      const h = baseColor(g.buf.h);
      const j = baseColor(g.buf.j);
      const p = baseColor(g.buf.p);
      const hp = h === 'red' ? 'Red Helmet · ' : (h === 'blue' ? 'Blue Helmet · ' : (h === 'gray' ? 'Silver Helmet · ' : ''));
      const label = j === p ? `${hp}All ${niceColorName(j)}` : `${hp}${niceColorName(j)} on ${niceColorName(p)}`;
      return {
        key: `base:${h}|${j}|${p}`,
        label,
        kit: { h: g.buf.h, j: g.buf.j, p: g.buf.p, label }
      };
    }
    const key = `exact:${g.buf.h}|${g.buf.j}|${g.buf.p}`;
    return {
      key,
      label: g.buf.label || `${niceColorName(g.buf.j)} on ${niceColorName(g.buf.p)}`,
      kit: g.buf
    };
  }

  function getCurrentSeason(dataOverride) {
    const d = dataOverride || state.data;
    if (d && Number.isFinite(Number(d.currentSeason))) return Number(d.currentSeason);
    if (d && Array.isArray(d.games) && d.games.length > 0) {
      let maxSeason = 0;
      for (const g of d.games) {
        const s = Number(g.s);
        if (Number.isFinite(s) && s > maxSeason) maxSeason = s;
      }
      if (maxSeason > 0) return maxSeason;
    }
    return 2026;
  }

  function isCurrentSeasonTimeframe(tf, curSeason) {
    return tf === 'current' || tf === '2026' || tf === String(curSeason);
  }

  function getNextGameSeason(nextGame, u) {
    if (u && Number.isFinite(Number(u.season))) return Number(u.season);
    if (state.data) return getCurrentSeason(state.data);
    if (nextGame && nextGame.isoTime) {
      const dt = new Date(nextGame.isoTime);
      if (!isNaN(dt.getTime())) {
        const y = dt.getUTCFullYear();
        const m = dt.getUTCMonth() + 1;
        return m <= 3 ? y - 1 : y;
      }
    }
    return 2026;
  }

  function filterGames(games) {
    const curSeason = getCurrentSeason();
    return games.filter((g) => {
      if (!g.res || !g.buf || !g.buf.j) return false;
      if (isCurrentSeasonTimeframe(state.timeframe, curSeason) && g.s !== curSeason) return false;
      if (state.timeframe === 'allen' && g.s < 2018) return false;
      if (state.timeframe === 'modern' && g.s < 2011) return false;
      if (state.gameType === 'reg' && g.po) return false;
      if (state.gameType === 'playoffs' && !g.po) return false;
      if (state.mode === 'opponent' && state.oppFilter !== 'ALL' && g.opp !== state.oppFilter) return false;
      return true;
    });
  }

  function aggregateBucket(gamesList, keyFn) {
    const map = new Map();
    for (const g of gamesList) {
      const items = keyFn(g);
      if (!items) continue;
      const list = Array.isArray(items) ? items : [items];
      for (const item of list) {
        if (!item || !item.key) continue;
        if (!map.has(item.key)) {
          map.set(item.key, {
            key: item.key,
            label: item.label,
            sublabel: item.sublabel || '',
            kit: item.kit || null,
            isBillsKit: item.isBillsKit !== false,
            w: 0, l: 0, t: 0,
            ptsFor: 0, ptsAgainst: 0, scoredGames: 0,
            games: []
          });
        }
        const row = map.get(item.key);
        if (g.res === 'W') row.w++;
        else if (g.res === 'L') row.l++;
        else row.t++;
        if (typeof g.pts === 'number' && typeof g.oppPts === 'number') {
          row.ptsFor += g.pts;
          row.ptsAgainst += g.oppPts;
          row.scoredGames++;
        }
        row.games.push(g);
      }
    }

    const rows = Array.from(map.values()).map((r) => {
      const gp = r.w + r.l + r.t;
      const winPctNum = gp ? (r.w + 0.5 * r.t) / gp : 0;
      const ppg = r.scoredGames ? r.ptsFor / r.scoredGames : 0;
      const oppPpg = r.scoredGames ? r.ptsAgainst / r.scoredGames : 0;
      const diff = ppg - oppPpg;
      const last = r.games[r.games.length - 1] || null;

      // Active streak
      let streakType = null, streakLen = 0;
      for (let i = r.games.length - 1; i >= 0; i--) {
        const res = r.games[i].res;
        if (!streakType) { streakType = res; streakLen = 1; }
        else if (res === streakType) streakLen++;
        else break;
      }

      return { ...r, gp, winPctNum, ppg, oppPpg, diff, last, streakType, streakLen };
    });

    rows.sort((a, b) => (b.gp - a.gp) || (b.winPctNum - a.winPctNum));
    return rows;
  }

  function renderNextGameStrip(nextGame) {
    const wrap = document.getElementById('bills-intel-uniforms-wrap');
    if (!wrap) return;
    const u = nextGame && nextGame.uniforms;
    if (!u) {
      wrap.style.display = 'none';
      return;
    }
    wrap.style.display = '';

    const isTbd = u.status === 'tbd' || !u.buf;
    const statusLabel = u.status === 'confirmed'
      ? 'CONFIRMED'
      : u.status === 'expected'
        ? 'EXPECTED'
        : 'TBD • ANNOUNCED MID-WEEK';
    const statusClass = u.status === 'confirmed'
      ? 'uni-badge-confirmed'
      : u.status === 'expected'
        ? 'uni-badge-expected'
        : 'uni-badge-tbd';

    const bufSvg = global.UniformSVG ? global.UniformSVG.renderKit(u.buf, { size: 'md', isBills: true, tbd: isTbd }) : '';
    const oppSvg = global.UniformSVG ? global.UniformSVG.renderKit(u.opp, { size: 'md', isBills: false, tbd: !u.opp }) : '';

    const bufName = u.buf ? u.buf.label : 'Uniform TBD';
    const oppName = u.opp ? u.opp.label : 'Uniform TBD';
    const oppShort = u.oppName || nextGame.oppShortName || 'Opponent';

    let recordNote = 'Standard weekly combinations are typically confirmed Wed–Thu.';
    if (!isTbd && u.allenEraRecord) {
      const ar = u.allenEraRecord;
      const sr = u.seasonRecord;
      const seasonLabel = getNextGameSeason(nextGame, u);
      const seasonPart = sr && sr.gp > 0 ? ` • ${seasonLabel}: ${sr.text}` : '';
      recordNote = ar.gp > 0
        ? `Bills are <strong>${ar.text}</strong> (${ar.pct}%) in ${escHtml(bufName)} since 2018${seasonPart}`
        : `First time wearing ${escHtml(bufName)} in the Josh Allen era${seasonPart}`;
    }

    wrap.innerHTML = `
      <div class="uni-intel-card">
        <div class="uni-intel-header">
          <span class="uni-intel-title">Uniform Matchup • Week ${escHtml(u.week || '')}</span>
          <span class="uni-status-badge ${statusClass}">${statusLabel}</span>
        </div>
        <div class="uni-intel-body">
          <div class="uni-intel-team">
            ${bufSvg}
            <div class="uni-intel-team-meta">
              <span class="uni-intel-team-name">Buffalo Bills</span>
              <span class="uni-intel-combo-name">${escHtml(bufName)}</span>
            </div>
          </div>
          <span class="uni-intel-vs">VS</span>
          <div class="uni-intel-team uni-intel-team-opp">
            <div class="uni-intel-team-meta" style="text-align:right;">
              <span class="uni-intel-team-name">${escHtml(oppShort)}</span>
              <span class="uni-intel-combo-name">${escHtml(oppName)}</span>
            </div>
            ${oppSvg}
          </div>
        </div>
        <div class="uni-intel-footer">
          <span class="uni-intel-rec">${recordNote}</span>
          <button type="button" class="uni-intel-link" onclick="if (typeof switchTab === 'function') switchTab('uniforms'); BillsUniforms.ensureLoaded();">Full Tracker &rarr;</button>
        </div>
      </div>
    `;
  }

  function renderKpis(rows, totalGamesCount) {
    const kpiEl = document.getElementById('bills-uniforms-kpis');
    if (!kpiEl) return;

    if (!rows.length) {
      kpiEl.innerHTML = '<div class="uni-empty-note">No played games match the current filter.</div>';
      return;
    }

    // Pick a sensible min-games threshold that keeps at least 2 distinct rows when available.
    // For single-season view (<= 17 games), cap minSample at 2 so 1-1 combos aren't hidden behind 2-1 combos.
    const curSeason = getCurrentSeason();
    const maxMin = isCurrentSeasonTimeframe(state.timeframe, curSeason) ? 2 : 3;
    let minSample = 1;
    for (let cand = maxMin; cand >= 2; cand--) {
      if (rows.filter(r => r.gp >= cand).length >= 2) {
        minSample = cand;
        break;
      }
    }
    const eligible = rows.filter(r => r.gp >= minSample);

    const best = [...eligible].sort((a, b) => (b.winPctNum - a.winPctNum) || (b.diff - a.diff) || (b.gp - a.gp))[0];
    const worstCandidates = eligible.filter(r => r.key !== best.key);
    const worst = worstCandidates.length
      ? [...worstCandidates].sort((a, b) => (a.winPctNum - b.winPctNum) || (a.diff - b.diff) || (b.gp - a.gp))[0]
      : null;

    const hotStreak = [...rows].sort((a, b) => {
      const scoreA = (a.streakType === 'W' ? 100 : 0) + a.streakLen;
      const scoreB = (b.streakType === 'W' ? 100 : 0) + b.streakLen;
      return (scoreB - scoreA) || (b.gp - a.gp);
    })[0];
    const topScoring = [...eligible].filter(r => r.scoredGames > 0).sort((a, b) => (b.ppg - a.ppg) || (b.gp - a.gp))[0] || null;

    const sampleHint = minSample > 1 ? `Min ${minSample} GP` : 'All GP';
    const worstDiffStr = worst && worst.scoredGames > 0
      ? `${worst.diff >= 0 ? '+' : ''}${worst.diff.toFixed(1)} Diff`
      : '-- Diff';
    const worstValHtml = worst
      ? `<div class="stat-val uni-kpi-val" style="color:var(--uni-bad);">${formatRec(worst.w, worst.l, worst.t)}</div>
         <div class="uni-kpi-sub">${escHtml(worst.label)}</div>
         <div class="uni-kpi-meta">${formatPct(worst.w, worst.l, worst.t)} Win% • ${worstDiffStr}</div>`
      : `<div class="stat-val uni-kpi-val" style="color:var(--text-muted);">--</div>
         <div class="uni-kpi-sub">Single Look Only</div>
         <div class="uni-kpi-meta">${totalGamesCount} total ${totalGamesCount === 1 ? 'game' : 'games'}</div>`;

    const topScoringHtml = topScoring
      ? `<div class="stat-val uni-kpi-val" style="color:var(--accent-blue);">${topScoring.ppg.toFixed(1)} <span style="font-size:0.75rem;font-weight:700;">PPG</span></div>
         <div class="uni-kpi-sub">${escHtml(topScoring.label)}</div>
         <div class="uni-kpi-meta">${topScoring.diff >= 0 ? '+' : ''}${topScoring.diff.toFixed(1)} avg margin (${topScoring.gp} GP)</div>`
      : `<div class="stat-val uni-kpi-val" style="color:var(--text-muted);">--</div>
         <div class="uni-kpi-sub">No Scoring Data</div>
         <div class="uni-kpi-meta">${totalGamesCount} total ${totalGamesCount === 1 ? 'game' : 'games'}</div>`;

    kpiEl.innerHTML = `
      <div class="stat-box uni-kpi-card">
        <div class="stat-label">Best ("Blessed")</div>
        <div class="stat-val uni-kpi-val" style="color:var(--uni-good);">${formatRec(best.w, best.l, best.t)}</div>
        <div class="uni-kpi-sub">${escHtml(best.label)}</div>
        <div class="uni-kpi-meta">${formatPct(best.w, best.l, best.t)} Win% • ${sampleHint}</div>
      </div>
      <div class="stat-box uni-kpi-card">
        <div class="stat-label">Lowest Win %</div>
        ${worstValHtml}
      </div>
      <div class="stat-box uni-kpi-card">
        <div class="stat-label">Hottest Streak</div>
        <div class="stat-val uni-kpi-val" style="color:${hotStreak.streakType === 'W' ? 'var(--uni-streak)' : 'var(--uni-warn)'};">${hotStreak.streakType || '-'}${hotStreak.streakLen || 0}</div>
        <div class="uni-kpi-sub">${escHtml(hotStreak.label)}</div>
        <div class="uni-kpi-meta">Overall ${formatRec(hotStreak.w, hotStreak.l, hotStreak.t)}</div>
      </div>
      <div class="stat-box uni-kpi-card">
        <div class="stat-label">Highest Scoring</div>
        ${topScoringHtml}
      </div>
    `;
  }

  function buildRowsForMode(filtered) {
    if (state.mode === 'combos') {
      return aggregateBucket(filtered, (g) => {
        const grp = getComboGroup(g, state.grouping);
        return grp ? { key: grp.key, label: grp.label, kit: grp.kit, isBillsKit: true } : null;
      });
    }

    if (state.mode === 'components') {
      const compRows = aggregateBucket(filtered, (g) => {
        const h = state.grouping === 'base' ? baseColor(g.buf.h) : g.buf.h;
        const j = state.grouping === 'base' ? baseColor(g.buf.j) : g.buf.j;
        const p = state.grouping === 'base' ? baseColor(g.buf.p) : g.buf.p;
        return [
          { key: `comp:h:${h}`, label: `${niceColorName(h)} Helmet`, sublabel: 'Helmet', kit: { h: g.buf.h, j: 'tbd', p: 'tbd', label: `${niceColorName(h)} Helmet` } },
          { key: `comp:j:${j}`, label: `${niceColorName(j)} Jersey`, sublabel: 'Jersey', kit: { h: 'tbd', j: g.buf.j, p: 'tbd', label: `${niceColorName(j)} Jersey` } },
          { key: `comp:p:${p}`, label: `${niceColorName(p)} Pants`, sublabel: 'Pants', kit: { h: 'tbd', j: 'tbd', p: g.buf.p, label: `${niceColorName(p)} Pants` } }
        ];
      });
      const order = { Helmet: 0, Jersey: 1, Pants: 2 };
      compRows.sort((a, b) => (order[a.sublabel] - order[b.sublabel]) || (b.gp - a.gp) || (b.winPctNum - a.winPctNum));
      return compRows;
    }

    if (state.mode === 'style') {
      return aggregateBucket(filtered, (g) => {
        const tags = g.buf.tags || [];
        const items = [];
        const jBase = baseColor(g.buf.j);
        const pBase = baseColor(g.buf.p);
        if (jBase === pBase) {
          items.push({ key: 'style:mono', label: 'Monochrome (Matching Jersey & Pants)', sublabel: 'Style', kit: { h: 'white', j: 'royal', p: 'royal', label: 'Monochrome' } });
        } else {
          items.push({ key: 'style:contrast', label: 'Contrasting Pants', sublabel: 'Style', kit: { h: 'white', j: 'royal', p: 'white', label: 'Contrast' } });
        }
        if (tags.includes('alternate') || tags.includes('throwback') || tags.includes('color-rush') || tags.includes('rivalries')) {
          items.push({ key: 'style:alt', label: 'Alternates / Throwbacks / Rivalries', sublabel: 'Special', kit: { h: 'red', j: 'red', p: 'red', label: 'Alternate' } });
        }
        if (g.home && jBase === 'white') {
          items.push({ key: 'style:white-home', label: 'Bills Wearing White at Home', sublabel: 'Home Split', kit: { h: 'white', j: 'white', p: 'white', label: 'White at Home' } });
        }
        if (tags.includes('color-vs-color')) {
          items.push({ key: 'style:cvc', label: 'Color vs. Color Matchups', sublabel: 'Matchup', kit: { h: 'white', j: 'royal', p: 'royal', label: 'Color vs Color' } });
        }
        return items;
      });
    }

    // state.mode === 'opponent'
    return aggregateBucket(filtered, (g) => {
      if (!g.oppUni) return null;
      const otags = g.oppUni.tags || [];
      const items = [];
      if (otags.includes('white-at-home')) {
        items.push({ key: 'opp:white-at-home', label: 'Opponent Wearing White at Home', sublabel: 'Home Trap', kit: g.oppUni, isBillsKit: false });
      }
      if (otags.includes('primary-dark')) {
        items.push({ key: 'opp:primary-dark', label: 'Opponent in Primary Dark', sublabel: 'Standard', kit: g.oppUni, isBillsKit: false });
      }
      if (otags.includes('road-white')) {
        items.push({ key: 'opp:road-white', label: 'Opponent in Road White', sublabel: 'Standard', kit: g.oppUni, isBillsKit: false });
      }
      if (otags.includes('alternate') || otags.includes('throwback') || otags.includes('color-rush')) {
        items.push({ key: 'opp:alt-tb', label: 'Opponent in Alternate / Throwback', sublabel: 'Special', kit: g.oppUni, isBillsKit: false });
      }
      if (otags.includes('color-vs-color')) {
        items.push({ key: 'opp:cvc', label: 'Color vs. Color Matchup', sublabel: 'Clash', kit: g.oppUni, isBillsKit: false });
      }
      return items;
    });
  }

  function renderGameLogHtml(games) {
    const recent = [...games].reverse().slice(0, 20);
    const moreCount = games.length - recent.length;
    const rows = recent.map((g) => {
      const ha = g.home ? 'vs.' : '@';
      const wkLabel = g.po ? String(g.w).toUpperCase() : `W${g.w}`;
      const resClass = g.res === 'W' ? 'result-pill-w' : (g.res === 'L' ? 'result-pill-l' : 'result-pill-t');
      const scoreText = (typeof g.pts === 'number' && typeof g.oppPts === 'number') ? `${g.pts}-${g.oppPts}` : '--';
      const bufSw = global.UniformSVG ? global.UniformSVG.renderSwatches(g.buf, 'Bills') : '';
      const oppSw = global.UniformSVG ? global.UniformSVG.renderSwatches(g.oppUni, g.oppName) : '';
      return `
        <div class="uni-log-row">
          <span class="uni-log-when">${g.s} ${wkLabel}</span>
          <span class="uni-log-opp">${ha} ${escHtml(g.oppName || g.opp)}</span>
          <span class="uni-log-swatches">${bufSw}<span class="uni-log-vs">vs</span>${oppSw}</span>
          <span class="uni-log-res"><span class="result-pill ${resClass}" style="font-size:0.7rem;padding:0.12rem 0.4rem;">${g.res}</span> ${scoreText}</span>
        </div>
      `;
    }).join('');
    return `
      <div class="uni-log-wrap">
        <div class="uni-log-hdr">Recent Matching Games (${games.length} total${moreCount > 0 ? `, showing latest 20` : ''})</div>
        ${rows}
      </div>
    `;
  }

  function renderTable(rows) {
    const tbody = document.getElementById('bills-uniforms-tbody');
    if (!tbody) return;

    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:1.5rem;">No uniform records match these filters.</td></tr>';
      return;
    }

    let lastGroup = null;
    tbody.innerHTML = rows.map((r) => {
      const isExp = state.expandedKey === r.key;
      const svg = (global.UniformSVG && r.kit)
        ? global.UniformSVG.renderKit(r.kit, { size: 'sm', isBills: r.isBillsKit })
        : '';
      const diffColor = r.diff > 0.05 ? 'var(--uni-good)' : (r.diff < -0.05 ? 'var(--uni-bad)' : 'var(--text-muted)');
      const lastStr = r.last
        ? `${r.last.s} ${r.last.po ? String(r.last.w).toUpperCase() : 'W' + r.last.w} ${r.last.home ? 'vs' : '@'} ${r.last.opp} (${r.last.res})`
        : '--';
      const safeKey = escHtml(r.key).replace(/'/g, '&#39;');

      let dividerHtml = '';
      if (state.mode === 'components' && r.sublabel && r.sublabel !== lastGroup) {
        lastGroup = r.sublabel;
        const groupTitle = r.sublabel === 'Pants' ? 'By Pants Color' : `By ${r.sublabel} Color`;
        dividerHtml = `<tr class="uni-group-divider"><td colspan="6">${groupTitle}</td></tr>`;
      }

      return `
        ${dividerHtml}
        <tr class="uni-row ${isExp ? 'uni-row-expanded' : ''}" onclick="if(!event.target.closest('button'))BillsUniforms.toggleExpand('${safeKey}')">
          <td>
            <button type="button" class="uni-expand-btn" data-uni-key="${safeKey}" aria-expanded="${isExp}" onclick="BillsUniforms.toggleExpand('${safeKey}')">
              <div class="uni-cell-kit">
                ${svg}
                <div>
                  <div class="uni-cell-name">${escHtml(r.label)}</div>
                  ${r.sublabel ? `<div class="uni-cell-sub">${escHtml(r.sublabel)}</div>` : `<div class="uni-cell-sub">${r.gp} ${r.gp === 1 ? 'game' : 'games'} • Click for log</div>`}
                </div>
              </div>
            </button>
          </td>
          <td class="uni-num-strong">${formatRec(r.w, r.l, r.t)}</td>
          <td class="uni-num">${formatPct(r.w, r.l, r.t)}</td>
          <td class="uni-num">${r.scoredGames ? r.ppg.toFixed(1) : '--'}</td>
          <td class="uni-num" style="color:${diffColor};font-weight:700;">${r.scoredGames ? (r.diff >= 0 ? '+' : '') + r.diff.toFixed(1) : '--'}</td>
          <td class="uni-last-col">${escHtml(lastStr)}</td>
        </tr>
        ${isExp ? `<tr class="uni-expand-row"><td colspan="6">${renderGameLogHtml(r.games)}</td></tr>` : ''}
      `;
    }).join('');
  }

  function renderWardrobe(wardrobe) {
    const el = document.getElementById('bills-uniforms-wardrobe');
    if (!el) return;
    if (!Array.isArray(wardrobe) || !wardrobe.length) {
      el.innerHTML = '';
      return;
    }

    el.innerHTML = wardrobe.map((w) => {
      const playedCount = (w.games || []).filter(g => g.played).length;
      const totalScheduled = Math.max(w.max || 1, (w.games || []).length);
      const svg = global.UniformSVG ? global.UniformSVG.renderKit(w.kit, { size: 'sm', isBills: true }) : '';
      const pips = Array.from({ length: totalScheduled }, (_, idx) => {
        const g = (w.games || [])[idx];
        if (!g) {
          return '<span class="uni-pip uni-pip-open" role="img" aria-label="Unscheduled slot" title="Unscheduled slot"><span class="sr-only">Unscheduled slot</span></span>';
        }
        const cls = g.played ? (g.res === 'W' ? 'uni-pip-win' : (g.res === 'L' ? 'uni-pip-loss' : 'uni-pip-tie')) : 'uni-pip-sched';
        const tip = `Week ${g.week} ${g.home ? 'vs' : '@'} ${g.opp}${g.played ? ` (${g.res})` : ' (Upcoming)'}`;
        return `<span class="uni-pip ${cls}" role="img" aria-label="${escHtml(tip)}" title="${escHtml(tip)}"><span class="sr-only">${escHtml(tip)}</span></span>`;
      }).join('');

      const schedText = (w.games || []).map(g =>
        `Wk ${g.week} ${g.home ? 'vs' : '@'} ${g.opp}${g.res ? ` (${g.res})` : ''}`
      ).join(' • ') || 'Not yet scheduled';

      return `
        <div class="uni-wardrobe-item">
          ${svg}
          <div class="uni-wardrobe-info">
            <div class="uni-wardrobe-top">
              <span class="uni-wardrobe-name">${escHtml(w.name)}</span>
              <span class="uni-wardrobe-count">${playedCount}/${totalScheduled} Worn</span>
            </div>
            <div class="uni-pip-row">${pips}</div>
            <div class="uni-wardrobe-sched">${escHtml(schedText)}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  function populateOpponentDropdown(allGames) {
    const sel = document.getElementById('bills-uni-opp-select');
    const wrap = document.getElementById('bills-uni-opp-wrap');
    if (!sel || !wrap) return;
    wrap.style.display = state.mode === 'opponent' ? 'flex' : 'none';

    if (sel.options.length <= 1 && Array.isArray(allGames)) {
      const teamMap = new Map();
      for (const g of allGames) {
        if (g.opp && g.oppName && !teamMap.has(g.opp)) {
          teamMap.set(g.opp, g.oppName);
        }
      }
      const sorted = Array.from(teamMap.entries()).sort((a, b) => a[1].localeCompare(b[1]));
      for (const [code, name] of sorted) {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = `${name} (${code})`;
        sel.appendChild(opt);
      }
    }
    sel.value = state.oppFilter;
  }

  function syncControlsUI() {
    const curSeason = getCurrentSeason();
    document.querySelectorAll('[data-uni-tf]').forEach(btn => {
      const tfVal = btn.getAttribute('data-uni-tf');
      if (tfVal === '2026' || tfVal === 'current') {
        btn.textContent = String(curSeason);
      }
      const isActive = (tfVal === state.timeframe) ||
        ((tfVal === '2026' || tfVal === 'current') && isCurrentSeasonTimeframe(state.timeframe, curSeason));
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('[data-uni-gt]').forEach(btn => {
      const isActive = btn.getAttribute('data-uni-gt') === state.gameType;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('[data-uni-grp]').forEach(btn => {
      const isActive = btn.getAttribute('data-uni-grp') === state.grouping;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
    document.querySelectorAll('[data-uni-mode]').forEach(btn => {
      const isActive = btn.getAttribute('data-uni-mode') === state.mode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
    const grpWrap = document.getElementById('bills-uni-grouping-wrap');
    if (grpWrap) {
      grpWrap.style.display = state.timeframe === 'all' ? 'inline-flex' : 'none';
    }
    const wardrobeHeading = document.getElementById('bills-wardrobe-heading');
    if (wardrobeHeading) {
      wardrobeHeading.textContent = `${curSeason} Special Wardrobe Tracker`;
    }
  }

  function renderAll() {
    if (!state.data) return;
    const curSeason = getCurrentSeason();
    syncControlsUI();
    populateOpponentDropdown(state.data.games);

    const filtered = filterGames(state.data.games);
    const comboRows = aggregateBucket(filtered, (g) => {
      const grp = getComboGroup(g, state.grouping);
      return grp ? { key: grp.key, label: grp.label, kit: grp.kit, isBillsKit: true } : null;
    });
    const tableRows = state.mode === 'combos' ? comboRows : buildRowsForMode(filtered);

    const countEl = document.getElementById('bills-uniforms-sample-count');
    if (countEl) {
      let w = 0, l = 0, t = 0;
      filtered.forEach(g => { if (g.res === 'W') w++; else if (g.res === 'L') l++; else t++; });
      countEl.textContent = `${filtered.length} Games (${formatRec(w, l, t)})`;
    }

    const kpiSource = (state.mode === 'style' || state.mode === 'opponent') ? tableRows : comboRows;
    renderKpis(kpiSource, filtered.length);
    renderTable(tableRows);
    renderWardrobe(state.data[`wardrobe${curSeason}`] || state.data.wardrobe || state.data.wardrobe2026);
  }

  async function ensureLoaded() {
    if (state.data) {
      renderAll();
      return;
    }
    if (state.loading) return;
    state.loading = true;

    const tbody = document.getElementById('bills-uniforms-tbody');
    if (tbody) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:1.5rem;">Loading Buffalo Bills uniform history (1960–Present)...</td></tr>';
    }

    try {
      const res = await fetch('./bills-uniforms.json?v=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.data = await res.json();
      state.error = null;
      renderAll();
    } catch (err) {
      state.error = err.message;
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--uni-bad, #f87171);padding:1.5rem;">Unable to load uniform archive (${escHtml(err.message)}).</td></tr>`;
      }
    } finally {
      state.loading = false;
    }
  }

  function setTimeframe(tf) {
    state.timeframe = tf;
    state.expandedKey = null;
    if (tf !== 'all') state.grouping = 'exact';
    renderAll();
  }

  function setGameType(gt) {
    state.gameType = gt;
    state.expandedKey = null;
    renderAll();
  }

  function setGrouping(grp) {
    state.grouping = grp;
    state.expandedKey = null;
    renderAll();
  }

  function setMode(mode) {
    state.mode = mode;
    state.expandedKey = null;
    if (mode !== 'opponent') state.oppFilter = 'ALL';
    renderAll();
  }

  function setOppFilter(code) {
    state.oppFilter = code || 'ALL';
    state.expandedKey = null;
    renderAll();
  }

  function toggleExpand(key) {
    state.expandedKey = (state.expandedKey === key) ? null : key;
    renderAll();
    if (typeof document !== 'undefined') {
      const btns = document.querySelectorAll('.uni-expand-btn[data-uni-key]');
      for (const btn of btns) {
        if (btn.getAttribute('data-uni-key') === key) {
          btn.focus();
          break;
        }
      }
    }
  }

  global.BillsUniforms = {
    renderNextGameStrip,
    ensureLoaded,
    setTimeframe,
    setGameType,
    setGrouping,
    setMode,
    setOppFilter,
    toggleExpand
  };
})(typeof window !== 'undefined' ? window : globalThis);
