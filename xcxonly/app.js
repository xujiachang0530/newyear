/* =========================================================
   2027 跨年倒计时 · 交互逻辑
   - 目标时刻固定为北京时间 2027-01-01 00:00:00（UTC+8）
   - 无任何外部依赖；字体、音效与粒子全部本地生成
   - 支持真实倒计时、一键测试（模拟跨年）、重温与返回真实时间
   ========================================================= */

(() => {
  "use strict";

  /* ----------------------------- 常量 ----------------------------- */

  const TARGET_TS = Date.parse("2027-01-01T00:00:00+08:00");
  const YEAR_START_TS = Date.parse("2026-01-01T00:00:00+08:00");
  const YEAR_SPAN = TARGET_TS - YEAR_START_TS;
  const TEST_LEAD_MS = 3000;
  const COUNTDOWN_INTERVAL_MS = 100;
  const MAX_PARTICLES = 1500;
  const LETTER_DELAY_MS = 4200;
  const LETTER_REDUCED_DELAY_MS = 900;

  const COLORS = [
    "#ffd68a",
    "#ffb86b",
    "#ff7e76",
    "#ff5fa2",
    "#a78cff",
    "#5fe6ff",
    "#6ef7c1",
    "#fff4dd",
  ];

  const CONFETTI_COLORS = [
    "#ffd68a",
    "#ffb86b",
    "#ff7e76",
    "#ff5fa2",
    "#a78cff",
    "#5fe6ff",
    "#6ef7c1",
    "#fff4dd",
  ];

  const STAR_TINTS = ["#ffffff", "#fff2d6", "#dbe8ff", "#ffd9ee", "#ffe7b8"];

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const prefersReducedMotion = () => reducedMotionQuery.matches;

  /* ----------------------------- 运行状态 ----------------------------- */

  const state = {
    phase: "countdown", // countdown | celebration
    testMode: false, // 是否处于一键测试的模拟时间线
    simulatedNow: null, // 测试模式下的“当前时间”
    simStartedAt: null, // 测试开始时对应的真实时间基准
    timer: null,
    focusTimer: null,
    letterTimer: null,
    letterOpen: false,
  };

  let dom = {};

  function $(id) {
    return document.getElementById(id);
  }

  function cacheDom() {
    dom = {
      body: document.body,
      stars: $("stars"),
      canvas: $("fxCanvas"),
      flash: $("screenFlash"),
      confetti: $("confettiLayer"),
      soundToggle: $("soundToggle"),
      soundState: $("soundState"),
      countdownView: $("countdownView"),
      celebrationView: $("celebrationView"),
      countdownTitle: $("countdownTitle"),
      panelKicker: $("panelKicker"),
      panelCaption: $("panelCaption"),
      progressLabel: $("progressLabel"),
      progressTrack: $("progressTrack"),
      progressFill: $("progressFill"),
        testBtn: $("testBtn"),
      celebrationTitle: $("celebrationTitle"),
      replayBtn: $("replayBtn"),
      resetBtn: $("resetBtn"),
      celebrationNote: $("celebrationNote"),
      srStatus: $("srStatus"),
      days: $("days"),
      hours: $("hours"),
      minutes: $("minutes"),
      seconds: $("seconds"),
      openLetterBtn: $("openLetterBtn"),
      letterOverlay: $("letterOverlay"),
      letterBackdrop: $("letterBackdrop"),
      letterDialog: $("letterDialog"),
      letterPaper: $("letterPaper"),
      letterSalutation: $("letterSalutation"),
      letterParagraphs: $("letterParagraphs"),
      letterClosing: $("letterClosing"),
      letterCloseBtn: $("letterCloseBtn"),
      letterDoneBtn: $("letterDoneBtn"),
      header: document.querySelector(".site-header"),
      stage: $("main"),
      footer: document.querySelector(".site-footer"),
      skipLink: document.querySelector(".skip-link"),
    };
  }

  function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function hexToRgba(hex, alpha) {
    const value = parseInt(hex.slice(1), 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  /* ----------------------------- 星空背景 ----------------------------- */

  function buildStars() {
    if (!dom.stars) return;
    const fragment = document.createDocumentFragment();
    const count = window.innerWidth < 600 ? 58 : 112;

    for (let i = 0; i < count; i += 1) {
      const star = document.createElement("span");
      star.className = "star";
      const bright = Math.random() < 0.12;
      star.style.setProperty("--x", `${(Math.random() * 100).toFixed(2)}%`);
      star.style.setProperty("--y", `${(Math.random() * 88).toFixed(2)}%`);
      star.style.setProperty(
        "--s",
        `${(bright ? 2.1 + Math.random() * 1.3 : 0.7 + Math.random() * 1.4).toFixed(2)}px`
      );
      star.style.setProperty("--o", (0.35 + Math.random() * 0.55).toFixed(2));
      star.style.setProperty("--c", pick(STAR_TINTS));
      star.style.setProperty("--d", `${(3.2 + Math.random() * 5.4).toFixed(2)}s`);
      star.style.setProperty("--delay", `${(-Math.random() * 8).toFixed(2)}s`);
      fragment.appendChild(star);
    }

    dom.stars.replaceChildren(fragment);
  }

  /* ----------------------------- 音效引擎 ----------------------------- */

  /*
   * 所有声音都由 Web Audio API 实时合成，不加载任何音频文件。
   * 浏览器自动播放策略要求先有用户手势，因此 AudioContext 在点击时解锁。
   */
  const sound = {
    enabled: true,
    ctx: null,
    master: null,
    noiseBuffer: null,
    musicTimer: null,
    generation: 0,
    lastBoomAt: 0,

    async unlock() {
      if (!this.enabled) return false;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;

      try {
        if (!this.ctx) {
          this.ctx = new AudioCtx();
          this.master = this.ctx.createGain();
          this.master.gain.value = 0.6;
          this.master.connect(this.ctx.destination);
          this.noiseBuffer = this.createNoiseBuffer();
        }
        if (this.ctx.state === "suspended") {
          await this.ctx.resume();
        }
        return this.ctx.state === "running";
      } catch (error) {
        return false;
      }
    },

    createNoiseBuffer() {
      const ctx = this.ctx;
      const length = Math.floor(ctx.sampleRate * 1.6);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        // 越往后越弱，模拟爆裂声的自然衰减
        const decay = 1 - i / length;
        data[i] = (Math.random() * 2 - 1) * decay;
      }
      return buffer;
    },

    isRunning() {
      return Boolean(this.enabled && this.ctx && this.ctx.state === "running");
    },

    setEnabled(enabled) {
      this.enabled = enabled;
      if (!enabled) {
        this.stopMusic();
        return;
      }
      this.unlock().then((ok) => {
        if (ok && this.enabled && state.phase === "celebration") {
          this.startMusic();
        }
      });
    },

    /* ---------- 基础合成 ---------- */

    tone({ freq, type = "sine", gain = 0.1, attack = 0.008, duration = 0.3, slideTo = null, when = null }) {
      if (!this.isRunning()) return;
      try {
        const ctx = this.ctx;
        const startAt = when === null ? ctx.currentTime : when;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, startAt);
        if (slideTo) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), startAt + duration);
        }
        env.gain.setValueAtTime(0.0001, startAt);
        env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), startAt + attack);
        env.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
        osc.connect(env);
        env.connect(this.master);
        osc.start(startAt);
        osc.stop(startAt + duration + 0.06);
      } catch (error) {
        /* 音频失败不影响任何视觉与倒计时功能 */
      }
    },

    midiToFreq(midi) {
      return 440 * Math.pow(2, (midi - 69) / 12);
    },

    /* 钟琴质感的音符：基频 + 两个泛音，带一点 shimmer */
    bell(midi, when, durationBeats, beat) {
      if (!this.isRunning()) return;
      const freq = this.midiToFreq(midi);
      const sustain = Math.max(0.5, durationBeats * beat * 1.55);
      this.tone({ freq, type: "sine", gain: 0.105, duration: sustain, when });
      this.tone({ freq: freq * 2, type: "sine", gain: 0.03, duration: sustain * 0.55, when });
      this.tone({ freq: freq * 3.01, type: "sine", gain: 0.012, duration: sustain * 0.3, when });
      this.tone({ freq, type: "triangle", gain: 0.022, duration: sustain * 0.75, when });
    },

    bass(midi, when, durationBeats, beat) {
      if (!this.isRunning()) return;
      const freq = this.midiToFreq(midi);
      const sustain = durationBeats * beat;
      this.tone({ freq, type: "sine", gain: 0.075, attack: 0.03, duration: sustain, when });
      this.tone({ freq: freq * 2, type: "triangle", gain: 0.016, attack: 0.04, duration: sustain * 0.8, when });
    },

    /* 火花升起时的上行滑音 */
    sparkle() {
      if (!this.isRunning()) return;
      const ctx = this.ctx;
      const now = ctx.currentTime + 0.03;
      const notes = [72, 76, 79, 84, 88, 91, 96];
      notes.forEach((midi, index) => {
        const when = now + index * 0.075;
        const freq = this.midiToFreq(midi);
        this.tone({ freq, type: "sine", gain: 0.06, duration: 0.62, when });
        this.tone({ freq: freq * 2, type: "sine", gain: 0.018, duration: 0.34, when });
      });
      this.tone({ freq: 260, type: "sine", gain: 0.035, duration: 0.8, slideTo: 1250, when: now });
    },

    /* 烟花爆炸：低频冲击 + 低通白噪 */
    boom() {
      if (!this.isRunning() || !this.noiseBuffer) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      if (now - this.lastBoomAt < 0.075) return;
      this.lastBoomAt = now;

      try {
        const out = ctx.createGain();
        out.gain.value = 0.55;
        out.connect(this.master);

        const noise = ctx.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(2000 + Math.random() * 800, now);
        filter.frequency.exponentialRampToValueAtTime(160, now + 0.55);
        const noiseEnv = ctx.createGain();
        noiseEnv.gain.setValueAtTime(0.0001, now);
        noiseEnv.gain.exponentialRampToValueAtTime(0.5 + Math.random() * 0.16, now + 0.014);
        noiseEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
        noise.connect(filter);
        filter.connect(noiseEnv);
        noiseEnv.connect(out);
        noise.start(now, Math.random() * 0.3);
        noise.stop(now + 0.8);

        const thump = ctx.createOscillator();
        thump.type = "sine";
        thump.frequency.setValueAtTime(96, now);
        thump.frequency.exponentialRampToValueAtTime(38, now + 0.34);
        const thumpEnv = ctx.createGain();
        thumpEnv.gain.setValueAtTime(0.0001, now);
        thumpEnv.gain.exponentialRampToValueAtTime(0.3, now + 0.02);
        thumpEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
        thump.connect(thumpEnv);
        thumpEnv.connect(out);
        thump.start(now);
        thump.stop(now + 0.46);
      } catch (error) {
        /* 忽略音频节点异常 */
      }
    },

    /* ---------- 跨年钟声小曲：C 大调八小节 ---------- */

    startMusic() {
      if (!this.isRunning() || state.phase !== "celebration") return;
      this.stopMusic();
      const generation = this.generation;
      const beat = 0.56;
      const barLength = beat * 4;
      const startAt = this.ctx.currentTime + 0.1;

      const scheduleBar = (barIndex, when) => {
        if (generation !== this.generation || !this.isRunning()) return;
        const bar = MUSIC_BARS[barIndex % MUSIC_BARS.length];
        bar.notes.forEach(([offset, midi, beats]) => {
          this.bell(midi, when + offset * beat, beats, beat);
        });
        this.bass(bar.root - 12, when, 1.9, beat);
        this.bass(bar.root - 12, when + 2 * beat, 1.9, beat);
        this.bass(bar.root, when, 0.9, beat);
        this.musicTimer = window.setTimeout(
          () => scheduleBar(barIndex + 1, when + barLength),
          Math.max(40, (barLength - 0.08) * 1000)
        );
      };

      scheduleBar(0, startAt);
    },

    stopMusic() {
      this.generation += 1;
      if (this.musicTimer !== null) {
        window.clearTimeout(this.musicTimer);
        this.musicTimer = null;
      }
    },

    async beginCelebration() {
      if (!this.enabled) return;
      const ok = await this.unlock();
      if (!ok || !this.enabled || state.phase !== "celebration") return;
      this.startMusic();
      this.sparkle();
    },

    // 信纸展开时的一声轻柔风铃，不打断跨年小曲
    letterChime() {
      if (!this.isRunning()) return;
      const now = this.ctx.currentTime + 0.04;
      [72, 76, 79, 84].forEach((midi, index) => {
        const when = now + index * 0.13;
        const freq = this.midiToFreq(midi);
        this.tone({ freq, type: "sine", gain: 0.055, duration: 1.5, when });
        this.tone({ freq: freq * 2, type: "sine", gain: 0.016, duration: 0.8, when });
      });
    },
  };

  /* 旋律：[拍点, MIDI 音高, 时值(拍)] */
  const MUSIC_BARS = [
    {
      root: 48,
      notes: [
        [0, 76, 1],
        [0.5, 79, 0.5],
        [1, 84, 1],
        [2, 79, 0.75],
        [2.5, 76, 0.75],
        [3, 79, 0.75],
      ],
    },
    {
      root: 53,
      notes: [
        [0, 77, 1],
        [0.5, 81, 0.5],
        [1, 84, 1],
        [2, 81, 0.75],
        [2.5, 77, 0.75],
        [3, 81, 0.75],
      ],
    },
    {
      root: 55,
      notes: [
        [0, 74, 1],
        [0.5, 79, 0.5],
        [1, 83, 1],
        [2, 79, 0.75],
        [2.5, 74, 0.75],
        [3, 79, 0.75],
      ],
    },
    {
      root: 48,
      notes: [
        [0, 76, 0.5],
        [0.5, 79, 0.5],
        [1, 84, 0.75],
        [1.5, 88, 1],
        [2.5, 86, 0.75],
        [3, 84, 0.75],
      ],
    },
    {
      root: 57,
      notes: [
        [0, 81, 1],
        [0.5, 84, 0.5],
        [1, 88, 1],
        [2, 84, 0.75],
        [2.5, 81, 0.75],
        [3, 84, 0.75],
      ],
    },
    {
      root: 55,
      notes: [
        [0, 79, 1],
        [0.5, 83, 0.5],
        [1, 86, 1],
        [2, 83, 0.75],
        [2.5, 79, 0.75],
        [3, 83, 0.75],
      ],
    },
    {
      root: 53,
      notes: [
        [0, 77, 0.75],
        [0.5, 81, 0.5],
        [1, 84, 1],
        [2, 81, 0.75],
        [2.5, 79, 0.75],
        [3, 76, 0.75],
      ],
    },
    {
      root: 55,
      notes: [
        [0, 74, 0.5],
        [0.5, 76, 0.5],
        [1, 79, 0.75],
        [2, 84, 2],
      ],
    },
  ];

  /* ----------------------------- 焰火 ----------------------------- */

  class FireworksShow {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext("2d") : null;
      this.w = window.innerWidth;
      this.h = window.innerHeight;
      this.active = false;
      this.running = false;
      this.rafId = 0;
      this.lastTime = 0;
      this.elapsed = 0;
      this.introAt = 0.42;
      this.nextLaunch = 0.08;
      this.nextSalvo = 4.2;
      this.particles = [];
      this.rockets = [];
      this.flashes = [];

      this.tick = this.tick.bind(this);
      this.onResize = this.onResize.bind(this);

      window.addEventListener("resize", this.onResize);
      if (typeof reducedMotionQuery.addEventListener === "function") {
        reducedMotionQuery.addEventListener("change", () => {
          if (this.active) this.start();
        });
      } else if (typeof reducedMotionQuery.addListener === "function") {
        reducedMotionQuery.addListener(() => {
          if (this.active) this.start();
        });
      }
    }

    onResize() {
      if (!this.active) return;
      this.resize();
      if (prefersReducedMotion()) this.renderStatic();
    }

    resize() {
      if (!this.canvas || !this.ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = window.innerWidth;
      this.h = window.innerHeight;
      this.canvas.width = Math.max(1, Math.floor(this.w * dpr));
      this.canvas.height = Math.max(1, Math.floor(this.h * dpr));
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    start() {
      if (!this.ctx) return;
      this.active = true;
      this.resize();
      window.cancelAnimationFrame(this.rafId);
      this.particles = [];
      this.rockets = [];
      this.flashes = [];
      this.ctx.clearRect(0, 0, this.w, this.h);

      if (prefersReducedMotion()) {
        this.running = false;
        this.renderStatic();
        return;
      }

      this.elapsed = 0;
      this.introAt = 0.42;
      this.nextLaunch = 0.08;
      this.nextSalvo = 4.2;
      this.running = true;
      this.lastTime = performance.now();
      this.rafId = window.requestAnimationFrame(this.tick);
    }

    stop() {
      this.active = false;
      this.running = false;
      window.cancelAnimationFrame(this.rafId);
      this.particles = [];
      this.rockets = [];
      this.flashes = [];
      if (this.ctx) this.ctx.clearRect(0, 0, this.w, this.h);
    }

    tick(now) {
      if (!this.running) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.elapsed += dt;
      this.update(dt);
      this.draw();
      this.rafId = window.requestAnimationFrame(this.tick);
    }

    update(dt) {
      /* 开场三连发 */
      if (this.elapsed >= this.introAt) {
        this.introAt = Number.POSITIVE_INFINITY;
        this.explode(this.w * (0.22 + Math.random() * 0.08), this.h * (0.24 + Math.random() * 0.1), { variant: "ring", color: "#ffd68a" });
        this.explode(this.w * (0.46 + Math.random() * 0.1), this.h * (0.14 + Math.random() * 0.08), { variant: "peony", color: "#ff7e76" });
        this.explode(this.w * (0.72 + Math.random() * 0.08), this.h * (0.26 + Math.random() * 0.1), { variant: "dual", color: "#5fe6ff" });
      }

      /* 单发节奏 */
      if (this.elapsed >= this.nextLaunch && this.rockets.length < 3) {
        this.launchRocket();
        this.nextLaunch =
          this.elapsed + (this.elapsed < 7 ? 0.34 + Math.random() * 0.34 : 0.52 + Math.random() * 0.5);
      }

      /* 周期性齐射，制造小高潮 */
      if (this.elapsed >= this.nextSalvo) {
        const shots = 3;
        for (let i = 0; i < shots; i += 1) this.launchRocket();
        this.nextSalvo = this.elapsed + (this.elapsed < 11 ? 4.6 + Math.random() * 1.2 : 6.2 + Math.random() * 2.2);
      }

      /* 上升的礼花弹 */
      for (let i = this.rockets.length - 1; i >= 0; i -= 1) {
        const r = this.rockets[i];
        r.px = r.x;
        r.py = r.y;
        r.vy += r.gravity * dt;
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.age += dt;

        r.trailAcc += dt * 85;
        while (r.trailAcc >= 1) {
          r.trailAcc -= 1;
          if (this.particles.length < MAX_PARTICLES) {
            const life = 0.32 + Math.random() * 0.45;
            this.particles.push({
              x: r.x + (Math.random() - 0.5) * 4,
              y: r.y + Math.random() * 6,
              px: r.x,
              py: r.y + 2,
              vx: (Math.random() - 0.5) * 34 - r.vx * 0.05,
              vy: 18 + Math.random() * 46,
              color: Math.random() < 0.55 ? "#ffd9a0" : r.color,
              life,
              maxLife: life,
              age: 0,
              seed: Math.random() * 6.28,
              size: 1.2 + Math.random() * 1.3,
              gravity: 24,
              drag: 0.95,
              twinkle: true,
            });
          }
        }

        if (r.y <= r.targetY || r.vy >= 0 || r.age > 2.4) {
          this.explode(r.x, Math.max(r.y, this.h * 0.08), { color: r.color, variant: r.variant });
          this.rockets.splice(i, 1);
        }
      }

      /* 光点粒子 */
      for (let i = this.particles.length - 1; i >= 0; i -= 1) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0 || p.y > this.h + 60 || p.x < -80 || p.x > this.w + 80) {
          this.particles.splice(i, 1);
          continue;
        }
        p.px = p.x;
        p.py = p.y;
        const damping = Math.pow(p.drag, dt * 60);
        p.vx *= damping;
        p.vy = p.vy * damping + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.age += dt;
      }

      /* 爆心光晕 */
      for (let i = this.flashes.length - 1; i >= 0; i -= 1) {
        this.flashes[i].life -= dt;
        if (this.flashes[i].life <= 0) this.flashes.splice(i, 1);
      }
    }

    launchRocket() {
      if (this.rockets.length >= 8) return;
      const x = this.w * (0.12 + Math.random() * 0.76);
      const targetY = this.h * (0.12 + Math.random() * 0.28);
      const startY = this.h + 8;
      const gravity = 190;
      const riseTime = 0.85 + Math.random() * 0.35;
      const vy = (targetY - startY - 0.5 * gravity * riseTime * riseTime) / riseTime;
      this.rockets.push({
        x,
        y: startY,
        px: x,
        py: startY,
        vx: (Math.random() - 0.5) * 32,
        vy,
        gravity,
        targetY,
        age: 0,
        trailAcc: 0,
        color: pick(COLORS),
        variant: pick(["peony", "peony", "ring", "willow", "dual"]),
      });
    }

    addParticle(props) {
      if (this.particles.length >= MAX_PARTICLES) return;
      this.particles.push(props);
    }

    explode(x, y, options = {}) {
      const variant = options.variant || pick(["peony", "peony", "ring", "willow", "dual"]);
      const color = options.color || pick(COLORS);
      const color2 = pick(COLORS);
      const base = { x, y, px: x, py: y, age: 0, seed: Math.random() * 6.28 };

      const make = (angle, speed, life, size, particleColor, extra = {}) => {
        const lifeSpan = life;
        this.addParticle({
          ...base,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: particleColor,
          life: lifeSpan,
          maxLife: lifeSpan,
          size,
          gravity: 62,
          drag: 0.976,
          twinkle: Math.random() < 0.22,
          ...extra,
        });
      };

      if (variant === "ring") {
        const count = 82;
        const speed = 178 + Math.random() * 72;
        for (let i = 0; i < count; i += 1) {
          const angle = (i / count) * Math.PI * 2 + Math.random() * 0.03;
          make(angle, speed * (0.95 + Math.random() * 0.09), 1.25 + Math.random() * 0.45, 1.5 + Math.random() * 1.2, Math.random() < 0.78 ? color : color2);
        }
        // 内圈小环
        for (let i = 0; i < 34; i += 1) {
          const angle = (i / 34) * Math.PI * 2;
          make(angle, speed * 0.5, 0.95 + Math.random() * 0.3, 1.3 + Math.random() * 0.8, "#fff4dd");
        }
      } else if (variant === "dual") {
        const outer = 68;
        for (let i = 0; i < outer; i += 1) {
          const angle = (i / outer) * Math.PI * 2;
          make(angle, 230 + Math.random() * 48, 1.2 + Math.random() * 0.5, 1.5 + Math.random() * 1.2, color);
        }
        for (let i = 0; i < 42; i += 1) {
          const angle = (i / 42) * Math.PI * 2 + 0.3;
          make(angle, 118 + Math.random() * 32, 1.0 + Math.random() * 0.45, 1.4 + Math.random() * 1.1, color2);
        }
      } else if (variant === "willow") {
        const count = 86;
        for (let i = 0; i < count; i += 1) {
          const angle = Math.random() * Math.PI * 2;
          const speed = (0.22 + 0.78 * Math.sqrt(Math.random())) * 232;
          const gold = Math.random() < 0.62;
          make(angle, speed, 1.7 + Math.random() * 1.15, 1.15 + Math.random() * 1.1, gold ? "#ffd68a" : Math.random() < 0.5 ? "#fff2cf" : color, {
            gravity: 128,
            drag: 0.984,
            twinkle: Math.random() < 0.4,
          });
        }
      } else {
        const count = 96 + Math.floor(Math.random() * 22);
        for (let i = 0; i < count; i += 1) {
          const angle = Math.random() * Math.PI * 2;
          const speed = (0.28 + 0.72 * Math.sqrt(Math.random())) * 268;
          make(angle, speed, 1.05 + Math.random() * 0.85, 1.35 + Math.random() * 1.3, Math.random() < 0.72 ? color : color2);
        }
      }

      this.flashes.push({ x, y, life: 0.36, maxLife: 0.36, color, size: 95 + Math.random() * 70 });
      sound.boom();
    }

    draw() {
      const ctx = this.ctx;
      if (!ctx) return;
      ctx.clearRect(0, 0, this.w, this.h);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";

      for (const flash of this.flashes) {
        const ratio = clamp(flash.life / flash.maxLife, 0, 1);
        const radius = flash.size * (1.5 - ratio * 0.5);
        const gradient = ctx.createRadialGradient(flash.x, flash.y, 0, flash.x, flash.y, radius);
        gradient.addColorStop(0, hexToRgba(flash.color, 0.42 * ratio));
        gradient.addColorStop(0.4, hexToRgba(flash.color, 0.12 * ratio));
        gradient.addColorStop(1, hexToRgba(flash.color, 0));
        ctx.globalAlpha = 1;
        ctx.fillStyle = gradient;
        ctx.fillRect(flash.x - radius, flash.y - radius, radius * 2, radius * 2);
      }

      for (const p of this.particles) {
        const fade = clamp((p.life / p.maxLife) * 2.4, 0, 1);
        const twinkle = p.twinkle ? 0.68 + 0.32 * Math.sin(p.seed + p.age * 17) : 1;
        ctx.globalAlpha = Math.max(0, fade * twinkle);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }

      ctx.restore();
    }

    /* 减少动态效果时：绘制一张静态的“绽放瞬间” */
    renderStatic() {
      const ctx = this.ctx;
      if (!ctx) return;
      ctx.clearRect(0, 0, this.w, this.h);
      const base = Math.min(this.w, this.h) * 1.12;
      const bursts = [
        { x: 0.17, y: 0.3, color: "#ffd68a", r: 0.23 },
        { x: 0.8, y: 0.23, color: "#a78cff", r: 0.2 },
        { x: 0.62, y: 0.64, color: "#ff7e76", r: 0.25 },
        { x: 0.3, y: 0.7, color: "#5fe6ff", r: 0.19 },
        { x: 0.48, y: 0.14, color: "#ff5fa2", r: 0.15 },
        { x: 0.9, y: 0.72, color: "#6ef7c1", r: 0.15 },
      ];

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      bursts.forEach((burst, burstIndex) => {
        const cx = burst.x * this.w;
        const cy = burst.y * this.h;
        const radius = burst.r * base;

        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.25);
        glow.addColorStop(0, hexToRgba(burst.color, 0.24));
        glow.addColorStop(0.4, hexToRgba(burst.color, 0.07));
        glow.addColorStop(1, hexToRgba(burst.color, 0));
        ctx.globalAlpha = 1;
        ctx.fillStyle = glow;
        ctx.fillRect(cx - radius * 1.25, cy - radius * 1.25, radius * 2.5, radius * 2.5);

        const rings = [
          { count: 74, radius, size: 1.9, alpha: 0.92 },
          { count: 46, radius: radius * 0.64, size: 1.55, alpha: 0.8 },
          { count: 24, radius: radius * 0.34, size: 1.35, alpha: 0.72 },
        ];
        rings.forEach((ring, ringIndex) => {
          for (let i = 0; i < ring.count; i += 1) {
            const angle = (i / ring.count) * Math.PI * 2 + burstIndex * 0.7 + ringIndex * 0.4;
            const wobble = 1 + Math.sin(i * 2.3 + burstIndex) * 0.05;
            const px = cx + Math.cos(angle) * ring.radius * wobble;
            const py = cy + Math.sin(angle) * ring.radius * wobble;
            ctx.globalAlpha = ring.alpha;
            ctx.fillStyle = i % 6 === 0 ? "#fff7e0" : burst.color;
            ctx.beginPath();
            ctx.arc(px, py, ring.size * (i % 4 === 0 ? 1.45 : 1), 0, Math.PI * 2);
            ctx.fill();
          }
        });

        ctx.globalAlpha = 0.9;
        ctx.fillStyle = "#fff7e0";
        ctx.beginPath();
        ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }
  }

  let fireworks = null;

  /* ----------------------------- 彩带与闪光 ----------------------------- */

  function launchConfetti() {
    if (!dom.confetti || prefersReducedMotion()) return;

    const fragment = document.createDocumentFragment();
    const count = window.innerWidth < 600 ? 88 : 150;

    for (let i = 0; i < count; i += 1) {
      const piece = document.createElement("i");
      piece.className = "confetti-piece";
      const round = Math.random() < 0.28;
      const width = 6 + Math.random() * 5;
      piece.style.setProperty("--x", `${(Math.random() * 106 - 3).toFixed(2)}%`);
      piece.style.setProperty("--w", `${(round ? width * 0.8 : width).toFixed(1)}px`);
      piece.style.setProperty("--h", `${(round ? width * 0.8 : 9 + Math.random() * 9).toFixed(1)}px`);
      piece.style.setProperty("--round", round ? "50%" : Math.random() < 0.3 ? "1px" : "2px");
      piece.style.setProperty("--color", pick(CONFETTI_COLORS));
      piece.style.setProperty("--dur", `${(4.2 + Math.random() * 3.2).toFixed(2)}s`);
      piece.style.setProperty("--delay", `${(Math.random() * 1.7).toFixed(2)}s`);
      piece.style.setProperty("--drift", `${(Math.random() * 34 - 17).toFixed(1)}vw`);
      piece.style.setProperty("--rot", `${Math.round(360 + Math.random() * 900)}deg`);
      piece.style.setProperty("--flip", `${Math.round(360 + Math.random() * 900)}deg`);
      fragment.appendChild(piece);
    }

    dom.confetti.replaceChildren(fragment);
  }

  function flashScreen() {
    if (!dom.flash || prefersReducedMotion()) return;
    dom.flash.classList.remove("is-flashing");
    // 强制回流，保证连续测试时可以重播动画
    void dom.flash.offsetWidth;
    dom.flash.classList.add("is-flashing");
  }

  /* ----------------------------- 倒计时渲染 ----------------------------- */

  function currentTime() {
    // 测试模式：模拟时钟从设定的起点开始，以正常速度流逝
    return state.simulatedNow !== null
      ? state.simulatedNow + (Date.now() - state.simStartedAt)
      : Date.now();
  }

  const lastRendered = { days: null, hours: null, minutes: null, seconds: null };

  function pad(value, length = 2) {
    return String(Math.max(0, value)).padStart(length, "0");
  }

  function tickUnit(element, key, value) {
    if (lastRendered[key] === value) return;
    lastRendered[key] = value;
    element.textContent = value;
    element.classList.remove("is-ticking");
    // 强制回流以重启动画
    void element.offsetWidth;
    element.classList.add("is-ticking");
  }

  function renderCountdown(now, remaining) {
    const totalSeconds = Math.max(0, Math.ceil(remaining / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    tickUnit(dom.days, "days", pad(days));
    tickUnit(dom.hours, "hours", pad(hours));
    tickUnit(dom.minutes, "minutes", pad(minutes));
    tickUnit(dom.seconds, "seconds", pad(seconds));

    const elapsed = clamp(now - YEAR_START_TS, 0, YEAR_SPAN);
    const rawPercent = (elapsed / YEAR_SPAN) * 100;
    // 向下取两位小数：只要还没到零点，就绝不显示 100.00%
    const percent = clamp(Math.floor(rawPercent * 100) / 100, 0, 100);
    const percentText = percent.toFixed(2);
    dom.progressFill.style.width = `${percent}%`;
    dom.progressLabel.textContent = `${percentText}%`;
    if (dom.progressTrack) {
      dom.progressTrack.setAttribute("aria-valuenow", percentText);
      dom.progressTrack.setAttribute("aria-valuetext", `2026 年已走过 ${percentText}%`);
    }

    dom.body.dataset.percent = percentText;
    document.title =
      state.testMode
        ? `演示：${days} 天 ${pad(hours)}:${pad(minutes)}:${pad(seconds)} · 2027 跨年`
        : `${days} 天 ${pad(hours)}:${pad(minutes)}:${pad(seconds)} · 2027 跨年`;
  }

  function scheduleTick() {
    window.clearTimeout(state.timer);
    const remaining = TARGET_TS - currentTime();
    const delay = Math.min(COUNTDOWN_INTERVAL_MS, Math.max(16, remaining + 8));
    state.timer = window.setTimeout(runTick, delay);
  }

  function runTick() {
    window.clearTimeout(state.timer);
    if (state.phase !== "countdown") return;
    const now = currentTime();
    const remaining = TARGET_TS - now;

    if (remaining <= 0) {
      enterCelebration(state.testMode);
      return;
    }

    renderCountdown(now, remaining);
    scheduleTick();
  }

  /* ----------------------------- 阶段切换 ----------------------------- */

  function announce(message) {
    if (!dom.srStatus) return;
    dom.srStatus.textContent = "";
    window.setTimeout(() => {
      dom.srStatus.textContent = message;
    }, 40);
  }

  function setViewInertness() {
    const celebrating = state.phase === "celebration";
    dom.countdownView.toggleAttribute("inert", celebrating);
    dom.countdownView.setAttribute("aria-hidden", String(celebrating));
    dom.celebrationView.toggleAttribute("inert", !celebrating);
    dom.celebrationView.setAttribute("aria-hidden", String(!celebrating));
  }

  function focusLater(element, delay) {
    window.clearTimeout(state.focusTimer);
    state.focusTimer = window.setTimeout(() => {
      if (element && typeof element.focus === "function") {
        try {
          element.focus({ preventScroll: true });
        } catch (error) {
          element.focus();
        }
      }
    }, delay);
  }

  /* ----------------------------- 零点来信 ----------------------------- */

  function renderLetter() {
    const data = window.NEW_YEAR_LETTER;
    if (!data || !dom.letterSalutation || !dom.letterParagraphs || !dom.letterClosing) return;

    dom.letterSalutation.textContent = data.salutation || "";
    dom.letterClosing.textContent = data.closing || "";
    dom.letterParagraphs.replaceChildren(
      ...(Array.isArray(data.paragraphs) ? data.paragraphs : []).map((text) => {
        const paragraph = document.createElement("p");
        paragraph.textContent = text;
        return paragraph;
      })
    );
  }

  function clearLetterTimer() {
    if (state.letterTimer !== null) {
      window.clearTimeout(state.letterTimer);
      state.letterTimer = null;
    }
  }

  function scheduleLetterPopup() {
    clearLetterTimer();
    if (state.phase !== "celebration") return;
    const delay = prefersReducedMotion() ? LETTER_REDUCED_DELAY_MS : LETTER_DELAY_MS;
    state.letterTimer = window.setTimeout(() => {
      state.letterTimer = null;
      if (state.phase === "celebration" && !state.letterOpen) {
        openLetter();
      }
    }, delay);
  }

  function setPageInertForLetter(inert) {
    [dom.header, dom.stage, dom.footer, dom.skipLink].forEach((element) => {
      if (element) element.toggleAttribute("inert", inert);
    });
  }

  function openLetter() {
    if (state.phase !== "celebration" || state.letterOpen) return;

    clearLetterTimer();
    state.letterOpen = true;
    dom.openLetterBtn.hidden = false;
    dom.letterOverlay.hidden = false;
    dom.letterPaper.scrollTop = 0;
    dom.body.classList.add("has-letter");
    setPageInertForLetter(true);
    sound.letterChime();

    try {
      dom.letterDialog.focus({ preventScroll: true });
    } catch (error) {
      dom.letterDialog.focus();
    }
  }

  function closeLetter({ restoreFocus = true } = {}) {
    if (!state.letterOpen) return;

    state.letterOpen = false;
    dom.letterOverlay.hidden = true;
    dom.body.classList.remove("has-letter");
    setPageInertForLetter(false);

    if (restoreFocus && state.phase === "celebration" && !dom.openLetterBtn.hidden) {
      try {
        dom.openLetterBtn.focus({ preventScroll: true });
      } catch (error) {
        dom.openLetterBtn.focus();
      }
      announce("信件已收好，可点击「打开信」再次阅读。");
    }
  }

  function trapLetterFocus(event) {
    const focusable = Array.from(
      dom.letterDialog.querySelectorAll('button:not([disabled]):not([hidden]), [href], [tabindex]:not([tabindex="-1"])')
    ).filter((element) => element.getClientRects().length > 0);

    if (focusable.length === 0) {
      event.preventDefault();
      dom.letterDialog.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (event.shiftKey) {
      if (active === first || active === dom.letterDialog || !dom.letterDialog.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !dom.letterDialog.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  function updateTestUi() {
    dom.body.classList.toggle("is-testing", state.testMode && state.phase === "countdown");
    dom.testBtn.hidden = state.phase === "celebration";
    dom.testBtn.disabled = state.testMode;
    dom.testBtn.setAttribute("aria-busy", String(state.testMode));
    const testLabel = state.testMode ? "演示进行中，即将跨年" : "一键测试跨年（演示）";
    dom.testBtn.setAttribute("aria-label", testLabel);
    dom.testBtn.title = state.testMode ? "演示进行中，即将跨年" : "测试跨年（演示）";
  }

  function playCelebrationEffects() {
    flashScreen();
    launchConfetti();
    if (fireworks) fireworks.start();
    sound.beginCelebration();
  }

  function enterCelebration(isTest) {
    window.clearTimeout(state.timer);
    state.phase = "celebration";
    state.testMode = Boolean(isTest);
    dom.body.dataset.phase = "celebration";
    dom.body.classList.remove("is-testing");
    clearLetterTimer();
    closeLetter({ restoreFocus: false });
    dom.openLetterBtn.hidden = true;
    document.title = "2027 新年快乐！";

    dom.resetBtn.hidden = !state.testMode;
    dom.celebrationNote.classList.toggle("is-test", state.testMode);
    dom.celebrationNote.textContent = state.testMode
      ? "演示模式 · 当前为模拟跨年时刻，真实倒计时不受影响"
      : "2027 已经到来 · 愿你新的一年闪闪发光";

    setViewInertness();
    updateTestUi();
    playCelebrationEffects();
    scheduleLetterPopup();
    announce(
      state.testMode
        ? "演示：新年倒计时结束，2027 新年快乐！可点击重温跨年或返回真实倒计时。"
        : "2027 年已经到来，新年快乐！"
    );
    focusLater(dom.celebrationTitle, prefersReducedMotion() ? 80 : 900);
  }

  function startTest() {
    if (state.phase !== "countdown" || state.testMode) return;
    sound.unlock();
    state.testMode = true;
    state.simulatedNow = TARGET_TS - TEST_LEAD_MS;
    state.simStartedAt = Date.now();
    updateTestUi();
    announce("演示开始：时间已跳转到 2026 年 12 月 31 日 23 时 59 分 57 秒。");
    runTick();
  }

  function replayCelebration() {
    if (state.phase !== "celebration") return;
    clearLetterTimer();
    closeLetter({ restoreFocus: false });
    dom.openLetterBtn.hidden = true;
    dom.celebrationNote.classList.toggle("is-test", state.testMode);
    dom.celebrationNote.textContent = state.testMode
      ? "演示模式 · 当前为模拟跨年时刻，真实倒计时不受影响"
      : "2027 已经到来 · 愿你新的一年闪闪发光";
    playCelebrationEffects();
    scheduleLetterPopup();
    announce("新年祝福再次送上：2027，新年快乐！");
  }

  function resetToRealtime() {
    if (state.phase !== "celebration") return;

    window.clearTimeout(state.timer);
    clearLetterTimer();
    closeLetter({ restoreFocus: false });
    dom.openLetterBtn.hidden = true;
    state.phase = "countdown";
    state.testMode = false;
    state.simulatedNow = null;
    state.simStartedAt = null;
    dom.body.dataset.phase = "countdown";
    dom.body.classList.remove("is-testing");
    dom.resetBtn.hidden = true;
    dom.celebrationNote.classList.remove("is-test");
    dom.celebrationNote.textContent = "";
    if (fireworks) fireworks.stop();
    if (dom.confetti) dom.confetti.replaceChildren();
    if (dom.flash) dom.flash.classList.remove("is-flashing");
    sound.stopMusic();
    updateTestUi();
    setViewInertness();

    // 若真实时间已经跨过零点，返回后直接呈现真实的新年庆祝
    if (Date.now() >= TARGET_TS) {
      enterCelebration(false);
      return;
    }

    setViewInertness();
    announce("已返回真实时间，继续为 2027 倒计时。");
    runTick();
    focusLater(dom.testBtn, prefersReducedMotion() ? 60 : 520);
  }

  /* ----------------------------- 事件绑定与初始化 ----------------------------- */

  function bindEvents() {
    dom.testBtn.addEventListener("click", startTest);
    dom.replayBtn.addEventListener("click", replayCelebration);
    dom.resetBtn.addEventListener("click", resetToRealtime);
    dom.openLetterBtn.addEventListener("click", () => openLetter());
    dom.letterCloseBtn.addEventListener("click", () => closeLetter());
    dom.letterDoneBtn.addEventListener("click", () => closeLetter());
    dom.letterBackdrop.addEventListener("click", () => closeLetter());

    dom.soundToggle.addEventListener("click", () => {
      const enabled = dom.soundToggle.getAttribute("aria-pressed") !== "true";
      dom.soundToggle.setAttribute("aria-pressed", String(enabled));
      dom.soundState.textContent = enabled ? "开" : "关";
      dom.soundToggle.setAttribute("aria-label", enabled ? "关闭音效" : "开启音效");
      sound.setEnabled(enabled);
    });
    dom.soundToggle.setAttribute("aria-label", "关闭音效");

    document.addEventListener("keydown", (event) => {
      if (state.letterOpen) {
        if (event.key === "Escape") {
          event.preventDefault();
          closeLetter();
        } else if (event.key === "Tab") {
          trapLetterFocus(event);
        }
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key.toLowerCase();

      if (key === "t") {
        if (state.phase === "countdown") {
          if (!state.testMode) startTest();
        } else {
          replayCelebration();
        }
      } else if (key === "r" && state.phase === "celebration" && state.testMode) {
        resetToRealtime();
      }
    });

    // 首次指针交互时提前解锁音频上下文，减少跨年瞬间的延迟
    const unlockOnce = () => {
      sound.unlock();
      window.removeEventListener("pointerdown", unlockOnce);
    };
    window.addEventListener("pointerdown", unlockOnce, { passive: true });

    // 页面从后台返回时立即校准（避免电脑休眠造成的显示滞后）
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && state.phase === "countdown" && !state.testMode) {
        runTick();
      }
    });
  }

  function init() {
    cacheDom();
    renderLetter();
    buildStars();
    fireworks = new FireworksShow(dom.canvas);
    bindEvents();
    dom.body.dataset.phase = "countdown";
    updateTestUi();
    setViewInertness();

    if (Date.now() >= TARGET_TS) {
      // 打开页面时已经是 2027 年：直接进入庆祝
      enterCelebration(false);
    } else {
      runTick();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
