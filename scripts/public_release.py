"""Publish only a checked source snapshot. Keep the local history offline."""
import argparse
import datetime
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from privacy import Blocked, PrivateData, digest, entries, git, gitleaks, inspect_trees, read_blobs, require

MAIN = "refs/heads/main"
DENY = """#!/bin/sh
echo 'Direct push blocked. This checkout has private history. Use npm run push:public.' >&2
exit 1
"""
OID = re.compile("[0-9a-f]{40}")
IDENTITY = "Finance Release <release@finance.invalid>"
GITHUB = re.compile(r"https://github\.com/[a-zA-Z0-9-]+/[a-zA-Z0-9_.-]+\.git")
ISOLATED = {"GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}


def rev(repo, name):
    return git(repo, "rev-parse", "--verify", name).decode().strip()


def require_url(url):
    # Local bare destinations allow the exact same flow in offline tests.
    local = Path(url)
    require(GITHUB.fullmatch(url) or
            (local.is_absolute() and (local / "HEAD").is_file() and (local / "objects").is_dir()),
            "Use a public GitHub HTTPS URL ending in .git or an absolute local bare repository path")


def mirror(work, url):
    require_url(url)
    repo = work / "public.git"
    git(work, "-c", "credential.helper=", "-c", "http.followRedirects=false", "clone",
        "--mirror", "--no-local", "--", url, str(repo), extra=ISOLATED)
    # This mirror is for reading. Never allow a mirror push.
    git(repo, "config", "remote.origin.mirror", "false")
    require(git(repo, "rev-parse", "--is-shallow-repository").strip() == b"false", "Shallow mirror")
    require(git(repo, "symbolic-ref", "HEAD").decode().strip() == MAIN and
            git(repo, "for-each-ref", "--format=%(refname)").decode().splitlines() == [MAIN],
            "Unexpected public refs. Review branches and tags before publishing.")
    require(not git(repo, "fsck", "--full", "--strict", "--no-reflogs", "--unreachable").strip(),
            "Unexpected Git objects in mirror")
    return repo


def github_surfaces(url):
    """Report other publication surfaces without fetching their contents into logs."""
    if not GITHUB.fullmatch(url):
        return
    name = url.removeprefix("https://github.com/").removesuffix(".git")
    endpoints = ("issues?state=all", "issues/comments", "pulls/comments", "comments",
                 "forks", "releases", "deployments", "actions/workflows", "actions/runs",
                 "actions/artifacts", "actions/caches")

    def present(path):
        query = "(.total_count > 0)" if path.startswith("actions/") else "(length > 0)"
        response = subprocess.run(["gh", "api", "--hostname", "github.com", f"repos/{name}/{path}",
                                   "--jq", query], capture_output=True, timeout=30)
        require(response.returncode == 0 and response.stdout.strip() in (b"true", b"false"),
                "GitHub metadata check failed. Check GitHub CLI access.")
        return response.stdout.strip() == b"true"

    with ThreadPoolExecutor(max_workers=4) as pool:
        found = [path for path, exists in zip(endpoints, pool.map(present, endpoints)) if exists]
    if found:
        print("Review non-Git content separately on GitHub — " + ", ".join(found))
    else:
        print("No issues, comments, forks, releases, deployments or Actions content found.")


def write_config(path, settings):
    new = path.with_suffix(".tmp")
    new.write_text(json.dumps(settings, indent=2) + "\n")
    new.replace(path)


def install(source, config, hook, url, base, scanner):
    require(not hook.is_symlink() and (not hook.exists() or hook.read_text() == DENY),
            "An existing pre-push hook needs to be preserved. Installation stopped.")
    require(OID.fullmatch(base), "Supply the reviewed public commit ID")
    require(scanner and Path(scanner).is_file(), "Install Gitleaks 8.30.1 or supply --scanner")
    binary = Path(scanner).resolve()
    version = subprocess.run([binary, "version"], capture_output=True, timeout=10)
    require(version.returncode == 0 and version.stdout.strip() == b"8.30.1", "Expected Gitleaks 8.30.1")
    with tempfile.TemporaryDirectory() as tmp:
        public = mirror(Path(tmp), url)
        require(rev(public, MAIN) == base, "Public tip differs from the reviewed commit")
        tree = rev(public, "HEAD^{tree}")
        require(tree.encode() in git(source, "log", "HEAD", "--format=%T").splitlines(),
                "The approved public tree must match a local checkpoint")
    files = [p for p in (source / "data").glob("*.local.json")]
    files += [source / "data/finances.db"]
    settings = dict(url=url, anchor=base, tree=tree, expected=base, scanner=str(binary),
                    checksum=digest(binary).hex(),
                    required=[str(p.relative_to(source)) for p in files if p.is_file()])
    hook.parent.mkdir(exist_ok=True)
    hook.write_text(DENY)
    hook.chmod(0o700)
    config.parent.mkdir(mode=0o700, exist_ok=True)
    write_config(config, settings)
    print("Direct pushes locked locally. Use npm run privacy:check or npm run push:public.")


def create_commit(repo, source, tree, parent, message):
    # Copy only missing blobs and reconstruct the index. No local commit, pack,
    # ref, external filter, working file or untracked file crosses this boundary.
    old = {oid for mode, oid in entries(repo, parent).values()}
    new = entries(source, tree)
    for oid, data in read_blobs(source, {oid for mode, oid in new.values()} - old).items():
        require(git(repo, "hash-object", "-w", "--stdin", data=data).decode().strip() == oid,
                "Blob changed while preparing the release")
    git(repo, "read-tree", "--empty")
    git(repo, "update-index", "-z", "--index-info", data=git(source, "ls-tree", "-r", "-z", tree))
    require(git(repo, "write-tree").decode().strip() == tree, "Release tree mismatch")
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    env = dict(ISOLATED)
    for role in ("AUTHOR", "COMMITTER"):
        env[f"GIT_{role}_NAME"] = "Finance Release"
        env[f"GIT_{role}_EMAIL"] = "release@finance.invalid"
        env[f"GIT_{role}_DATE"] = now
    tip = git(repo, "commit-tree", tree, "-p", parent, "-m", message, extra=env).decode().strip()
    git(repo, "update-ref", MAIN, tip, parent)
    return tip


def audit(repo, source, settings, private, tip):
    require(rev(repo, MAIN) == tip, "Public branch changed since the last verification")
    commits = git(repo, "rev-list", "--all").decode().splitlines()
    require(not set(commits).intersection(git(source, "rev-list", "--all").decode().splitlines()),
            "Private and public histories overlap")
    anchor = settings["anchor"]
    require(anchor in commits and rev(repo, anchor + "^{tree}") == settings["tree"], "Unexpected history")
    # Only the existing reviewed root may keep its original public attribution.
    root = git(repo, "rev-list", "--max-parents=0", anchor).decode().strip()
    require(OID.fullmatch(root), "Unexpected public roots")
    messages = []
    for commit in commits:
        header, message = git(repo, "cat-file", "commit", commit).decode().split("\n\n", 1)
        if commit != root:
            lines = header.splitlines()
            require(len(lines) == 4 and lines[1].startswith("parent ") and
                    all(re.fullmatch(field + " " + re.escape(IDENTITY) + r" \d+ \+0000", value)
                        for field, value in zip(("author", "committer"), lines[2:])),
                    "Unexpected commit metadata or merge")
        messages.append(message)
    count = inspect_trees(repo, commits, entries(source, settings["tree"]), private, settings["scanner"],
                          messages=messages, original=root)
    gitleaks(settings["scanner"], repo, "git")
    print(f"Privacy checks passed for {len(commits)} commits and {count} unique file contents.", flush=True)


def push(repo, url, base, tip, dry):
    # Permit the exact update just audited. Even an unexpected additional ref
    # or a concurrent change on GitHub stops the push.
    hook = repo / "hooks/pre-push"
    hook.parent.mkdir(exist_ok=True)
    hook.write_text("#!/bin/sh\n" + f"""test "$(cat)" = '{MAIN} {tip} {MAIN} {base}' || exit 1
""")
    hook.chmod(0o700)
    auth = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"] if GITHUB.fullmatch(url) else []
    git(repo, *auth, "-c", "http.followRedirects=false", "-c", "core.hooksPath=" + str(hook.parent),
        "push", "--no-follow-tags", *(["--dry-run"] if dry else []), "origin", MAIN + ":" + MAIN,
        extra=ISOLATED)


def publish(source, config, settings, private, tree, message, dry):
    require(git(source, "symbolic-ref", "HEAD").decode().strip() == MAIN, "Release from local main")
    require(not git(source, "status", "--porcelain=v1", "--untracked-files=all"),
            "Commit the intended changes locally first. No staged or untracked files are published.")
    require(rev(source, "HEAD^{tree}") == tree, "Local snapshot changed")
    with tempfile.TemporaryDirectory() as tmp:
        repo = mirror(Path(tmp), settings["url"])
        base = settings["expected"]
        tip = rev(repo, MAIN)
        if tip != base:
            # Recover a successful push interrupted before readback, never overwrite a new tree.
            require(tip == settings.get("pending") and rev(repo, "HEAD^{tree}") == tree and rev(repo, "HEAD^") == base,
                    "Public main changed. Review it before another release.")
        require(rev(repo, base + "^{tree}").encode() in git(source, "log", "HEAD", "--format=%T").splitlines(),
                "The last public snapshot is missing from this branch")
        github_surfaces(settings["url"])
        if rev(repo, "HEAD^{tree}") == tree:
            audit(repo, source, settings, private, tip)
            if not dry and tip != base:
                write_config(config, {**settings, "expected": tip, "pending": None})
            print("Public main already matches the local snapshot.")
            return
        tip = create_commit(repo, source, tree, base, message)
        audit(repo, source, settings, private, tip)
        for check in ("check:local", "check"):
            result = subprocess.run(["npm", "run", check], cwd=source)
            require(result.returncode == 0, "npm run " + check + " failed")
        require(rev(source, "HEAD^{tree}") == tree and not git(source, "status", "--porcelain"),
                "Local snapshot changed during verification")
        if not dry:
            write_config(config, {**settings, "pending": tip})
        push(repo, settings["url"], base, tip, dry)
        if dry:
            print("Dry run passed. No public changes.")
            return
        print(f"Published {tip[:12]}. Verifying anonymous readback.", flush=True)
        with tempfile.TemporaryDirectory() as verify:
            after = mirror(Path(verify), settings["url"])
            require(rev(after, MAIN) == tip and rev(after, "HEAD^{tree}") == tree,
                    "Post-push verification failed. Check public main before retrying.")
            audit(after, source, settings, private, tip)
        write_config(config, {**settings, "expected": tip, "pending": None})
        print("Verified the exact release and its history in a fresh anonymous mirror.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    setup = commands.add_parser("install")
    setup.add_argument("--url", required=True)
    setup.add_argument("--base", required=True)
    setup.add_argument("--scanner", default=shutil.which("gitleaks"))
    commands.add_parser("check")
    release = commands.add_parser("publish")
    release.add_argument("--message", default="Update the local finance tracker")
    release.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    source = Path(git(".", "rev-parse", "--show-toplevel").decode().strip()).resolve()
    gitdir = Path(git(source, "rev-parse", "--absolute-git-dir").decode().strip())
    config = gitdir / "finance-privacy/config.json"
    hook = gitdir / "hooks/pre-push"
    actual = Path(git(source, "rev-parse", "--git-path", "hooks/pre-push").decode().strip())
    require((source / actual).resolve() == hook.resolve() and not hook.parent.is_symlink(),
            "Custom hooks directory detected. Existing hooks have not been changed.")
    if args.action == "install":
        install(source, config, hook, args.url, args.base, args.scanner)
        return
    require(config.exists(), "Use npm run privacy:install first. See docs/privacy.md.")
    settings = json.loads(config.read_bytes())
    require(hook.is_file() and os.access(hook, os.X_OK) and hook.read_text() == DENY,
            "The local push lock is missing or changed")
    require(all((source / p).is_file() for p in settings["required"]), "Private comparison source missing")
    scanner = Path(settings["scanner"])
    require(scanner.is_file() and digest(scanner).hex() == settings["checksum"], "Scanner missing or changed")
    tree = git(source, "write-tree").decode().strip()
    owner = settings["url"].split("/")[-2] if GITHUB.fullmatch(settings["url"]) else None
    private = PrivateData(source, owner)
    count = inspect_trees(source, [tree], entries(source, settings["tree"]), private, scanner)
    print(f"Checked the index ({count} unique blobs) against {private.rows} private ledger entries.", flush=True)
    if args.action == "publish":
        publish(source, config, settings, private, tree, args.message, args.dry_run)


if __name__ == "__main__":
    try:
        main()
    except Blocked as error:
        sys.exit("Privacy gate stopped: " + str(error))
    except (OSError, ValueError, sqlite3.Error, KeyError, subprocess.SubprocessError):
        sys.exit("Privacy gate stopped: a required check could not complete. Details withheld.")
