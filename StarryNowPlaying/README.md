# Starry NowPlaying — Lively Wallpaper

星空主題動態桌布，會顯示系統目前播放中的音樂／影片資訊，並附播放控制列。

## 安裝到 Lively Wallpaper

1. 打開 Lively Wallpaper → 左下角「+」→ 選擇「Open Folder」，選取這整個
   `StarryNowPlaying` 資料夾（裡面要包含 `LivelyInfo.json`）。
2. 或直接把整個資料夾複製到：
   `%AppData%\..\Local\Lively Wallpaper\Library\wallpapers\`
   然後在 Lively 裡重新整理清單。
3. 設定為桌布後，右鍵可以打開「Customize」面板，調整星星密度、主題色、
   歌詞顯示開關、控制橋接埠等設定。

## 顯示邏輯（依你要求的優先順序）

1. **系統回報「影片」且有縮圖** → 顯示該縮圖代表播放中的影片。
2. **音樂播放中** → 嘗試向 [lrclib.net](https://lrclib.net) 抓取歌詞並顯示。
3. **沒有歌詞或抓取失敗** → 顯示縮圖（若有）或內建的預設封面圖。
4. **完全沒有播放中的媒體（null）** → 面板整個隱藏，只留星空背景。

## ⚠️ 關於「播放控制」的重要限制（請務必先讀）

Lively 的網頁 API（`--system-nowplaying`）**只能讀取**目前播放中媒體的
標題、演出者、縮圖，**沒有**提供任何方式讓網頁桌布反過來控制其他程式
（Spotify、YouTube、瀏覽器…）的播放。這是 Lively 本身 API 的範圍，
不是這份程式碼可以繞過的限制。

因此，播放/暫停、上一首、下一首、跳過廣告這四顆按鈕，實際上是呼叫
`bridge/media_bridge.py` 這支小型本機服務，該服務透過 Windows 內建的
`GlobalSystemMediaTransportControlsSessionManager`（跟你鍵盤上的媒體鍵
背後用的是同一套系統 API）對「目前系統認定為作用中」的播放器送出
標準的播放控制指令。

**啟用步驟：**

```bash
cd StarryNowPlaying/bridge
pip install -r requirements.txt
python media_bridge.py
```

保持這個視窗在背景執行（或設成開機啟動 / 用工作排程器自動執行），
桌布上的控制按鈕才會真正生效。若沒有啟動這支服務，按下按鈕時桌布
會顯示「未連接控制橋接服務」的提示。

**關於「跳過廣告」：**
這顆按鈕實際送出的是標準的「下一首」指令。如果目前播放程式本身在
播放廣告的時候就把「下一首」功能鎖住（例如 Spotify 免費版在播廣告
時，即使你按實體鍵盤的下一首鍵也一樣沒用），那麼這顆按鈕在該情境
下也會沒有效果——這是該平台自己的限制，並非程式可以繞過的地方。
在 YouTube 網頁版等本身沒有鎖住此控制的情境下則通常可正常運作。

## 檔案結構

```
StarryNowPlaying/
├── LivelyInfo.json          Lively 專案設定
├── LivelyProperties.json    Customize 面板可調整項目
├── index.html
├── css/style.css
├── js/script.js             星空動畫 + NowPlaying 邏輯 + 控制列
├── images/default_cover.svg 內建預設封面
└── bridge/
    ├── media_bridge.py      本機播放控制服務（Windows 專用）
    └── requirements.txt
```
