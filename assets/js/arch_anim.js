/* ==========================================================================
   TokCap Interactive Animated Inference Pipeline (Concise Light Edition)
   ========================================================================== */

(function () {
  const STAGES = [
    {
      id: 0,
      label: '1. Visual Frontend',
      nodes: ['node-stream', 'node-frontend'],
      flows: ['flow-in', 'flow-fe-s1', 'flow-fe-vo'],
      desc: '<strong>Streaming Input &amp; Visual Cues:</strong> Incoming RGB frames enter a non-overlapping causal chunk buffer without looking ahead. A shared visual frontend extracts per-frame person cues, 2D keypoints, and pose priors.'
    },
    {
      id: 1,
      label: '2. Body Tokens',
      nodes: ['node-s1', 'node-history'],
      flows: ['flow-fe-s1', 'flow-hist-s1'],
      desc: '<strong>Parallel Articulation Prediction:</strong> Conditioned on visual features and past token history, Stage 1 predicts discrete body articulation tokens for all frames in the active chunk in a single parallel pass.'
    },
    {
      id: 2,
      label: '3. History vs. Decoding',
      nodes: ['node-history', 'node-decode'],
      flows: ['flow-s1-hist', 'flow-s1-dec', 'flow-dec-world'],
      desc: '<strong>Decoupled State &amp; Continuous Decoding:</strong> Hard token indices carry compact motion history across windows, while expectation decoding over predicted token probabilities reconstructs smooth continuous motion without any pose-regression head.'
    },
    {
      id: 3,
      label: '4. Root & Shape',
      nodes: ['node-s2', 'node-vo'],
      flows: ['flow-s1-s2', 'flow-vo-s2', 'flow-s2-world'],
      desc: '<strong>Iterative Root &amp; Shape Refinement:</strong> Using committed body tokens, visual context, and camera rotation cues, Stage 2 predicts discrete root motion and body shape via confidence-ranked commitment (pure motion core runs at <strong>1,350 FPS</strong>).'
    },
    {
      id: 4,
      label: '5. World Grounding',
      nodes: ['node-vo', 'node-world'],
      flows: ['flow-fe-vo', 'flow-vo-world', 'flow-dec-world', 'flow-s2-world'],
      desc: '<strong>Causal World Placement (52.11 FPS End-to-End):</strong> A parallel foreground-masked visual odometry branch tracks metric camera motion, while causal image-plane alignment and foot-contact calibration anchor the body cleanly in world coordinates.'
    }
  ];

  const FSQ_LEVELS = [8, 8, 8, 8, 8, 8, 4, 4];
  const FSQ_DISTS = [
    [0.01, 0.03, 0.14, 0.56, 0.21, 0.04, 0.01, 0.00],
    [0.00, 0.02, 0.06, 0.18, 0.49, 0.20, 0.04, 0.01],
    [0.02, 0.24, 0.51, 0.17, 0.05, 0.01, 0.00, 0.00],
    [0.00, 0.01, 0.03, 0.09, 0.25, 0.46, 0.14, 0.02],
    [0.01, 0.08, 0.34, 0.42, 0.12, 0.02, 0.01, 0.00],
    [0.00, 0.01, 0.05, 0.15, 0.31, 0.38, 0.09, 0.01],
    [0.04, 0.26, 0.58, 0.12],
    [0.14, 0.61, 0.21, 0.04]
  ];

  const STAGE2_STREAMS = [
    { key: 'R', label: 'Root',  full: 'Root orientation', rounds: [1, 2, 1, 3, 2, 1] },
    { key: 'T', label: 'Trans', full: 'Translation',      rounds: [2, 1, 3, 1, 2, 3] },
    { key: 'V', label: 'Vel',   full: 'Velocity',         rounds: [1, 3, 2, 2, 1, 3] },
    { key: 'S', label: 'Shape', full: 'Body shape',       rounds: [1, 1, 2, 3, 2, 3] }
  ];

  let activeStage = 0;
  let autoCycle = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let onScreen = false;
  let decodeMode = 'expectation';
  let arStep = 0;
  let commitRound = 1;

  function init() {
    const svg = document.getElementById('arch-svg');
    if (!svg) return;

    renderFSQWidget();
    renderStage2Widget();
    applyStage(0);
    updatePlayToggleUI();
    new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
    }).observe(document.getElementById('arch-studio-panel'));

    document.querySelectorAll('.stage-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        autoCycle = false;
        updatePlayToggleUI();
        applyStage(parseInt(btn.dataset.stage, 10));
      });
    });

    document.querySelectorAll('.arch-node').forEach(node => {
      node.addEventListener('click', () => {
        const st = parseInt(node.dataset.stage, 10);
        if (!isNaN(st)) {
          autoCycle = false;
          updatePlayToggleUI();
          applyStage(st);
        }
      });
    });

    const playBtn = document.getElementById('arch-play-toggle');
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        autoCycle = !autoCycle;
        updatePlayToggleUI();
      });
    }

    document.querySelectorAll('[data-decode-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        decodeMode = btn.dataset.decodeMode;
        document.querySelectorAll('[data-decode-mode]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderFSQWidget();
      });
    });

    document.querySelectorAll('[data-commit-round]').forEach(btn => {
      btn.addEventListener('click', () => {
        autoCycle = false;
        updatePlayToggleUI();
        commitRound = parseInt(btn.dataset.commitRound, 10);
        updateRoundButtons();
        renderStage2Widget();
      });
    });

    setInterval(() => {
      if (!autoCycle || !onScreen) return;
      arStep = (arStep + 1) % 8;
      highlightARAxis(arStep);
    }, 650);

    setInterval(() => {
      if (autoCycle && onScreen) {
        activeStage = (activeStage + 1) % STAGES.length;
        applyStage(activeStage);
        commitRound = (commitRound % 3) + 1;
        updateRoundButtons();
        renderStage2Widget();
      }
    }, 3600);
  }

  function updatePlayToggleUI() {
    const playBtn = document.getElementById('arch-play-toggle');
    const wrap = document.getElementById('arch-studio-panel');
    if (playBtn) playBtn.textContent = autoCycle ? 'Pause flow' : 'Play flow';
    if (wrap) wrap.classList.toggle('arch-paused', !autoCycle);
  }

  function applyStage(idx) {
    activeStage = idx;
    const st = STAGES[idx];
    document.querySelectorAll('.stage-pill').forEach(p => {
      p.classList.toggle('active', parseInt(p.dataset.stage, 10) === idx);
    });
    document.querySelectorAll('.arch-node').forEach(n => {
      n.classList.toggle('active-node', st.nodes.includes(n.id));
    });
    document.querySelectorAll('.flow-line').forEach(l => {
      l.classList.toggle('active-flow', st.flows.includes(l.id));
    });
    // Keep the active step visible on narrow screens without scrolling the page.
    const diagram = document.querySelector('.arch-canvas-wrap');
    const target = document.getElementById(['node-frontend','node-s1','node-decode','node-s2','node-world'][idx]);
    if (diagram.scrollWidth > diagram.clientWidth) {
      const box = target.getBoundingClientRect();
      const center = box.left + box.width / 2 - diagram.getBoundingClientRect().left;
      diagram.scrollBy({left: center - diagram.clientWidth / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }
    const banner = document.getElementById('arch-detail-banner');
    if (banner) banner.innerHTML = st.desc;
  }

  function renderFSQWidget() {
    const grid = document.getElementById('fsq-axes-grid');
    if (!grid) return;
    grid.innerHTML = '';

    FSQ_DISTS.forEach((probs, a) => {
      const L = FSQ_LEVELS[a];
      let argmax = 0;
      let expZ = 0;
      for (let j = 0; j < L; j++) {
        if (probs[j] > probs[argmax]) argmax = j;
        const g = (2 * j) / (L - 1) - 1;
        expZ += probs[j] * g;
      }
      const hardZ = (2 * argmax) / (L - 1) - 1;
      const valShown = decodeMode === 'expectation' ? expZ.toFixed(2) : hardZ.toFixed(2);

      const col = document.createElement('div');
      col.className = 'fsq-axis-col';
      col.dataset.axis = a;
      col.innerHTML = `
        <div class="fsq-bars">
          ${probs.map((p, j) => `<div class="fsq-bar ${j === argmax ? 'peak' : ''}" style="height:${Math.max(4, Math.round(p * 82))}px;${decodeMode === 'expectation' && p > 0.12 && j !== argmax ? 'background:var(--theme-teal);' : ''}"></div>`).join('')}
        </div>
        <div class="fsq-axis-lbl">Axis ${a + 1}</div>
        <div class="fsq-axis-val" style="color:${decodeMode === 'expectation' ? 'var(--theme-blue)' : 'var(--theme-rose)'}">${valShown}</div>
      `;
      grid.appendChild(col);
    });

    const summary = document.getElementById('fsq-decode-summary');
    if (summary) {
      if (decodeMode === 'expectation') {
        summary.innerHTML = '<span style="color:var(--theme-green);font-weight:600;">Expectation Decoding:</span> Averages grid coordinates by predicted probabilities for smooth continuous motion without regression.';
      } else {
        summary.innerHTML = '<span style="color:var(--theme-rose);font-weight:600;">Hard Argmax:</span> Picks the highest-probability discrete index per axis (used for compact cross-window history).';
      }
    }
    highlightARAxis(arStep);
  }

  function highlightARAxis(axisIdx) {
    document.querySelectorAll('.fsq-axis-col').forEach((col, i) => {
      col.classList.toggle('highlight', i === axisIdx);
    });
  }

  function updateRoundButtons() {
    document.querySelectorAll('[data-commit-round]').forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.commitRound, 10) === commitRound);
    });
  }

  function renderStage2Widget() {
    const grid = document.getElementById('stage2-rounds-grid');
    if (!grid) return;
    let committedCount = 0;
    const totalSlots = STAGE2_STREAMS.length * 6;

    const headerRow = `
      <div class="s2-row s2-header-row">
        <div class="s2-row-label">Stream</div>
        ${[1, 2, 3, 4, 5, 6].map(t => `<div class="s2-col-head">t<sub>${t}</sub></div>`).join('')}
      </div>
    `;

    const bodyRows = STAGE2_STREAMS.map(st => {
      const cells = st.rounds.map((r, fi) => {
        const isCommitted = r <= commitRound;
        if (isCommitted) committedCount++;
        const cls = isCommitted ? `committed-${r}` : '';
        return `<div class="token-slot ${cls}" title="${st.full} at frame t${fi + 1} (Committed in Round ${r})">${isCommitted ? `${st.key}${fi + 1}` : 'MASK'}</div>`;
      }).join('');
      return `
        <div class="s2-row">
          <div class="s2-row-label" title="${st.full}"><span class="s2-key">${st.key}</span> ${st.label}</div>
          ${cells}
        </div>
      `;
    }).join('');

    grid.innerHTML = headerRow + bodyRows;

    const lbl = document.getElementById('stage2-commit-status');
    if (lbl) {
      const pct = Math.round((committedCount / totalSlots) * 100);
      lbl.innerHTML = `Round <strong>${commitRound}/3</strong> | Committed: <strong style="color:var(--theme-green);">${committedCount}/${totalSlots} (${pct}%)</strong> | High-confidence slots lock first.`;
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
