/* =========================================================
   Starry NowPlaying — Lively Wallpaper
   ---------------------------------------------------------
   顯示優先順序（依需求設計）：
     1) 系統回報為「影片」且有縮圖 → 顯示影片縮圖（畫面代表，非即時畫面）
     2) 音樂播放中 → 嘗試抓取歌詞
     3) 沒有歌詞 / 抓取失敗 → 顯示預設圖片（縮圖或內建預設圖）
     4) 完全沒有播放中媒體(null) → 面板隱藏，只剩星空

   注意：Lively 的網頁 API 只能「讀取」目前播放中的媒體資訊
   （曲名/演出者/縮圖），並不會把其他程式的即時影像串流進來，
   也沒有內建的「控制」其他程式播放的 API。
   因此下方 4 個控制按鈕（播放/暫停/上一首/下一首/跳過廣告）
   是呼叫本機的 media_bridge.py 小型服務（見 /bridge 資料夾），
   透過 Windows 的 GlobalSystemMediaTransportControlsSessionManager
   對「目前作用中的播放器」送出控制指令。
   「跳過廣告」實際上只是送出「下一首」指令，若該平台本身在播
   廣告時停用了此控制（例如 Spotify 免費版），按鈕將不會有效果。
   ========================================================= */

(function () {
  "use strict";

  const state = {
    accent: "#8ab4ff",
    starDensity: 320,
    shootingStars: true,
    panelOpacity: 0.78,
    showLyrics: true,
    bridgePort: 5678,
    youtubeApiKey: "",   // YouTube Data API v3 金鑰；空 = 影片只顯示縮圖
    videoMuted: true,    // 桌布內的影片預設靜音（避免與你原本在聽的聲音重疊）
    youtubeForAll: false,// true = 任何播放中的媒體都嵌 YouTube（含 Spotify）
    isPaused: false,
    lastTrackKey: "",
    lastVideoQuery: "",  // 已搜尋過的影片查詢，避免重複打 API
    lastVideoId: "",
    debug: false
  };

  const el = {
    panel:       document.getElementById("mediaPanel"),
    cover:       document.getElementById("coverArt"),
    lyricsView:  document.getElementById("lyricsView"),
    lyricsText:  document.getElementById("lyricsText"),
    videoView:   document.getElementById("videoView"),
    debug:       document.getElementById("debugOverlay"),
    title:       document.getElementById("trackTitle"),
    artist:      document.getElementById("trackArtist"),
    btnPlay:     document.getElementById("btnPlay"),
    btnPrev:     document.getElementById("btnPrev"),
    btnNext:     document.getElementById("btnNext"),
    btnSkipAd:   document.getElementById("btnSkipAd"),
    bridgeHint:  document.getElementById("bridgeHint")
  };

  const DEFAULT_COVER = "images/default_cover.svg";

  /* ---------------------------------------------------------
     星空背景
  --------------------------------------------------------- */
  const canvas = document.getElementById("starfield");
  const ctx = canvas.getContext("2d");
  let stars = [];
  let shooting = [];
  let nebulae = [];
  let w = 0, h = 0;

  // 滑鼠互動狀態
  const mouse = {
    x: -9999, y: -9999,     // 目前游標位置（-9999 = 尚未進入畫面）
    px: 0, py: 0,           // 平滑後、用來做視差的中心偏移
    speed: 0,               // 游標移動速度（用來觸發流星）
    inside: false
  };

  // 星雲用色（帶透明度的柔和色）
  const NEBULA_COLORS = [
    [120, 70, 200],   // 紫
    [60, 90, 210],    // 藍
    [200, 70, 160],   // 洋紅
    [40, 150, 170],   // 青
    [90, 60, 180]     // 靛
  ];

  function resize() {
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
    buildStars();
    buildNebulae();
  }

  function buildNebulae() {
    nebulae = [];
    const count = 6;
    for (let i = 0; i < count; i++) {
      const color = NEBULA_COLORS[i % NEBULA_COLORS.length];
      nebulae.push({
        x: Math.random() * w,
        y: Math.random() * h,
        // 大片柔和雲團
        r: Math.max(w, h) * (0.28 + Math.random() * 0.28),
        color,
        // 極慢飄移
        vx: (Math.random() - 0.5) * 0.08,
        vy: (Math.random() - 0.5) * 0.08,
        // 呼吸般的濃淡變化
        baseAlpha: 0.10 + Math.random() * 0.10,
        pulseSpeed: 0.002 + Math.random() * 0.003,
        phase: Math.random() * Math.PI * 2,
        depth: 0.15 + Math.random() * 0.35 // 星雲在最遠層，視差較小
      });
    }
  }

  function drawNebulae() {
    ctx.save();
    ctx.globalCompositeOperation = "lighter"; // 疊加發光，讓雲氣互相融合
    for (const n of nebulae) {
      n.phase += n.pulseSpeed;
      n.x += n.vx;
      n.y += n.vy;
      // 邊界環繞，避免雲團飄出畫面留白
      if (n.x < -n.r) n.x = w + n.r;
      if (n.x > w + n.r) n.x = -n.r;
      if (n.y < -n.r) n.y = h + n.r;
      if (n.y > h + n.r) n.y = -n.r;

      const alpha = n.baseAlpha * (0.7 + 0.3 * Math.sin(n.phase));
      const [cr, cg, cb] = n.color;
      // 隨滑鼠輕微視差
      const nx = n.x - mouse.px * 60 * n.depth;
      const ny = n.y - mouse.py * 60 * n.depth;
      const grad = ctx.createRadialGradient(nx, ny, 0, nx, ny, n.r);
      grad.addColorStop(0, `rgba(${cr},${cg},${cb},${alpha.toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(${cr},${cg},${cb},${(alpha * 0.4).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(nx, ny, n.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function buildStars() {
    stars = [];
    for (let i = 0; i < state.starDensity; i++) {
      const depth = Math.random(); // 0 = 遠、1 = 近；越近視差越大、星點越大
      stars.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: (Math.random() * 1.4 + 0.3) * (0.6 + depth * 0.8),
        baseAlpha: Math.random() * 0.6 + 0.3,
        twinkleSpeed: Math.random() * 0.02 + 0.005,
        phase: Math.random() * Math.PI * 2,
        depth
      });
    }
  }

  function spawnShootingStar(x, y, vx, vy) {
    const angle = Math.atan2(vy, vx);
    shooting.push({
      x, y, vx, vy, life: 1,
      len: 6 + Math.random() * 6,   // 尾巴長度倍率
      angle
    });
  }

  function maybeSpawnShootingStar() {
    if (!state.shootingStars) return;
    // 提高生成機率與同時上限，讓流星更頻繁
    if (Math.random() < 0.012 && shooting.length < 8) {
      const startX = Math.random() * w;
      const speed = 6 + Math.random() * 5;
      const dir = 0.4 + Math.random() * 0.5; // 下墜角度
      spawnShootingStar(startX, Math.random() * h * 0.5, speed, speed * dir);
    }
  }

  function drawFrame() {
    // 平滑追蹤游標，做出視差中心（相對畫面中心的偏移量 -1 ~ 1）
    const targetPX = mouse.inside ? (mouse.x / w - 0.5) : 0;
    const targetPY = mouse.inside ? (mouse.y / h - 0.5) : 0;
    mouse.px += (targetPX - mouse.px) * 0.06;
    mouse.py += (targetPY - mouse.py) * 0.06;
    // 游標速度慢慢衰減
    mouse.speed *= 0.9;

    // 深空底色（用填色而非 clear，讓星雲疊加更有層次）
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#05060f";
    ctx.fillRect(0, 0, w, h);

    // 多層彩色星雲雲氣（隨滑鼠輕微視差移動）
    drawNebulae();

    // 星星（近的層隨滑鼠位移較多，產生景深）
    const parallax = 40; // 最大視差位移(px)
    for (const s of stars) {
      s.phase += s.twinkleSpeed;
      const ox = -mouse.px * parallax * s.depth;
      const oy = -mouse.py * parallax * s.depth;
      const sx = s.x + ox;
      const sy = s.y + oy;

      let alpha = s.baseAlpha * (0.6 + 0.4 * Math.sin(s.phase));
      let r = s.r;
      // 游標附近的星星變亮、變大
      if (mouse.inside) {
        const dx = sx - mouse.x;
        const dy = sy - mouse.y;
        const dist2 = dx * dx + dy * dy;
        const R = 140;
        if (dist2 < R * R) {
          const glow = 1 - Math.sqrt(dist2) / R;
          alpha = Math.min(1, alpha + glow * 0.8);
          r += glow * 1.4;
        }
      }
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
      ctx.fill();
    }

    // 流星
    maybeSpawnShootingStar();
    shooting.forEach((m) => {
      const tail = m.len || 8;
      ctx.beginPath();
      const grad2 = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * tail, m.y - m.vy * tail);
      grad2.addColorStop(0, `rgba(255,255,255,${m.life})`);
      grad2.addColorStop(1, "rgba(255,255,255,0)");
      ctx.strokeStyle = grad2;
      ctx.lineWidth = 2;
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(m.x - m.vx * tail, m.y - m.vy * tail);
      ctx.stroke();
      m.x += m.vx;
      m.y += m.vy;
      m.life -= 0.012;
    });
    shooting = shooting.filter((m) =>
      m.life > 0 &&
      m.x > -80 && m.x < w + 80 &&
      m.y > -80 && m.y < h + 80
    );

    requestAnimationFrame(drawFrame);
  }

  /* ---------------------------------------------------------
     套用 config.js（window.STARRY_CONFIG）的設定
     - 由 index.html 在本檔之前以 <script> 載入，讀取 100% 可靠
     - 沒有這個檔或某項未填時，沿用內建預設值
  --------------------------------------------------------- */
  function loadConfig() {
    const cfg = window.STARRY_CONFIG;
    if (!cfg || typeof cfg !== "object") return;

    if (cfg.starDensity != null && cfg.starDensity !== "") {
      state.starDensity = Number(cfg.starDensity) || state.starDensity;
      buildStars();
    }
    if (typeof cfg.shootingStars === "boolean") state.shootingStars = cfg.shootingStars;
    if (typeof cfg.showLyrics === "boolean") state.showLyrics = cfg.showLyrics;
    if (typeof cfg.videoMuted === "boolean") state.videoMuted = cfg.videoMuted;
    if (typeof cfg.youtubeForAll === "boolean") state.youtubeForAll = cfg.youtubeForAll;
    if (typeof cfg.youtubeApiKey === "string") state.youtubeApiKey = cfg.youtubeApiKey.trim();
    if (cfg.bridgePort != null && cfg.bridgePort !== "") {
      state.bridgePort = Number(cfg.bridgePort) || state.bridgePort;
    }
    if (cfg.accentColor) {
      state.accent = cfg.accentColor;
      document.documentElement.style.setProperty("--accent", cfg.accentColor);
    }
    if (cfg.panelOpacity != null && cfg.panelOpacity !== "") {
      state.panelOpacity = Number(cfg.panelOpacity) / 100;
      document.documentElement.style.setProperty("--panel-opacity", state.panelOpacity);
    }
    if (typeof cfg.debug === "boolean") {
      state.debug = cfg.debug;
      el.debug.classList.toggle("active", state.debug);
    }
  }

  function debugLog(obj, note) {
    if (!state.debug) return;
    const info = obj == null
      ? "livelyCurrentTrack = null（目前系統沒有播放中的媒體）"
      : [
          "Title:        " + obj.Title,
          "Artist:       " + obj.Artist,
          "AlbumArtist:  " + obj.AlbumArtist,
          "PlaybackType: " + obj.PlaybackType + (obj.PlaybackType === "Video" ? "  ← 影片！" : ""),
          "Thumbnail:    " + (obj.Thumbnail ? "有(" + obj.Thumbnail.length + " chars)" : "無"),
          "── 原始欄位 ──",
          Object.keys(obj).join(", ")
        ].join("\n");
    el.debug.textContent = "[nowplaying]\n" + info + (note ? "\n\n→ " + note : "");
  }

  window.addEventListener("resize", resize);

  // 滑鼠互動：追蹤位置與速度；快速揮動時拉出流星
  window.addEventListener("mousemove", (e) => {
    const dx = e.clientX - mouse.x;
    const dy = e.clientY - mouse.y;
    if (mouse.inside) {
      mouse.speed = Math.hypot(dx, dy);
      // 揮動夠快、且未達上限時，順著滑動方向噴出流星
      if (state.shootingStars && mouse.speed > 45 && shooting.length < 10 && Math.random() < 0.5) {
        const norm = mouse.speed || 1;
        const speed = 7 + Math.random() * 4;
        spawnShootingStar(e.clientX, e.clientY, (dx / norm) * speed, (dy / norm) * speed);
      }
    }
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.inside = true;
  });
  window.addEventListener("mouseleave", () => { mouse.inside = false; });

  resize();
  requestAnimationFrame(drawFrame);
  loadConfig();

  /* ---------------------------------------------------------
     歌詞抓取（lrclib.net 免金鑰公開 API）
  --------------------------------------------------------- */
  // 解析 LRC 歌詞為 [{time(秒), text}]（已依時間排序）
  function parseLrc(lrc) {
    const lines = [];
    lrc.split(/\r?\n/).forEach((raw) => {
      const text = raw.replace(/\[[^\]]*\]/g, "").trim();
      const tags = raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g);
      for (const m of tags) {
        const t = (+m[1]) * 60 + (+m[2]) + (m[3] ? +("0." + m[3]) : 0);
        lines.push({ time: t, text });
      }
    });
    lines.sort((a, b) => a.time - b.time);
    return lines;
  }

  function toLyricsData(data) {
    const synced = data.syncedLyrics ? parseLrc(data.syncedLyrics) : [];
    const plain = (data.plainLyrics ||
      (data.syncedLyrics || "").replace(/\[[^\]]*\]/g, "")).trim();
    return { synced, plain };
  }

  // 回傳 { synced: [{time,text}], plain: "純文字歌詞" }
  // 先用精確 get；沒有同步歌詞時再用模糊 search 後援，提高逐句同步的命中率。
  async function fetchLyricsData(title, artist) {
    if (!title) return null;
    let plainFallback = "";

    // 1) 精確 get
    try {
      const url = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist || "")}&track_name=${encodeURIComponent(title)}`;
      const res = await fetch(url, { method: "GET" });
      if (res.ok) {
        const r = toLyricsData(await res.json());
        if (r.synced.length) return r;      // 拿到同步歌詞最理想
        if (r.plain) plainFallback = r.plain;
      }
    } catch (e) { /* 往下試 search */ }

    // 2) 模糊 search（比對寬鬆，較容易找到有時間軸的版本）
    try {
      const url = `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(artist || "")}`;
      const res = await fetch(url, { method: "GET" });
      if (res.ok) {
        const arr = await res.json();
        if (Array.isArray(arr) && arr.length) {
          const hit = arr.find((x) => x.syncedLyrics) || arr.find((x) => x.plainLyrics);
          if (hit) {
            const r = toLyricsData(hit);
            if (r.synced.length || r.plain) return r;
          }
        }
      }
    } catch (e) { /* 用下面的 fallback */ }

    return plainFallback ? { synced: [], plain: plainFallback } : null;
  }

  // 查詢 bridge 目前的播放進度
  async function getPlaybackPosition() {
    const port = state.bridgePort || 5678;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/nowplaying`, { method: "GET" });
      if (!res.ok) return null;
      const data = await res.json();
      return data && data.ok ? data : null;
    } catch (e) {
      return null;
    }
  }

  /* ---------------------------------------------------------
     歌詞同步引擎（搭配 bridge 的 /nowplaying 進度）
  --------------------------------------------------------- */
  const sync = {
    lines: [],
    activeIdx: -1,
    pos: 0,             // 最近一次拿到的播放秒數
    posAt: 0,           // 拿到時的本機時間戳（performance.now）
    playing: false,
    pollTimer: null,
    tickTimer: null
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
  }

  function stopLyricsSync() {
    if (sync.pollTimer) clearInterval(sync.pollTimer);
    if (sync.tickTimer) clearInterval(sync.tickTimer);
    sync.pollTimer = sync.tickTimer = null;
    sync.lines = [];
    sync.activeIdx = -1;
    el.lyricsView.classList.remove("synced");
    el.lyricsText.style.transform = "";
  }

  function updateSyncHighlight() {
    const est = sync.pos + (sync.playing ? (performance.now() - sync.posAt) / 1000 : 0);
    let idx = -1;
    for (let i = 0; i < sync.lines.length; i++) {
      if (sync.lines[i].time <= est) idx = i; else break;
    }
    if (idx === sync.activeIdx) return;
    sync.activeIdx = idx;

    const nodes = el.lyricsText.children;
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].classList.toggle("active", i === idx);
    }
    // 把目前這句捲到視圖垂直中央
    if (idx >= 0 && nodes[idx]) {
      const H = el.lyricsView.clientHeight;
      const center = nodes[idx].offsetTop + nodes[idx].offsetHeight / 2;
      el.lyricsText.style.transform = `translateY(${(H / 2 - center).toFixed(1)}px)`;
    }
  }

  // 啟動逐句同步；bridge 拿不到進度時回傳 false（呼叫端會退回靜態歌詞）
  async function startLyricsSync(lines) {
    const first = await getPlaybackPosition();
    if (!first || typeof first.position !== "number") return false;

    stopVideo();
    stopLyricsSync();
    el.cover.style.display = "none";
    el.lyricsView.classList.add("active", "synced");
    el.lyricsText.innerHTML = lines
      .map((l) => `<div class="lyric-line">${escapeHtml(l.text) || "♪"}</div>`)
      .join("");

    sync.lines = lines;
    sync.pos = first.position;
    sync.posAt = performance.now();
    sync.playing = first.status === "playing";
    sync.activeIdx = -1;

    // 每秒向 bridge 校正一次進度
    sync.pollTimer = setInterval(async () => {
      const p = await getPlaybackPosition();
      if (p && typeof p.position === "number") {
        sync.pos = p.position;
        sync.posAt = performance.now();
        sync.playing = p.status === "playing";
      }
    }, 1000);
    // 高頻更新高亮（本機內插，畫面才滑順）
    sync.tickTimer = setInterval(updateSyncHighlight, 120);
    updateSyncHighlight();
    return true;
  }

  /* ---------------------------------------------------------
     媒體資訊渲染
  --------------------------------------------------------- */
  function showPanel() { el.panel.classList.remove("hidden"); }
  function hidePanel() { stopLyricsSync(); el.panel.classList.add("hidden"); }

  function stopVideo() {
    // 清空 iframe 讓影片停止播放、釋放資源
    if (el.videoView.classList.contains("active") || el.videoView.firstChild) {
      el.videoView.classList.remove("active");
      el.videoView.innerHTML = "";
      state.lastVideoId = "";
    }
  }

  function showCover(src) {
    stopVideo();
    stopLyricsSync();
    el.lyricsView.classList.remove("active");
    el.cover.style.display = "block";
    el.cover.src = src;
  }

  function showLyrics(text) {
    stopVideo();
    stopLyricsSync();
    el.cover.style.display = "none";
    el.lyricsView.classList.add("active");
    el.lyricsText.textContent = text;
  }

  function showVideo(videoId) {
    if (!videoId) return;
    // 同一部影片已在播就不重建（避免每次回呼都重載）
    if (state.lastVideoId === videoId && el.videoView.classList.contains("active")) return;
    state.lastVideoId = videoId;

    stopLyricsSync();
    el.cover.style.display = "none";
    el.lyricsView.classList.remove("active");
    const mute = state.videoMuted ? 1 : 0;
    const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}` +
      `?autoplay=1&mute=${mute}&playsinline=1&rel=0&modestbranding=1`;
    el.videoView.innerHTML =
      `<iframe src="${src}" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
    el.videoView.classList.add("active");
  }

  /* ---------------------------------------------------------
     YouTube 搜尋：用曲名+演出者找出影片 ID（需 Data API v3 金鑰）
  --------------------------------------------------------- */
  async function searchYouTubeVideoId(title, artist) {
    if (!state.youtubeApiKey) return null;
    const query = `${title || ""} ${artist || ""}`.trim();
    if (!query) return null;
    // 同一個查詢直接沿用上次結果，省 API 配額
    if (query === state.lastVideoQuery && state.lastVideoId) return state.lastVideoId;

    try {
      const url = "https://www.googleapis.com/youtube/v3/search" +
        `?part=snippet&type=video&maxResults=1&q=${encodeURIComponent(query)}` +
        `&key=${encodeURIComponent(state.youtubeApiKey)}`;
      const res = await fetch(url, { method: "GET" });
      if (!res.ok) return null;
      const data = await res.json();
      const id = data.items && data.items[0] && data.items[0].id && data.items[0].id.videoId;
      if (id) state.lastVideoQuery = query;
      return id || null;
    } catch (e) {
      return null;
    }
  }

  /* 判斷是否該嵌入 YouTube 播放器。
     問題：瀏覽器播 YouTube 時 PlaybackType 常回報 "Audio"，跟 Spotify 一樣，
     資料上無法直接分辨。用「有無專輯資訊」當啟發式：
       - Spotify / 音樂 App：有 AlbumTitle 或 TrackNumber → 視為音樂（走歌詞）
       - 瀏覽器 / YouTube：沒有專輯資訊 → 視為影片（嵌播放器） */
  function shouldEmbedYouTube(obj) {
    if (!state.youtubeApiKey) return false;
    if (state.youtubeForAll) return true;
    if (obj.PlaybackType === "Video") return true;
    const hasAlbumMeta = !!obj.AlbumTitle || Number(obj.TrackNumber) > 0;
    return !hasAlbumMeta;
  }

  async function renderTrack(obj) {
    // ---- 情況 4：完全沒有播放中的媒體 ----
    if (obj == null) {
      hidePanel();
      state.lastTrackKey = "";
      return;
    }

    showPanel();
    el.title.textContent = obj.Title || "未知曲目";
    el.artist.textContent = obj.Artist || obj.AlbumArtist || "";

    const trackKey = `${obj.Title}__${obj.Artist}__${obj.PlaybackType}`;
    const hasThumb = !!obj.Thumbnail;
    const thumbSrc = hasThumb ? `data:image/png;base64,${obj.Thumbnail}` : null;

    // ---- 情況 1：影片 → 嵌入 YouTube 播放器 ----
    if (shouldEmbedYouTube(obj)) {
      const changed = trackKey !== state.lastTrackKey;
      state.lastTrackKey = trackKey;
      if (changed || !el.videoView.classList.contains("active")) {
        debugLog(obj, "判定為影片，搜尋 YouTube 中…");
        const vid = await searchYouTubeVideoId(obj.Title, obj.Artist);
        if (vid) {
          debugLog(obj, "已嵌入 YouTube 影片 id=" + vid);
          showVideo(vid);
          return;
        }
        debugLog(obj, "YouTube 搜尋失敗（金鑰/配額/網路？），退回縮圖");
      } else {
        return; // 同一部影片已在播，維持現狀
      }
      // 搜尋失敗 → 退回縮圖
      showCover(thumbSrc || DEFAULT_COVER);
      return;
    }

    // 避免同一首歌重複打歌詞 API
    if (trackKey === state.lastTrackKey) return;
    state.lastTrackKey = trackKey;

    // ---- 情況 2：音樂，嘗試抓歌詞 ----
    if (state.showLyrics) {
      const data = await fetchLyricsData(obj.Title, obj.Artist);
      if (data) {
        // 有時間軸歌詞 + bridge 能回報進度 → 逐句同步
        if (data.synced.length) {
          const ok = await startLyricsSync(data.synced);
          if (ok) return;
        }
        // 否則退回靜態純文字歌詞
        if (data.plain) {
          showLyrics(data.plain);
          return;
        }
      }
    }

    // ---- 情況 3：沒有歌詞，退回縮圖或內建預設圖 ----
    showCover(thumbSrc || DEFAULT_COVER);
  }

  /* ---------------------------------------------------------
     Lively 回呼：目前播放中的媒體資訊
     需在 LivelyInfo.json 內加入 "--system-nowplaying"
  --------------------------------------------------------- */
  window.livelyCurrentTrack = function (data) {
    try {
      const obj = JSON.parse(data);
      debugLog(obj);
      renderTrack(obj);
    } catch (e) {
      if (state.debug) el.debug.textContent = "[nowplaying]\n解析失敗 raw =\n" + data;
      renderTrack(null);
    }
  };

  /* ---------------------------------------------------------
     Lively 回呼：桌布本身的播放/暫停狀態（非目前播放媒體）
  --------------------------------------------------------- */
  window.livelyWallpaperPlaybackChanged = function (data) {
    try {
      const obj = JSON.parse(data);
      state.isPaused = !!obj.IsPaused;
    } catch (e) {
      /* ignore */
    }
  };

  /* ---------------------------------------------------------
     Lively 回呼：使用者在 Customize 面板調整設定
  --------------------------------------------------------- */
  window.livelyPropertyListener = function (name, value) {
    switch (name) {
      case "starDensity":
        state.starDensity = Number(value);
        buildStars();
        break;
      case "shootingStars":
        state.shootingStars = !!value;
        break;
      case "accentColor":
        state.accent = value;
        document.documentElement.style.setProperty("--accent", value);
        break;
      case "panelOpacity":
        state.panelOpacity = Number(value) / 100;
        document.documentElement.style.setProperty("--panel-opacity", state.panelOpacity);
        break;
      case "showLyrics":
        state.showLyrics = !!value;
        break;
      case "bridgePort":
        state.bridgePort = Number(value) || 5678;
        break;
      case "youtubeApiKey":
        state.youtubeApiKey = (value || "").trim();
        // 金鑰改變後清掉快取，讓下一支影片重新搜尋
        state.lastVideoQuery = "";
        break;
      case "videoMuted":
        state.videoMuted = !!value;
        break;
      default:
        break;
    }
  };

  /* ---------------------------------------------------------
     控制列：播放/暫停、上一首、下一首、跳過廣告
     -> 呼叫本機 media_bridge.py（見 /bridge）以送出系統媒體控制指令
  --------------------------------------------------------- */
  let playToggleState = true; // true = 顯示為「播放中」(icon 為暫停符號)

  async function callBridge(command) {
    const port = state.bridgePort || 5678;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/${command}`, { method: "GET" });
      el.bridgeHint.classList.add("hidden");
      return res.ok;
    } catch (e) {
      el.bridgeHint.classList.remove("hidden");
      return false;
    }
  }

  el.btnPlay.addEventListener("click", async () => {
    const ok = await callBridge("toggle");
    if (ok) {
      playToggleState = !playToggleState;
      el.btnPlay.textContent = playToggleState ? "⏸" : "▶";
    }
  });

  el.btnPrev.addEventListener("click", () => callBridge("previous"));
  el.btnNext.addEventListener("click", () => callBridge("next"));

  // 「跳過廣告」實質上是送出下一首指令；部分平台廣告期間會停用此控制，
  // 屆時按鈕不會有效果，這是該平台本身的限制，並非本程式可解決。
  el.btnSkipAd.addEventListener("click", () => callBridge("skipad"));

  /* ---------------------------------------------------------
     在瀏覽器中預覽（非 Lively 環境）時的示範資料，
     方便直接開啟 index.html 檢查畫面配置。
     實際放進 Lively 後，livelyCurrentTrack 會被真實資料取代。
  --------------------------------------------------------- */
  if (!window.chrome || !window.chrome.webview) {
    setTimeout(() => {
      renderTrack({
        Title: "On & On",
        Artist: "Cartoon",
        AlbumArtist: "Various Artists",
        PlaybackType: "Music",
        Thumbnail: null
      });
    }, 600);
  }
})();
