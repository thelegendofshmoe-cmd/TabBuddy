"""Keeps the Tab Buddy app on the tower up to date from its public GitHub repo (no token needed).

Every few hours the server asks GitHub for the newest commit on main. If it's new:
  1. downloads that commit as a zip and checks it looks like Tab Buddy;
  2. checks that the new tower/server.py and tower/updater.py at least compile;
  3. backs up every file it will replace into .updates/backup/, then copies the new files in;
  4. asks the server to restart if the tower code changed (start_tabbuddy.bat starts it again).
It never touches songs/ (your songs), .updates/ or .git/, and leaves .bat files alone while they run.
If a just-updated server won't start, start_tabbuddy.bat runs "updater.py --rollback" to put the backup back.
"""
import io
import json
import os
import py_compile
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile

OWNER, REPO, BRANCH = "thelegendofshmoe-cmd", "TabBuddy", "main"
API = "https://api.github.com"
MAX_ZIP_BYTES = 60_000_000
NEVER_TOUCH = ("songs/", ".updates/", ".git/")
RUNNING_FILES = (".bat",)


def _safe_rel(name, prefix):
    if not name.startswith(prefix) or name.endswith("/"):
        return None
    rel = name[len(prefix):]
    parts = rel.replace("\\", "/").split("/")
    if not rel or rel.startswith("/") or any(p in ("", ".", "..") for p in parts) or ":" in rel:
        return None
    return "/".join(parts)


class UpdateError(Exception):
    pass


class Updater:
    def __init__(self, root, opener=None):
        self.root = os.path.abspath(root)
        self.dir = os.path.join(self.root, ".updates")
        self._open = opener or urllib.request.urlopen

    def _state(self):
        try:
            with open(os.path.join(self.dir, "state.json"), encoding="utf-8") as f:
                d = json.load(f)
            return d if isinstance(d, dict) else {}
        except (OSError, ValueError):
            return {}

    def _save_state(self, **kw):
        s = self._state()
        s.update(kw)
        os.makedirs(self.dir, exist_ok=True)
        tmp = os.path.join(self.dir, "state.json.tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(s, f, indent=2)
        os.replace(tmp, os.path.join(self.dir, "state.json"))

    def _get(self, path, accept, limit):
        req = urllib.request.Request(API + path, headers={"Accept": accept, "User-Agent": "TabBuddy-tower-updater",
                                                          "X-GitHub-Api-Version": "2022-11-28"})
        try:
            with self._open(req, timeout=60) as r:
                data = r.read(limit + 1)
        except urllib.error.HTTPError as e:
            if e.code in (403, 429):
                raise UpdateError("GitHub is limiting update checks right now; trying again later.") from None
            raise UpdateError(f"GitHub answered with error {e.code}.") from None
        except (urllib.error.URLError, OSError):
            raise UpdateError("Couldn't reach GitHub to check for updates.") from None
        if len(data) > limit:
            raise UpdateError("GitHub sent more than expected.")
        return data

    def newest_sha(self):
        sha = self._get(f"/repos/{OWNER}/{REPO}/commits/{BRANCH}", "application/vnd.github.sha", 200).decode().strip()
        if len(sha) != 40 or any(c not in "0123456789abcdef" for c in sha):
            raise UpdateError("GitHub's answer didn't look like a version.")
        return sha

    def check_and_update(self):
        """-> (message or "", restart needed?). Never raises."""
        try:
            sha = self.newest_sha()
            st = self._state()
            if sha == st.get("installed") or sha == st.get("refused"):
                return "", False
            return self._install(sha)
        except UpdateError as e:
            return str(e), False
        except Exception as e:      # an updater bug must never stop Tab Buddy
            return f"Update failed: {type(e).__name__}: {e}", False

    def _install(self, sha):
        data = self._get(f"/repos/{OWNER}/{REPO}/zipball/{sha}", "application/vnd.github+json", MAX_ZIP_BYTES)
        try:
            zf = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile:
            raise UpdateError("The download from GitHub was damaged; trying again later.") from None
        names = zf.namelist()
        prefix = names[0].split("/")[0] + "/" if names else ""
        files = {}
        for info in zf.infolist():
            rel = _safe_rel(info.filename, prefix)
            if rel and not rel.startswith(NEVER_TOUCH):
                files[rel] = info
        if "index.html" not in files or "tower/server.py" not in files or "tower/updater.py" not in files:
            raise UpdateError("The download from GitHub didn't look like Tab Buddy.")

        os.makedirs(self.dir, exist_ok=True)
        staging = tempfile.mkdtemp(prefix="new_", dir=self.dir)
        try:
            for rel, info in files.items():
                dest = os.path.join(staging, *rel.split("/"))
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with zf.open(info) as src, open(dest, "wb") as out:
                    shutil.copyfileobj(src, out)
            for py in ("tower/server.py", "tower/updater.py"):
                try:
                    py_compile.compile(os.path.join(staging, *py.split("/")), doraise=True,
                                       cfile=os.path.join(staging, "check.pyc"))
                except py_compile.PyCompileError:
                    self._save_state(refused=sha)
                    raise UpdateError("The newest version on GitHub has a code error, so it wasn't installed.")

            backup = os.path.join(self.dir, "backup")
            shutil.rmtree(backup, ignore_errors=True)
            changed, tower_changed, bat_changed = [], False, False
            for rel in files:
                new = os.path.join(staging, *rel.split("/"))
                cur = os.path.join(self.root, *rel.split("/"))
                if os.path.isfile(cur):
                    with open(new, "rb") as a, open(cur, "rb") as b:
                        if a.read() == b.read():
                            continue
                if rel.endswith(RUNNING_FILES) and os.path.isfile(cur):
                    bat_changed = True
                    continue
                if os.path.isfile(cur):
                    bk = os.path.join(backup, *rel.split("/"))
                    os.makedirs(os.path.dirname(bk), exist_ok=True)
                    shutil.copy2(cur, bk)
                os.makedirs(os.path.dirname(cur), exist_ok=True)
                shutil.copyfile(new, cur)
                changed.append(rel)
                if rel.startswith("tower/"):
                    tower_changed = True
        finally:
            shutil.rmtree(staging, ignore_errors=True)

        self._save_state(installed=sha, installed_at=time.time())
        if tower_changed:
            with open(os.path.join(self.dir, "just_updated"), "w") as f:
                f.write(sha)
        msg = f"Updated Tab Buddy to {sha[:7]} ({len(changed)} file{'s' if len(changed) != 1 else ''})."
        if bat_changed:
            msg += " A start file changed too; download the repo again when you have a minute to get it."
        return msg, tower_changed

    def rollback(self):
        backup = os.path.join(self.dir, "backup")
        if not os.path.isdir(backup):
            return False
        for base, _, names in os.walk(backup):
            for n in names:
                src = os.path.join(base, n)
                rel = os.path.relpath(src, backup)
                shutil.copyfile(src, os.path.join(self.root, rel))
        self._save_state(installed="", refused=self._state().get("installed", ""))
        try:
            os.remove(os.path.join(self.dir, "just_updated"))
        except OSError:
            pass
        return True


if __name__ == "__main__":
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if "--rollback" in sys.argv:
        print("Put the previous version back." if Updater(root).rollback() else "There was no backup to put back.")
