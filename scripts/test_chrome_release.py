import copy
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import chrome_release as release


SOURCE = "1" * 40
TREE = "2" * 40
MERGED = "3" * 40
RUN = {"id": 123, "run_attempt": 1, "run_number": 12, "head_sha": SOURCE, "head_branch": "codex/fix",
       "repository": {"full_name": release.REPOSITORY}, "head_repository": {"full_name": release.REPOSITORY},
       "event": "push", "path": release.WORKFLOW, "conclusion": "success"}
PULL = {"merged_at": "2026-12-26T18:00:00Z", "merge_commit_sha": MERGED,
        "base": {"ref": "main", "repo": {"full_name": release.REPOSITORY}},
        "head": {"sha": SOURCE, "repo": {"full_name": release.REPOSITORY}}}


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.candidate = self.directory / "candidate"
        self.candidate.mkdir()
        self.archive = self.candidate / "attention-guardrail-chrome-v1.3.1.12.zip"
        with ZipFile(self.archive, "w") as archive:
            archive.writestr("manifest.json", json.dumps({"name": "Attention Guardrail", "manifest_version": 3, "version": "1.3.1.12"}))
            archive.writestr("content.js", "window.example = true;")
        self.meta = {"format": 1, "repository": release.REPOSITORY, "source_sha": SOURCE, "source_tree": TREE,
                     "run_id": 123, "run_attempt": 1, "version": "1.3.1.12", "archive": self.archive.name,
                     "sha256": hashlib.sha256(self.archive.read_bytes()).hexdigest()}
        self.save_meta()
        self.status = {"context": release.CONTEXT, "state": "success", "creator": {"login": "iarlacrewe"},
                       "description": f"run=123 attempt=1 sha256={self.meta['sha256']}",
                       "target_url": f"https://github.com/{release.REPOSITORY}/actions/runs/123/attempts/1"}

    def save_meta(self):
        (self.candidate / "candidate.json").write_text(json.dumps(self.meta))

    def validate(self, run=None):
        return release.validate_candidate(self.candidate, run or RUN, SOURCE, TREE)

    def github(self, status=None, merged_tree=TREE):
        test = self

        class FakeGitHub:
            downloads = 0
            posted = []

            def api(self, path):
                if path == f"commits/{MERGED}/pulls": return [PULL]
                latest = status or test.status
                if path == f"commits/{SOURCE}/statuses?per_page=100":
                    return [{"context": "unrelated"}, latest, test.status]
                if path == f"commits/{SOURCE}/status":
                    return {"statuses": [{k: v for k, v in latest.items() if k != "creator"}]}
                raise AssertionError(path)

            def run(self, run_id, attempt=None):
                test.assertEqual(run_id, 123)
                return RUN

            def tree(self, sha):
                return merged_tree if sha == MERGED else TREE

            def download(self, run_id, source, directory, attempt):
                test.assertEqual((run_id, source), (123, SOURCE))
                test.assertEqual(attempt, 1)
                self.downloads += 1
                shutil.copytree(test.candidate, directory, dirs_exist_ok=True)

            def status(self, source, state, meta):
                self.posted.append((source, state, meta))

        return FakeGitHub()

    def test_promotes_the_identical_zip_across_a_squash_merge_without_rebuilding(self):
        github = self.github()
        output = self.directory / "promoted"
        meta = release.promote(github, MERGED, output)
        self.assertEqual((output / meta["archive"]).read_bytes(), self.archive.read_bytes())
        self.assertEqual(github.downloads, 1)

    def test_changed_merge_tree_stops_before_downloading_or_publishing(self):
        github = self.github(merged_tree="4" * 40)
        with self.assertRaisesRegex(ValueError, "Merged source differs"):
            release.promote(github, MERGED, self.directory / "promoted")
        self.assertEqual(github.downloads, 0)

    def test_latest_failed_live_check_invalidates_a_previous_success(self):
        status = {**self.status, "state": "failure"}
        with self.assertRaisesRegex(ValueError, "has not passed"):
            release.promote(self.github(status=status), MERGED, self.directory / "promoted")

    def test_newer_untrusted_success_cannot_reuse_an_older_maintainer_approval(self):
        for creator in [{}, {"creator": {"login": "someone"}}]:
            status = {k: v for k, v in self.status.items() if k != "creator"}
            github = self.github(status={**status, **creator})
            with self.subTest(creator=creator), self.assertRaisesRegex(ValueError, "maintainer"):
                release.promote(github, MERGED, self.directory / "promoted")
            self.assertEqual(github.downloads, 0)

    def test_altered_archive_invalidates_its_candidate_metadata(self):
        self.archive.write_bytes(self.archive.read_bytes() + b"changed")
        with self.assertRaisesRegex(ValueError, "checksum differs"):
            self.validate()

    def test_live_proof_for_a_different_zip_cannot_promote(self):
        status = {**self.status, "description": "run=123 attempt=1 sha256=" + "0" * 64}
        with self.assertRaisesRegex(ValueError, "ZIP tested"):
            release.promote(self.github(status=status), MERGED, self.directory / "promoted")

    def test_failed_or_foreign_or_untrusted_ci_cannot_produce_a_release(self):
        for field, value in [("conclusion", "failure"), ("event", "pull_request"), ("path", ".github/workflows/other.yml"),
                             ("head_sha", "4" * 40), ("head_branch", "main"), ("head_repository", {"full_name": "other/repo"})]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                self.validate({**RUN, field: value})

    def test_changed_source_metadata_run_or_version_is_rejected(self):
        original = copy.deepcopy(self.meta)
        for field, value in [("source_sha", MERGED), ("source_tree", MERGED), ("run_id", 456), ("version", "1.3.1.13"),
                             ("version", "1.3.1.65536"), ("archive", "../other.zip")]:
            with self.subTest(field=field, value=value):
                self.meta = {**original, field: value}
                self.save_meta()
                with self.assertRaises(ValueError): self.validate()

    def test_only_maintainer_live_proof_for_the_exact_run_is_accepted(self):
        for changes in [{"creator": {"login": "someone"}}, {"context": "other"}, {"target_url": "https://example.com"},
                        {"description": "passed"}, {"description": "run=0 attempt=1 sha256=" + "0" * 64}]:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                release.validate_proof({**self.status, **changes}, SOURCE)

    def test_a_later_ci_attempt_cannot_relabel_an_existing_candidate(self):
        with self.assertRaisesRegex(ValueError, "attempt differs"):
            self.validate({**RUN, "run_attempt": 2})

    def test_direct_pushes_and_fork_merges_cannot_publish(self):
        for pulls in [[], [{**PULL, "merged_at": None}], [{**PULL, "merge_commit_sha": SOURCE}],
                      [{**PULL, "head": {"sha": SOURCE, "repo": {"full_name": "other/repo"}}}]]:
            with self.subTest(pulls=pulls), self.assertRaises(ValueError):
                release.merged_source(pulls, MERGED)

    def test_approval_rechecks_the_current_head_and_ci_before_posting_success(self):
        output = self.directory / "approval"
        shutil.copytree(self.candidate, output / "candidate")
        github = self.github()
        with patch.object(release, "head", return_value=MERGED), patch.object(release, "clean_checkout"):
            with self.assertRaisesRegex(ValueError, "another commit"):
                release.approve(github, output)
        self.assertEqual(github.posted, [])

    def test_approval_requires_the_smoke_receipt_to_match_the_tested_zip(self):
        output = self.directory / "approval"
        shutil.copytree(self.candidate, output / "candidate")
        (output / "smoke").mkdir()
        receipt = {"candidate_run": 123, "sha256": "0" * 64, "check": "signed-in-x-home-v1", "result": "passed"}
        (output / "smoke/receipt.json").write_text(json.dumps(receipt))
        github = self.github()
        with patch.object(release, "head", return_value=SOURCE), patch.object(release, "clean_checkout"):
            with self.assertRaisesRegex(ValueError, "receipt differs"):
                release.approve(github, output)
            receipt["sha256"] = self.meta["sha256"]
            (output / "smoke/receipt.json").write_text(json.dumps(receipt))
            release.approve(github, output)
        self.assertEqual([(source, state) for source, state, meta in github.posted], [(SOURCE, "success")])


class StoreDecisionTest(unittest.TestCase):
    def test_rejected_or_cancelled_submissions_are_not_reported_as_successful_retries(self):
        for state in ["REJECTED", "CANCELLED"]:
            with self.subTest(state=state), self.assertRaisesRegex(ValueError, "rejected or cancelled"):
                release.store_decision({"submittedItemRevisionStatus": {"state": state, "distributionChannels": [{"crxVersion": "1.3.1.12"}]}}, "1.3.1.12")

    def test_published_store_response_with_a_null_submitted_revision_allows_an_update(self):
        status = {"publishedItemRevisionStatus": {"state": "PUBLISHED_TO_TESTERS", "distributionChannels": [{"crxVersion": "1.2.1", "deployPercentage": 100}]},
                  "submittedItemRevisionStatus": None, "takenDown": None, "warned": None}
        self.assertEqual(release.store_decision(status, "1.3.1.12"), "upload")

    def test_a_higher_version_can_update_the_published_private_item(self):
        status = {"publishedItemRevisionStatus": {"distributionChannels": [{"crxVersion": "1.2.1"}]}}
        self.assertEqual(release.store_decision(status, "1.3.1.12"), "upload")

    def test_retrying_the_same_submitted_or_published_version_is_idempotent(self):
        for field in ["publishedItemRevisionStatus", "submittedItemRevisionStatus"]:
            self.assertEqual(release.store_decision({field: {"distributionChannels": [{"crxVersion": "1.3.1.12"}]}}, "1.3.1.12"), "already-submitted")

    def test_downgrades_or_another_pending_review_stop_publication(self):
        for status in [{"publishedItemRevisionStatus": {"distributionChannels": [{"crxVersion": "1.3.1.13"}]}},
                       {"submittedItemRevisionStatus": {"state": "PENDING_REVIEW", "distributionChannels": [{"crxVersion": "1.3.1.11"}]}},
                       {"takenDown": True}]:
            with self.subTest(status=status), self.assertRaises(ValueError):
                release.store_decision(status, "1.3.1.12")


class StoreScriptTest(unittest.TestCase):
    def test_status_only_and_repeat_submissions_never_upload(self):
        for mode, version in [("--status-only", "1.2.1"), ("upload", "1.3.1.12")]:
            with self.subTest(mode=mode):
                result, calls = self.execute(mode, version)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(len(calls), 2)
                self.assertTrue(calls[0].endswith("/token"))
                self.assertTrue(calls[1].endswith(":fetchStatus"))

    def test_a_new_version_uses_the_uploaded_zip_and_submits_once(self):
        result, calls = self.execute("upload", "1.2.1")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(calls), 4)
        self.assertTrue(calls[2].endswith(":upload"))
        self.assertTrue(calls[3].endswith(":publish"))

    def test_invalid_oauth_stops_before_status_or_upload(self):
        result, calls = self.execute("upload", "1.2.1", invalid_oauth=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(len(calls), 1)

    def test_unexpected_publish_states_fail_instead_of_reporting_submission_success(self):
        for state in ["REJECTED", "CANCELLED", "ITEM_STATE_UNSPECIFIED"]:
            with self.subTest(state=state):
                result, calls = self.execute("upload", "1.2.1", publish_state=state)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Unexpected Store submission state", result.stderr)

    def execute(self, mode, published_version, invalid_oauth=False, publish_state="PENDING_REVIEW"):
        with TemporaryDirectory() as temporary:
            directory = Path(temporary)
            calls = directory / "calls.jsonl"
            curl = directory / "curl"
            curl.write_text(f"#!{sys.executable}\n" + '''import json,os,sys
url = next(arg for arg in reversed(sys.argv[1:]) if arg.startswith('https://'))
with open(os.environ['FAKE_CALLS'], 'a') as log: log.write(json.dumps(url) + '\\n')
if url.endswith('/token'):
 if os.environ.get('INVALID_OAUTH') == 'true': raise SystemExit(22)
 print(json.dumps({'access_token':'test-token'}))
elif url.endswith(':fetchStatus'):
 print(json.dumps({'publishedItemRevisionStatus':{'distributionChannels':[{'crxVersion':os.environ['PUBLISHED_VERSION']}]}}))
elif url.endswith(':upload'):
 assert sys.argv[sys.argv.index('--data-binary')+1] == '@' + os.environ['EXPECTED_ARCHIVE']
 print(json.dumps({'uploadState':'SUCCEEDED'}))
elif url.endswith(':publish'):
 assert json.loads(sys.argv[sys.argv.index('--data')+1]) == {'publishType':'DEFAULT_PUBLISH'}
 print(json.dumps({'state':os.environ['PUBLISH_STATE']}))
else: raise SystemExit(1)
''')
            curl.chmod(0o700)
            archive = directory / "candidate.zip"
            with ZipFile(archive, "w") as zipped:
                zipped.writestr("manifest.json", json.dumps({"version": "1.3.1.12"}))
            environment = {**os.environ, "PATH": str(directory) + os.pathsep + os.environ["PATH"],
                           "CWS_PUBLISHER_ID": "test-publisher", "CWS_CLIENT_ID": "test-client",
                           "CWS_CLIENT_SECRET": "test-secret", "CWS_REFRESH_TOKEN": "test-refresh",
                           "FAKE_CALLS": str(calls), "PUBLISHED_VERSION": published_version,
                           "EXPECTED_ARCHIVE": str(archive), "PUBLISH_STATE": publish_state,
                           "INVALID_OAUTH": str(invalid_oauth).lower()}
            argument = "--status-only" if mode == "--status-only" else str(archive)
            result = subprocess.run(["bash", str(release.ROOT / "scripts/submit-chrome-release.sh"), argument], env=environment, capture_output=True, text=True)
            return result, [json.loads(line) for line in calls.read_text().splitlines()]


if __name__ == "__main__":
    unittest.main()
