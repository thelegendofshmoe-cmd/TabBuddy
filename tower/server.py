"""Tab Buddy tower server.

Serves the Tab Buddy app and one shared songs folder from the tower, so every phone and computer on the tailnet sees
the same songs. It only listens on this computer (127.0.0.1); Tailscale's "serve" gives it an https:// address on the
tailnet, which is what phones open (Chrome needs https for the microphone).

Songs live as plain files in the songs folder (default: <Tab Buddy folder>/songs). Anything dropped in there shows up.
The songs folder is never sent to GitHub and the updater never touches it.

Python 3.9+ standard library only.
"""
import argparse
import hashlib
import json
import mimetypes
import os
import re
import shutil
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                      # the Tab Buddy folder (repo root)
VERSION_FILE = os.path.join(ROOT, ".updates", "state.json")
DEFAULT_PORT = 8770
RESTART_CODE = 3
SONG_EXTS = {".gp", ".gp3", ".gp4", ".gp5", ".gpx", ".gp7", ".xml", ".musicxml", ".mxl", ".txt", ".tab", ".tex", ".cap"}
MAX_SONG_BYTES = 25 * 1024 * 1024
# Only these app files are served. Nothing else in the folder (tower code, .updates, songs by path) is.
APP_FILES = {"index.html", "app.js", "tabcore.js", "songs.js", "soundfont/sonivox.sf3", "README.md",
             "manifest.webmanifest", "sw.js", "icons/icon-192.png", "icons/icon-512.png",
             "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"}
REMOVED = "removed"                                 # removed songs are moved here, not deleted

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/octet-stream", ".sf3")
mimetypes.add_type("application/manifest+json", ".webmanifest")


def clean_name(name):
    """A safe file name for the songs folder, or None if it isn't a song type."""
    name = os.path.basename(str(name or "").replace("\\", "/")).strip()
    stem, ext = os.path.splitext(name)
    ext = ext.lower()
    if ext not in SONG_EXTS:
        return None
    stem = re.sub(r"[^\w\s\-().,'&!+]", "", stem, flags=re.UNICODE).strip(" .")[:120]
    if not stem or stem.upper() in {"CON", "PRN", "AUX", "NUL"} or re.fullmatch(r"(?i)(com|lpt)\d", stem):
        stem = "song"
    return stem + ext


class Library:
    def __init__(self, folder):
        self.folder = os.path.abspath(folder)
        os.makedirs(self.folder, exist_ok=True)
        self.lock = threading.Lock()

    def path(self, name):
        name = os.path.basename(str(name or "").replace("\\", "/"))
        if not name or name.startswith(".") or os.path.splitext(name)[1].lower() not in SONG_EXTS:
            return None
        p = os.path.abspath(os.path.join(self.folder, name))
        if os.path.dirname(p) != self.folder:
            return None
        return p

    def list(self):
        out = []
        for entry in os.scandir(self.folder):
            if not entry.is_file():
                continue
            if entry.name.startswith(".") or os.path.splitext(entry.name)[1].lower() not in SONG_EXTS:
                continue        # other files (and half-saved ones) are left alone and not listed
            st = entry.stat()
            out.append({"file": entry.name, "name": os.path.splitext(entry.name)[0], "size": st.st_size,
                        "modified": int(st.st_mtime * 1000), "type": os.path.splitext(entry.name)[1][1:].lower()})
        out.sort(key=lambda s: s["name"].lower())
        return out

    @staticmethod
    def _digest(path):
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 16), b""):
                h.update(chunk)
        return h.hexdigest()

    def add(self, name, data):
        """Saves a song. Returns (file name, added?) - added is False when the same song was already there."""
        name = clean_name(name)
        if not name:
            raise ValueError("That isn't a song file Tab Buddy can open.")
        if not data:
            raise ValueError("The file was empty.")
        digest = hashlib.sha256(data).hexdigest()
        with self.lock:
            for entry in os.scandir(self.folder):
                if entry.is_file() and entry.stat().st_size == len(data) and self._digest(entry.path) == digest:
                    return entry.name, False
            stem, ext = os.path.splitext(name)
            final, n = name, 2
            while os.path.exists(os.path.join(self.folder, final)):
                final = f"{stem} ({n}){ext}"
                n += 1
            tmp = os.path.join(self.folder, "." + final + ".part")
            with open(tmp, "wb") as f:
                f.write(data)
            os.replace(tmp, os.path.join(self.folder, final))
            return final, True

    def remove(self, name):
        p = self.path(name)
        if not p or not os.path.isfile(p):
            return False
        bin_dir = os.path.join(self.folder, REMOVED)
        os.makedirs(bin_dir, exist_ok=True)
        target = os.path.join(bin_dir, time.strftime("%Y%m%d-%H%M%S ") + os.path.basename(p))
        with self.lock:
            shutil.move(p, target)
        return True


def installed_version():
    try:
        with open(VERSION_FILE, encoding="utf-8") as f:
            return (json.load(f).get("installed") or "")[:7]
    except (OSError, ValueError):
        return ""


def make_handler(lib):
    class Handler(BaseHTTPRequestHandler):
        server_version = "TabBuddyTower/1"

        def log_message(self, fmt, *args):      # quiet: one short line per song change instead
            pass

        def _send(self, code, body=b"", ctype="application/json; charset=utf-8", extra=None):
            if isinstance(body, (dict, list)):
                body = json.dumps(body).encode("utf-8")
            elif isinstance(body, str):
                body = body.encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Content-Type-Options", "nosniff")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _err(self, code, msg):
            self._send(code, {"error": msg})

        def _route(self):
            u = urllib.parse.urlsplit(self.path)
            return urllib.parse.unquote(u.path), urllib.parse.parse_qs(u.query)

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            path, _ = self._route()
            if path == "/api/info":
                return self._send(200, {"tower": True, "version": installed_version(), "songs": len(lib.list())})
            if path == "/api/songs":
                return self._send(200, {"songs": lib.list()})
            if path.startswith("/api/songs/"):
                p = lib.path(path[len("/api/songs/"):])
                if not p or not os.path.isfile(p):
                    return self._err(404, "That song isn't on the tower.")
                with open(p, "rb") as f:
                    data = f.read()
                return self._send(200, data, "application/octet-stream")
            rel = path.lstrip("/") or "index.html"
            if rel not in APP_FILES:
                return self._err(404, "Not found.")
            full = os.path.join(ROOT, *rel.split("/"))
            try:
                with open(full, "rb") as f:
                    data = f.read()
            except OSError:
                return self._err(404, "Not found.")
            ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
            if ctype.startswith("text/"):
                ctype += "; charset=utf-8"
            return self._send(200, data, ctype)

        def do_POST(self):
            path, q = self._route()
            if path != "/api/songs":
                return self._err(404, "Not found.")
            try:
                n = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                n = 0
            if n <= 0:
                return self._err(400, "The file was empty.")
            if n > MAX_SONG_BYTES:
                return self._err(413, "That file is too big for a song (over 25 MB).")
            data = self.rfile.read(n)
            name = (q.get("name") or [""])[0]
            try:
                final, added = lib.add(name, data)
            except ValueError as e:
                return self._err(400, str(e))
            print(time.strftime("%H:%M ") + ("Added " if added else "Already had ") + final, flush=True)
            return self._send(200, {"file": final, "added": added})

        def do_DELETE(self):
            path, _ = self._route()
            if not path.startswith("/api/songs/"):
                return self._err(404, "Not found.")
            name = path[len("/api/songs/"):]
            if not lib.remove(name):
                return self._err(404, "That song isn't on the tower.")
            print(time.strftime("%H:%M ") + "Moved to the removed folder: " + name, flush=True)
            return self._send(200, {"removed": name})

    return Handler


def main(argv=None):
    ap = argparse.ArgumentParser(description="Tab Buddy tower server")
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    ap.add_argument("--songs", default=os.path.join(ROOT, "songs"), help="the shared songs folder")
    ap.add_argument("--no-updates", action="store_true", help="don't check GitHub for new versions")
    a = ap.parse_args(argv)

    lib = Library(a.songs)
    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(lib))
    except OSError:
        print(f"Port {a.port} is already in use. Tab Buddy may already be running (check the taskbar), "
              f"or another program has that port.", flush=True)
        return 1
    print(f"Tab Buddy is running. Songs folder: {lib.folder}", flush=True)
    print(f"On this computer: http://localhost:{a.port}/", flush=True)
    print("Other devices use the https:// address that setup_tower.bat showed. Leave this window open.", flush=True)

    def settled():
        time.sleep(60)          # still running after a minute: the newest update works
        try:
            os.remove(os.path.join(ROOT, ".updates", "just_updated"))
        except OSError:
            pass
    threading.Thread(target=settled, daemon=True).start()

    if not a.no_updates:
        from updater import Updater
        up = Updater(ROOT)

        def loop():
            time.sleep(60)
            while True:
                msg, restart = up.check_and_update()
                if msg:
                    print(time.strftime("%H:%M ") + msg, flush=True)
                if restart:
                    print("Restarting to use the new version...", flush=True)
                    httpd.shutdown()
                    os._exit(RESTART_CODE)
                time.sleep(6 * 3600)
        threading.Thread(target=loop, daemon=True).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.path.insert(0, HERE)
    sys.exit(main())
