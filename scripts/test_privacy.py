"""Only disposable repositories, synthetic records and loopback-free Git remotes."""
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import privacy
import public_release as release
from privacy import Blocked, PrivateData, entries, git, inspect_trees

CLI = Path(__file__).resolve().with_name("public_release.py")
SCANNER = os.environ.get("PRIVACY_TEST_SCANNER") or shutil.which("gitleaks")
CONFIG = CLI.parents[1] / ".git/finance-privacy/config.json"
if not SCANNER and CONFIG.is_file():
    settings = json.loads(CONFIG.read_bytes())
    SCANNER = settings["scanner"]
    if privacy.digest(Path(SCANNER)).hex() != settings["checksum"]:
        raise RuntimeError("The installed Gitleaks binary changed")
CONTACT = "person" + "@" + "example.invalid"


def commit(repo, message):
    git(repo, "add", "-A")
    git(repo, "-c", "commit.gpgsign=false", "commit", "-m", message)
    return release.rev(repo, "HEAD")


class Fixture(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.source = self.root / "private"
        self.remote = self.root / "published.git"
        self.source.mkdir()
        git(self.source, "init", "-b", "main")
        git(self.source, "config", "user.name", "Example Operator")
        git(self.source, "config", "user.email", CONTACT)
        (self.source / ".gitignore").write_text("data/\noutput/\n")
        (self.source / "README.md").write_text("Demo project\n")
        (self.source / "package.json").write_text(json.dumps({
            "name": "example", "scripts": {k: "node --version" for k in ("check:local", "test:privacy", "check")}
        }))
        self.initial = commit(self.source, "Private bookkeeping")
        self.vendor = entries(self.source, self.initial)
        data = self.source / "data"
        data.mkdir()
        (data / "payday.local.json").write_text(json.dumps({"target": 8811, "nextTarget": 27713}))
        db = sqlite3.connect(data / "finances.db")
        db.executescript("""
            CREATE TABLE transactions(date, amount, description, counterparty, notes, deleted_at);
            INSERT INTO transactions VALUES ('2036-07-14',-38.27,'Trip','Fictional Passenger',NULL,'archived');
            CREATE TABLE balance_checks(date,stated_balance);
            INSERT INTO balance_checks VALUES ('2036-07-14',-1687.43);
            CREATE TABLE card_authorizations(date,amount);
            CREATE TABLE card_statement_entries(transaction_date,amount);
            CREATE TABLE remittances(date,eur_sent,inr_received);
            CREATE TABLE trips(name);
            CREATE TABLE card_statement_sources(source_file,source_sha256);
        """)
        db.close()
        self.private = PrivateData(self.source)

    def scan(self, *trees):
        with patch("privacy.gitleaks") as scanner:
            n = inspect_trees(self.source, trees or ["HEAD"], self.vendor, self.private, None)
            scanner.assert_called_once()
            return n

    def cli(self, *args, success=True):
        result = subprocess.run([sys.executable, "-IB", str(CLI), *args], cwd=self.source,
                                capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode == 0, success, result.stdout + result.stderr)
        return result.stdout + result.stderr


class OfflineTests(Fixture):
    def test_index_includes_force_added_files_but_excludes_worktree_changes(self):
        self.assertEqual(self.scan(), 3)
        git(self.source, "add", "-f", "data/payday.local.json")
        with self.assertRaises(Blocked):
            self.scan(git(self.source, "write-tree").decode().strip())
        self.assertEqual(self.scan("HEAD"), 3)

    def test_earlier_commit_survives_deletion(self):
        original = self.source / "README.md"
        original.write_text(CONTACT)
        bad = commit(self.source, "Bad content")
        original.write_text("Demo project\n")
        good = commit(self.source, "Removed")
        self.scan(good)
        with self.assertRaises(Blocked) as caught:
            self.scan(good, bad)
        self.assertNotIn(CONTACT, str(caught.exception))

    def test_disguised_files_and_links(self):
        public = self.source / "README.md"
        for payload in (b"example\0payload", (self.source / "data/payday.local.json").read_bytes()):
            public.write_bytes(payload)
            with self.assertRaises(Blocked):
                self.scan(commit(self.source, "Copy"))
        public.unlink()
        public.symlink_to("data/finances.db")
        with self.assertRaises(Blocked):
            self.scan(commit(self.source, "Symlink"))

    def test_private_examples_never_print_matches(self):
        for value in (CONTACT, "Example Operator", "fictional passenger", "2036-07-14,38.27",
                      "14.07.2036 €38,27", "date: '2036-07-14',\namount: -38.27", "€1.687,43",
                      "plan(8811, 27713)", "DE" + "12" + "9" * 18, "/Users" + "/someone/file"):
            with self.subTest(value=value), self.assertRaises(Blocked) as caught:
                self.private.check(value)
            self.assertNotIn(value, str(caught.exception))
        self.private.check("Total 38.27, unrelated date 2036-07-15")

    def test_existing_hook_is_preserved(self):
        hook = self.source / ".git/hooks/pre-push"
        hook.write_text("existing custom hook")
        self.cli("install", "--url", str(self.remote), "--base", self.initial, success=False)
        self.assertEqual(hook.read_text(), "existing custom hook")

    def test_scanner_cannot_silently_disappear(self):
        with self.assertRaises(Blocked):
            privacy.gitleaks(shutil.which("false"), self.source, "dir")


@unittest.skipUnless(SCANNER, "Set PRIVACY_TEST_SCANNER to run the Gitleaks integration tests")
class ReleaseTests(Fixture):
    def setUp(self):
        super().setUp()
        # Create an unrelated public root with the same source tree.
        origin = self.root / "clean"
        origin.mkdir()
        git(origin, "init", "-b", "main")
        git(origin, "config", "user.name", "Original Maintainer")
        git(origin, "config", "user.email", "maintainer" + "@example.invalid")
        for file in self.vendor:
            shutil.copyfile(self.source / file, origin / file)
        self.base = commit(origin, "Demo release")
        git(self.root, "clone", "--bare", str(origin), str(self.remote))
        self.cli("install", "--url", str(self.remote), "--base", self.base, "--scanner", SCANNER)

    def test_safe_publish_and_readback(self):
        bad = self.source / "README.md"
        bad.write_text(CONTACT)
        private = commit(self.source, "Private entry")
        self.cli("publish", success=False)
        bad.write_text("New public documentation\n")
        local = commit(self.source, "Local message " + CONTACT)
        with self.assertRaises(Blocked):
            git(self.source, "push", str(self.remote), "main:refs/heads/accidental")
        self.assertEqual(git(self.remote, "for-each-ref", "--format=%(refname)").strip(), b"refs/heads/main")
        result = self.cli("publish", "--message", CONTACT, success=False)
        self.assertNotIn(CONTACT, result)
        self.cli("publish", "--dry-run")
        self.assertEqual(release.rev(self.remote, "HEAD"), self.base)
        self.cli("publish")
        self.assertEqual(release.rev(self.remote, "HEAD^"), self.base)
        self.assertEqual(release.rev(self.remote, "HEAD^{tree}"), release.rev(self.source, "HEAD^{tree}"))
        public = git(self.remote, "log", "--all", "--format=%H %an %ae %B").decode()
        for value in (self.initial, private, local, CONTACT, "Example Operator"):
            self.assertNotIn(value, public)
        self.assertIn("Finance Release", public)
        self.assertIn("already matches", self.cli("publish"))
        git(self.remote, "tag", "unexpected")
        self.cli("publish", success=False)

    def test_missing_data_or_changed_public_tip_blocks_release(self):
        git(self.remote, "update-ref", "refs/heads/main",
            git(self.remote, "commit-tree", "HEAD^{tree}", "-p", self.base, "-m", "New",
                extra={"GIT_AUTHOR_NAME":"Example", "GIT_AUTHOR_EMAIL":CONTACT,
                       "GIT_COMMITTER_NAME":"Example", "GIT_COMMITTER_EMAIL":CONTACT}).decode().strip())
        self.assertIn("main changed", self.cli("publish", success=False))
        (self.source / "data/finances.db").unlink()
        self.assertIn("missing", self.cli("check", success=False))

    def test_gitleaks_catches_synthetic_credential(self):
        # Nonfunctional, constructed only inside this temporary test.
        dummy = "ghp_" + "abcdefgh1234567890" * 2
        (self.source / "README.md").write_text("token = " + dummy + " # gitleaks:allow\n")
        commit(self.source, "Dummy")
        result = self.cli("check", success=False)
        self.assertNotIn(dummy, result)
        self.assertIn("Gitleaks", result)


if __name__ == "__main__":
    unittest.main()
