// assets/uniform-svg.js
// Lightweight inline SVG uniform silhouette & swatch renderer for One Buffalo Tracker.
// Designed for NFL (helmet + jersey + pants) with clean palette extensibility for NHL/NLL.
(function (global) {
  'use strict';

  const COLOR_HEX = {
    royal: '#00338D',
    'blue-charge': '#0038A8',
    blue: '#1D4ED8',
    navy: '#0B1F3A',
    white: '#F8FAFC',
    'ice-white': '#E5F0FA',
    'cold-front': '#DCEAF7',
    red: '#C60C30',
    gray: '#6E7A8A',
    silver: '#94A3B8',
    black: '#181B22',
    green: '#166534',
    gold: '#D9A726',
    orange: '#EA580C',
    purple: '#581C87',
    teal: '#0F766E',
    brown: '#5C3A21',
    tan: '#C8A97E',
    maroon: '#6F1D2C',
    tbd: '#334155'
  };

  function getHex(token) {
    return COLOR_HEX[(token || 'white').toLowerCase()] || '#64748B';
  }

  function isLightColor(token) {
    const t = (token || '').toLowerCase();
    return t === 'white' || t === 'ice-white' || t === 'cold-front' || t === 'silver' || t === 'tan' || t === 'gold';
  }

  function getAccentHex(token, isBills) {
    const t = (token || '').toLowerCase();
    if (isBills) {
      if (t === 'blue-charge') return '#C60C30';
      if (t === 'cold-front' || t === 'ice-white') return '#94B8DB';
      if (t === 'red') return '#F8FAFC';
      if (t === 'gray') return '#00338D';
      if (t === 'royal' || t === 'navy') return '#C60C30';
      return '#00338D';
    }
    return isLightColor(t) ? '#334155' : 'rgba(255,255,255,0.45)';
  }

  /**
   * Renders an inline SVG uniform silhouette (Helmet + Jersey + Pants).
   * @param {Object|null} uni - { h, j, p, label, tags }
   * @param {Object} opts - { size: 'sm'|'md'|'lg', isBills: boolean, tbd: boolean }
   */
  function renderKit(uni, opts = {}) {
    const size = opts.size || 'md';
    const isBills = !!opts.isBills;
    const isTbd = !!opts.tbd || !uni || !uni.j;
    const dims = size === 'lg' ? { w: 62, h: 78 } : size === 'sm' ? { w: 34, h: 44 } : { w: 46, h: 58 };

    if (isTbd) {
      return `
        <svg class="uni-svg uni-svg-${size} uni-svg-tbd" width="${dims.w}" height="${dims.h}" viewBox="0 0 64 80" fill="none" aria-label="Uniform TBD" role="img">
          <circle cx="32" cy="14" r="10.5" fill="rgba(148,163,184,0.12)" stroke="rgba(148,163,184,0.45)" stroke-width="1.6" stroke-dasharray="3 2.5"/>
          <path d="M18 28 L25 26 Q32 30 39 26 L46 28 L54 36 L48 43 L44 39 L44 54 L20 54 L20 39 L16 43 L10 36 Z" fill="rgba(148,163,184,0.10)" stroke="rgba(148,163,184,0.45)" stroke-width="1.6" stroke-dasharray="3 2.5"/>
          <path d="M21 56 L43 56 L45 76 L35 76 L32 65 L29 76 L19 76 Z" fill="rgba(148,163,184,0.08)" stroke="rgba(148,163,184,0.40)" stroke-width="1.5" stroke-dasharray="3 2.5"/>
          <text x="32" y="46" text-anchor="middle" fill="#94a3b8" font-size="13" font-weight="800" font-family="system-ui, sans-serif">?</text>
        </svg>
      `.trim();
    }

    const hHex = getHex(uni.h);
    const jHex = getHex(uni.j);
    const pHex = getHex(uni.p);
    const hAccent = getAccentHex(uni.h, isBills);
    const jAccent = getAccentHex(uni.j, isBills);
    const pAccent = getAccentHex(uni.p, isBills);

    const hStroke = isLightColor(uni.h) ? '#475569' : 'rgba(255,255,255,0.22)';
    const jStroke = isLightColor(uni.j) ? '#475569' : 'rgba(255,255,255,0.22)';
    const pStroke = isLightColor(uni.p) ? '#475569' : 'rgba(255,255,255,0.22)';
    const maskStroke = (uni.h === 'white' || uni.h === 'cold-front') ? '#64748B' : '#CBD5E1';
    const labelText = (uni.label || 'Uniform').replace(/"/g, '&quot;');

    return `
      <svg class="uni-svg uni-svg-${size}" width="${dims.w}" height="${dims.h}" viewBox="0 0 64 80" fill="none" aria-label="${labelText}" role="img">
        <!-- Helmet shell -->
        <path d="M21.5 15.5 C21.5 8.5 26.5 4.5 32.5 4.5 C39 4.5 43.5 9 43.5 15.5 C43.5 19.5 41.2 22.5 38 23.5 L35.5 23.5 L35.5 19.5 L39.2 19.5 C39.8 18 40 16.2 39.5 14.5 L35 14.5 L33.5 17.5 L26.5 17.5 C23.5 17.5 21.5 17 21.5 15.5 Z" fill="${hHex}" stroke="${hStroke}" stroke-width="1.35" stroke-linejoin="round"/>
        <!-- Helmet center stripe / accent -->
        <path d="M29.5 5.2 C31.5 4.7 33.8 4.8 35.8 5.5 L34.8 11.2 L30.2 11.2 Z" fill="${hAccent}" opacity="0.92"/>
        <!-- Helmet gloss -->
        <path d="M24.2 11.5 C25.2 8.8 27.6 7.2 30.2 6.8" stroke="rgba(255,255,255,0.45)" stroke-width="1.2" stroke-linecap="round"/>
        <!-- Facemask -->
        <path d="M37 15.8 L44.2 15.8 C45 15.8 45.2 18.8 44 20.6 L36.8 21.4 M37.4 18.5 L44.4 18.5" stroke="${maskStroke}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>

        <!-- Jersey -->
        <path d="M18 28 L25.5 25.8 Q32 30.2 38.5 25.8 L46 28 L54.5 36 L48.2 43.2 L44 39.5 L44 54.5 L20 54.5 L20 39.5 L15.8 43.2 L9.5 36 Z" fill="${jHex}" stroke="${jStroke}" stroke-width="1.35" stroke-linejoin="round"/>
        <!-- Collar trim -->
        <path d="M25.5 26 Q32 31.2 38.5 26" stroke="${jAccent}" stroke-width="1.9" stroke-linecap="round" fill="none"/>
        <!-- Sleeve stripes -->
        <line x1="12.2" y1="33.5" x2="18.2" y2="39.5" stroke="${jAccent}" stroke-width="2.1" stroke-linecap="round"/>
        <line x1="51.8" y1="33.5" x2="45.8" y2="39.5" stroke="${jAccent}" stroke-width="2.1" stroke-linecap="round"/>
        <!-- Subtle chest number bar -->
        <rect x="27.5" y="36.5" width="9" height="8" rx="1.5" fill="${isLightColor(uni.j) ? (isBills ? '#00338D' : '#1E293B') : 'rgba(255,255,255,0.88)'}" opacity="0.88"/>
        <rect x="30.2" y="38.5" width="3.6" height="4" rx="0.6" fill="${jHex}"/>

        <!-- Pants -->
        <path d="M20.5 56.5 L43.5 56.5 L45.5 76.5 L35.2 76.5 L32 65.5 L28.8 76.5 L18.5 76.5 Z" fill="${pHex}" stroke="${pStroke}" stroke-width="1.35" stroke-linejoin="round"/>
        <!-- Pants side stripes -->
        <line x1="21.4" y1="58.5" x2="19.8" y2="75" stroke="${pAccent}" stroke-width="1.6" stroke-linecap="round" opacity="0.9"/>
        <line x1="42.6" y1="58.5" x2="44.2" y2="75" stroke="${pAccent}" stroke-width="1.6" stroke-linecap="round" opacity="0.9"/>
      </svg>
    `.trim();
  }

  /**
   * Renders compact 3-dot swatches (Helmet / Jersey / Pants) for Schedule rows.
   */
  function renderSwatches(uni, prefixLabel = '') {
    const escAttr = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    if (!uni || !uni.j) {
      const tbdLabel = `${prefixLabel ? prefixLabel + ': ' : ''}Uniform TBD`;
      return `<span class="uni-swatch-group uni-swatch-tbd" role="img" aria-label="${escAttr(tbdLabel)}" title="${escAttr(tbdLabel)}"><span class="uni-dot uni-dot-tbd" aria-hidden="true"></span><span class="uni-dot uni-dot-tbd" aria-hidden="true"></span><span class="uni-dot uni-dot-tbd" aria-hidden="true"></span><span class="sr-only">${escAttr(tbdLabel)}</span></span>`;
    }
    const title = `${prefixLabel ? prefixLabel + ': ' : ''}${uni.label || 'Uniform'} (H: ${uni.h}, J: ${uni.j}, P: ${uni.p})`;
    const dot = (tok, part) => {
      const hex = getHex(tok);
      const border = isLightColor(tok) ? '1px solid rgba(100,116,139,0.75)' : '1px solid rgba(255,255,255,0.28)';
      return `<span class="uni-dot" aria-hidden="true" style="background:${hex};border:${border};" title="${escAttr(part)}: ${escAttr(tok)}"></span>`;
    };
    return `<span class="uni-swatch-group" role="img" aria-label="${escAttr(title)}" title="${escAttr(title)}">${dot(uni.h, 'Helmet')}${dot(uni.j, 'Jersey')}${dot(uni.p, 'Pants')}<span class="sr-only">${escAttr(title)}</span></span>`;
  }

  global.UniformSVG = {
    COLOR_HEX,
    getHex,
    renderKit,
    renderSwatches
  };
})(typeof window !== 'undefined' ? window : globalThis);
