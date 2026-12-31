(() => {
  "use strict";

  const CFG = window.DOCE_UVAS_CONFIG;
  const STORAGE_KEY = "doce_uvas_kangkang_v1";
  const IDB_NAME = "doce_uvas_kangkang_photos";
  const IDB_STORE = "photos";

  // ============================================================
  // 状态管理
  // ============================================================
  const state = {
    theme: "day", // "day" (浅色青提) | "night" (深色红提)
    posterTheme: null, // null 则跟随当前 theme
    soundOn: true,
    clockMode: window.location.hash === "#together" ? "together" : "countdown",
    selectedMonth: 0, // 0..11（对应 01月..12月）
    wishes: Array(12).fill(""),
    photos: { cover: null, months: Array(12).fill(null) },
    // 播放十二响状态
    playing: false,
    playTimers: [],
    eatenCount: 0, // 0..12
    activeChime: -1, // -1 prep, 0..11 当前钟声
    autoMidnightTriggered: false,
    // 抽签状态
    lastSlipIdx: -1,
    currentSlipIdx: 0,
    // 粒子 & 动画
    particles: [],
    currentArcAngle: 0,
    targetArcAngle: 0,
    posterBlobUrl: null,
    pendingPhotoTarget: null // "cover" | 0..11
  };

  // ============================================================
  // DOM 引用
  // ============================================================
  const $ = (id) => document.getElementById(id);
  const el = {
    app: $("app"),
    ascii: $("ascii"),
    headerTag: $("headerTag"),
    heroTitle: $("heroTitle"),
    heroSubtitle: $("heroSubtitle"),
    privacyNote: $("privacyNote"),
    themeToggle: $("themeToggle"),
    themeLabel: $("themeLabel"),
    soundToggle: $("soundToggle"),
    soundLabel: $("soundLabel"),
    clockLabel: $("clockLabel"),
    clockValue: $("clockValue"),
    clockSub: $("clockSub"),
    dial: $("dial"),
    dialCenter: $("dialCenter"),
    dialNum: $("dialNum"),
    dialUnit: $("dialUnit"),
    cue: $("cue"),
    cueMonth: $("cueMonth"),
    cueWish: $("cueWish"),
    cueWhisper: $("cueWhisper"),
    idleStats: $("idleStats"),
    playStats: $("playStats"),
    wishCount: $("wishCount"),
    wishPreview: $("wishPreview"),
    chimeStepLabel: $("chimeStepLabel"),
    chimeStepValue: $("chimeStepValue"),
    progressDots: $("progressDots"),
    openEditor: $("openEditor"),
    editorBtnText: $("editorBtnText"),
    editorBtnAction: $("editorBtnAction"),
    quickPoster: $("quickPoster"),
    playToggle: $("playToggle"),
    playIcon: $("playIcon"),
    playLabel: $("playLabel"),
    openSlipDirect: $("openSlipDirect"),
    modeToggle: $("modeToggle"),
    modeLabel: $("modeLabel"),
    // Ending / Slip
    ending: $("ending"),
    endingYear: $("endingYear"),
    endingGreeting: $("endingGreeting"),
    endingDays: $("endingDays"),
    slipCard: $("slipCard"),
    slipTag: $("slipTag"),
    slipFront: $("slipFront"),
    slipHint: $("slipHint"),
    slipBack: $("slipBack"),
    againSlip: $("againSlip"),
    luckyGrape: $("luckyGrape"),
    endingPoster: $("endingPoster"),
    closeEnding: $("closeEnding"),
    // Editor dialog
    editor: $("editor"),
    vine: $("vine"),
    closeEditor: $("closeEditor"),
    coverStatus: $("coverStatus"),
    coverThumb: $("coverThumb"),
    pickCoverBtn: $("pickCoverBtn"),
    clearCoverBtn: $("clearCoverBtn"),
    monthList: $("monthList"),
    clearAllBtn: $("clearAllBtn"),
    makePosterBtn: $("makePosterBtn"),
    saveEditorBtn: $("saveEditorBtn"),
    photoInput: $("photoInput"),
    // Poster dialog
    printView: $("printView"),
    closePoster: $("closePoster"),
    art: $("art"),
    withPhotos: $("withPhotos"),
    withPhotosWrap: $("withPhotosWrap"),
    posterThemeToggle: $("posterThemeToggle"),
    sharePosterBtn: $("sharePosterBtn"),
    downloadPosterBtn: $("downloadPosterBtn")
  };

  // ============================================================
  // 确定性伪随机数（避免点画抖动闪烁）
  // ============================================================
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ============================================================
  // 主题配色工具
  // ============================================================
  function getPalette(themeName) {
    if (themeName === "night") {
      return {
        bg: "#100f0e",
        surface: "#181614",
        ink: "#f3ecdb",
        accent: "#ff914d",
        muted: "#b9b0a1",
        rule: "rgba(243, 236, 219, 0.2)",
        grapeLight: "#ffad73",
        grapeMid: "#c84c32",
        grapeDark: "#531c15",
        grapeDot: "#290c09",
        grapeHighlight: "#ffd9bd"
      };
    }
    return {
      bg: "#faf9ef",
      surface: "#f3f1e3",
      ink: "#242d20",
      accent: "#426523",
      muted: "#5d6655",
      rule: "rgba(36, 45, 32, 0.18)",
      grapeLight: "#b4db5e",
      grapeMid: "#699c2c",
      grapeDark: "#315117",
      grapeDot: "#1d320d",
      grapeHighlight: "#e3f4a8"
    };
  }

  // ============================================================
  // 零素材 Web Audio API 声音合成（钟声 + 轻点音效）
  // ============================================================
  const audio = {
    ctx: null,
    ensure() {
      if (!state.soundOn) return null;
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },
    playTick(freq = 680, vol = 0.03) {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.65, now + 0.045);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    },
    playChime(index) {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      const isFinal = index === 11;
      // 温暖的教堂钟声泛音列（第12响抬高一点并增加余韵和弦）
      const baseFreq = isFinal ? 440 : 392;
      const partials = [
        { ratio: 0.5, amp: 0.16, decay: isFinal ? 3.4 : 2.3 },
        { ratio: 1.0, amp: 0.24, decay: isFinal ? 3.2 : 2.1 },
        { ratio: 2.0, amp: 0.11, decay: isFinal ? 2.4 : 1.5 },
        { ratio: 2.756, amp: 0.065, decay: 1.1 },
        { ratio: 4.07, amp: 0.035, decay: 0.65 }
      ];

      partials.forEach((p) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(baseFreq * p.ratio, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(p.amp, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + p.decay + 0.05);
      });

      if (isFinal) {
        // 第12声追加柔和的大九和弦尾音
        [554.37, 659.25, 987.77].forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(f, now + 0.12 + idx * 0.08);
          gain.gain.setValueAtTime(0.0001, now + 0.12 + idx * 0.08);
          gain.gain.linearRampToValueAtTime(0.05, now + 0.2 + idx * 0.08);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + 0.12 + idx * 0.08);
          osc.stop(now + 3.3);
        });
      }
    },
    playReveal() {
      const ctx = this.ensure();
      if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        const t = now + i * 0.065;
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.055, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.8);
      });
    }
  };

  // ============================================================
  // 本地持久化（文本存 localStorage，压缩照片存 IndexedDB）
  // ============================================================
  function saveTextState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          theme: state.theme,
          soundOn: state.soundOn,
          wishes: state.wishes
        })
      );
    } catch (_) {}
  }

  function loadTextState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.theme === "night" || parsed.theme === "day") state.theme = parsed.theme;
      if (typeof parsed.soundOn === "boolean") state.soundOn = parsed.soundOn;
      if (Array.isArray(parsed.wishes) && parsed.wishes.length === 12) {
        state.wishes = parsed.wishes.map((w) => (typeof w === "string" ? w : ""));
      }
    } catch (_) {}
  }

  function openPhotoDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("No IndexedDB"));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function savePhotoToDB(key, dataUrl) {
    try {
      const db = await openPhotoDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        if (dataUrl) tx.objectStore(IDB_STORE).put(dataUrl, key);
        else tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch (_) {}
  }

  async function loadAllPhotosFromDB() {
    try {
      const db = await openPhotoDB();
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const store = tx.objectStore(IDB_STORE);
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) {
            resolve();
            return;
          }
          const k = cursor.key;
          if (k === "cover") {
            state.photos.cover = cursor.value;
          } else if (typeof k === "string" && k.startsWith("m_")) {
            const idx = parseInt(k.slice(2), 10);
            if (idx >= 0 && idx < 12) state.photos.months[idx] = cursor.value;
          }
          cursor.continue();
        };
        req.onerror = () => resolve();
      });
      db.close();
    } catch (_) {}
  }

  async function clearAllPhotosDB() {
    try {
      const db = await openPhotoDB();
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
      db.close();
    } catch (_) {}
  }

  function compressImageFile(file, maxDim = 960, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          const c = document.createElement("canvas");
          c.width = width;
          c.height = height;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          resolve(c.toDataURL("image/jpeg", quality));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // ============================================================
  // 程序化纸张噪点纹理
  // ============================================================
  const grainCache = {};
  function createPaperGrainDataUrl(themeName) {
    if (grainCache[themeName]) return grainCache[themeName];
    const size = 210;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d");
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;
    const rng = mulberry32(themeName === "night" ? 202702 : 202701);
    const isNight = themeName === "night";

    for (let i = 0; i < data.length; i += 4) {
      const n = rng();
      if (n > 0.72) {
        data[i] = isNight ? 243 : 36;
        data[i + 1] = isNight ? 236 : 45;
        data[i + 2] = isNight ? 219 : 32;
        data[i + 3] = Math.floor((n - 0.72) * (isNight ? 36 : 42));
      } else {
        data[i + 3] = 0;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    grainCache[themeName] = c.toDataURL("image/png");
    return grainCache[themeName];
  }

  function applyTheme(themeName) {
    state.theme = themeName;
    if (themeName === "night") {
      document.documentElement.setAttribute("data-theme", "night");
      el.themeLabel.textContent = "浅色";
      document.querySelector('meta[name="theme-color"]').setAttribute("content", "#100f0e");
    } else {
      document.documentElement.removeAttribute("data-theme");
      el.themeLabel.textContent = "深色";
      document.querySelector('meta[name="theme-color"]').setAttribute("content", "#faf9ef");
    }
    const url = createPaperGrainDataUrl(themeName);
    document.body.style.backgroundImage = `url(${url})`;
    el.ending.style.backgroundImage = `url(${url})`;
    renderVineIcon();
    renderLuckyGrape();
    saveTextState();
  }

  // ============================================================
  // 点画 / 网点质感葡萄绘制（用于主表盘、藤蔓图、幸运签、海报）
  // ============================================================
  function drawStippleGrape(ctx, cx, cy, rx, ry, rotation, opts = {}) {
    const {
      theme = state.theme,
      seed = 1,
      hasWish = false,
      selected = false,
      eaten = false,
      numberLabel = "",
      scale = 1
    } = opts;

    const pal = getPalette(theme);
    ctx.save();
    ctx.translate(cx, cy);

    if (eaten) {
      // 吃掉后的空心编号圆环
      ctx.beginPath();
      ctx.arc(0, 0, rx * 0.92, 0, Math.PI * 2);
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = Math.max(1.2, 1.5 * scale);
      ctx.stroke();

      if (numberLabel) {
        ctx.fillStyle = pal.ink;
        ctx.font = `italic ${Math.round(rx * 0.95)}px Didot, "Times New Roman", serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(numberLabel, 0, 1 * scale);
      }
      ctx.restore();
      return;
    }

    // 选中态外围细圆环
    if (selected) {
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(rx, ry) + 7 * scale, 0, Math.PI * 2);
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = Math.max(1, 1.25 * scale);
      ctx.stroke();
    }

    // 葡萄本体旋转
    ctx.save();
    ctx.rotate(rotation);

    // 1. 柔和立体底色渐变
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    const grad = ctx.createRadialGradient(
      -rx * 0.34,
      -ry * 0.34,
      rx * 0.08,
      0,
      0,
      Math.max(rx, ry) * 1.15
    );
    grad.addColorStop(0, pal.grapeLight);
    grad.addColorStop(0.58, pal.grapeMid);
    grad.addColorStop(1, pal.grapeDark);
    ctx.fillStyle = grad;
    ctx.fill();

    // 2. 裁剪在椭圆内部进行版画点画（Stipple）
    ctx.clip();
    const rng = mulberry32(seed * 4999 + (hasWish ? 77 : 11));
    const dotCount = Math.round((hasWish ? 260 : 145) * Math.min(1.6, Math.max(0.55, rx / 22)));

    for (let i = 0; i < dotCount; i++) {
      // 椭圆内均匀采样
      const u = rng() * Math.PI * 2;
      const r = Math.sqrt(rng());
      const nx = Math.cos(u) * r;
      const ny = Math.sin(u) * r;
      const px = nx * rx;
      const py = ny * ry;

      // 光源在左上方 (-0.55, -0.55)，右下方阴影点更密更深
      const shade = (nx * 0.65 + ny * 0.75 + 1) * 0.5; // 0(亮) -> 1(暗)
      if (hasWish) {
        // 写过愿望的葡萄有更清晰的网点版画肌理
        if (rng() < shade * 0.92 + 0.12) {
          ctx.fillStyle = pal.grapeDot;
          ctx.globalAlpha = 0.25 + shade * 0.52;
          const dotR = (0.75 + rng() * 0.85) * Math.max(0.65, rx / 24);
          ctx.beginPath();
          ctx.arc(px, py, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        if (rng() < shade * 0.82) {
          ctx.fillStyle = pal.grapeDot;
          ctx.globalAlpha = 0.18 + shade * 0.48;
          const dotR = (0.65 + rng() * 0.7) * Math.max(0.6, rx / 24);
          ctx.beginPath();
          ctx.arc(px, py, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 左上高光区极细浅色反光点
      if (shade < 0.34 && rng() < 0.42) {
        ctx.fillStyle = pal.grapeHighlight;
        ctx.globalAlpha = 0.55;
        const hiR = (0.55 + rng() * 0.65) * Math.max(0.6, rx / 24);
        ctx.beginPath();
        ctx.arc(px, py, hiR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.globalAlpha = 1;
    // 微妙轮廓边
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = pal.grapeDark;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = Math.max(0.8, 1 * scale);
    ctx.stroke();

    ctx.restore();

    // 3. 写过愿望的葡萄右上方亮起精致四角星芒 ✦
    if (hasWish) {
      const sx = rx * 0.92;
      const sy = -ry * 0.86;
      const sr = Math.max(3.6, rx * 0.24);
      ctx.fillStyle = pal.ink;
      ctx.beginPath();
      ctx.moveTo(sx, sy - sr);
      ctx.quadraticCurveTo(sx, sy, sx + sr * 0.85, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy + sr);
      ctx.quadraticCurveTo(sx, sy, sx - sr * 0.85, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy - sr);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  // ============================================================
  // 边缘低对比 ASCII 漂浮背景（含 04/13/21/27 隐藏彩蛋数字）
  // ============================================================
  const asciiState = { cols: 0, rows: 0, grid: [], lastDraw: 0 };
  const ASCII_TOKENS = [
    "0", "1", "2", "7", ".", ":", "+", "#", "*", "-",
    "04", "13", "21", "27", "8", "0", "1", ".", " "
  ];

  function resizeAscii() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    el.ascii.width = Math.floor(w * dpr);
    el.ascii.height = Math.floor(h * dpr);
    const ctx = el.ascii.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cellW = 18;
    const cellH = 18;
    asciiState.cols = Math.ceil(w / cellW);
    asciiState.rows = Math.ceil(h / cellH);
    asciiState.grid = [];
    for (let r = 0; r < asciiState.rows; r++) {
      for (let c = 0; c < asciiState.cols; c++) {
        const nx = c / Math.max(1, asciiState.cols - 1); // 0..1
        const edgeDist = Math.abs(nx - 0.5) * 2; // 0(中) -> 1(边)
        // 只在左右边缘 0.48 以上区域渲染，留出中间洁净画布
        if (edgeDist > 0.48 && Math.random() < (edgeDist - 0.42) * 0.95) {
          asciiState.grid.push({
            x: c * cellW + 4,
            y: r * cellH + 12,
            ch: ASCII_TOKENS[Math.floor(Math.random() * ASCII_TOKENS.length)],
            weight: (edgeDist - 0.48) / 0.52,
            phase: Math.random() * Math.PI * 2
          });
        }
      }
    }
    drawAscii(performance.now(), true);
  }

  function drawAscii(ts, force = false) {
    if (!force && ts - asciiState.lastDraw < 180) return;
    asciiState.lastDraw = ts;
    const ctx = el.ascii.getContext("2d");
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const pal = getPalette(state.theme);
    ctx.font = '11px "Courier New", monospace';
    ctx.fillStyle = pal.ink;

    const baseAlpha = state.theme === "night" ? 0.13 : 0.14;
    for (let i = 0; i < asciiState.grid.length; i++) {
      const cell = asciiState.grid[i];
      if (Math.random() < 0.025) {
        cell.ch = ASCII_TOKENS[Math.floor(Math.random() * ASCII_TOKENS.length)];
      }
      const verticalFade = Math.sin((cell.y / h) * Math.PI);
      const pulse = 0.65 + 0.35 * Math.sin(ts * 0.0008 + cell.phase);
      ctx.globalAlpha = baseAlpha * cell.weight * verticalFade * pulse;
      ctx.fillText(cell.ch, cell.x, cell.y);
    }
    ctx.globalAlpha = 1;
  }

  // ============================================================
  // 主表盘绘制 & 粒子动画
  // ============================================================
  function getGrapeLayout(size) {
    const cx = size / 2;
    const cy = size / 2;
    const grapeOrbit = size * 0.388;
    const ringRadius = size * 0.285;
    const rx = size * 0.056;
    const ry = size * 0.068;
    const items = [];

    for (let i = 0; i < 12; i++) {
      // 1月在1点钟，12月在12点钟
      const angle = -Math.PI / 2 + ((i + 1) * Math.PI * 2) / 12;
      const x = cx + Math.cos(angle) * grapeOrbit;
      const y = cy + Math.sin(angle) * grapeOrbit;
      items.push({ index: i, angle, x, y, rx, ry });
    }
    return { cx, cy, grapeOrbit, ringRadius, rx, ry, items };
  }

  function spawnConfetti(x, y) {
    const pal = getPalette(state.theme);
    const colors = [pal.grapeLight, pal.grapeMid, pal.accent, pal.ink];
    for (let i = 0; i < 72; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 1.4 + Math.random() * 5.4;
      state.particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 1.2,
        r: 1.8 + Math.random() * 3.4,
        alpha: 1,
        decay: 0.01 + Math.random() * 0.014,
        color: colors[i % colors.length]
      });
    }
  }

  function getActiveMonthIndex() {
    if (state.playing && state.activeChime >= 0) return state.activeChime;
    return state.selectedMonth;
  }

  function drawDial() {
    const canvas = el.dial;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetPx = Math.max(240, Math.round(rect.width * dpr));

    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }

    const size = rect.width || 380;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const pal = getPalette(state.theme);
    const layout = getGrapeLayout(size);
    const { cx, cy, ringRadius, items } = layout;
    const activeIdx = getActiveMonthIndex();

    // 目标角度（从 12 点钟顺时针扫过）
    state.targetArcAngle = ((activeIdx + 1) * Math.PI * 2) / 12;
    const diff = state.targetArcAngle - state.currentArcAngle;
    state.currentArcAngle += diff * 0.16;

    // 1. 内圈 60 刻度线
    for (let t = 0; t < 60; t++) {
      const a = -Math.PI / 2 + (t * Math.PI * 2) / 60;
      const isMajor = t % 5 === 0;
      const inner = ringRadius - (isMajor ? 10 : 5);
      const outer = ringRadius;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
      ctx.strokeStyle = isMajor ? pal.ink : pal.muted;
      ctx.globalAlpha = isMajor ? 0.55 : 0.25;
      ctx.lineWidth = isMajor ? 1.3 : 0.9;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 2. 扫过弧线与指向当前月份的小三角指针
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + state.currentArcAngle;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius + 2, startAngle, endAngle);
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 指针小箭头（指向当前葡萄）
    const ptrAngle = endAngle;
    const tipR = ringRadius + 13;
    const baseR = ringRadius - 10;
    const tipX = cx + Math.cos(ptrAngle) * tipR;
    const tipY = cy + Math.sin(ptrAngle) * tipR;
    const perpX = -Math.sin(ptrAngle) * 4.5;
    const perpY = Math.cos(ptrAngle) * 4.5;
    const baseX = cx + Math.cos(ptrAngle) * baseR;
    const baseY = cy + Math.sin(ptrAngle) * baseR;

    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX + perpX, baseY + perpY);
    ctx.lineTo(baseX - perpX, baseY - perpY);
    ctx.closePath();
    ctx.fillStyle = pal.accent;
    ctx.fill();

    // 3. 绘制 12 颗葡萄
    const scale = size / 380;
    items.forEach((g) => {
      const isEaten = state.playing && g.index < state.eatenCount;
      const isSelected = g.index === activeIdx && (!state.playing || state.activeChime >= 0);
      const hasWish = Boolean(state.wishes[g.index] && state.wishes[g.index].trim());
      // 每颗葡萄略微带一点自然偏角
      const tilt = g.angle + Math.PI / 2 + ((g.index % 3) - 1) * 0.14;
      drawStippleGrape(ctx, g.x, g.y, g.rx, g.ry, tilt, {
        theme: state.theme,
        seed: g.index + 1,
        hasWish,
        selected: isSelected && !isEaten,
        eaten: isEaten,
        numberLabel: CFG.months[g.index].num,
        scale
      });
    });

    // 4. 绘制第 12 颗粒子烟花
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05;
      p.vx *= 0.985;
      p.alpha -= p.decay;
      if (p.alpha <= 0) {
        state.particles.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 编辑器顶部的小葡萄串插画 & 幸运签按钮小葡萄
  function renderVineIcon() {
    const c = el.vine;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    const pal = getPalette(state.theme);

    // 细枝干
    ctx.beginPath();
    ctx.moveTo(60, 12);
    ctx.quadraticCurveTo(64, 24, 58, 36);
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    const cluster = [
      { x: 46, y: 46, r: 14, s: 21 },
      { x: 74, y: 48, r: 14, s: 22 },
      { x: 60, y: 64, r: 15, s: 23 },
      { x: 42, y: 72, r: 13, s: 24 },
      { x: 77, y: 74, r: 13, s: 25 },
      { x: 59, y: 90, r: 14, s: 26 }
    ];
    cluster.forEach((b) => {
      drawStippleGrape(ctx, b.x, b.y, b.r * 0.88, b.r, 0.15, {
        theme: state.theme,
        seed: b.s,
        hasWish: b.s % 2 === 1,
        scale: 0.7
      });
    });
  }

  function renderLuckyGrape() {
    const c = el.luckyGrape;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    drawStippleGrape(ctx, 32, 34, 18, 22, -0.2, {
      theme: state.theme,
      seed: 99,
      hasWish: true,
      scale: 0.85
    });
  }

  // ============================================================
  // 计时系统（跨年倒计时 ⇄ 和康康在一起第 X 天）
  // ============================================================
  function pad2(n) {
    return String(Math.max(0, Math.floor(n))).padStart(2, "0");
  }

  function getTogetherBreakdown(now = new Date()) {
    const start = new Date(CFG.anniversaryDate);
    const diffMs = Math.max(0, now.getTime() - start.getTime());
    const totalSec = Math.floor(diffMs / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return { days, hours, mins, secs };
  }

  function updateClock() {
    const now = new Date();
    const target = new Date(CFG.targetNewYear);
    const diffMs = target.getTime() - now.getTime();

    // 真实跨年夜零点前 3 秒自动启动十二响仪式！
    if (
      !state.playing &&
      !state.autoMidnightTriggered &&
      diffMs <= 3200 &&
      diffMs > 0
    ) {
      state.autoMidnightTriggered = true;
      startChimeRitual();
    }

    if (state.clockMode === "together") {
      const t = getTogetherBreakdown(now);
      el.clockLabel.textContent = CFG.anniversaryLabel;
      el.clockValue.innerHTML = `${t.days.toLocaleString("en-US")}<span class="days-unit">天</span>`;
      el.clockSub.textContent = `${pad2(t.hours)}:${pad2(t.mins)}:${pad2(t.secs)} · ${CFG.anniversarySinceText}`;
      el.modeLabel.textContent = "跨年倒计时";
    } else {
      el.modeLabel.textContent = "在一起计时";
      if (diffMs > 0) {
        const totalSec = Math.ceil(diffMs / 1000);
        const days = Math.floor(totalSec / 86400);
        const hours = Math.floor((totalSec % 86400) / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const secs = totalSec % 60;
        el.clockLabel.textContent = CFG.countdownLabel;
        el.clockValue.textContent =
          days > 0
            ? `${days}d ${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`
            : `${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`;
        const t = getTogetherBreakdown(now);
        el.clockSub.textContent = `2026·12·31 · 相伴第 ${t.days.toLocaleString("en-US")} 天`;
      } else {
        const elapsed = Math.floor(Math.abs(diffMs) / 1000);
        const days = Math.floor(elapsed / 86400);
        const hours = Math.floor((elapsed % 86400) / 3600);
        const mins = Math.floor((elapsed % 3600) / 60);
        const secs = elapsed % 60;
        el.clockLabel.textContent = CFG.afterNewYearLabel;
        el.clockValue.textContent =
          days > 0
            ? `第 ${days + 1} 天`
            : `${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`;
        const t = getTogetherBreakdown(now);
        el.clockSub.textContent = `2027 · 和${CFG.recipient}的第 ${t.days.toLocaleString("en-US")} 天`;
      }
    }
  }

  // ============================================================
  // 主界面状态刷新
  // ============================================================
  function getWishCount() {
    return state.wishes.filter((w) => w.trim().length > 0).length;
  }

  function hasAnyPhoto() {
    return Boolean(state.photos.cover || state.photos.months.some(Boolean));
  }

  function updateUI() {
    const count = getWishCount();
    const activeIdx = getActiveMonthIndex();
    const monthMeta = CFG.months[activeIdx];

    el.dialNum.textContent = monthMeta.num;
    el.dialUnit.textContent = "月";
    el.wishCount.textContent = String(count);

    const activeWish = (state.wishes[activeIdx] || "").trim();
    if (activeWish) {
      el.wishPreview.textContent = `${monthMeta.zh}：${activeWish}`;
    } else {
      el.wishPreview.textContent = `${monthMeta.zh}还没写愿望 · 点击葡萄可打开填写`;
    }

    if (count > 0) {
      el.editorBtnText.textContent = `继续写愿望 ${count} / 12`;
      el.editorBtnAction.textContent = "编辑 ↗";
      el.quickPoster.hidden = false;
      el.makePosterBtn.disabled = false;
    } else {
      el.editorBtnText.textContent = "写下十二个愿望";
      el.editorBtnAction.textContent = "填写 ↗";
      el.quickPoster.hidden = !hasAnyPhoto();
      el.makePosterBtn.disabled = !hasAnyPhoto();
    }

    // 声音状态
    el.soundToggle.setAttribute("aria-pressed", String(state.soundOn));
    el.soundLabel.textContent = state.soundOn ? "开" : "关";
  }

  // ============================================================
  // 十二响跨年仪式流程
  // ============================================================
  function buildProgressDots() {
    el.progressDots.innerHTML = "";
    for (let i = 0; i < 12; i++) {
      const dot = document.createElement("span");
      dot.className = "progress-dot";
      el.progressDots.appendChild(dot);
    }
  }

  function updateProgressDots(currentIdx, eatenCount) {
    const dots = el.progressDots.children;
    for (let i = 0; i < dots.length; i++) {
      dots[i].classList.toggle("done", i < eatenCount);
      dots[i].classList.toggle("active", i === currentIdx);
    }
  }

  function clearPlayTimers() {
    state.playTimers.forEach((id) => clearTimeout(id));
    state.playTimers = [];
  }

  function stopChimeRitual() {
    clearPlayTimers();
    state.playing = false;
    state.eatenCount = 0;
    state.activeChime = -1;
    el.app.classList.remove("play");
    el.idleStats.hidden = false;
    el.playStats.hidden = true;
    el.cue.hidden = true;
    el.playIcon.textContent = "▷";
    el.playLabel.textContent = "试播十二响";
    el.modeToggle.disabled = false;
    updateUI();
  }

  function startChimeRitual() {
    if (state.playing) {
      stopChimeRitual();
      return;
    }
    audio.ensure();
    state.playing = true;
    state.eatenCount = 0;
    state.activeChime = -1;

    el.app.classList.add("play");
    el.idleStats.hidden = true;
    el.playStats.hidden = false;
    el.cue.hidden = false;
    el.playIcon.textContent = "■";
    el.playLabel.textContent = "结束试播";
    el.modeToggle.disabled = true;
    updateProgressDots(-1, 0);

    // 3 秒准备倒数
    const prepSteps = [
      { delay: 0, num: "3", title: "3", sub: CFG.prepMessages[1] },
      { delay: 1000, num: "2", title: "2", sub: CFG.prepMessages[1] },
      { delay: 2000, num: "1", title: "1", sub: CFG.prepMessages[2] }
    ];

    prepSteps.forEach((p) => {
      const tid = setTimeout(() => {
        audio.playTick(540, 0.04);
        el.chimeStepLabel.textContent = "准备倒数";
        el.chimeStepValue.textContent = p.title;
        el.dialNum.textContent = p.num;
        el.dialUnit.textContent = "秒";
        el.cueMonth.textContent = `READY · FOR ${CFG.recipient}`;
        el.cueWish.textContent = p.sub;
        el.cueWhisper.textContent = "慢慢来，不用追赶钟声";
      }, p.delay);
      state.playTimers.push(tid);
    });

    // 12 声钟响（每声间隔 2.35 秒）
    const chimeStart = 3100;
    const interval = 2350;

    for (let i = 0; i < 12; i++) {
      const tid = setTimeout(() => {
        state.activeChime = i;
        state.eatenCount = i + 1;
        const m = CFG.months[i];
        const wish = (state.wishes[i] || "").trim();

        audio.playChime(i);
        el.dialNum.textContent = m.num;
        el.dialUnit.textContent = "月";
        el.chimeStepLabel.textContent = m.es;
        el.chimeStepValue.textContent = `第 ${i + 1} 颗`;
        updateProgressDots(i, i + 1);

        el.cueMonth.textContent = `${m.num} · ${m.es}`;
        el.cueWish.textContent = wish || m.whisper;
        el.cueWhisper.textContent = wish ? m.whisper : "慢慢吃，这一颗替你存好";

        // 第 12 颗化作纸感粒子烟花
        if (i === 11) {
          const rect = el.dial.getBoundingClientRect();
          const layout = getGrapeLayout(rect.width || 380);
          const g12 = layout.items[11];
          spawnConfetti(g12.x, g12.y);
        }
      }, chimeStart + i * interval);
      state.playTimers.push(tid);
    }

    // 结尾浮出专属新年签
    const endTid = setTimeout(() => {
      stopChimeRitual();
      openEndingSlip();
    }, chimeStart + 12 * interval + 900);
    state.playTimers.push(endTid);
  }

  // ============================================================
  // 结尾「给康康的专属新年签」
  // ============================================================
  function pickRandomSlipIndex() {
    const total = CFG.slips.length;
    if (total <= 1) return 0;
    let idx = Math.floor(Math.random() * total);
    if (idx === state.lastSlipIdx) {
      idx = (idx + 1) % total;
    }
    state.lastSlipIdx = idx;
    return idx;
  }

  function renderSlip(idx) {
    state.currentSlipIdx = idx;
    const slip = CFG.slips[idx];
    const t = getTogetherBreakdown();

    el.endingYear.textContent = String(CFG.year);
    el.endingGreeting.textContent = `新年快乐，${CFG.recipient}`;
    el.endingDays.textContent = `${CFG.anniversarySinceText} · 和你在一起的第 ${t.days.toLocaleString("en-US")} 天`;

    el.slipTag.textContent = slip.tag;
    el.slipFront.textContent = slip.front;
    el.slipBack.textContent = slip.back;
    el.slipBack.hidden = true;
    el.slipHint.hidden = false;
    el.slipCard.setAttribute("aria-expanded", "false");
  }

  function openEndingSlip() {
    renderSlip(pickRandomSlipIndex());
    el.ending.hidden = false;
    renderLuckyGrape();
  }

  // ============================================================
  // 愿望编辑器弹窗
  // ============================================================
  function renderEditorRows() {
    el.monthList.innerHTML = "";
    CFG.months.forEach((m, idx) => {
      const row = document.createElement("div");
      row.className = "month-row";
      row.dataset.month = String(idx);

      const code = document.createElement("div");
      code.className = "month-code";
      code.innerHTML = `<strong>${m.num}</strong><span>${m.abbr}</span>`;

      const input = document.createElement("input");
      input.type = "text";
      input.className = "month-input";
      input.maxLength = 60;
      input.placeholder = m.placeholder;
      input.value = state.wishes[idx] || "";
      input.setAttribute("aria-label", `${m.zh}愿望`);
      input.addEventListener("input", () => {
        state.wishes[idx] = input.value;
        saveTextState();
        updateUI();
      });

      const slot = document.createElement("div");
      slot.className = "photo-slot";

      const photoBtn = document.createElement("button");
      photoBtn.type = "button";
      photoBtn.className = "photo-btn";
      photoBtn.title = `为${m.zh}添加照片`;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "photo-remove";
      removeBtn.textContent = "×";
      removeBtn.title = "移除照片";

      const refreshThumb = () => {
        const src = state.photos.months[idx];
        photoBtn.innerHTML = "";
        if (src) {
          const img = document.createElement("img");
          img.src = src;
          img.alt = `${m.zh}配图`;
          photoBtn.appendChild(img);
          removeBtn.hidden = false;
        } else {
          photoBtn.textContent = "+";
          removeBtn.hidden = true;
        }
      };

      photoBtn.addEventListener("click", () => {
        state.pendingPhotoTarget = idx;
        el.photoInput.value = "";
        el.photoInput.click();
      });

      removeBtn.addEventListener("click", async () => {
        state.photos.months[idx] = null;
        await savePhotoToDB(`m_${idx}`, null);
        refreshThumb();
        updateUI();
      });

      refreshThumb();
      slot.appendChild(photoBtn);
      slot.appendChild(removeBtn);

      row.appendChild(code);
      row.appendChild(input);
      row.appendChild(slot);
      el.monthList.appendChild(row);
    });

    refreshCoverRow();
  }

  function refreshCoverRow() {
    if (state.photos.cover) {
      el.coverThumb.src = state.photos.cover;
      el.coverThumb.hidden = false;
      el.coverStatus.textContent = "已添加封面照片 · 可在海报预览中开关";
      el.pickCoverBtn.textContent = "更换照片";
      el.clearCoverBtn.hidden = false;
    } else {
      el.coverThumb.hidden = true;
      el.coverStatus.textContent = "未添加 · 会出现在纪念海报顶部";
      el.pickCoverBtn.textContent = "+ 选一张照片";
      el.clearCoverBtn.hidden = true;
    }
  }

  function openEditorDialog(focusMonthIdx = null) {
    renderEditorRows();
    el.editor.showModal();
    if (focusMonthIdx !== null && focusMonthIdx >= 0 && focusMonthIdx < 12) {
      const targetRow = el.monthList.querySelector(`[data-month="${focusMonthIdx}"]`);
      if (targetRow) {
        targetRow.scrollIntoView({ behavior: "smooth", block: "center" });
        const input = targetRow.querySelector("input");
        if (input) setTimeout(() => input.focus(), 160);
      }
    }
  }

  // ============================================================
  // 杂志风高分辨率 Canvas 海报导出（无需 html2canvas）
  // ============================================================
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function wrapLines(ctx, text, maxWidth, maxLines = 2) {
    const chars = Array.from(text);
    const lines = [];
    let line = "";
    for (let i = 0; i < chars.length; i++) {
      const test = line + chars[i];
      if (ctx.measureText(test).width > maxWidth && line.length > 0) {
        lines.push(line);
        line = chars[i];
        if (lines.length === maxLines - 1) {
          // 剩余字符放最后一行并按需截断
          let rest = line + chars.slice(i + 1).join("");
          while (ctx.measureText(rest).width > maxWidth && rest.length > 1) {
            rest = rest.slice(0, -1);
          }
          if (rest.length < line.length + chars.length - i - 1) {
            rest = rest.slice(0, -1) + "…";
          }
          lines.push(rest);
          return lines;
        }
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawCoverImage(ctx, img, x, y, w, h) {
    const imgRatio = img.width / img.height;
    const boxRatio = w / h;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (imgRatio > boxRatio) {
      sw = img.height * boxRatio;
      sx = (img.width - sw) / 2;
    } else {
      sh = img.width / boxRatio;
      sy = (img.height - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }

  async function renderPoster() {
    const pTheme = state.posterTheme || state.theme;
    const pal = getPalette(pTheme);
    const includePhotos = el.withPhotos.checked && hasAnyPhoto();
    const hasCover = includePhotos && Boolean(state.photos.cover);

    const W = 1200;
    const H = hasCover ? 1960 : 1680;
    const pad = 84;

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // 1. 纸底色 + 纸纹噪点
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);
    const grainImg = await loadImage(createPaperGrainDataUrl(pTheme));
    const pat = ctx.createPattern(grainImg, "repeat");
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W, H);
    }

    // 外框装饰线
    ctx.strokeStyle = pal.rule;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(34, 34, W - 68, H - 68);

    // 2. 顶部眉标
    ctx.fillStyle = pal.muted;
    ctx.font = '20px "Courier New", monospace';
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillText(`FOR ${CFG.recipient} · ${CFG.year}`, pad, 68);

    ctx.textAlign = "right";
    ctx.fillText("31·12·2026", W - pad, 68);

    ctx.beginPath();
    ctx.moveTo(pad, 112);
    ctx.lineTo(W - pad, 112);
    ctx.strokeStyle = pal.rule;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 3. 大标题 Deseos + 副标题
    ctx.textAlign = "center";
    ctx.fillStyle = pal.ink;
    ctx.font = 'italic 112px Didot, "Bodoni MT", "Times New Roman", serif';
    ctx.fillText(CFG.heroTitle, W / 2, 138);

    ctx.fillStyle = pal.muted;
    ctx.font = '24px "Songti SC", "PingFang SC", "Microsoft YaHei", serif';
    ctx.fillText(CFG.heroSubtitle, W / 2, 268);

    let cursorY = 330;

    // 4. 可选年度封面照片
    if (hasCover) {
      try {
        const coverImg = await loadImage(state.photos.cover);
        const boxW = W - pad * 2;
        const boxH = 310;
        ctx.save();
        ctx.strokeStyle = pal.rule;
        ctx.lineWidth = 2;
        ctx.strokeRect(pad - 6, cursorY - 6, boxW + 12, boxH + 12);
        drawCoverImage(ctx, coverImg, pad, cursorY, boxW, boxH);
        ctx.restore();
        cursorY += boxH + 46;
      } catch (_) {}
    }

    // 5. 十二个月份愿望列表（精致单列杂志版式）
    const listBottom = H - 290;
    const rowH = (listBottom - cursorY) / 12;

    for (let i = 0; i < 12; i++) {
      const m = CFG.months[i];
      const wish = (state.wishes[i] || "").trim();
      const y = cursorY + i * rowH;

      // 顶部分割细线
      ctx.beginPath();
      ctx.moveTo(pad, y);
      ctx.lineTo(W - pad, y);
      ctx.strokeStyle = pal.rule;
      ctx.lineWidth = 1;
      ctx.stroke();

      // 月份编号
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const midY = y + rowH / 2;

      ctx.fillStyle = wish ? pal.accent : pal.muted;
      ctx.font = 'italic 34px Didot, "Times New Roman", serif';
      ctx.fillText(m.num, pad, midY - 2);

      ctx.fillStyle = pal.muted;
      ctx.font = '18px "Courier New", monospace';
      ctx.fillText(m.abbr, pad + 56, midY);

      // 右侧是否有月度小图
      const monthPhoto = includePhotos ? state.photos.months[i] : null;
      const thumbSize = Math.min(58, rowH - 18);
      const textRight = monthPhoto ? W - pad - thumbSize - 24 : W - pad;
      const textX = pad + 132;
      const maxTextW = textRight - textX;

      if (wish) {
        ctx.fillStyle = pal.ink;
        ctx.font = '25px "Songti SC", "PingFang SC", "Microsoft YaHei", sans-serif';
        const lines = wrapLines(ctx, wish, maxTextW, 2);
        if (lines.length === 1) {
          ctx.fillText(lines[0], textX, midY);
        } else {
          ctx.fillText(lines[0], textX, midY - 16);
          ctx.fillText(lines[1], textX, midY + 18);
        }
      } else {
        ctx.fillStyle = pal.muted;
        ctx.globalAlpha = 0.42;
        ctx.font = '22px "Courier New", monospace';
        ctx.fillText("—", textX, midY);
        ctx.globalAlpha = 1;
      }

      if (monthPhoto) {
        try {
          const mImg = await loadImage(monthPhoto);
          const tx = W - pad - thumbSize;
          const ty = midY - thumbSize / 2;
          ctx.save();
          drawCoverImage(ctx, mImg, tx, ty, thumbSize, thumbSize);
          ctx.strokeStyle = pal.rule;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(tx, ty, thumbSize, thumbSize);
          ctx.restore();
        } catch (_) {}
      }
    }

    // 列表底部收口线
    ctx.beginPath();
    ctx.moveTo(pad, listBottom);
    ctx.lineTo(W - pad, listBottom);
    ctx.strokeStyle = pal.rule;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 6. 底部 12 颗迷你点画葡萄
    const grapeY = listBottom + 86;
    const span = W - pad * 2 - 48;
    const stepX = span / 11;

    for (let i = 0; i < 12; i++) {
      const gx = pad + 24 + i * stepX;
      const hasWish = Boolean(state.wishes[i] && state.wishes[i].trim());
      if (hasWish) {
        drawStippleGrape(ctx, gx, grapeY, 19, 23, (i % 2 === 0 ? -0.15 : 0.15), {
          theme: pTheme,
          seed: i + 101,
          hasWish: true,
          scale: 0.9
        });
      } else {
        ctx.beginPath();
        ctx.arc(gx, grapeY, 17, 0, Math.PI * 2);
        ctx.strokeStyle = pal.rule;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }

    // 7. 专属落款页脚
    const t = getTogetherBreakdown();
    const footY = H - 102;
    ctx.fillStyle = pal.muted;
    ctx.font = '18px "Courier New", monospace';
    ctx.textBaseline = "middle";

    ctx.textAlign = "left";
    ctx.fillText("DOCE CAMPANADAS · 00:00", pad, footY);

    ctx.textAlign = "center";
    ctx.fillText(
      `${CFG.anniversarySinceText} · DAY ${t.days.toLocaleString("en-US")}`,
      W / 2,
      footY
    );

    ctx.textAlign = "right";
    ctx.fillText(`FROM ${CFG.sender.toUpperCase()}`, W - pad, footY);

    // 转为 Blob URL
    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        if (state.posterBlobUrl) URL.revokeObjectURL(state.posterBlobUrl);
        state.posterBlobUrl = URL.createObjectURL(blob);
        el.art.src = state.posterBlobUrl;
        resolve(blob);
      }, "image/png");
    });
  }

  let latestPosterBlob = null;
  async function openPosterDialog() {
    el.withPhotosWrap.hidden = !hasAnyPhoto();
    if (!el.printView.open) el.printView.showModal();
    latestPosterBlob = await renderPoster();
    // 支持原生分享时显示分享按钮
    el.sharePosterBtn.hidden = !(navigator.share && navigator.canShare);
  }

  // ============================================================
  // 事件绑定
  // ============================================================
  function bindEvents() {
    // 主题切换
    el.themeToggle.addEventListener("click", () => {
      audio.playTick(760, 0.025);
      applyTheme(state.theme === "day" ? "night" : "day");
      drawAscii(performance.now(), true);
    });

    // 声音开关
    el.soundToggle.addEventListener("click", () => {
      state.soundOn = !state.soundOn;
      saveTextState();
      updateUI();
      if (state.soundOn) audio.playTick(880, 0.03);
    });

    // 计时模式切换（跨年倒计时 ⇄ 在一起天数）
    el.modeToggle.addEventListener("click", () => {
      if (state.playing) return;
      audio.playTick(620, 0.025);
      state.clockMode = state.clockMode === "countdown" ? "together" : "countdown";
      history.replaceState(null, "", state.clockMode === "together" ? "#together" : "#countdown");
      updateClock();
    });

    // 试播十二响
    el.playToggle.addEventListener("click", () => {
      startChimeRitual();
    });

    // 直接看专属新年签
    el.openSlipDirect.addEventListener("click", () => {
      audio.playTick(700, 0.025);
      openEndingSlip();
    });

    // 表盘点击选中月份 / 再点打开编辑
    el.dial.addEventListener("click", (ev) => {
      if (state.playing) return;
      const rect = el.dial.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      const layout = getGrapeLayout(rect.width);

      let hit = -1;
      for (const g of layout.items) {
        const dx = x - g.x;
        const dy = y - g.y;
        if (dx * dx + dy * dy <= (g.ry + 12) * (g.ry + 12)) {
          hit = g.index;
          break;
        }
      }

      if (hit !== -1) {
        audio.playTick(660 + hit * 22, 0.025);
        if (state.selectedMonth === hit) {
          openEditorDialog(hit);
        } else {
          state.selectedMonth = hit;
          updateUI();
        }
      }
    });

    // 打开愿望编辑器
    el.openEditor.addEventListener("click", () => {
      audio.playTick(700, 0.025);
      openEditorDialog(state.selectedMonth);
    });

    el.quickPoster.addEventListener("click", () => {
      audio.playTick(720, 0.025);
      state.posterTheme = null;
      openPosterDialog();
    });

    // 编辑器内部按钮
    el.closeEditor.addEventListener("click", () => el.editor.close());
    el.saveEditorBtn.addEventListener("click", () => {
      audio.playTick(820, 0.025);
      el.editor.close();
      updateUI();
    });

    el.makePosterBtn.addEventListener("click", () => {
      el.editor.close();
      state.posterTheme = null;
      openPosterDialog();
    });

    el.clearAllBtn.addEventListener("click", async () => {
      if (!confirm("确定清空所有已写愿望和照片吗？")) return;
      state.wishes = Array(12).fill("");
      state.photos = { cover: null, months: Array(12).fill(null) };
      saveTextState();
      await clearAllPhotosDB();
      renderEditorRows();
      updateUI();
    });

    el.pickCoverBtn.addEventListener("click", () => {
      state.pendingPhotoTarget = "cover";
      el.photoInput.value = "";
      el.photoInput.click();
    });

    el.clearCoverBtn.addEventListener("click", async () => {
      state.photos.cover = null;
      await savePhotoToDB("cover", null);
      refreshCoverRow();
      updateUI();
    });

    el.photoInput.addEventListener("change", async () => {
      const file = el.photoInput.files && el.photoInput.files[0];
      if (!file) return;
      try {
        const dataUrl = await compressImageFile(file);
        if (state.pendingPhotoTarget === "cover") {
          state.photos.cover = dataUrl;
          await savePhotoToDB("cover", dataUrl);
          refreshCoverRow();
        } else if (typeof state.pendingPhotoTarget === "number") {
          const idx = state.pendingPhotoTarget;
          state.photos.months[idx] = dataUrl;
          await savePhotoToDB(`m_${idx}`, dataUrl);
          renderEditorRows();
        }
        updateUI();
      } catch (_) {
        alert("照片读取失败，请换一张试试。");
      }
    });

    // 海报弹窗按钮
    el.closePoster.addEventListener("click", () => el.printView.close());
    el.withPhotos.addEventListener("change", async () => {
      latestPosterBlob = await renderPoster();
    });
    el.posterThemeToggle.addEventListener("click", async () => {
      const current = state.posterTheme || state.theme;
      state.posterTheme = current === "day" ? "night" : "day";
      latestPosterBlob = await renderPoster();
    });
    el.downloadPosterBtn.addEventListener("click", () => {
      if (!state.posterBlobUrl) return;
      const a = document.createElement("a");
      a.href = state.posterBlobUrl;
      a.download = `doce-uvas-2027-${CFG.recipient}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
    el.sharePosterBtn.addEventListener("click", async () => {
      if (!latestPosterBlob) return;
      try {
        const file = new File([latestPosterBlob], `doce-uvas-2027-${CFG.recipient}.png`, {
          type: "image/png"
        });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: CFG.pageTitle,
            text: `${CFG.heroSubtitle} · ${CFG.year}`,
            files: [file]
          });
        }
      } catch (_) {}
    });

    // 结尾新年签交互
    el.slipCard.addEventListener("click", () => {
      const isHidden = el.slipBack.hidden;
      if (isHidden) {
        audio.playReveal();
        el.slipBack.hidden = false;
        el.slipHint.hidden = true;
        el.slipCard.setAttribute("aria-expanded", "true");
      }
    });

    el.againSlip.addEventListener("click", () => {
      audio.playTick(740, 0.03);
      renderSlip(pickRandomSlipIndex());
    });

    el.endingPoster.addEventListener("click", () => {
      el.ending.hidden = true;
      state.posterTheme = null;
      openPosterDialog();
    });

    el.closeEnding.addEventListener("click", () => {
      el.ending.hidden = true;
    });

    // 点击 dialog 遮罩关闭
    [el.editor, el.printView].forEach((dlg) => {
      dlg.addEventListener("click", (ev) => {
        if (ev.target === dlg) dlg.close();
      });
    });

    window.addEventListener("resize", () => {
      resizeAscii();
    });
  }

  // ============================================================
  // 主动画循环与初始化
  // ============================================================
  function loop(ts) {
    drawDial();
    drawAscii(ts);
    requestAnimationFrame(loop);
  }

  async function init() {
    document.title = CFG.pageTitle;
    el.headerTag.textContent = CFG.headerTag;
    el.heroTitle.textContent = CFG.heroTitle;
    el.heroSubtitle.textContent = CFG.heroSubtitle;
    el.privacyNote.textContent = CFG.privacyNote;

    loadTextState();
    await loadAllPhotosFromDB();

    // 初始化弧线角度
    state.currentArcAngle = ((state.selectedMonth + 1) * Math.PI * 2) / 12;
    state.targetArcAngle = state.currentArcAngle;

    buildProgressDots();
    applyTheme(state.theme);
    resizeAscii();
    updateUI();
    updateClock();
    bindEvents();

    setInterval(updateClock, 1000);
    requestAnimationFrame(loop);
  }

  init();
})();
