// ============================================
// GRADUATION — confetti, celebration card, gallery lightbox
// M.S. Computer Science, SIUC · December 12, 2026
// ============================================
(function () {
    'use strict';

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const SEEN_KEY = 'grad2026-celebrated';

    // ---------- Sound: crowd cheer + background clapping (muted by default) ----------
    // Both clips are cut from "Fireworks, End of Act Applause" by stephan
    // (public domain, Wikimedia Commons):
    //   crowd-cheer.m4a  the cheering, with the clapping softened
    //   clapping.m4a     the clapping, played quietly underneath
    // Visitors turn sound on with the speaker button; the choice is remembered.
    //
    // To drop the clapping, remove its line from SOUND_LAYERS (or set volume: 0).
    const SOUND_KEY = 'grad-sound';
    const SOUND_LAYERS = [
        { src: 'images/graduation/crowd-cheer.m4a', volume: 0.8 },
        { src: 'images/graduation/clapping.m4a',    volume: 0.4 }
    ];
    let soundOn = false;
    try { soundOn = localStorage.getItem(SOUND_KEY) === 'on'; } catch (_) {}
    let audios = null;
    let audioBlocked = false;

    function playCelebrationSound() {
        if (!soundOn) return;
        if (!audios) {
            audios = SOUND_LAYERS.filter(l => l.volume > 0).map(l => {
                const a = new Audio(l.src);
                a.volume = l.volume;
                return a;
            });
        }
        audioBlocked = false;
        audios.forEach(a => {
            a.currentTime = 0;
            const p = a.play();
            // Browsers block sound until the visitor interacts: show the button as muted then
            if (p && p.catch) p.catch(() => { audioBlocked = true; updateSoundBtn(); });
        });
    }

    function updateSoundBtn() {
        const btn = card && card.querySelector('.celebrate-sound');
        if (!btn) return;
        const on = soundOn && !audioBlocked;
        btn.innerHTML = on ? '<i class="fas fa-volume-high"></i>' : '<i class="fas fa-volume-xmark"></i><span>Sound</span>';
        btn.classList.toggle('muted', !on);
        btn.setAttribute('aria-label', on ? 'Mute cheering' : 'Play cheering');
        btn.title = on ? 'Mute' : 'Play cheers';
    }

    function setSound(on) {
        soundOn = on;
        try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch (_) {}
    }

    function toggleSound() {
        if (soundOn && !audioBlocked) {
            setSound(false);
            if (audios) audios.forEach(a => a.pause());
            updateSoundBtn();
        } else {
            setSound(true);
            audioBlocked = false;
            updateSoundBtn();
            celebrate();                     // cheer with a fresh round of confetti
        }
    }

    // ---------- Confetti ----------
    const COLORS = ['#7d1f2e', '#b4313f', '#f47c20', '#fbbf24', '#ffffff', '#22d3ee', '#818cf8', '#f472b6'];
    let canvas, ctx, particles = [], rafId = null, dpr = 1;

    function setupCanvas() {
        if (canvas) return;
        canvas = document.createElement('canvas');
        canvas.id = 'confetti-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        document.body.appendChild(canvas);
        ctx = canvas.getContext('2d');
        resize();
        window.addEventListener('resize', resize);
    }
    function resize() {
        if (!canvas) return;
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = window.innerWidth * dpr;
        canvas.height = window.innerHeight * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function makeParticle(x, y, angle, speed) {
        const shape = Math.random();
        return {
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            w: 6 + Math.random() * 7,
            h: 8 + Math.random() * 10,
            color: COLORS[(Math.random() * COLORS.length) | 0],
            shape: shape < 0.55 ? 'rect' : shape < 0.85 ? 'circle' : 'ribbon',
            rot: Math.random() * Math.PI * 2,
            vr: (Math.random() - 0.5) * 0.3,
            tilt: Math.random() * Math.PI * 2,
            vt: 0.05 + Math.random() * 0.1,
            drag: 0.985 + Math.random() * 0.01,
            g: 0.16,
            life: 0
        };
    }

    // Cannon burst from a point, aimed at `angle` (radians) with spread
    function burst(x, y, angle, count, spread, power) {
        for (let i = 0; i < count; i++) {
            const a = angle + (Math.random() - 0.5) * spread;
            const s = power * (0.55 + Math.random() * 0.65);
            particles.push(makeParticle(x, y, a, s));
        }
        start();
    }

    // Gentle rain from the top
    function rain(count) {
        const W = window.innerWidth;
        for (let i = 0; i < count; i++) {
            const p = makeParticle(Math.random() * W, -20 - Math.random() * 200, Math.PI / 2, 1 + Math.random() * 2);
            p.vx = (Math.random() - 0.5) * 2;
            p.g = 0.04 + Math.random() * 0.03;       // floaty: drifts down slowly
            p.drag = 0.98;
            particles.push(p);
        }
        start();
    }

    function start() {
        if (!rafId) rafId = requestAnimationFrame(tick);
    }

    function tick() {
        const W = window.innerWidth, H = window.innerHeight;
        ctx.clearRect(0, 0, W, H);
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.life++;
            p.vx *= p.drag;
            p.vy = p.vy * p.drag + p.g;             // gravity
            p.vx += Math.sin(p.tilt) * 0.08;         // flutter
            p.x += p.vx;
            p.y += p.vy;
            p.rot += p.vr;
            p.tilt += p.vt;
            if (p.y > H + 40 || p.x < -60 || p.x > W + 60) { particles.splice(i, 1); continue; }

            const flip = Math.cos(p.tilt);           // 3D-ish spin
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.fillStyle = p.color;
            if (p.shape === 'rect') {
                ctx.fillRect(-p.w / 2, -p.h / 2 * flip, p.w, p.h * flip);
            } else if (p.shape === 'circle') {
                ctx.beginPath();
                ctx.ellipse(0, 0, p.w / 2, Math.abs(p.w / 2 * flip) + 0.5, 0, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.strokeStyle = p.color;
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.moveTo(-p.h, 0);
                ctx.quadraticCurveTo(0, p.h * flip, p.h, 0);
                ctx.stroke();
            }
            ctx.restore();
        }
        if (particles.length) {
            rafId = requestAnimationFrame(tick);
        } else {
            rafId = null;
            ctx.clearRect(0, 0, W, H);
        }
    }

    let streamTimer = null;
    // Keep a steady shower falling for `ms` milliseconds
    function stream(ms, perTick) {
        clearInterval(streamTimer);
        const end = Date.now() + ms;
        streamTimer = setInterval(() => {
            if (Date.now() > end) { clearInterval(streamTimer); return; }
            if (particles.length < 900) rain(perTick);
        }, 120);
    }

    function celebrate() {
        playCelebrationSound();
        if (reduceMotion) return;
        setupCanvas();
        const W = window.innerWidth, H = window.innerHeight;
        const scale = W < 640 ? 0.55 : 1;
        const n = Math.round(160 * scale);
        const power = W < 640 ? 18 : 25;
        burst(0, H * 0.85, -Math.PI / 3, n, 0.9, power);              // bottom-left cannon
        burst(W, H * 0.85, -Math.PI * 2 / 3, n, 0.9, power);          // bottom-right cannon
        setTimeout(() => burst(W / 2, H * 0.35, -Math.PI / 2, Math.round(130 * scale), Math.PI * 1.6, power * 0.6), 450);
        setTimeout(() => rain(Math.round(120 * scale)), 800);
        setTimeout(() => stream(8000, Math.max(3, Math.round(7 * scale))), 1000);
        setTimeout(() => {
            burst(0, H * 0.6, -Math.PI / 4, Math.round(90 * scale), 0.7, power * 0.9);
            burst(W, H * 0.6, -Math.PI * 3 / 4, Math.round(90 * scale), 0.7, power * 0.9);
        }, 1700);
        setTimeout(() => {
            burst(0, H * 0.8, -Math.PI / 3.5, Math.round(70 * scale), 0.8, power);
            burst(W, H * 0.8, -Math.PI * 2.5 / 3.5, Math.round(70 * scale), 0.8, power);
        }, 4200);
    }

    // ---------- Celebration card ----------
    const CARD_MS = 12000;
    let hideTimer = null, timerAnim = null;

    function buildCard() {
        const card = document.createElement('div');
        card.className = 'celebrate-card';
        card.setAttribute('role', 'status');
        card.setAttribute('aria-live', 'polite');
        card.innerHTML = `
            <div class="celebrate-inner">
                <div class="celebrate-icon"><i class="fas fa-graduation-cap"></i></div>
                <div class="celebrate-body">
                    <span class="celebrate-kicker">🎉 Congratulations</span>
                    <h2 class="celebrate-title">Officially graduated!</h2>
                    <p class="celebrate-degree">Master of Science in Computer Science</p>
                    <p class="celebrate-meta">Southern Illinois University Carbondale<br>Commencement · December 12, 2026</p>
                    <div class="celebrate-actions">
                        <a href="#graduation" class="celebrate-btn primary"><i class="fas fa-images"></i> See the moments</a>
                        <button type="button" class="celebrate-btn again"><i class="fas fa-wand-magic-sparkles"></i> Celebrate again</button>
                    </div>
                </div>
                <button type="button" class="celebrate-sound muted" aria-label="Play cheering" title="Play cheers"><i class="fas fa-volume-xmark"></i><span>Sound</span></button>
                <button type="button" class="celebrate-close" aria-label="Dismiss"><i class="fas fa-xmark"></i></button>
                <div class="celebrate-timer"></div>
            </div>`;
        document.body.appendChild(card);

        card.querySelector('.celebrate-close').addEventListener('click', () => hideCard(card));
        card.querySelector('.celebrate-btn.primary').addEventListener('click', () => hideCard(card));
        card.querySelector('.again').addEventListener('click', () => { audioBlocked = false; celebrate(); updateSoundBtn(); armTimer(card); });
        card.querySelector('.celebrate-sound').addEventListener('click', () => { toggleSound(); armTimer(card); });
        card.addEventListener('mouseenter', () => pauseTimer());
        card.addEventListener('mouseleave', () => armTimer(card));
        return card;
    }

    function armTimer(card) {
        clearTimeout(hideTimer);
        const bar = card.querySelector('.celebrate-timer');
        if (timerAnim) timerAnim.cancel();
        if (bar.animate) {
            timerAnim = bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: CARD_MS, easing: 'linear', fill: 'forwards' });
        }
        hideTimer = setTimeout(() => hideCard(card), CARD_MS);
    }
    function pauseTimer() {
        clearTimeout(hideTimer);
        if (timerAnim) timerAnim.pause();
    }
    function hideCard(card) {
        clearTimeout(hideTimer);
        card.classList.remove('show');
    }

    let card = null;
    function showCelebration(fromClick) {
        if (!card) card = buildCard();
        requestAnimationFrame(() => card.classList.add('show'));
        armTimer(card);
        if (fromClick === true) audioBlocked = false;
        celebrate();
        updateSoundBtn();
    }

    // ---------- Gallery + lightbox ----------
    function initGallery() {
        const tiles = Array.from(document.querySelectorAll('.grad-tile'));
        if (!tiles.length) return;

        // Autoplay muted preview videos only while visible
        const vids = document.querySelectorAll('.grad-tile video');
        if ('IntersectionObserver' in window) {
            const vObs = new IntersectionObserver(entries => {
                entries.forEach(e => {
                    const v = e.target;
                    if (e.isIntersecting && !reduceMotion) { v.play().catch(() => {}); }
                    else { v.pause(); }
                });
            }, { threshold: 0.35 });
            vids.forEach(v => vObs.observe(v));
        }

        const lb = document.createElement('div');
        lb.className = 'grad-lightbox';
        lb.setAttribute('role', 'dialog');
        lb.setAttribute('aria-modal', 'true');
        lb.setAttribute('aria-label', 'Graduation photo viewer');
        lb.innerHTML = `
            <button type="button" class="lb-btn lb-close" aria-label="Close"><i class="fas fa-xmark"></i></button>
            <button type="button" class="lb-btn lb-prev" aria-label="Previous"><i class="fas fa-angle-left"></i></button>
            <button type="button" class="lb-btn lb-next" aria-label="Next"><i class="fas fa-angle-right"></i></button>
            <figure><div class="lb-media"></div><figcaption></figcaption></figure>`;
        document.body.appendChild(lb);
        const media = lb.querySelector('.lb-media');
        const cap = lb.querySelector('figcaption');
        let idx = 0, lastFocus = null;

        function render() {
            const t = tiles[idx];
            const caption = t.dataset.caption || '';
            media.innerHTML = '';
            if (t.dataset.type === 'video') {
                const v = document.createElement('video');
                v.src = t.dataset.src;
                v.controls = true;
                v.autoplay = true;
                v.playsInline = true;
                v.poster = t.dataset.poster || '';
                media.appendChild(v);
            } else {
                const img = document.createElement('img');
                img.src = t.dataset.src;
                img.alt = caption;
                media.appendChild(img);
            }
            cap.textContent = `${caption}  ·  ${idx + 1} / ${tiles.length}`;
        }
        function open(i) {
            idx = i;
            lastFocus = document.activeElement;
            render();
            lb.classList.add('open');
            document.body.style.overflow = 'hidden';
            lb.querySelector('.lb-close').focus();
        }
        function close() {
            lb.classList.remove('open');
            media.innerHTML = '';
            document.body.style.overflow = '';
            if (lastFocus) lastFocus.focus();
        }
        const step = d => { idx = (idx + d + tiles.length) % tiles.length; render(); };

        tiles.forEach((t, i) => t.addEventListener('click', () => open(i)));
        lb.querySelector('.lb-close').addEventListener('click', close);
        lb.querySelector('.lb-prev').addEventListener('click', () => step(-1));
        lb.querySelector('.lb-next').addEventListener('click', () => step(1));
        lb.addEventListener('click', e => { if (e.target === lb) close(); });
        document.addEventListener('keydown', e => {
            if (!lb.classList.contains('open')) return;
            if (e.key === 'Escape') close();
            else if (e.key === 'ArrowLeft') step(-1);
            else if (e.key === 'ArrowRight') step(1);
        });
        let touchX = null;
        lb.addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
        lb.addEventListener('touchend', e => {
            if (touchX === null) return;
            const dx = e.changedTouches[0].clientX - touchX;
            if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
            touchX = null;
        });
    }

    function init() {
        initGallery();

        const badge = document.querySelector('.grad-badge');
        if (badge) badge.addEventListener('click', () => showCelebration(true));

        // Celebrate once per browser session, shortly after the page settles
        let seen = false;
        try { seen = sessionStorage.getItem(SEEN_KEY) === '1'; sessionStorage.setItem(SEEN_KEY, '1'); } catch (_) {}
        if (!seen) setTimeout(showCelebration, 700);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
