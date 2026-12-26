"""Package, validate and promote the same Chrome candidate across a PR merge."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
REPOSITORY = "iarlacrewe/attention-guardrail"
CONTEXT = "release/live-x"
WORKFLOW = ".github/workflows/verify.yml"
SHA = re.compile(r"[a-f0-9]{40}")
PROOF = re.compile(r"run=(\d+) attempt=(\d+) sha256=([a-f0-9]{64})")
VERSION = re.compile(r"(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){3}")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def command(*args, payload=None):
    return subprocess.check_output(args, input=json.dumps(payload).encode() if payload is not None else None).decode().strip()


def head():
    return command("git", "-C", str(ROOT), "rev-parse", "HEAD")


def clean_checkout():
    require(not command("git", "-C", str(ROOT), "status", "--porcelain", "--untracked-files=no"), "Commit tracked changes before validating a candidate")


def validate_run(run, source_sha, repository=REPOSITORY):
    require(SHA.fullmatch(source_sha), "Invalid source commit")
    require(run.get("head_sha") == source_sha, "Candidate CI ran on another commit")
    require(run.get("repository", {}).get("full_name") == repository and
            run.get("head_repository", {}).get("full_name") == repository, "Candidate must come from this repository")
    require(run.get("event") == "push" and run.get("path") == WORKFLOW and run.get("conclusion") == "success", "Candidate must come from successful candidate CI")
    require(run.get("head_branch") != "main", "Use a pre-merge candidate")


def validate_candidate(directory, run, source_sha, source_tree, repository=REPOSITORY):
    validate_run(run, source_sha, repository)
    meta = json.loads((directory / "candidate.json").read_text())
    require(meta.get("format") == 1 and meta.get("repository") == repository, "Unknown candidate format or repository")
    require(meta.get("source_sha") == source_sha and meta.get("source_tree") == source_tree, "Candidate source differs from the verified commit")
    require(type(meta.get("run_id")) is int and meta["run_id"] == run["id"], "Candidate CI run differs")
    require(type(meta.get("run_attempt")) is int and meta["run_attempt"] > 0 and meta["run_attempt"] == run["run_attempt"], "Candidate CI attempt differs")
    version = meta.get("version", "")
    require(VERSION.fullmatch(version) and all(int(part) <= 65535 for part in version.split(".")), "Invalid candidate version")
    require(version.rsplit(".", 1)[1] == str(run["run_number"]), "Candidate version must identify its CI build")
    archive = directory / f"attention-guardrail-chrome-v{version}.zip"
    require(meta.get("archive") == archive.name, "Unexpected candidate filename")
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    require(meta.get("sha256") == digest, "Candidate checksum differs")
    with ZipFile(archive) as zipped:
        require(zipped.testzip() is None, "Candidate ZIP is corrupt")
        require(all(not name.startswith("/") and ".." not in Path(name).parts for name in zipped.namelist()), "Unsafe candidate ZIP path")
        manifest = json.loads(zipped.read("manifest.json"))
    require(manifest.get("name") == "Attention Guardrail" and manifest.get("manifest_version") == 3 and
            manifest.get("version") == version, "Candidate manifest differs")
    return meta, archive


def validate_proof(status, source_sha, repository=REPOSITORY):
    require(status.get("context") == CONTEXT and status.get("state") == "success", "Signed-in X validation has not passed")
    require(status.get("creator", {}).get("login") == repository.split("/")[0], "Signed-in validation must come from the maintainer")
    proof = PROOF.fullmatch(status.get("description", ""))
    require(proof is not None and int(proof[1]) > 0 and int(proof[2]) > 0, "Signed-in validation has no candidate checksum")
    require(status.get("target_url") == f"https://github.com/{repository}/actions/runs/{proof[1]}/attempts/{proof[2]}", "Signed-in validation points to another CI run")
    require(SHA.fullmatch(source_sha), "Invalid validated commit")
    return int(proof[1]), int(proof[2]), proof[3]


def merged_source(pulls, merged_sha, repository=REPOSITORY):
    matches = [pr for pr in pulls if pr.get("merged_at") and pr.get("merge_commit_sha") == merged_sha and
               pr.get("base", {}).get("ref") == "main" and pr.get("base", {}).get("repo", {}).get("full_name") == repository and
               pr.get("head", {}).get("repo", {}).get("full_name") == repository]
    require(len(matches) == 1, "Publishing requires one merged internal PR for this main commit")
    source = matches[0]["head"]["sha"]
    require(SHA.fullmatch(source), "Merged PR has no source commit")
    return source


def store_decision(status, version):
    require(VERSION.fullmatch(version), "Invalid upload version")
    require(not status.get("takenDown"), "Store item is taken down; check the publisher dashboard")
    revisions = [status.get(name) or {} for name in ["publishedItemRevisionStatus", "submittedItemRevisionStatus"]]
    require(all(revision.get("state") not in ("REJECTED", "CANCELLED") for revision in revisions), "Store submission was rejected or cancelled; check the publisher dashboard")
    versions = [channel["crxVersion"] for revision in revisions for channel in revision.get("distributionChannels", [])]
    if version in versions:
        return "already-submitted"
    target = tuple(map(int, version.split(".")))
    for existing in versions:
        parts = [int(part) for part in existing.split(".")]
        require(tuple(parts + [0] * (4 - len(parts))) < target, "A newer version already exists in the Store")
    require(not status.get("submittedItemRevisionStatus"), "Another version is awaiting Store publication; retry after its review finishes")
    return "upload"


class GitHub:
    def api(self, path, payload=None):
        args = ["gh", "api", f"repos/{REPOSITORY}/{path}"]
        if payload is not None:
            args += ["--method", "POST", "--input", "-"]
        return json.loads(command(*args, payload=payload))

    def tree(self, sha):
        require(SHA.fullmatch(sha), "Invalid tree commit")
        return self.api(f"git/commits/{sha}")["tree"]["sha"]

    def run(self, run_id, attempt=None):
        require(type(run_id) is int and run_id > 0, "Invalid CI run ID")
        require(attempt is None or (type(attempt) is int and attempt > 0), "Invalid CI attempt")
        suffix = f"/attempts/{attempt}" if attempt is not None else ""
        return self.api(f"actions/runs/{run_id}{suffix}")

    def download(self, run_id, source, directory, attempt):
        subprocess.run(["gh", "run", "download", str(run_id), "--repo", REPOSITORY,
                        "--name", f"chrome-candidate-{source}-{attempt}", "--dir", str(directory)], check=True)

    def status(self, source, state, meta):
        return self.api(f"statuses/{source}", {"state": state, "context": CONTEXT,
            "description": f"run={meta['run_id']} attempt={meta['run_attempt']} sha256={meta['sha256']}",
            "target_url": f"https://github.com/{REPOSITORY}/actions/runs/{meta['run_id']}/attempts/{meta['run_attempt']}"})


def package(output, run_id, source, attempt):
    require(source == head(), "Candidate must package the checked-out source commit")
    clean_checkout()
    manifest = json.loads((ROOT / "dist/chrome/manifest.json").read_text())
    version = manifest["version"]
    require(VERSION.fullmatch(version), "Build a CI-versioned Chrome candidate first")
    output.mkdir(parents=True, exist_ok=True)
    archive = output / f"attention-guardrail-chrome-v{version}.zip"
    with ZipFile(archive, "w", ZIP_DEFLATED) as zipped:
        for path in sorted((ROOT / "dist/chrome").rglob("*")):
            if path.is_file() and path.suffix != ".map" and path.name != "LICENSE":
                zipped.write(path, path.relative_to(ROOT / "dist/chrome"))
        zipped.write(ROOT / "LICENSE", "LICENSE")
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    meta = {"format": 1, "repository": REPOSITORY, "source_sha": source,
            "source_tree": command("git", "-C", str(ROOT), "rev-parse", "HEAD^{tree}"),
            "run_id": run_id, "run_attempt": attempt, "version": version, "archive": archive.name, "sha256": digest}
    (output / "candidate.json").write_text(json.dumps(meta, indent=2) + "\n")
    (output / (archive.name + ".sha256")).write_text(f"{digest}  {archive.name}\n")
    return meta


def prepare(github, output, profile, run_id):
    clean_checkout()
    source = head()
    if run_id is None:
        runs = github.api(f"actions/workflows/verify.yml/runs?head_sha={source}&event=push&status=success&per_page=5")["workflow_runs"]
        require(runs, "Wait for candidate CI to finish")
        run_id = runs[0]["id"]
    run = github.run(run_id)
    validate_run(run, source)
    output.mkdir(mode=0o700, parents=True, exist_ok=False)
    candidate = output / "candidate"
    github.download(run_id, source, candidate, run["run_attempt"])
    meta, archive = validate_candidate(candidate, run, source, github.tree(source))
    github.status(source, "pending", meta)
    result = subprocess.run([sys.executable, str(ROOT / "e2e/live_x_smoke.py"), str(archive), "--run-id", str(run_id),
                             "--profile", str(profile), "--non-interactive", "--output", str(output / "smoke")])
    if result.returncode:
        github.status(source, "failure", meta)
        raise ValueError(f"Signed-in X failed; private captures are in {output / 'smoke'}")
    print(f"Review the private screenshots in {output / 'smoke'}, then run approve with --screenshots-reviewed.")


def approve(github, output):
    clean_checkout()
    source = head()
    saved = json.loads((output / "candidate/candidate.json").read_text())
    run = github.run(saved["run_id"], saved["run_attempt"])
    meta, archive = validate_candidate(output / "candidate", run, source, github.tree(source))
    receipt = json.loads((output / "smoke/receipt.json").read_text())
    require(receipt == {"candidate_run": meta["run_id"], "sha256": meta["sha256"],
                        "check": "signed-in-x-home-v1", "result": "passed"}, "Signed-in receipt differs from the candidate")
    github.status(source, "success", meta)
    print(f"{CONTEXT} passed for {source}: {archive.name}")


def promote(github, merged_sha, output):
    require(SHA.fullmatch(merged_sha), "Invalid merged commit")
    source = merged_source(github.api(f"commits/{merged_sha}/pulls"), merged_sha)
    # Only the newest-first status list includes the creator needed to authenticate approval.
    statuses = github.api(f"commits/{source}/statuses?per_page=100")
    status = next((item for item in statuses if item.get("context") == CONTEXT), {})
    run_id, attempt, digest = validate_proof(status, source)
    run = github.run(run_id, attempt)
    validate_run(run, source)
    require(github.tree(merged_sha) == github.tree(source), "Merged source differs from the signed-in candidate; validate the updated PR before merging")
    output.mkdir(parents=True, exist_ok=True)
    github.download(run_id, source, output, attempt)
    meta, archive = validate_candidate(output, run, source, github.tree(source))
    require(meta["sha256"] == digest, "Candidate differs from the ZIP tested on signed-in X")
    print(f"Promoting verified {archive.name} from CI {run_id}; no rebuild")
    return meta


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    pack = sub.add_parser("package")
    pack.add_argument("--run-id", required=True, type=int)
    pack.add_argument("--sha", required=True)
    pack.add_argument("--attempt", required=True, type=int)
    pack.add_argument("--output", type=Path, default=ROOT / "release")
    live = sub.add_parser("prepare")
    live.add_argument("--run-id", type=int)
    live.add_argument("--profile", type=Path, required=True)
    live.add_argument("--output", type=Path, required=True)
    accepted = sub.add_parser("approve")
    accepted.add_argument("--output", type=Path, required=True)
    accepted.add_argument("--screenshots-reviewed", action="store_true", required=True)
    merged = sub.add_parser("promote")
    merged.add_argument("--sha", required=True)
    merged.add_argument("--output", type=Path, default=ROOT / "release")
    decision = sub.add_parser("store-decision")
    decision.add_argument("--version", required=True)
    args = parser.parse_args()
    github = GitHub()
    if args.action == "store-decision":
        print(store_decision(json.load(sys.stdin), args.version))
        return
    if args.action == "package":
        meta = package(args.output, args.run_id, args.sha, args.attempt)
    elif args.action == "prepare":
        prepare(github, args.output, args.profile, args.run_id)
        return
    elif args.action == "approve":
        approve(github, args.output)
        return
    else:
        meta = promote(github, args.sha, args.output)
    if os.environ.get("GITHUB_OUTPUT"):
        with Path(os.environ["GITHUB_OUTPUT"]).open("a") as outputs:
            outputs.write(f"archive={meta['archive']}\nartifact=chrome-candidate-{meta['source_sha']}-{meta['run_attempt']}\n")
    print(json.dumps(meta))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        print(f"Chrome release stopped: {error}", file=sys.stderr)
        raise SystemExit(1)
