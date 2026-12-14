// Page navigation, media and experiment controls.
(() => {
  const DATA = window.TOKCAP_DATA;
  let sortCol = null;
  let sortAsc = true;
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));
  const dialog = $('#media-dialog');
  const video = $('#demo');
  const zoom = $('#figure-zoom');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  function initSotaTable() {
    const tbody = document.getElementById('sota-tbody');
    if (!tbody) return;

    const cols = ['pa3', 'mp3', 'pve3', 'acc3', 'pa1', 'mp1', 'acc1', 'wa2', 'w2', 'rte2', 'fps'];
    const higherBetter = { fps: true };

    const ranks = {};
    cols.forEach((c) => {
      const vals = DATA.sotaStreaming.map((r) => r[c]).filter((v) => v !== null);
      const sorted = [...new Set(vals)].sort((a, b) => (higherBetter[c] ? b - a : a - b));
      ranks[c] = { best: sorted[0], second: sorted[1] };
    });

    function renderRows(rows) {
      tbody.innerHTML = rows
        .map((r) => {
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
        })
        .join('');
    }

    document.querySelectorAll('#sota-table thead th[data-sort]').forEach((th) => {
      const trigger = document.createElement('button');
      trigger.textContent = th.textContent;
      th.replaceChildren(trigger);
      trigger.addEventListener('click', () => {
        const col = th.dataset.sort;
        if (sortCol === col) {
          sortAsc = !sortAsc;
        } else {
          sortCol = col;
          sortAsc = !higherBetter[col];
        }
        th.parentElement.querySelector('[aria-sort]')?.removeAttribute('aria-sort');
        th.setAttribute('aria-sort', sortAsc ? 'ascending' : 'descending');
        const sorted = [...DATA.sotaStreaming].sort((a, b) => {
          const va = a[col],
            vb = b[col];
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

  function initNavigation() {
    const toggle = $('.mobile-toggle');
    const links = $$('.nav-links a');
    const sections = links.map((a) => $(a.hash));
    function setMenu(open) {
      toggle.setAttribute('aria-expanded', open);
      $('.nav-links').classList.toggle('open', open);
    }
    toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.mobile-toggle')) setMenu(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        setMenu(false);
        toggle.focus();
      }
    });
    let previous;
    function highlight() {
      const index =
        Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1
          ? links.length - 1
          : sections.findLastIndex((el) => el.getBoundingClientRect().top <= 150);
      if (previous === index) return;
      previous = index;
      links.forEach((a, i) => {
        a.classList.toggle('active', i === index);
        if (index === i) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      });
    }
    window.addEventListener('scroll', highlight, { passive: true });
    highlight();
  }

  function openVideo(source, title, isFilm = false) {
    $('#media-title').textContent = title;
    zoom.hidden = true;
    video.hidden = false;
    video.classList.toggle('project-film', isFilm);
    video.muted = !isFilm;
    video.loop = !isFilm;
    video.poster = source.poster;
    video.src = source.src;
    dialog.showModal();
    video.play().catch(() => {}); // Native controls remain available for manual play.
  }

  function initMedia() {
    if (typeof dialog.showModal === 'function') {
      $$('[data-project-film]').forEach((link) => {
        link.addEventListener('click', (event) => {
          if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          openVideo(
            { src: link.href, poster: 'assets/videos/tokcap-film-v15.jpg' },
            'TokCap · Project film',
            true
          );
        });
      });
    }
    $('#close-media').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      video.pause();
      video.removeAttribute('src');
      video.removeAttribute('poster');
      video.load();
      zoom.classList.remove('zoomed');
    });
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
    $$('.figure-stage img').forEach((img) => {
      const enlarge = document.createElement('button');
      enlarge.className = 'enlarge';
      enlarge.setAttribute('aria-label', 'Enlarge ' + img.alt);
      img.after(enlarge);
      enlarge.addEventListener('click', () => {
        $('#media-title').textContent = img.alt;
        video.hidden = true;
        zoom.hidden = false;
        zoom.firstElementChild.src = img.src;
        zoom.firstElementChild.alt = img.alt;
        dialog.showModal();
      });
    });
    zoom.addEventListener('click', () => zoom.classList.toggle('zoomed'));
  }

  function initGallery() {
    const cards = $$('.comparison-card');
    let start = 0;
    const mobile = matchMedia('(max-width: 780px)');
    function show(direction = 0) {
      const count = mobile.matches ? 1 : 3;
      start = (Math.floor(start / count) * count + count * direction + cards.length) % cards.length;
      cards.forEach((card, i) => {
        card.hidden = i < start || i >= start + count;
        const clip = card.querySelector('video');
        if (!card.hidden && !clip.poster) clip.poster = clip.dataset.poster;
      });
      $('#gallery-index').textContent =
        start + 1 + (count > 1 ? '–' + (start + count) : '') + ' / ' + cards.length;
    }
    $('#previous').addEventListener('click', () => show(-1));
    $('#next').addEventListener('click', () => show(1));
    mobile.addEventListener('change', () => show());
    cards.forEach((card) => {
      const clip = card.querySelector('video');
      const play = card.querySelector('.comparison-play');
      clip.controls = false;
      play.hidden = false;
      play.addEventListener('click', () => openVideo(clip, card.querySelector('h3').textContent));
    });
    show();
  }

  function initMultiPerson() {
    const grid = $('#multiperson-grid');
    const player = document.createElement('video');
    player.controls = true;
    player.playsInline = player.loop = player.muted = true;
    player.preload = 'none';
    const list = document.createElement('div');
    list.className = 'mp-list';
    grid.append(player, list);
    const select = (i, play) => {
      const item = DATA.multiPerson[i];
      Array.from(list.children).forEach((b, j) => b.setAttribute('aria-pressed', i === j));
      player.src = item.video;
      player.setAttribute('aria-label', item.title);
      if (play) player.play().catch(() => {});
    };
    DATA.multiPerson.forEach((item, i) => {
      const button = document.createElement('button');
      button.innerHTML = `<strong>${item.title}</strong><span>${item.tag.replace(' | ', ' · ')}</span>`;
      button.addEventListener('click', () => select(i, true));
      list.append(button);
    });
    let resume = !reducedMotion.matches;
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        if (!player.hasAttribute('src')) {
          player.preload = 'auto';
          select(0, resume);
        } else if (resume) player.play().catch(() => {});
      } else if (player.hasAttribute('src')) {
        resume = !player.paused;
        player.pause();
      }
    }).observe(grid);
  }

  initNavigation();
  initMedia();
  initGallery();
  initMultiPerson();
  initSotaTable();
})();
