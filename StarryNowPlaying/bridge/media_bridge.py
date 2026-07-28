# -*- coding: utf-8 -*-
"""
media_bridge.py
----------------
Lively Wallpaper 的網頁環境（CEF）只能透過 --system-nowplaying 讀取
目前播放中媒體的「資訊」（曲名/演出者/縮圖），並沒有提供任何 API
可以反過來「控制」其他程式的播放（暫停/上一首/下一首...）。

這支小程式在背景執行一個只監聽 127.0.0.1 的本機 HTTP 服務，
透過 Windows 內建的 GlobalSystemMediaTransportControlsSessionManager
（也就是音量鍵旁邊那個媒體小工具背後所用的同一套系統 API），
對「目前作用中的播放工具」送出標準的播放控制指令。

wallpaper 的 js（script.js）會呼叫：
    http://127.0.0.1:5678/play
    http://127.0.0.1:5678/pause
    http://127.0.0.1:5678/toggle
    http://127.0.0.1:5678/next
    http://127.0.0.1:5678/previous
    http://127.0.0.1:5678/skipad   (實際上等同 next)

限制（請務必理解，這是平台端的限制，不是這支程式能解決的）：
- 「跳過廣告」只是送出標準的下一首指令。若目前播放的程式在播放
  廣告期間本身就停用了下一首功能（例如 Spotify 免費版），
  這個指令就會被系統回報失敗，按鈕自然沒有效果。
- 只能控制「作業系統認定為目前作用中」的媒體工作階段，如果同時
  開很多個播放器，控制的可能不是你以為的那一個。

安裝：
    pip install winsdk

執行：
    python media_bridge.py

建議加入「開機啟動」或 Windows 工作排程器，讓它跟著開機自動執行。
"""

import asyncio
import json
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse

try:
    from winsdk.windows.media.control import (
        GlobalSystemMediaTransportControlsSessionManager as MediaManager,
    )
except ImportError:
    raise SystemExit(
        "找不到 winsdk 套件，請先執行：pip install winsdk\n"
        "（此套件只能在 Windows 上安裝使用）"
    )

PORT = 5678
VALID_COMMANDS = {"play", "pause", "toggle", "next", "previous", "skipad"}


async def _get_session():
    manager = await MediaManager.request_async()
    return manager.get_current_session()


async def _send_command(cmd: str) -> bool:
    session = await _get_session()
    if session is None:
        return False

    if cmd == "play":
        return bool(await session.try_play_async())
    if cmd == "pause":
        return bool(await session.try_pause_async())
    if cmd == "toggle":
        return bool(await session.try_toggle_play_pause_async())
    if cmd in ("next", "skipad"):
        return bool(await session.try_skip_next_async())
    if cmd == "previous":
        return bool(await session.try_skip_previous_async())
    return False


_STATUS_MAP = {0: "closed", 1: "opened", 2: "changing",
               3: "stopped", 4: "playing", 5: "paused"}


async def _get_nowplaying() -> dict:
    """回報目前播放中媒體的曲名/演出者/播放進度（秒）/總長度/狀態。
    歌詞同步用：桌布會定時來問 position，據此高亮對應歌詞行。"""
    session = await _get_session()
    if session is None:
        return {"ok": False}

    info = session.get_playback_info()
    tl = session.get_timeline_properties()

    try:
        status = _STATUS_MAP.get(int(info.playback_status), "unknown")
    except Exception:
        status = "unknown"

    pos = tl.position.total_seconds()
    try:
        end = tl.end_time.total_seconds()
    except Exception:
        end = 0.0

    # SMTC 的 position 是「上次更新當下」的值；播放中時補上這之後經過的時間，
    # 讓桌布拿到接近即時的進度。
    last = getattr(tl, "last_updated_time", None)
    if status == "playing" and last is not None:
        try:
            delta = (datetime.now(timezone.utc) - last).total_seconds()
            if 0 <= delta < 3600:
                pos += delta
        except Exception:
            pass
    if end and end > 0:
        pos = min(pos, end)

    title = artist = ""
    try:
        props = await session.try_get_media_properties_async()
        title = props.title or ""
        artist = props.artist or ""
    except Exception:
        pass

    return {
        "ok": True,
        "title": title,
        "artist": artist,
        "position": round(pos, 3),
        "duration": round(end, 3),
        "status": status,
    }


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def _write_json(self, code, payload):
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(payload).encode())

    def do_GET(self):
        command = urlparse(self.path).path.strip("/")

        # 歌詞同步用：回報目前播放進度
        if command == "nowplaying":
            try:
                data = asyncio.run(_get_nowplaying())
            except Exception as exc:
                data = {"ok": False, "error": str(exc)}
            self._write_json(200, data)
            return

        if command not in VALID_COMMANDS:
            self.send_response(404)
            self._cors()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"error": "unknown command"}).encode())
            return

        try:
            success = asyncio.run(_send_command(command))
        except Exception as exc:  # 系統目前沒有任何媒體工作階段等狀況
            success = False
            print(f"[media_bridge] {command} 失敗：{exc}")

        self.send_response(200 if success else 409)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps({"command": command, "success": success}).encode())

    def log_message(self, fmt, *args):
        pass  # 關閉預設的存取紀錄輸出


if __name__ == "__main__":
    print(f"Media bridge 已啟動，監聽 http://127.0.0.1:{PORT}")
    print("請保持這個視窗開啟，桌布的控制按鈕才能生效。按 Ctrl+C 結束。")
    HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
