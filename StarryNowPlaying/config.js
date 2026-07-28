/* =========================================================
 *  Starry NowPlaying — 設定檔 (config.js)
 * ---------------------------------------------------------
 *  這個檔案讓你不用改主程式就能調整桌布行為。
 *  改完存檔後，在 Lively 重新載入桌布即可生效。
 *
 *  規則：
 *   - 每一項是「名稱: 值,」
 *   - 文字要用引號包起來，例如 "#8ab4ff"
 *   - true / false 代表開 / 關
 *   - 雙斜線 // 後面是註解，不會被讀取
 *
 *  註：Lively 的 Customize 面板（右鍵桌布 → Customize）也能調同樣的項目，
 *      面板即時調整會覆蓋這裡的設定；這個檔則是載入時套用的預設值。
 * ========================================================= */

window.STARRY_CONFIG = {

  // ---------- 星星 ----------
  starDensity: 2000,        // 星星數量（越大越多）
  shootingStars: true,     // 是否啟用流星

  // ---------- 外觀 ----------
  accentColor: "#8ab4ff",  // 主題色（控制按鈕、強調色），格式 "#RRGGBB"
  panelOpacity: 78,        // 資訊面板不透明度（0 ~ 100）

  // ---------- 歌詞 ----------
  showLyrics: true,        // 沒有影片畫面時，是否嘗試顯示歌詞

  // ---------- 影片 ----------
  // YouTube Data API v3 金鑰。
  // 填了之後，偵測到你在看 YouTube 影片時，桌布會用曲名搜尋並嵌入播放器。
  // 留空 = 影片只顯示縮圖（不會嵌播放器）。申請教學見本檔最底部。
  youtubeApiKey: "AIzaSyA1COB_pQ7kBMWOJlM4dxCJck4EWGZcRrc",
  videoMuted: false,       // 桌布內的影片是否靜音（true 避免與瀏覽器聲音重疊）
  // 瀏覽器播 YouTube 時系統常回報成 "Audio"（跟 Spotify 一樣），無法直接分辨。
  // 預設用「有無專輯資訊」判斷：沒有專輯資訊 → 當影片嵌 YouTube；有 → 當音樂顯示歌詞。
  // 若想「任何播放中的東西」都直接嵌 YouTube（含 Spotify），設成 true：
  youtubeForAll: false,

  // ---------- 控制橋接 ----------
  bridgePort: 5678,        // 控制按鈕連接的本機服務埠（搭配 bridge/media_bridge.py）

  // ---------- 除錯 ----------
  // 設 true 時，畫面左上角會顯示 Lively 實際傳入的媒體資料，
  // 用來確認 PlaybackType 等欄位。問題排除後改回 false 即可。
  debug: false
};

/* ---------------------------------------------------------
 *  如何取得 YouTube Data API 金鑰（免費）：
 *   1. 前往 https://console.cloud.google.com/
 *   2. 建立一個專案（Create Project）
 *   3. 「API 和服務」→「程式庫」→ 搜尋 "YouTube Data API v3" → 啟用
 *   4. 「API 和服務」→「憑證」→「建立憑證」→「API 金鑰」
 *   5. 把產生的金鑰貼到上面的 youtubeApiKey: "你的金鑰"
 * --------------------------------------------------------- */
