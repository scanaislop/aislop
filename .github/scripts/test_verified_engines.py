import hashlib
import io
import unittest
import zipfile
from unittest.mock import patch

import verified_engines as engines


class PromotionTests(unittest.TestCase):
    def test_requires_same_repository_successful_promotion(self):
        run = dict(
            event="pull_request",
            conclusion="success",
            path=engines.WORKFLOW,
            head_branch="develop",
            head_repository={"full_name": "owner/repo"},
            head_sha="commit",
            head_commit={"tree_id": "tree"},
        )
        self.assertTrue(engines.trusted(run, "owner/repo", "commit", "tree"))
        for change in (
            dict(event="push"),
            dict(conclusion="failure"),
            dict(path="other"),
            dict(head_branch="other"),
            dict(head_repository={"full_name": "fork"}),
            dict(head_sha="other"),
            dict(head_commit={"tree_id": "other"}),
        ):
            with self.subTest(change=change):
                self.assertFalse(
                    engines.trusted({**run, **change}, "owner/repo", "commit", "tree")
                )

    def test_requires_one_current_archive_per_platform(self):
        items = [
            dict(name=p, expired=False, size_in_bytes=1) for p in engines.PLATFORMS
        ]
        self.assertTrue(engines.complete(items))
        self.assertFalse(engines.complete(items[:-1]))
        self.assertFalse(engines.complete(items[:-1] + items[:1]))
        items[0]["expired"] = True
        self.assertFalse(engines.complete(items))

    def test_binds_upload_to_job(self):
        sha, digest = "a" * 40, "b" * 64
        log = f"Z   ref: {sha}\r\nZ SHA256 digest of uploaded artifact is {digest}\r\n"
        artifact = dict(name="linux-x64", digest="sha256:" + digest)
        with patch.object(engines, "fetch", return_value=log.encode()):
            self.assertEqual(engines.evidence(([dict(id=1)], artifact)), sha)
            artifact["digest"] = "sha256:" + "c" * 64
            self.assertIsNone(engines.evidence(([dict(id=1)], artifact)))
        updated = log.replace(digest, "c" * 64)
        with patch.object(
            engines, "fetch", side_effect=[log.encode(), updated.encode()]
        ):
            self.assertEqual(
                engines.evidence(([dict(id=1), dict(id=2)], artifact)), sha
            )

    def test_gh_api_compatibility(self):
        self.addCleanup(engines.api_flags.cache_clear)
        for help_text, flags in [
            (b"gh api", []),
            (b"--allow-escape-sequences", ["--allow-escape-sequences"]),
        ]:
            engines.api_flags.cache_clear()
            with patch.object(
                engines.subprocess, "check_output", return_value=help_text
            ):
                self.assertEqual(engines.api_flags(), flags)

    def test_final_download_error_propagates(self):
        failure = engines.subprocess.CalledProcessError(1, "gh")
        with (
            patch.dict(engines.os.environ, GITHUB_REPOSITORY="owner/repo"),
            patch.object(engines, "api_flags", return_value=[]),
            patch.object(engines.time, "sleep"),
            patch.object(
                engines.subprocess, "check_output", side_effect=failure
            ) as get,
        ):
            with self.assertRaises(engines.subprocess.CalledProcessError):
                engines.fetch("test")
            self.assertEqual(get.call_count, 3)

    def test_partial_rerun_uses_earlier_successes_and_skips_failed_jobs(self):
        initial = dict(name="linux", conclusion="success", run_attempt=1)
        failed = dict(name="mac", conclusion="cancelled", run_attempt=1)
        retry = dict(name="mac", conclusion="success", run_attempt=2)
        pages = [{"jobs": [initial] + [failed] * 99}, {"jobs": [retry]}]
        with patch.object(engines, "api", side_effect=pages) as api:
            self.assertEqual(
                engines.successful_jobs("run"), {"linux": [initial], "mac": [retry]}
            )
            self.assertIn("filter=all", api.call_args_list[0].args[0])
            self.assertIn("page=2", api.call_args_list[1].args[0])

    def test_missing_jobs_or_logs_fall_back(self):
        items = [
            dict(name=p, expired=False, size_in_bytes=1) for p in engines.PLATFORMS
        ]
        with patch.object(
            engines, "api", side_effect=[{"artifacts": items}, {"jobs": []}]
        ):
            self.assertFalse(engines.recover(1, {}))
        with patch.object(engines, "fetch", return_value=b"no upload"):
            self.assertIsNone(engines.evidence(([dict(id=1)], items[0])))

    def test_checks_digest_and_exact_file_before_extraction(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("aislop-python", b"engine")
        data = buffer.getvalue()
        digest = hashlib.sha256(data).hexdigest()
        self.assertEqual(
            engines.verify_archive(data, "darwin-arm64", digest)[1], b"engine"
        )
        with self.assertRaises(ValueError):
            engines.verify_archive(data + b"changed", "darwin-arm64", digest)
        with self.assertRaises(ValueError):
            engines.verify_archive(data, "win32-x64", digest)
        with zipfile.ZipFile(buffer, "a") as archive:
            archive.writestr("../other", b"unexpected")
        data = buffer.getvalue()
        with self.assertRaises(ValueError):
            engines.verify_archive(data, "linux-x64", hashlib.sha256(data).hexdigest())

    def test_checkout_must_match_release_tree_and_parents(self):
        items = [
            dict(name=p, expired=False, size_in_bytes=1) for p in engines.PLATFORMS
        ]
        jobs = [
            dict(
                name=f"Pack, install, scan and fix ({p})",
                conclusion="success",
                run_attempt=1,
            )
            for p in engines.PLATFORMS
        ]
        release = dict(tree={"sha": "tree"}, parents=[{"sha": "base"}, {"sha": "head"}])
        for tested in (
            dict(tree={"sha": "other"}),
            dict(tree=release["tree"], parents=[]),
            release,
        ):
            with (
                patch.object(
                    engines,
                    "api",
                    side_effect=[{"artifacts": items}, {"jobs": jobs}, tested],
                ),
                patch.object(engines, "evidence", return_value="merge"),
                patch.object(engines, "download") as download,
            ):
                self.assertEqual(engines.recover(1, release), tested == release)
                self.assertEqual(download.call_count, 6 if tested == release else 0)

    def test_pipeline_only_reuse_requires_unchanged_package_and_native_steps(self):
        native = "\n  build-and-test:\n    runs-on: macos-15\n"
        tag = engines.subprocess.CompletedProcess([], 0, stdout="abc")
        for path in (
            "src/cli.ts",
            "pnpm-lock.yaml",
            "packaging/python/engine.patch",
            "tools/python/LICENSE",
            "package.json",
            "scripts/install-tools.mjs",
        ):
            with (
                self.subTest(path=path),
                patch.object(engines.subprocess, "run", return_value=tag),
                patch.object(
                    engines.subprocess, "check_output", return_value=path + "\0"
                ),
            ):
                self.assertIsNone(engines.pipeline_baseline())
        for job in (native, native.replace("macos-15", "other")):
            with (
                patch.object(engines.subprocess, "run", return_value=tag),
                patch.object(
                    engines.subprocess,
                    "check_output",
                    side_effect=[engines.WORKFLOW + "\0", native],
                ),
                patch.object(
                    engines.Path, "read_text", side_effect=['{"version":"1.2.3"}', job]
                ),
            ):
                self.assertEqual(
                    engines.pipeline_baseline(), "abc" if job == native else None
                )
