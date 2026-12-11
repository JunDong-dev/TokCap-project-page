/* ==========================================================================
   TokCap Project Page — Interactive Controllers (SIGGRAPH Edition)
   Project Film Chapter Jumps,
   Chunk-Size Pareto Explorer, Sortable SOTA Table, Multi-Person & BibTeX.
   ========================================================================== */

(function () {
  const DATA = window.TOKCAP_DATA;
  if (!DATA) return;

  let sortCol = null;
  let sortAsc = true;

  function init() {
    initNavbarScroll();
    initProjectFilmChapters();
    initSotaTable();
    initMultiPerson();
    initBibTeX();
    initNavHighlight();
  }

  /* ------------------------------------------------------------------------
     0. Navbar Frosted State on Scroll
     ------------------------------------------------------------------------ */
  function initNavbarScroll() {
    const nav = document.getElementById('site-nav');
    if (!nav) return;
    const onScroll = () => {
      nav.classList.toggle('scrolled', window.scrollY > 40);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ------------------------------------------------------------------------
     2. SIGGRAPH Project Film Chapter Jump Controls
     ------------------------------------------------------------------------ */
  function initProjectFilmChapters() {
    const video = document.getElementById('project-film-video');
    const btns = Array.from(document.querySelectorAll('.chapter-btn[data-seek]'));
    if (!video || !btns.length) return;

    btns.forEach(btn => {
      btn.addEventListener('click', () => {
        const sec = parseFloat(btn.dataset.seek);
        if (!isNaN(sec)) {
          video.currentTime = sec;
          video.play().catch(() => {});
          btns.forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
        }
      });
    });

    video.addEventListener('timeupdate', () => {
      const t = video.currentTime;
      let activeBtn = btns[0];
      for (const b of btns) {
        if (t >= parseFloat(b.dataset.seek) - 0.25) activeBtn = b;
      }
      btns.forEach(b => b.classList.toggle('active', b === activeBtn));
    });
  }

  /* ------------------------------------------------------------------------
     4. Sortable Table 1 Streaming SOTA
     ------------------------------------------------------------------------ */
  function initSotaTable() {
    const tbody = document.getElementById('sota-tbody');
    if (!tbody) return;

    const cols = ['pa3', 'mp3', 'pve3', 'acc3', 'pa1', 'mp1', 'acc1', 'wa2', 'w2', 'rte2', 'fps'];
    const higherBetter = { fps: true };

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
            <td class="mono" style="color:var(--ink-light-muted);">${r.gpu}</td>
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
     5. Multi-Person Zero-Retraining Showcase (Tri-Color Rules, Uncropped)
     ------------------------------------------------------------------------ */
  function initMultiPerson() {
    const grid = document.getElementById('multiperson-grid');
    if (!grid) return;
    grid.innerHTML = DATA.multiPerson.map((item, idx) => `
      <div class="mp-card mp-accent-${idx % 3}">
        <video src="${item.video}" autoplay loop muted playsinline controls></video>
        <div class="mp-body">
          <h4>${item.title}</h4>
          <span class="win-chip">${item.tag}</span>
        </div>
      </div>
    `).join('');
  }

  /* ------------------------------------------------------------------------
     6. BibTeX Copy & Scrollspy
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
      const y = window.scrollY + 140;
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

document.querySelectorAll(".comparison-media").forEach((media) => {
  const video = media.querySelector("video");
  const button = media.querySelector(".comparison-play");
  video.controls = false;
  button.hidden = false;
  button.addEventListener("click", () => {
    video.controls = true;
    video.focus();
    button.hidden = true;
    video.play().catch(() => {});
  });
});
