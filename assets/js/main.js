/* ==========================================================================
   TokCap Project Page — Interactive Controllers
   Video Comparison + Live Metric Cards, Sortable SOTA Table,
   Chunk-Size Pareto Explorer, Ablations, Multi-Person & BibTeX.
   ========================================================================== */

(function () {
  const DATA = window.TOKCAP_DATA;
  if (!DATA) return;

  let activeVideoIdx = 0;
  let sortCol = null;
  let sortAsc = true;

  function init() {
    initVideoComparison();
    initParetoExplorer();
    initSotaTable();
    initAblations();
    initMultiPerson();
    initBibTeX();
    initNavHighlight();
  }

  /* ------------------------------------------------------------------------
     1. Multi-Model Synchronized Video Comparison + Real-Time Metric Cards
     ------------------------------------------------------------------------ */
  function initVideoComparison() {
    const pillsWrap = document.getElementById('video-seq-pills');
    const videoEl = document.getElementById('compare-video');
    if (!pillsWrap || !videoEl) return;

    pillsWrap.innerHTML = '';
    DATA.videoComparisons.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.className = 'seq-pill' + (idx === 0 ? ' active' : '');
      btn.innerHTML = `
        <span class="pill-name">${item.short}</span>
        <span class="pill-badge">${item.badge}</span>
      `;
      btn.addEventListener('click', () => {
        activeVideoIdx = idx;
        pillsWrap.querySelectorAll('.seq-pill').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        renderVideoScene(idx);
      });
      pillsWrap.appendChild(btn);
    });

    // Video speed controls
    document.querySelectorAll('.speed-btn[data-vspeed]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sp = parseFloat(btn.dataset.vspeed);
        videoEl.playbackRate = sp;
        document.querySelectorAll('.speed-btn[data-vspeed]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // Live timestamp indicator on video toolbar
    const timeEl = document.getElementById('video-time-readout');
    videoEl.addEventListener('timeupdate', () => {
      if (!timeEl || !videoEl.duration) return;
      const cur = videoEl.currentTime.toFixed(1);
      const dur = videoEl.duration.toFixed(1);
      timeEl.textContent = `${cur}s / ${dur}s`;
    });

    renderVideoScene(0);
  }

  function renderVideoScene(idx) {
    const item = DATA.videoComparisons[idx];
    const videoEl = document.getElementById('compare-video');
    if (videoEl) {
      const rate = videoEl.playbackRate || 1.0;
      videoEl.src = item.video;
      videoEl.load();
      videoEl.playbackRate = rate;
      videoEl.play().catch(() => {});
    }

    const titleEl = document.getElementById('vid-panel-title');
    const descEl = document.getElementById('vid-panel-desc');
    const cardsEl = document.getElementById('vid-metric-cards');
    const deltaEl = document.getElementById('vid-delta-strip');

    if (titleEl) titleEl.textContent = item.title;
    if (descEl) descEl.textContent = item.desc;

    const m = item.metrics;
    const specs = [
      { label: 'World MPJPE (W ↓)',      unit: 'mm',   k: 'w',     higherBetter: false },
      { label: 'Root Trans. Err (RTE ↓)',unit: '%',    k: 'rte',   higherBetter: false },
      { label: 'Acceleration Err (↓)',   unit: 'm/s²', k: 'accel', higherBetter: false },
      { label: 'Streaming Speed (FPS ↑)',unit: 'FPS',  k: 'fps',   higherBetter: true }
    ];

    if (cardsEl) {
      cardsEl.innerHTML = specs.map(s => {
        const vo = m.ours[s.k], voh = m.onlinehmr[s.k], vh3 = m.human3r[s.k];
        const mx = Math.max(vo, voh, vh3, 0.01);
        const isBest = s.higherBetter ? (vo >= voh && vo >= vh3) : (vo <= voh && vo <= vh3);
        return `
          <div class="live-metric-card">
            <div class="seq-metric-head">
              <span>${s.label}</span>
              ${isBest ? '<span class="win-chip">#1 Streaming</span>' : ''}
            </div>
            ${barRow('TokCap (Ours)', vo, mx, s.unit, '#38bdf8', true)}
            ${barRow('OnlineHMR', voh, mx, s.unit, '#fb7185', false)}
            ${barRow('Human3R', vh3, mx, s.unit, '#fbbf24', false)}
          </div>
        `;
      }).join('');
    }

    if (deltaEl) {
      deltaEl.innerHTML = item.highlights.map(h => `
        <div class="delta-box">
          <div class="k">${h.k}</div>
          <div class="v">${h.v}</div>
        </div>
      `).join('');
    }
  }

  function barRow(name, val, maxVal, unit, color, bold) {
    const pct = Math.max(6, Math.min(100, (val / maxVal) * 100));
    return `
      <div class="metric-bar-row">
        <div class="metric-bar-meta">
          <span style="color:${bold ? '#f1f5f9' : '#94a3b8'};font-weight:${bold ? 600 : 400}">${name}</span>
          <span class="val" style="color:${bold ? color : '#cbd5e1'}">${val.toFixed(2)} ${unit}</span>
        </div>
        <div class="metric-bar-track">
          <div class="metric-bar-fill" style="width:${pct.toFixed(1)}%;background:${color};"></div>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     2. Interactive Chunk-Size Pareto Explorer (B = 4, 8, 16, 68)
     ------------------------------------------------------------------------ */
  function initParetoExplorer() {
    const btnsWrap = document.getElementById('chunk-buttons');
    if (!btnsWrap) return;

    btnsWrap.innerHTML = '';
    DATA.chunkPareto.forEach((cfg, idx) => {
      const btn = document.createElement('button');
      btn.className = 'chunk-btn' + (cfg.B === 68 ? ' active' : '');
      btn.textContent = `B = ${cfg.B}`;
      btn.addEventListener('click', () => {
        btnsWrap.querySelectorAll('.chunk-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderParetoPoint(idx);
      });
      btnsWrap.appendChild(btn);
    });

    renderParetoPoint(DATA.chunkPareto.length - 1);
  }

  function renderParetoPoint(idx) {
    const cfg = DATA.chunkPareto[idx];
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('pareto-mode-label', `${cfg.history}f history | ${cfg.rounds} round${cfg.rounds > 1 ? 's' : ''}`);
    set('pk-pa3',   `${cfg.pa3.toFixed(2)} mm`);
    set('pk-pa1',   `${cfg.pa1.toFixed(2)} mm`);
    set('pk-acc',   `${cfg.acc3.toFixed(2)} m/s²`);
    set('pk-delay', `${cfg.delay.toFixed(2)} s`);
    set('pk-fps',   `${cfg.fps.toFixed(2)} FPS`);
  }

  /* ------------------------------------------------------------------------
     3. Sortable Table 1 Streaming SOTA Benchmark
     ------------------------------------------------------------------------ */
  function initSotaTable() {
    const tbody = document.getElementById('sota-tbody');
    if (!tbody) return;

    const cols = ['pa3', 'mp3', 'pve3', 'acc3', 'pa1', 'mp1', 'acc1', 'wa2', 'w2', 'rte2', 'fps'];
    const higherBetter = { fps: true };

    // Precompute best & second-best per column
    const ranks = {};
    cols.forEach(c => {
      const vals = DATA.sotaStreaming.map(r => r[c]).filter(v => v !== null);
      const sorted = [...new Set(vals)].sort((a, b) => higherBetter[c] ? b - a : a - b);
      ranks[c] = { best: sorted[0], second: sorted[1] };
    });

    function renderRows(rows) {
      tbody.innerHTML = rows.map(r => {
        const cell = (c, decimals = 1) => {
          const v = r[c];
          if (v === null || v === undefined) return '<td class="mono" style="color:#94a3b8;">--</td>';
          const txt = r.ours ? v.toFixed(2) : v.toFixed(decimals);
          if (v === ranks[c].best) return `<td class="best-val">${txt}</td>`;
          if (v === ranks[c].second) return `<td class="second-val">${txt}</td>`;
          return `<td class="mono">${txt}</td>`;
        };
        return `
          <tr class="${r.ours ? 'tokcap-row' : ''}">
            <td>${r.method}</td>
            ${cell('pa3', 1)}${cell('mp3', 1)}${cell('pve3', 1)}${cell('acc3', 1)}
            ${cell('pa1', 1)}${cell('mp1', 1)}${cell('acc1', 1)}
            ${cell('wa2', 1)}${cell('w2', 1)}${cell('rte2', 1)}
            ${cell('fps', 1)}
            <td class="mono" style="color:#64748b;">${r.gpu}</td>
          </tr>
        `;
      }).join('');
    }

    document.querySelectorAll('#sota-table thead th[data-sort]').forEach(th => {
      th.addEventListener('click', () => {
        const col = th.dataset.sort;
        if (sortCol === col) {
          sortAsc = !sortAsc;
        } else {
          sortCol = col;
          sortAsc = !higherBetter[col];
        }
        const sorted = [...DATA.sotaStreaming].sort((a, b) => {
          const va = a[col], vb = b[col];
          if (va === null && vb === null) return 0;
          if (va === null) return 1;
          if (vb === null) return -1;
          return sortAsc ? va - vb : vb - va;
        });
        renderRows(sorted);
      });
    });

    renderRows(DATA.sotaStreaming);
  }

  /* ------------------------------------------------------------------------
     4. Ablations (Table 2 FSQ & Table 3 World Calibration Waterfall)
     ------------------------------------------------------------------------ */
  function initAblations() {
    const fsqEl = document.getElementById('ablation-fsq-body');
    if (fsqEl) {
      fsqEl.innerHTML = DATA.ablationFSQ.map(r => `
        <tr class="${r.best ? 'tokcap-row' : ''}">
          <td>${r.setting}</td>
          <td class="${r.best ? 'best-val' : (r.second ? 'second-val' : 'mono')}">${r.pa3.toFixed(2)}</td>
          <td class="${r.best ? 'best-val' : (r.second ? 'second-val' : 'mono')}">${r.pa1.toFixed(2)}</td>
          <td class="${r.best ? 'best-val' : (r.second ? 'second-val' : 'mono')}">${r.wa2.toFixed(2)}</td>
          <td class="${r.best ? 'best-val' : (r.second ? 'second-val' : 'mono')}">${r.w2.toFixed(2)}</td>
        </tr>
      `).join('');
    }

    const worldEl = document.getElementById('ablation-world-bars');
    if (worldEl) {
      const maxW = 390;
      worldEl.innerHTML = DATA.ablationWorld.map((r, i) => {
        const pct = Math.round((r.w / maxW) * 100);
        const col = r.best ? '#34d399' : (i === 2 ? '#38bdf8' : (i === 1 ? '#60a5fa' : '#94a3b8'));
        return `
          <div class="live-metric-card" style="margin-bottom:10px;">
            <div class="seq-metric-head" style="margin-bottom:6px;">
              <span style="color:${r.best ? '#f1f5f9' : '#cbd5e1'};font-weight:${r.best ? 600 : 500}">${r.step}</span>
              <span class="win-chip" style="${i === 0 ? 'background:rgba(148,163,184,0.14);color:#94a3b8;' : ''}">${r.delta}</span>
            </div>
            <div class="metric-bar-meta">
              <span style="color:#94a3b8;">EMDB-2 WA: <strong class="mono" style="color:#e2e8f0;">${r.wa.toFixed(2)} mm</strong></span>
              <span class="val" style="color:${col};">W: ${r.w.toFixed(2)} mm</span>
            </div>
            <div class="metric-bar-track">
              <div class="metric-bar-fill" style="width:${pct}%;background:${col};"></div>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  /* ------------------------------------------------------------------------
     5. Multi-Person Zero-Retraining Showcase
     ------------------------------------------------------------------------ */
  function initMultiPerson() {
    const grid = document.getElementById('multiperson-grid');
    if (!grid) return;
    grid.innerHTML = DATA.multiPerson.map(item => `
      <div class="glass-panel mp-card">
        <video src="${item.video}" autoplay loop muted playsinline controls></video>
        <div class="mp-body">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <h4 style="margin:0;">${item.title}</h4>
            <span class="win-chip">${item.tag}</span>
          </div>
        </div>
      </div>
    `).join('');
  }

  /* ------------------------------------------------------------------------
     6. BibTeX One-Click Copy & Scrollspy
     ------------------------------------------------------------------------ */
  function initBibTeX() {
    const btn = document.getElementById('copy-bibtex-btn');
    const code = document.getElementById('bibtex-code');
    if (!btn || !code) return;
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code.textContent.trim());
        btn.textContent = 'Copied ✓';
        setTimeout(() => { btn.textContent = 'Copy BibTeX'; }, 1800);
      } catch {
        btn.textContent = 'Select & Copy';
      }
    });
  }

  function initNavHighlight() {
    const links = Array.from(document.querySelectorAll('.nav-links a[href^="#"]'));
    const sections = links.map(a => document.querySelector(a.getAttribute('href'))).filter(Boolean);
    const onScroll = () => {
      const y = window.scrollY + 120;
      let current = sections[0];
      for (const sec of sections) {
        if (sec.offsetTop <= y) current = sec;
      }
      links.forEach(a => a.classList.toggle('active', current && a.getAttribute('href') === '#' + current.id));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
