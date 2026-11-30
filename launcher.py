import argparse
import errno
import json
import os
import tempfile
import threading
import time
import webbrowser
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


ROOT = Path(__file__).resolve().parent
SAVE = ROOT / "user_save.local.json"


def timestamp(save):
    if not isinstance(save, dict) or save.get("version") != 1 or not isinstance(save.get("updatedAt"), str):
        raise ValueError("存档版本或时间有误")
    if not all(isinstance(save.get(key), dict) for key in ("settings", "records")):
        raise ValueError("设置或学习记录有误")
    if not isinstance(save.get("studyDays"), list) or not isinstance(save.get("session"), (dict, type(None))):
        raise ValueError("学习日期或现场有误")
    return datetime.fromisoformat(save["updatedAt"].replace("Z", "+00:00")).timestamp()


def write_save(body):
    incoming = timestamp(json.loads(body))
    try:
        if SAVE.exists() and timestamp(json.loads(SAVE.read_bytes())) > incoming:
            return
    except ValueError:
        pass  # 有效的新存档可以修复损坏的磁盘副本。
    temp = tempfile.NamedTemporaryFile(dir=ROOT, suffix=".local.json", delete=False)
    try:
        with temp:
            temp.write(body)
            temp.flush()
            os.fsync(temp.fileno())
        os.replace(temp.name, SAVE)
    finally:
        Path(temp.name).unlink(missing_ok=True)


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def log_message(self, *args):
        pass  # 双击启动时不显示请求日志。

    def parse_request(self):
        if not super().parse_request():
            return False
        host = self.headers.get("Host", "")
        hosts = [f"{name}:{self.server.server_port}" for name in ("127.0.0.1", "localhost")]
        if host not in hosts or self.headers.get("Origin", "http://" + host) != "http://" + host:
            self.send_error(403)
            return False
        return True

    def do_GET(self):
        if urlsplit(self.path).path != "/api/local-save":
            return super().do_GET()
        try:
            with self.server.lock:
                body = SAVE.read_bytes() if SAVE.exists() else b"null"
        except OSError:
            return self.send_error(500)
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        url = urlsplit(self.path)
        if url.path not in ("/api/heartbeat", "/api/local-save", "/api/bye"):
            return self.send_error(404)
        tab = parse_qs(url.query).get("tab", ["default"])[0]
        try:
            size = int(self.headers.get("Content-Length", 0))
            if size < 0:
                return self.send_error(400)
            body = self.rfile.read(size)
            with self.server.lock:
                now = time.monotonic()
                if url.path == "/api/heartbeat":
                    self.server.tabs[tab] = now + 15
                elif url.path == "/api/bye":
                    try:
                        if body:
                            write_save(body)
                    finally:
                        self.server.tabs.pop(tab, None)
                        if not any(end > now for end in self.server.tabs.values()):
                            self.server.idle_until = time.monotonic() + 3
                else:
                    write_save(body)
        except ValueError:
            return self.send_error(400)
        except OSError:
            return self.send_error(500)
        self.send_response(204)
        self.end_headers()


class Server(ThreadingHTTPServer):
    allow_reuse_address = False

    def watch(self):
        while True:
            with self.lock:
                now = time.monotonic()
                self.tabs = {tab: end for tab, end in self.tabs.items() if end > now}
                if not self.tabs and now >= self.idle_until:
                    break
            time.sleep(0.1)
        self.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="启动日雨单词")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    os.chdir(ROOT)
    port = args.port
    while True:
        try:
            server = Server(("127.0.0.1", port), Handler)
            break
        except OSError as error:
            if error.errno not in (errno.EADDRINUSE, 10048) or port >= 65535:
                raise
            port += 1
    with server:
        server.tabs = {}
        server.idle_until = time.monotonic() + 15
        server.lock = threading.Lock()
        threading.Thread(target=server.watch, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/"
        if args.no_browser:
            print(url, flush=True)
        else:
            threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
        server.serve_forever(poll_interval=0.1)
