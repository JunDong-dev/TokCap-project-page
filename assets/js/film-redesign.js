(() => {
  const hero = document.querySelector('#hero-bg-video');
  const heroButton = document.querySelector('#hero-video-toggle');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) hero.pause();
  const updateHero = () => {
    heroButton.textContent = hero.paused ? 'Play' : 'Pause';
    heroButton.setAttribute('aria-label', `${hero.paused ? 'Play' : 'Pause'} cover video`);
  };
  hero.addEventListener('pause', updateHero);
  hero.addEventListener('play', updateHero);
  heroButton.addEventListener('click', () => hero.paused ? hero.play().catch(() => {}) : hero.pause());
  updateHero();

  const film = document.querySelector('#project-film-video');
  const watchFilm = document.querySelector('#watch-project-film');
  if (film && watchFilm) {
    watchFilm.addEventListener('click', () => {
      hero.pause();
      film.play().catch(() => {});
    });
  }
})();
