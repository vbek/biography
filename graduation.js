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

    // ---------- Graduation caps tossed in the air (3D) ----------
    // A small 3D mortarboard model, rotated in 3D, shaded and drawn with perspective.
    // To remove the caps, set CAP_TOSS to false.
    const CAP_TOSS = true;
    const CAP_GRAVITY = 0.09;            // lower = slower, floatier flight (confetti uses 0.16)
    const SALUKI_SRC = 'images/graduation/saluki-white.png';
    let saluki = null;                   // white Saluki logo, loaded on first toss

    // Colours: official SIU Maroon, Pantone 209 / #6C0633 (rgb 108, 6, 51), with white lettering.
    // Model (units: board is 1 x 1). y is up, z points at the viewer.
    const CAP_MODEL = (() => {
        const faces = [];
        const h = 0.5, t = 0.035;                       // board half-width, half-thickness
        const B = (x, y, z) => [x, y, z];
        // board: top, bottom and four edges
        faces.push({ pts: [B(-h, t, -h), B(h, t, -h), B(h, t, h), B(-h, t, h)], color: [108, 6, 51], part: 'top', board: true });
        faces.push({ pts: [B(-h, -t, h), B(h, -t, h), B(h, -t, -h), B(-h, -t, -h)], color: [80, 4, 38], board: true });
        faces.push({ pts: [B(-h, -t, h), B(-h, t, h), B(h, t, h), B(h, -t, h)], color: [92, 5, 43], board: true });
        faces.push({ pts: [B(h, -t, -h), B(h, t, -h), B(-h, t, -h), B(-h, -t, -h)], color: [92, 5, 43], board: true });
        faces.push({ pts: [B(h, -t, h), B(h, t, h), B(h, t, -h), B(h, -t, -h)], color: [92, 5, 43], board: true });
        faces.push({ pts: [B(-h, -t, -h), B(-h, t, -h), B(-h, t, h), B(-h, -t, h)], color: [92, 5, 43], board: true });
        // skull cap: a slightly flared band under the board, plus its dark opening
        const seg = 16, r1 = 0.3, r2 = 0.33, y1 = -t, y2 = -0.36;
        const ring = (r, y) => Array.from({ length: seg }, (_, i) => {
            const a = (i / seg) * Math.PI * 2;
            return B(Math.cos(a) * r, y, Math.sin(a) * r);
        });
        const top = ring(r1, y1), bot = ring(r2, y2);
        for (let i = 0; i < seg; i++) {
            const j = (i + 1) % seg;
            faces.push({ pts: [top[i], top[j], bot[j], bot[i]], color: [84, 5, 40], axis: true });
        }
        faces.push({ pts: bot.slice(), color: [26, 2, 12], dark: true });   // inside of the cap
        // wind every face so its normal points outward (used to hide back faces)
        faces.forEach(f => {
            const c = [0, 1, 2].map(k => f.pts.reduce((s, q) => s + q[k], 0) / f.pts.length);
            const ref = f.axis ? [0, c[1], 0] : [0, 0, 0];
            const a = f.pts[0], b = f.pts[1], d = f.pts[2];
            const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
            const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
            if (n[0] * (c[0] - ref[0]) + n[1] * (c[1] - ref[1]) + n[2] * (c[2] - ref[2]) < 0) f.pts.reverse();
        });
        return faces;
    })();
    const LIGHT = (() => { const v = [-0.45, 0.75, 0.55], m = Math.hypot(...v); return v.map(c => c / m); })();

    function rotMatrix(ax, ay, az) {
        const [ca, sa, cb, sb, cc, sc] = [Math.cos(ax), Math.sin(ax), Math.cos(ay), Math.sin(ay), Math.cos(az), Math.sin(az)];
        // R = Rz * Ry * Rx
        return [
            [cc * cb, cc * sb * sa - sc * ca, cc * sb * ca + sc * sa],
            [sc * cb, sc * sb * sa + cc * ca, sc * sb * ca - cc * sa],
            [-sb,     cb * sa,                cb * ca]
        ];
    }
    const mul = (R, v) => [
        R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2],
        R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2],
        R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2]
    ];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

    function tossCaps(count) {
        if (!CAP_TOSS) return;
        if (!saluki) { saluki = new Image(); saluki.src = SALUKI_SRC; }
        const W = window.innerWidth, H = window.innerHeight;
        const small = W < 640;
        const spin = () => (Math.random() < 0.5 ? -1 : 1);
        for (let i = 0; i < count; i++) {
            setTimeout(() => {
                const size = small ? 40 + Math.random() * 10 : 56 + Math.random() * 16;
                const x = W * (0.12 + Math.random() * 0.76);
                // launch speed so the cap peaks roughly in the top third of the screen
                const v = Math.sqrt(2 * CAP_GRAVITY * H * (0.55 + Math.random() * 0.2)) * 1.25;
                particles.push({
                    shape: 'cap', cap: true, size,
                    x, y: H + 20,
                    vx: (W / 2 - x) * 0.004 + (Math.random() - 0.5) * 3,
                    vy: -v,
                    g: CAP_GRAVITY, drag: 0.996,
                    rot: 0, vr: 0,
                    // 3D orientation and tumble speeds (radians per frame)
                    ax: 0.35 + Math.random() * 0.5, ay: Math.random() * Math.PI * 2, az: (Math.random() - 0.5) * 0.5,
                    vax: spin() * (0.016 + Math.random() * 0.024),
                    vay: spin() * (0.012 + Math.random() * 0.018),
                    vaz: spin() * (0.003 + Math.random() * 0.007),
                    tilt: Math.random() * Math.PI * 2,
                    vt: 0.05 + Math.random() * 0.025,
                    life: 0
                });
                start();
            }, i * 140 + Math.random() * 120);
        }
    }

    function drawCap(p, dt) {
        p.ax += p.vax * dt; p.ay += p.vay * dt; p.az += p.vaz * dt;
        const K = p.size * 0.9, D = 4;                      // scale, camera distance
        const R = rotMatrix(p.ax, p.ay, p.az);
        const proj = v => { const f = D / (D - v[2]); return [v[0] * f * K, -v[1] * f * K]; };

        const drawn = [];
        for (const face of CAP_MODEL) {
            const w = face.pts.map(pt => mul(R, pt));
            const n = cross(sub(w[1], w[0]), sub(w[2], w[0]));
            const len = Math.hypot(n[0], n[1], n[2]) || 1;
            const nz = n[2] / len;
            if (nz <= 0) continue;                         // back face: hidden
            const lambert = Math.max(0, (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / len);
            const k = face.dark ? 1 : 0.42 + 0.75 * lambert;
            const c = face.color.map(ch => Math.min(255, Math.round(ch * k)));
            const z = w.reduce((s, q) => s + q[2], 0) / w.length;
            drawn.push({ z, pts: w.map(proj), fill: `rgb(${c[0]},${c[1]},${c[2]})`, top: face.part === 'top', board: !!face.board });
        }
        // Seen from above, the board hides the skull cap: draw the skull first.
        // Seen from below, the skull cap is in front: draw the board first.
        const topVisible = mul(R, [0, 1, 0])[2] > 0;
        drawn.sort((a, b) => (a.board === b.board ? a.z - b.z : (a.board === topVisible ? 1 : -1)));

        // tassel: button at the board's centre, cord to a corner, then hanging down
        const tTop = mul(R, [0, 0.05, 0]), corner = mul(R, [0.5, 0.04, 0]);
        const tasselFront = corner[2] > -0.05;
        const drawTassel = () => {
            const b = proj(tTop), c = proj(corner);
            const swing = Math.sin(p.tilt) * K * 0.12;
            const endX = c[0] + swing, endY = c[1] + K * 0.42;
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = Math.max(1.4, K * 0.035);
            ctx.lineCap = 'round';
            ctx.beginPath();
            if (topVisible) { ctx.moveTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); }
            else ctx.moveTo(c[0], c[1]);                   // cord runs over the hidden top
            ctx.quadraticCurveTo(c[0] + swing * 0.3, c[1] + K * 0.2, endX, endY);
            ctx.stroke();
            ctx.fillStyle = '#f59e0b';
            ctx.beginPath();
            ctx.moveTo(endX - K * 0.035, endY);
            ctx.lineTo(endX + K * 0.035, endY);
            ctx.lineTo(endX + K * 0.06, endY + K * 0.16);
            ctx.lineTo(endX - K * 0.06, endY + K * 0.16);
            ctx.closePath();
            ctx.fill();
        };

        if (!tasselFront) drawTassel();
        ctx.lineJoin = 'round';
        for (const d of drawn) {
            ctx.fillStyle = d.fill;
            ctx.beginPath();
            d.pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
            ctx.closePath();
            ctx.fill();
            // a faint edge keeps the cap readable on the dark theme
            // board edges get a faint highlight (readable on the dark theme); skull seams are hidden
            ctx.strokeStyle = d.board ? (d.top ? 'rgba(255, 210, 225, 0.35)' : 'rgba(255, 255, 255, 0.12)') : d.fill;
            ctx.lineWidth = d.board ? 0.8 : 1;
            ctx.stroke();
        }
        // Saluki logo on the board's back half, following its 3D angle
        if (topVisible && saluki && saluki.complete && saluki.naturalWidth) {
            const o = proj(mul(R, [0, 0.036, -0.235]));
            const ex = proj(mul(R, [1, 0.036, -0.235])), ez = proj(mul(R, [0, 0.036, 0.765]));
            const lw = 0.5, lh = lw * saluki.naturalHeight / saluki.naturalWidth;
            ctx.save();
            ctx.transform(ex[0] - o[0], ex[1] - o[1], ez[0] - o[0], ez[1] - o[1], o[0], o[1]);
            ctx.drawImage(saluki, -lw / 2, -lh / 2, lw, lh);
            ctx.restore();
        }
        // "SIU" in white on the board's front half
        if (topVisible) {
            const o = proj(mul(R, [0, 0.036, 0.22]));
            const ex = proj(mul(R, [1, 0.036, 0.22])), ez = proj(mul(R, [0, 0.036, 1.22]));
            ctx.save();
            ctx.transform(ex[0] - o[0], ex[1] - o[1], ez[0] - o[0], ez[1] - o[1], o[0], o[1]);
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.scale(0.01, 0.01);                          // draw at 30px, then scale into board units
            ctx.font = '700 30px Georgia, "Times New Roman", serif';
            ctx.fillText('SIU', 0, 2);
            ctx.restore();
        }
        // gold button on top, if the top faces us
        if (topVisible) {
            const b = proj(tTop);
            ctx.fillStyle = '#fbbf24';
            ctx.beginPath();
            ctx.arc(b[0], b[1], Math.max(1.5, K * 0.045), 0, Math.PI * 2);
            ctx.fill();
        }
        if (tasselFront) drawTassel();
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

    let lastT = 0;
    function start() {
        if (!rafId) { lastT = 0; rafId = requestAnimationFrame(tick); }
    }

    // Motion is scaled by elapsed time (dt = 1 at 60 fps), so it runs at the
    // same speed on 60 Hz, 120 Hz and 144 Hz screens.
    function tick(now) {
        const dt = lastT ? Math.min(3, (now - lastT) / 16.667) : 1;
        lastT = now;
        const W = window.innerWidth, H = window.innerHeight;
        ctx.clearRect(0, 0, W, H);
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.life++;
            const drag = Math.pow(p.drag, dt);
            p.vx *= drag;
            p.vy = p.vy * drag + p.g * dt;          // gravity
            if (!p.cap) p.vx += Math.sin(p.tilt) * 0.08 * dt;   // flutter
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
            p.tilt += p.vt * dt;
            const m = p.size ? p.size + 20 : 60;
            if (p.y > H + m || p.x < -m || p.x > W + m) { particles.splice(i, 1); continue; }

            const flip = Math.cos(p.tilt);           // 3D-ish spin
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.fillStyle = p.color;
            if (p.shape === 'cap') {
                drawCap(p, dt);
            } else if (p.shape === 'rect') {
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
        setTimeout(() => tossCaps(W < 640 ? 4 : 7), 250);
        setTimeout(() => rain(Math.round(120 * scale)), 800);
        setTimeout(() => stream(8000, Math.max(3, Math.round(7 * scale))), 1000);
        setTimeout(() => {
            burst(0, H * 0.6, -Math.PI / 4, Math.round(90 * scale), 0.7, power * 0.9);
            burst(W, H * 0.6, -Math.PI * 3 / 4, Math.round(90 * scale), 0.7, power * 0.9);
        }, 1700);
        setTimeout(() => {
            burst(0, H * 0.8, -Math.PI / 3.5, Math.round(70 * scale), 0.8, power);
            burst(W, H * 0.8, -Math.PI * 2.5 / 3.5, Math.round(70 * scale), 0.8, power);
            tossCaps(W < 640 ? 3 : 4);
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
