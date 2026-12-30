/* Ladescreen: Das Logo zeichnet sich in der Bildmitte auf und bleibt dort stehen,
   bis der Editor bereit ist. Dann blendet es aus und der Vorhang geht auf.
   Klick oder Taste überspringt das Warten auf die Zeichnung. */
(() => {
  const splash = document.getElementById('splash');
  const app = document.getElementById('app');
  const logo = splash.querySelector('.logo');

  const HOLD = 600;    // ms, so lange steht das fertige Logo mindestens
  const LATEST = 8000; // ms, länger wartet niemand auf Schriften
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  app.inert = true;
  const ready = new Promise((done) => document.addEventListener('editor:ready', done, { once: true }));
  const drawn = Promise.allSettled(splash.getAnimations({ subtree: true }).map((stroke) => stroke.finished))
    .then(() => wait(HOLD));
  const skip = new Promise((done) => {
    splash.addEventListener('pointerdown', done, { once: true });
    addEventListener('keydown', done, { once: true });
  });

  async function leave() {
    document.documentElement.classList.remove('loading');
    app.inert = false;
    splash.style.pointerEvents = 'none';
    const fade = (el, delay, duration) => el.animate({ opacity: [1, 0] }, { delay, duration, easing: 'ease', fill: 'both' });
    // Erst das Logo, dann der Vorhang: So liegt es nie über dem Etikett.
    const moves = [fade(logo, 0, 400), fade(splash, 350, 600)];
    await Promise.race([Promise.allSettled(moves.map((move) => move.finished)), wait(1500)]);
    splash.remove();
  }

  Promise.race([Promise.all([ready, Promise.race([drawn, skip])]), wait(LATEST)]).then(leave);
})();
