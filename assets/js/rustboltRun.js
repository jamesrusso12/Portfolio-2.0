/**
 * rustboltRun.js: "Rustbolt Run", the playable game in the landing page hero.
 *
 * An original one-button pixel runner. You drive the Kettle, a six-wheeled
 * steam salvage crawler, across a scrapyard moon. Hold to fire the steam jets
 * and rise, let go to drop. The plough smashes crates and walkers, the cannon
 * fires by itself when something hostile is lined up, and everything striped
 * red has to be avoided.
 *
 * Rules this module holds to:
 *   1. The canvas is NEVER blank: idle, playing and finished all draw a scene.
 *   2. Nothing on the page is gated behind playing it.
 *   3. prefers-reduced-motion removes shake, flashes and most particles.
 *
 * How the pixel look works: the canvas is only 208 x 143 real pixels and CSS
 * stretches it with image-rendering: pixelated. All drawing is rounded to whole
 * pixels, so the art stays chunky at any size and never needs a resize handler.
 */
(function () {
    'use strict';

    // ---- tuning ----------------------------------------------------------
    // Units are low-res pixels and seconds.
    var W = 208, H = 143;
    var GROUND = 120, CEILING = 13;
    var CAR_X = 24, CAR_W = 32, CAR_H = 17;
    var GRAVITY = 340, LIFT = 330, HOP = 72;
    var MAX_RISE = 112, MAX_FALL = 165;
    var STEAM_USE = 0.46, STEAM_GROUND = 1.1, STEAM_AIR = 0.12;
    var SPEED_START = 80, SPEED_MAX = 142;
    var FIRE_EVERY = 0.26, BULLET_SPEED = 250;
    var MAX_ARMOUR = 3, COMBO_WINDOW = 2.6;
    var BEST_KEY = 'rustbolt-best';

    // One letter per colour, shared by every sprite below.
    var INK = {
        K: '#17120F', O: '#D9642C', D: '#97401F', C: '#F2DFB6', S: '#8D979C',
        L: '#C3CBCE', T: '#6FD6C6', W: '#FFFFFF', Y: '#FFB020', G: '#9BC848',
        R: '#E5483B', B: '#8A5F38', N: '#5E3F26', P: '#7E6AA8', V: '#4C3F70'
    };

    var ART = {
        kettle: [
            '....KKK.........................',
            '....KSK.......KKKKKK............',
            '....KSK......KTTWWTTK...........',
            '....KSK.....KTTTTWWTTK..........',
            '..KKKSKKKKKKKTTTTTTTTKK.........',
            '.KOOOOOOOOCCCCCCCCCCCCCKKK......',
            'KOOYYOOOOOCCCCCCCCCCCCCOOOKK....',
            'KOOOOOOOOOOOOOOOOOOOOOOOOOOKLK..',
            'KDDOODDOODDOODDOODDOODDOODDKSLK.',
            'KDDDDDDDDDDDDDDDDDDDDDDDDDDKSSLK',
            '.KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK'
        ],
        crate: [
            'KKKKKKKKKKK',
            'KBBBBBBBBBK',
            'KBNBBBBBNBK',
            'KBBNBBBNBBK',
            'KBBBNBNBBBK',
            'KBBBBNBBBBK',
            'KBBBNBNBBBK',
            'KBBNBBBNBBK',
            'KBNBBBBBNBK',
            'KBBBBBBBBBK',
            'KKKKKKKKKKK'
        ],
        walkerA: [
            '...KKKKK...',
            '..KPPPPPK..',
            '.KPYYPPPPK.',
            '.KPYYPPPPK.',
            '.KVVVVVVVK.',
            '..KKKKKKK..',
            '..K..K..K..',
            '.K...K...K.',
            '.K..K....K.'
        ],
        walkerB: [
            '...KKKKK...',
            '..KPPPPPK..',
            '.KPYYPPPPK.',
            '.KPYYPPPPK.',
            '.KVVVVVVVK.',
            '..KKKKKKK..',
            '...K.K.K...',
            '...K.K..K..',
            '..K...K..K.'
        ],
        mothA: [
            'KK.......KK',
            'KPPK...KPPK',
            '.KPPKKKPPK.',
            '..KYYVVVK..',
            '..KYYVVVK..',
            '...KKKKK...'
        ],
        mothB: [
            '...........',
            '...KKKKK...',
            '..KYYVVVK..',
            '.KKYYVVVKK.',
            'KPPKKKKKPPK',
            'KKK.....KKK'
        ],
        bolt: [
            '.GGG.',
            'GWGGG',
            'GGKGG',
            'GGGGG',
            '.GGG.'
        ],
        repair: [
            'KKKKKKKKK',
            'KCCCCCCCK',
            'KCCCGCCCK',
            'KCCCGCCCK',
            'KCGGGGGCK',
            'KCCCGCCCK',
            'KCCCGCCCK',
            'KCCCCCCCK',
            'KKKKKKKKK'
        ]
    };

    /** Paint a letter grid once into its own small canvas, so that drawing a
     *  sprite later is a single fast image copy. */
    function bake(rows) {
        var c = document.createElement('canvas');
        c.width = rows[0].length;
        c.height = rows.length;
        var g = c.getContext('2d');
        rows.forEach(function (row, y) {
            for (var x = 0; x < row.length; x++) {
                var ink = INK[row.charAt(x)];
                if (ink) { g.fillStyle = ink; g.fillRect(x, y, 1, 1); }
            }
        });
        return c;
    }

    function rand(a, b) { return a + Math.random() * (b - a); }
    function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

    /** Do two rectangles overlap? Each has x, y, w, h. */
    function hits(a, b) {
        return a.x < b.x + b.w && a.x + a.w > b.x &&
               a.y < b.y + b.h && a.y + a.h > b.y;
    }

    document.addEventListener('DOMContentLoaded', function () {
        var root = document.querySelector('[data-runner]');
        if (!root) return;

        var canvas = root.querySelector('canvas');
        var overlay = root.querySelector('[data-demo-overlay]');
        var titleEl = root.querySelector('[data-demo-title]');
        var subEl = root.querySelector('[data-demo-sub]');
        var playBtn = root.querySelector('[data-demo-play]');
        var skipBtn = root.querySelector('[data-demo-skip]');
        var scoreEl = root.querySelector('[data-demo-score]');
        var comboEl = root.querySelector('[data-demo-combo]');
        if (!canvas || !overlay || !playBtn) return;

        canvas.width = W;
        canvas.height = H;
        var ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.imageSmoothingEnabled = false;

        var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var sprites = {};
        Object.keys(ART).forEach(function (k) { sprites[k] = bake(ART[k]); });

        // ---- state -------------------------------------------------------
        var phase = 'idle';            // idle | playing | over
        var holding = false, keyDown = false;
        var car, things, shots, sparks, bits;
        var travelled, points, combo, comboLeft, bestCombo;
        var nextSpawn, lastKind, fireIn, recoil;
        var shake = 0, hitStop = 0, flash = 0;
        var rafId = 0, lastFrame = 0, onScreen = true;

        function reset() {
            car = { y: GROUND - CAR_H, vy: 0, steam: 1, armour: MAX_ARMOUR, safe: 0, grounded: true };
            things = []; shots = []; sparks = []; bits = [];
            travelled = 0; points = 0; combo = 0; comboLeft = 0; bestCombo = 0;
            nextSpawn = 130; lastKind = ''; fireIn = 0; recoil = 0;
            shake = 0; hitStop = 0; flash = 0;
        }

        function speed() { return Math.min(SPEED_MAX, SPEED_START + travelled * 0.0075); }
        function score() { return Math.floor(travelled / 10) + points; }

        function carBox() {
            // Slightly smaller than the art, so near misses feel fair.
            return { x: CAR_X + 3, y: car.y + 4, w: CAR_W - 6, h: CAR_H - 5 };
        }

        // ---- saved best --------------------------------------------------
        // Storage can throw when it is blocked, and the game must not care.
        function readBest() {
            try { return parseInt(window.localStorage.getItem(BEST_KEY), 10) || 0; }
            catch (e) { return 0; }
        }
        function writeBest(n) {
            try { window.localStorage.setItem(BEST_KEY, String(n)); } catch (e) { /* ignore */ }
        }

        // ---- spawning ----------------------------------------------------
        function addSlag(x, h) {
            things.push({ kind: 'slag', x: x, y: GROUND - h, w: 14, h: h });
        }
        function addChain(x, len) {
            things.push({ kind: 'chain', x: x, y: 0, w: 11, h: len });
        }
        function addCrate(x, level) {
            things.push({ kind: 'crate', x: x, y: GROUND - 11 * (level + 1), w: 11, h: 11 });
        }
        function addBolts(x, y, n, arc) {
            for (var i = 0; i < n; i++) {
                var lift = arc ? Math.sin(i / (n - 1) * Math.PI) * 26 : 0;
                things.push({ kind: 'bolt', x: x + i * 11, y: y - lift, w: 5, h: 5 });
            }
        }

        var PATTERNS = {
            crates: function (x) {
                addCrate(x, 0); addCrate(x + 12, 0);
                if (Math.random() < 0.6) addCrate(x + 6, 1);
                return 26;
            },
            slag: function (x) {
                addSlag(x, Math.round(rand(12, 24)));
                addBolts(x - 15, GROUND - 38, 5, true);
                return 34;
            },
            chain: function (x) {
                addChain(x, Math.round(rand(52, 76)));
                addBolts(x - 12, GROUND - 12, 4, false);
                return 30;
            },
            walker: function (x) {
                things.push({ kind: 'walker', x: x, y: GROUND - 9, w: 11, h: 9, hp: 2, fire: rand(0.4, 1) });
                return 20;
            },
            moth: function (x) {
                var y = rand(34, 82);
                things.push({ kind: 'moth', x: x, y: y, base: y, w: 11, h: 6, hp: 2, t: rand(0, 6), fire: rand(0.7, 1.5) });
                return 20;
            },
            gate: function (x) {
                var h = Math.round(rand(14, 30));
                addSlag(x, h);
                addChain(x + 1, GROUND - h - 52);
                return 24;
            },
            repair: function (x) {
                things.push({ kind: 'repair', x: x, y: rand(48, 88), w: 9, h: 9 });
                return 16;
            }
        };

        function spawn() {
            var kinds = ['crates', 'crates', 'slag', 'walker'];
            if (travelled > 500) kinds.push('chain', 'moth');
            if (travelled > 1500) kinds.push('gate', 'moth', 'walker');
            if (car.armour < MAX_ARMOUR && travelled > 900) kinds.push('repair');
            kinds = kinds.filter(function (k) { return k !== lastKind; });
            lastKind = pick(kinds);
            var width = PATTERNS[lastKind](W + 8);
            // The gap grows with speed, so reaction time stays roughly level.
            nextSpawn = width + speed() * rand(0.62, 1.0);
        }

        // ---- feedback ----------------------------------------------------
        function burst(x, y, colours, n) {
            if (reduceMotion) n = Math.min(n, 3);
            for (var i = 0; i < n; i++) {
                bits.push({
                    x: x, y: y, vx: rand(-70, 90), vy: rand(-110, 20),
                    t: 0, life: rand(0.25, 0.6), size: Math.random() < 0.4 ? 2 : 1,
                    ink: INK[pick(colours)], g: 260
                });
            }
        }

        function steamPuff() {
            [3, 20].forEach(function (dx) {
                bits.push({
                    x: CAR_X + dx + rand(0, 4), y: car.y + CAR_H - 3,
                    vx: rand(-60, -25), vy: rand(50, 95),
                    t: 0, life: rand(0.16, 0.32), size: 2,
                    ink: Math.random() < 0.3 ? INK.Y : INK.C, g: 0
                });
            });
        }

        function thump(size) {
            hitStop = size > 4 ? 0.07 : 0.035;
            if (!reduceMotion) shake = Math.max(shake, size);
        }

        function award(n, x, y, colours) {
            combo++;
            comboLeft = COMBO_WINDOW;
            bestCombo = Math.max(bestCombo, combo);
            points += n * Math.min(combo, 8);
            burst(x, y, colours, 14);
            thump(combo % 5 === 0 ? 5 : 3);
        }

        function hurt() {
            if (car.safe > 0) return;
            car.armour--;
            car.safe = 1.3;
            combo = 0; comboLeft = 0;
            flash = reduceMotion ? 0 : 1;
            thump(6);
            burst(CAR_X + 24, car.y + 8, ['O', 'Y', 'S'], 20);
        }

        function updateHud() {
            if (scoreEl) scoreEl.textContent = score();
            if (comboEl) {
                comboEl.textContent = 'x' + combo;
                comboEl.classList.toggle('is-hot', combo >= 5);
            }
        }

        // ---- simulation --------------------------------------------------
        function stepCar(dt) {
            var lifting = holding && car.steam > 0;
            if (lifting) {
                if (car.grounded) car.vy = -HOP;      // a quick tap is a hop
                car.vy -= LIFT * dt;
                car.steam = Math.max(0, car.steam - STEAM_USE * dt);
                if (!reduceMotion || Math.random() < 0.2) steamPuff();
            } else {
                car.vy += GRAVITY * dt;
                if (!holding) {
                    car.steam = Math.min(1, car.steam + (car.grounded ? STEAM_GROUND : STEAM_AIR) * dt);
                }
            }
            car.vy = Math.max(-MAX_RISE, Math.min(MAX_FALL, car.vy));
            car.y += car.vy * dt;

            var floor = GROUND - CAR_H;
            if (car.y < CEILING) { car.y = CEILING; car.vy = Math.max(0, car.vy); }
            if (car.y >= floor) {
                if (!car.grounded && car.vy > 90) burst(CAR_X + 14, GROUND - 1, ['B', 'N'], 7);
                car.y = floor; car.vy = 0; car.grounded = true;
            } else {
                car.grounded = false;
            }
            car.safe = Math.max(0, car.safe - dt);
        }

        function stepGun(dt) {
            fireIn -= dt;
            recoil = Math.max(0, recoil - dt * 18);
            if (fireIn > 0) return;
            var muzzle = car.y + 6;
            var lined = things.some(function (t) {
                return t.hp && t.x > CAR_X + CAR_W && t.x < W - 4 &&
                       muzzle > t.y - 9 && muzzle < t.y + t.h + 9;
            });
            if (!lined) return;
            fireIn = FIRE_EVERY;
            recoil = 2;
            shots.push({ x: CAR_X + CAR_W, y: muzzle, w: 6, h: 3 });
        }

        function stepThing(t, dt, move) {
            t.x -= move;
            if (t.kind === 'moth') { t.t += dt * 3; t.y = t.base + Math.sin(t.t) * 9; }
            if (t.kind === 'walker') t.x -= 12 * dt;
            if (t.fire !== undefined && t.x < W - 10 && t.x > CAR_X + 60) {
                t.fire -= dt;
                if (t.fire <= 0) {
                    t.fire = 1.9;
                    sparks.push({ x: t.x - 3, y: t.y + 2, w: 3, h: 3 });
                }
            }
        }

        function touch(t) {
            var cx = t.x + t.w / 2, cy = t.y + t.h / 2;
            switch (t.kind) {
                case 'bolt': points += 5; burst(cx, cy, ['G', 'W'], 3); t.dead = true; break;
                case 'repair':
                    car.armour = Math.min(MAX_ARMOUR, car.armour + 1);
                    burst(cx, cy, ['G', 'C'], 12); t.dead = true; break;
                case 'crate': award(10, cx, cy, ['B', 'N', 'C']); t.dead = true; break;
                case 'walker': award(20, cx, cy, ['P', 'V', 'Y']); t.dead = true; break;
                case 'moth': hurt(); burst(cx, cy, ['P', 'Y'], 8); t.dead = true; break;
                default: hurt();       // slag and chains stay put
            }
        }

        function stepShots(dt) {
            shots.forEach(function (s) {
                s.x += BULLET_SPEED * dt;
                things.forEach(function (t) {
                    if (s.dead || t.dead || t.kind === 'bolt' || t.kind === 'repair' || !hits(s, t)) return;
                    s.dead = true;
                    if (t.kind === 'crate') {
                        t.dead = true;
                        award(10, t.x + 5, t.y + 5, ['B', 'N', 'C']);
                    } else if (t.hp) {
                        t.hp--;
                        if (t.hp > 0) { burst(s.x + 4, s.y, ['Y', 'W'], 4); return; }
                        t.dead = true;
                        award(25, t.x + 5, t.y + 4, ['P', 'V', 'Y']);
                    } else {
                        burst(s.x + 4, s.y, ['S', 'Y'], 4);
                    }
                });
            });
        }

        function alive(o) { return !o.dead && o.x + (o.w || 2) > -4 && o.x < W + 90; }

        function step(dt) {
            // Hit-stop slows the world for a few frames so an impact registers.
            if (hitStop > 0) { hitStop -= dt; dt *= 0.08; }

            var move = speed() * dt;
            travelled += move;
            nextSpawn -= move;
            if (nextSpawn <= 0) spawn();

            stepCar(dt);
            stepGun(dt);
            things.forEach(function (t) { stepThing(t, dt, move); });
            stepShots(dt);

            var box = carBox();
            things.forEach(function (t) { if (!t.dead && hits(box, t)) touch(t); });
            sparks.forEach(function (s) {
                s.x -= move + 42 * dt;
                if (hits(box, s)) { s.dead = true; hurt(); }
            });
            bits.forEach(function (b) {
                b.t += dt; b.vy += b.g * dt;
                b.x += b.vx * dt; b.y += b.vy * dt;
                if (b.t >= b.life) b.dead = true;
            });

            things = things.filter(alive);
            shots = shots.filter(alive);
            sparks = sparks.filter(alive);
            bits = bits.filter(alive);

            if (comboLeft > 0) { comboLeft -= dt; if (comboLeft <= 0) combo = 0; }
            shake = Math.max(0, shake - dt * 22);
            flash = Math.max(0, flash - dt * 4);
            return car.armour > 0;
        }

        // ---- drawing -----------------------------------------------------
        function rect(x, y, w, h, colour) {
            ctx.fillStyle = colour;
            ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
        }
        function sprite(name, x, y) { ctx.drawImage(sprites[name], Math.round(x), Math.round(y)); }

        /** A repeating row of stepped scrap heaps. A smaller rate moves slower,
         *  which reads as further away. */
        function drawHeaps(rate, base, height, colour, seed) {
            var tile = 46, off = (travelled * rate) % (tile * 8);
            for (var i = 0; i < 14; i++) {
                var x = i * tile - off;
                if (x > W || x < -tile * 1.5) continue;
                var h = height * (0.5 + ((i % 8) * seed % 7) / 12);
                for (var s = 0; s < 4; s++) {
                    rect(x + s * 6, base - h * (s + 1) / 4, tile + 14 - s * 12, h / 4 + 1, colour);
                }
            }
        }

        function drawWorld() {
            rect(0, 0, W, H, '#0B110F');
            rect(0, 44, W, 30, '#0F1A16');
            rect(0, 74, W, 46, '#15251D');
            for (var i = 0; i < 26; i++) {
                // Stepping by the golden ratio scatters points evenly without clumps.
                rect((i * 0.618 % 1) * W, (i * i * 0.281 % 1) * 66, 1, 1, i % 4 ? '#4A6154' : '#A9C49A');
            }
            // A cracked, banded moon, stepped so that it stays blocky.
            [[158, 20, 18, 26], [154, 24, 26, 18], [156, 22, 22, 22]].forEach(function (m) {
                rect(m[0], m[1], m[2], m[3], '#5F7F3A');
            });
            rect(158, 28, 14, 2, '#486230'); rect(163, 37, 15, 2, '#486230');
            rect(160, 23, 5, 3, '#86AB4F');

            drawHeaps(0.12, 120, 44, '#1A2C22', 3);
            drawHeaps(0.3, 120, 26, '#22382A', 5);

            rect(0, GROUND, W, H - GROUND, '#3B2A1E');
            rect(0, GROUND, W, 2, '#A06A3B');
            var off = travelled % 26;
            for (var g = -1; g < 9; g++) {
                rect(g * 26 - off, GROUND + 6, 9, 1, '#5E3F26');
                rect(g * 26 + 13 - off, GROUND + 13, 6, 2, '#2A1D15');
            }
        }

        function stripes(x, y, w, h) {
            for (var i = 0; i < h; i += 4) rect(x, y + i, w, Math.min(2, h - i), INK.R);
        }

        function drawThing(t) {
            var beat = Math.floor(travelled / 9) % 2;
            var x = Math.round(t.x), y = Math.round(t.y);
            if (t.kind === 'slag') {
                rect(x, y + 4, 14, t.h - 4, INK.K);
                rect(x + 1, y + 5, 12, t.h - 5, '#5B6266');
                rect(x + 2, y, 2, 5, INK.L); rect(x + 6, y - 2, 2, 7, INK.L); rect(x + 10, y, 2, 5, INK.L);
                stripes(x + 1, y + 6, 12, t.h - 7);
            } else if (t.kind === 'chain') {
                for (var i = 0; i < t.h - 11; i += 4) rect(x + 4 + (i / 4 % 2), y + i, 2, 3, INK.S);
                rect(x, t.h - 11, 11, 11, INK.K);
                rect(x + 1, t.h - 10, 9, 9, '#5B6266');
                stripes(x + 1, t.h - 9, 9, 8);
            } else if (t.kind === 'walker' || t.kind === 'moth') {
                sprite(t.kind + (beat ? 'A' : 'B'), x, y);
            } else {
                sprite(t.kind, x, y);
            }
        }

        function drawCar() {
            if (car.safe > 0 && Math.floor(car.safe * 12) % 2) return;   // blink after a hit
            var x = CAR_X, y = Math.round(car.y);
            var bob = car.grounded && Math.floor(travelled / 14) % 2 ? 1 : 0;
            var kick = Math.round(recoil);
            rect(x + 21 - kick, y + 4 + bob, 11, 3, INK.K);              // cannon
            rect(x + 22 - kick, y + 5 + bob, 9, 1, INK.L);
            sprite('kettle', x, y + bob);
            [2, 11, 20].forEach(function (dx, i) {                       // six wheels, three showing
                var wx = x + dx, wy = y + 10;
                rect(wx + 1, wy, 5, 7, INK.K); rect(wx, wy + 1, 7, 5, INK.K);
                rect(wx + 2, wy + 2, 3, 3, INK.S);
                var turn = Math.floor(travelled / 5 + i) % 4;
                rect(wx + [2, 4, 4, 2][turn], wy + [2, 2, 4, 4][turn], 1, 1, INK.W);
            });
        }

        function drawGauges() {
            for (var i = 0; i < MAX_ARMOUR; i++) {
                rect(5 + i * 9, 5, 7, 5, INK.K);
                rect(6 + i * 9, 6, 5, 3, i < car.armour ? INK.G : '#33402C');
            }
            rect(5, 13, 34, 4, INK.K);
            rect(6, 14, 32 * car.steam, 2, car.steam < 0.25 ? INK.R : INK.C);
        }

        function render() {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            if (shake > 0.5) ctx.translate(Math.round(rand(-shake, shake) / 2), Math.round(rand(-shake, shake) / 2));
            drawWorld();
            things.forEach(drawThing);
            shots.forEach(function (s) { rect(s.x, s.y, 6, 3, INK.Y); rect(s.x + 2, s.y + 1, 4, 1, INK.W); });
            sparks.forEach(function (s) { rect(s.x - 1, s.y - 1, 5, 5, INK.R); rect(s.x, s.y, 3, 3, INK.Y); });
            drawCar();
            bits.forEach(function (b) { rect(b.x, b.y, b.size, b.size, b.ink); });
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            if (phase === 'playing') drawGauges();
            if (flash > 0) {
                ctx.globalAlpha = flash * 0.3;
                rect(0, 0, W, H, INK.R);
                ctx.globalAlpha = 1;
            }
        }

        /** A posed scene behind the start card. */
        function poseIdle() {
            reset();
            travelled = 60;
            car.y = 20; car.grounded = false;
            addCrate(172, 0); addCrate(184, 0); addCrate(178, 1);
            addSlag(30, 18);
            things.push({ kind: 'moth', x: 184, y: 78, w: 11, h: 6 });
        }

        // ---- loop --------------------------------------------------------
        function frame(now) {
            rafId = 0;
            if (phase !== 'playing') return;
            // Capped, so a slow frame can never carry the car through a wall.
            var dt = Math.max(0, Math.min((now - lastFrame) / 1000, 0.04));
            lastFrame = now;
            var running = step(dt);
            updateHud();
            render();
            if (running) schedule(); else finish();
        }

        function schedule() {
            if (phase === 'playing' && onScreen && !document.hidden && !rafId) {
                rafId = window.requestAnimationFrame(frame);
            }
        }

        function pause() {
            holding = false;
            if (rafId) { window.cancelAnimationFrame(rafId); rafId = 0; }
        }
        function resume() {
            lastFrame = performance.now();
            schedule();
        }

        function start() {
            reset();
            phase = 'playing';
            holding = false;
            root.classList.add('is-playing');
            overlay.classList.add('is-hidden');
            overlay.inert = true;
            canvas.focus({ preventScroll: true });   // so Space drives, not re-clicks Play
            updateHud();
            render();
            resume();
        }

        function finish() {
            pause();
            phase = 'over';
            root.classList.remove('is-playing');
            var total = score(), best = readBest();
            var record = total > best;
            if (record) writeBest(total);
            if (titleEl) titleEl.textContent = total + ' points';
            if (subEl) {
                subEl.textContent = Math.floor(travelled / 10) + ' m travelled, best combo x' + bestCombo + '. ' +
                    (record ? 'New personal best.' : 'Personal best: ' + best + '.');
            }
            playBtn.textContent = 'Drive again';
            overlay.inert = false;
            overlay.classList.remove('is-hidden');
            playBtn.focus({ preventScroll: true });
            poseIdle();          // a calm scene, not a frame frozen mid-hit
            render();
        }

        // ---- input -------------------------------------------------------
        canvas.addEventListener('pointerdown', function (e) {
            if (phase !== 'playing' || e.button > 0) return;
            e.preventDefault();
            holding = true;
            // Capture keeps the release event even if the pointer leaves the canvas.
            try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        });
        ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (type) {
            canvas.addEventListener(type, function () { if (!keyDown) holding = false; });
        });
        canvas.addEventListener('contextmenu', function (e) {
            if (phase === 'playing') e.preventDefault();
        });

        function isDriveKey(e) {
            return e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW';
        }
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && phase === 'playing') { finish(); return; }
            if (!isDriveKey(e) || e.ctrlKey || e.metaKey || e.altKey) return;
            if (phase === 'playing' && document.activeElement === canvas) {
                e.preventDefault();
                keyDown = true; holding = true;
            } else if (keyDown) {
                e.preventDefault();      // still held from the last run: do not press Play
            }
        });
        document.addEventListener('keyup', function (e) {
            if (!isDriveKey(e) || !keyDown) return;
            e.preventDefault();
            keyDown = false; holding = false;
        });
        window.addEventListener('blur', function () { keyDown = false; holding = false; });

        playBtn.addEventListener('click', start);
        if (skipBtn) skipBtn.addEventListener('click', function () {
            var next = document.getElementById('work');
            if (next) next.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
        });

        // Stop the clock whenever the game cannot be seen.
        if ('IntersectionObserver' in window) {
            new IntersectionObserver(function (entries) {
                onScreen = entries[entries.length - 1].isIntersecting;
                if (onScreen) resume(); else pause();
            }, { threshold: 0.05 }).observe(canvas);
        }
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) pause(); else resume();
        });

        poseIdle();
        render();
    });
})();
