import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from live_x_smoke import install_candidate


class CandidateInstallTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.profile = Path(temp.name) / "profile"
        self.extension = self.profile / "guardrail-candidate"
        self.extension.mkdir(parents=True)
        self.existing = self.extension / "manifest.json"
        self.candidate = Path(temp.name) / "candidate.zip"

    def prepare(self, previous, incoming="Aire"):
        self.existing.write_text(json.dumps({"name": previous, "manifest_version": 3}))
        with ZipFile(self.candidate, "w") as archive:
            archive.writestr("manifest.json", json.dumps({"name": incoming, "manifest_version": 3}))
            archive.writestr("content.js", "new build")

    def test_upgrades_old_and_current_names_in_place_without_resetting_profile(self):
        marker = self.profile / "profile-marker"
        marker.write_text("retained")
        for name in ("Attention Guardrail", "Aire"):
            with self.subTest(name=name):
                self.prepare(name)
                (self.extension / "obsolete.js").touch()
                self.assertEqual(install_candidate(self.profile, self.candidate), self.extension)
                self.assertEqual(marker.read_text(), "retained")
                self.assertFalse((self.extension / "obsolete.js").exists())
                self.assertEqual((self.extension / "content.js").read_text(), "new build")
                self.assertEqual(json.loads(self.existing.read_text())["name"], "Aire")

    def test_rejects_an_unrelated_install_or_old_incoming_zip_before_removal(self):
        for previous, incoming in (("Other", "Aire"), ("Aire", "Attention Guardrail")):
            with self.subTest(previous=previous, incoming=incoming):
                self.prepare(previous, incoming)
                with self.assertRaises(ValueError):
                    install_candidate(self.profile, self.candidate)
                self.assertEqual(json.loads(self.existing.read_text())["name"], previous)
                self.assertFalse((self.extension / "content.js").exists())
