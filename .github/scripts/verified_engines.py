"""Recover complete, verified native engine sets from a merged develop promotion."""

import hashlib
import io
import json
import os
import re
import subprocess
import sys
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

PLATFORMS = {f"{system}-{arch}" for system in ("linux", "win32", "darwin")
             for arch in ("arm64", "x64")}
WORKFLOW = ".github/workflows/python-engine.yml"


def fetch(path):
    endpoint = f"repos/{os.environ['GITHUB_REPOSITORY']}/{path}"
    for attempt in range(3):
        try:
            return subprocess.check_output(
                ["gh", "api", endpoint, "--allow-escape-sequences"], timeout=300
            )
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def api(path):
    return json.loads(fetch(path))


def trusted(run, repo, head, tree):
    return (run["event"] == "pull_request" and run["conclusion"] == "success"
            and run["path"] == WORKFLOW and run["head_branch"] == "develop"
            and run["head_repository"]["full_name"] == repo
            and run["head_sha"] == head and run["head_commit"]["tree_id"] == tree)


def complete(items):
    return (len(items) == len(PLATFORMS) and {a["name"] for a in items} == PLATFORMS
            and all(not a["expired"] and a["size_in_bytes"] > 0 for a in items))


def verify_archive(data, platform, digest):
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Artifact digest mismatch for {platform}")
    name = "aislop-python.exe" if platform.startswith("win32-") else "aislop-python"
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        if archive.namelist() != [name] or not 0 < archive.getinfo(name).file_size < 100_000_000:
            raise ValueError(f"Unexpected contents for {platform}")
        return name, archive.read(name)


def evidence(pair):
    job, artifact = pair
    log = fetch(f"actions/jobs/{job['id']}/logs").decode(errors="replace")
    checkout = re.search(r"Z +ref: ([0-9a-f]{40})\s*$", log, re.MULTILINE)
    digest = re.search(r"SHA256 digest of uploaded artifact is ([0-9a-f]{64})", log)
    if not checkout or not digest or artifact.get("digest") != "sha256:" + digest[1]:
        raise ValueError(f"Cannot verify checkout or upload for {artifact['name']}")
    return checkout[1]


def download(artifact):
    platform = artifact["name"]
    data = fetch(f"actions/artifacts/{artifact['id']}/zip")
    name, binary = verify_archive(data, platform, artifact["digest"][7:])
    directory = Path("verified") / platform
    directory.mkdir(parents=True)
    (directory / name).write_bytes(binary)
    print(f"Verified {platform} {artifact['digest']}")


def recover(run_id, release):
    prefix = f"actions/runs/{run_id}"
    artifacts = api(prefix + "/artifacts?per_page=100")["artifacts"]
    if not complete(artifacts):
        return False
    jobs = api(prefix + "/jobs?per_page=100")["jobs"]
    successes = {job["name"]: job for job in jobs if job["conclusion"] == "success"}
    pairs = [(successes[f"Pack, install, scan and fix ({a['name']})"], a) for a in artifacts]
    with ThreadPoolExecutor(max_workers=6) as pool:
        revisions = set(pool.map(evidence, pairs))
        if len(revisions) != 1:
            raise ValueError("Mixed checkout revisions")
        tested = api("git/commits/" + revisions.pop())
        if tested["tree"]["sha"] != release["tree"]["sha"] or parents(tested) != parents(release):
            return False
        print(f"Reusing promotion run {run_id} for tree {tested['tree']['sha']}")
        list(pool.map(download, artifacts))
    return True


def parents(commit):
    return [p["sha"] for p in commit["parents"]]


def find_promotion(sha):
    release = api("git/commits/" + sha)
    if len(parents(release)) != 2:
        return False
    head = parents(release)[1]
    repo = os.environ["GITHUB_REPOSITORY"]
    runs = api(f"actions/workflows/python-engine.yml/runs?head_sha={head}&event=pull_request")
    for run in runs["workflow_runs"]:
        if trusted(run, repo, head, release["tree"]["sha"]) and recover(run["id"], release):
            return True
    return False


if __name__ == "__main__":
    reused = find_promotion(sys.argv[1])
    if not reused:
        print("No matching complete promotion. Building native engines.")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        print(f"reused={str(reused).lower()}", file=output)
