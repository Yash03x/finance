"""Offline inspection of Git objects. Never include a matched value in diagnostics."""
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import tempfile
import unicodedata
from collections import defaultdict
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlparse


class Blocked(Exception):
    pass


def require(condition, reason):
    if not condition:
        raise Blocked(reason)


def git(repo, *args, data=b"", extra=None):
    # A Git hook can inherit object directories and an index from its caller.
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_NO_REPLACE_OBJECTS="1", GIT_TERMINAL_PROMPT="0")
    result = subprocess.run(["git", "-C", str(repo), *args], input=data, capture_output=True,
                            env={**env, **(extra or {})}, timeout=120)
    require(result.returncode == 0, "Git operation failed. Check access and repository integrity.")
    return result.stdout


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 512), b""):
            h.update(chunk)
    return h.digest()


def normalize(value):
    return " ".join(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", value).casefold()))


def cents(value):
    return abs(round(Decimal(str(value)) * 100))


# Only production source, developer tooling and documentation belong in a release.
# Third-party files already reviewed are pinned to their exact Git object IDs.
SOURCE = re.compile(
    r"(?:[A-Za-z0-9_-]+\.md|\.gitignore|index\.html|(?:package(?:-lock)?|tsconfig)\.json|"
    r"(?:vite|vitest|tailwind|postcss)\.config\.[jt]s|data/\.gitkeep|\.claude/launch\.json|"
    r"\.codex/(?:config\.toml|README\.md)|\.interface-design/system\.md|"
    r"(?:src|shared|server)/[\w./-]+\.(?:tsx?|css)|public/[\w./-]+\.(?:js|css)|"
    r"docs/[\w./-]+\.md|scripts/[\w./-]+\.(?:mjs|py|sh))", re.ASCII)
RESTRICTED = re.compile(
    r"(?i)(?:^|/)(?:\.env(?:[./]|$)|\.git/|\.codex-attachments/|node_modules/|"
    r"backups?/|statements?/|exports?/|uploads?/|output/|tmp/|dist/|coverage/)|"
    r"\.(?:local\.json|sqlite\w*|db|bundle|sql|csv|jsonl|xlsx?|pdf|ofx|qif|pem|key|crt|"
    r"jpe?g|png|heic|webp|gif|zip|gz|tar)(?:[.-]|$)")
SENSITIVE = {
    "local path": re.compile(r"(?i)/(?:users|home)/[^/\s]+/|[A-Z]:[\\/]Users[\\/]|/(?:private/)?var/folders/"),
    "email or payment address": re.compile(r"(?i)\b[\w.+-]{1,80}@(?:[\w.-]+\.[a-z]{2,20}|upi|paytm|ybl|ok\w+|\w+bank|axl|ibl)\b"),
    "bank identifier": re.compile(r"\b(?:[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]){11,30}|[A-Z]{4}0[A-Z0-9]{6}|[a-z]{2}\d{2}(?:[ -]?\d){12,30})\b"),
    "long account or phone number": re.compile(r"(?<![\w.])\d{9,}(?!\w)|(?<!\w)(?:\d{4}[ -]){3}\d{3,4}(?!\d)"),
    "embedded file": re.compile(r"(?i)data:[^,\n]{1,100};base64,|[A-Za-z0-9+/]{200,}={0,2}|version https://git-lfs\.github\.com/spec"),
}
DATE = re.compile(r"(?<!\d)(?:\d{4}-\d\d-\d\d|\d\d[./]\d\d[./]\d{4})(?!\d)")
NUMBER = re.compile(r"(?<![\w.])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?![\w.])")
LOCAL_AMOUNT = re.compile(r"(?<![\w.])((?:\d{1,3}(?:\.\d{3})+|\d+)),(\d{2})(?![\w.])")
AMOUNT_FIELD = re.compile(r"""(?i)(?:amount|balance|paid|received)["']?\s*[:=]\s*["']?[-+€₹\s]*([\d.,]+)""")
# Exact lines of previously published fixtures. A SQL account ID and a statement
# due date are unrelated to the transaction amounts alongside them.
REVIEWED_EXAMPLES = {
    "server/seed.ts": "f687fe5eef288ad1438a65424b5f4ad669bc4d876436111a4eec278045c2fb99",
    "server/store/analytics.test.ts": "ae0db412c5e16c8990c20595848eed7d35a2648bb52602264c55073dcf098415",
}


def money_values(line):
    values = {cents(v.replace(",", "")) for v in NUMBER.findall(line)}
    for whole, fraction in LOCAL_AMOUNT.findall(line):
        values.add(int(whole.replace(".", "")) * 100 + int(fraction))
    return values


class PrivateData:
    def __init__(self, source, owner=None):
        self.words = set()
        self.records = defaultdict(set)
        self.files = set()
        self.targets = set()
        self.balances = set()
        self.rows = 0
        # Compare actual local author details without copying them to a rules file.
        for value in git(source, "log", "--all", "--format=%an%n%ae%n%cn%n%ce").decode().splitlines():
            if value and value not in ("Finance Release", "release@finance.invalid"):
                self.words.add(normalize(value))
        self.words.add(normalize(str(source.resolve())))
        if owner:
            self.words.add(normalize(owner))
        ignored = git(source, "ls-files", "-oi", "--exclude-standard", "-z").decode().split("\0")
        for name in ignored:
            if not name or name.split("/")[0] in ("node_modules", "dist", "coverage", ".venv"):
                continue
            path = source / name
            if not path.is_symlink() and path.is_file() and path.stat().st_size:
                self.files.add(digest(path))
        db_file = source / "data/finances.db"
        if db_file.exists():
            db = sqlite3.connect(db_file.resolve().as_uri() + "?mode=ro", uri=True)
            try:
                db.execute("PRAGMA query_only=ON")
                self.read_ledger(db)
            finally:
                db.close()
        for path in (source / "data").glob("*.local.json"):
            profile = json.loads(path.read_bytes())
            if path.name == "payday.local.json":
                self.targets = {str(profile.get(k)) for k in ("target", "nextTarget") if profile.get(k)}
            for name in profile.get("displayNames", {}).values():
                self.phrase(name)
        # Common transaction labels and the generic demo account are not names.
        self.words.difference_update({"", "card payment", "bank interest", "india money out"})
        self.lengths = {len(x.split()) for x in self.words}

    def phrase(self, value):
        if not value:
            return
        text = normalize(value)
        if 12 <= len(text) and 2 <= len(text.split()) <= 10:
            self.words.add(text)

    def read_ledger(self, db):
        # Include deleted entries. They are still private. No currency conversion.
        for date, amount, description, party, note in db.execute(
                "SELECT date,amount,description,counterparty,notes FROM transactions"):
            self.rows += 1
            self.records[date].add(cents(amount))
            self.phrase(party)
            for value in (description, note):
                if value and len(value) >= 26:
                    self.phrase(value)
        for table, field in (("balance_checks", "stated_balance"), ("card_authorizations", "amount")):
            for date, value in db.execute(f"SELECT date,{field} FROM {table}"):
                self.records[date].add(cents(value))
                if table == "balance_checks" and abs(value) >= 100 and cents(value) % 100:
                    self.balances.add(cents(value))
        for date, amount in db.execute("SELECT transaction_date, amount FROM card_statement_entries"):
            self.records[date].add(cents(amount))
        for date, sent, received in db.execute("SELECT date,eur_sent,inr_received FROM remittances"):
            self.records[date].update(cents(v) for v in (sent, received) if v is not None)
        for name, in db.execute("SELECT name FROM trips"):
            self.phrase(name)
        for filename, sha in db.execute("SELECT source_file,source_sha256 FROM card_statement_sources"):
            if filename and len(Path(filename).stem) >= 12:
                self.words.add(normalize(Path(filename).name))
            if sha:
                self.words.add(sha.casefold())

    def check(self, text, *, name=None, original_demo=False):
        for label, pattern in SENSITIVE.items():
            require(not pattern.search(text.replace("release@finance.invalid", "")), label)
        words = normalize(text).split()
        for n in self.lengths:
            for i in range(len(words) - n + 1):
                require(" ".join(words[i:i + n]) not in self.words, "private identity or ledger text")
        lines = text.splitlines()
        for i, line in enumerate(lines):
            if self.balances and any(marker in line for marker in (".", ",")):
                require(not self.balances.intersection(money_values(line)), "distinctive ledger balance")
            dates = DATE.findall(line)
            if dates and hashlib.sha256(line.encode()).hexdigest() != REVIEWED_EXAMPLES.get(name):
                values = money_values(DATE.sub("", line))
                for field in AMOUNT_FIELD.findall("\n".join(lines[max(0, i - 3):i + 4])):
                    values.update(money_values(field.rstrip(",.")))
                for date in dates:
                    if date[2] in "./":
                        date = f"{date[6:]}-{date[3:5]}-{date[:2]}"
                    require(not values.intersection(self.records.get(date, ())), "ledger date and amount")
            if len(self.targets) == 2 and not original_demo:
                require(not self.targets.issubset(NUMBER.findall(line)), "local planning targets")


def entries(repo, tree):
    result = {}
    listing = git(repo, "ls-tree", "-r", "-z", "-l", tree)
    for item in listing.split(b"\0"):
        if not item:
            continue
        meta, name = item.split(b"\t", 1)
        mode, kind, oid, size = meta.decode().split()
        require(kind == "blob" and mode in ("100644", "100755"), "Link, submodule or non-file in release")
        require(int(size) <= 4 * 1024 * 1024, "Oversized release file")
        result[name.decode()] = (mode, oid)
    return result


def read_blobs(repo, ids):
    if not ids:
        return {}
    raw = git(repo, "cat-file", "--batch", data="".join(oid + "\n" for oid in ids).encode())
    pos, result = 0, {}
    for oid in ids:
        end = raw.index(b"\n", pos)
        actual, kind, size = raw[pos:end].decode().split()
        require(actual == oid and kind == "blob", "Unexpected Git object")
        pos = end + 1
        result[oid] = raw[pos:pos + int(size)]
        pos += int(size) + 1
    return result


def gitleaks(binary, folder, mode):
    # Isolate rule configuration, ignore files and diagnostics from the scanned tree.
    with tempfile.TemporaryDirectory() as scratch:
        root = Path(scratch)
        (root / "audit.toml").write_text("[extend]\nuseDefault = true\n")
        (root / "ignore").touch()
        args = [str(binary), mode, "--redact=100", "--no-banner", "--ignore-gitleaks-allow",
                "--config", "audit.toml", "--gitleaks-ignore-path", "ignore",
                "--report-format", "json", "--report-path", "-"]
        if mode == "git":
            args.append("--log-opts=--all")
        env = {k: v for k, v in os.environ.items() if not k.startswith(("GIT_", "GITLEAKS_"))}
        result = subprocess.run([*args, str(folder.resolve())], cwd=root, env=env,
                                capture_output=True, timeout=120)
        require(result.returncode == 0 and json.loads(result.stdout) == [],
                "Gitleaks detected a secret or could not complete its scan")


def inspect_trees(repo, trees, vendor, private, scanner, messages=(), original=None):
    """Check all versions, including blobs removed by a later commit."""
    seen, blobs = set(), set()
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for index, tree in enumerate(trees):
            files = entries(repo, tree)
            changed = {p: pair for p, pair in files.items() if (p, pair) not in seen}
            contents = read_blobs(repo, {oid for mode, oid in changed.values()})
            for name, pair in changed.items():
                mode, oid = pair
                seen.add((name, pair))
                data = contents[oid]
                require(re.fullmatch(r"[a-zA-Z0-9_./-]+", name) and not name.startswith("/")
                        and ".." not in name.split("/"), "Unapproved path syntax")
                require(not RESTRICTED.search(name), "Private path or file type in snapshot")
                require(b"\0" not in data and hashlib.sha256(data).digest() not in private.files,
                        "Binary or copied private file in snapshot")
                pinned = name.startswith((".agents/skills/", ".codex/licenses/"))
                if pinned:
                    require(vendor.get(name) == pair, "Changed third-party file needs source review")
                else:
                    require(SOURCE.fullmatch(name), "File outside the public source list")
                    try:
                        private.check(name + "\n" + data.decode(), name=name,
                                      original_demo=tree == original and name == "shared/payday.test.ts")
                    except Blocked as error:
                        raise Blocked(f"{error} in blob {oid[:12]} (contents withheld)") from None
                    if name == "package-lock.json":
                        for pkg in json.loads(data)["packages"].values():
                            if "resolved" in pkg:
                                url = urlparse(pkg["resolved"])
                                require(url.scheme == "https" and url.netloc == "registry.npmjs.org",
                                        "Non-public dependency address")
                target = root / str(index) / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
                blobs.add(oid)
        for i, message in enumerate(messages):
            private.check(message)
            (root / f"message-{i}.txt").write_text(message)
        require(blobs, "Empty release")
        gitleaks(scanner, root, "dir")
    return len(blobs)
