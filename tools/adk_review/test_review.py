"""Exercise the real ADK runner with scripted responses and disposable repositories."""
import asyncio
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import review as r


class HarnessTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        for ctx in [patch.object(r, "ROOT", root), patch.object(r, "RUNS", root / "runs")]:
            ctx.start()
            self.addCleanup(ctx.stop)
        r.git("init", "-q")
        self.path = "src/add.ts"
        self.file = root / self.path
        self.file.parent.mkdir()
        self.file.write_text("const add = a+b;\n")
        r.git("add", self.path)
        r.git("-c", "user.name=Tester", "-c", "user.email=test@example.invalid",
              "commit", "--no-verify", "-qm", "fixture")
        self.file.write_text("const add = a-b;\n")

    def test_scope(self):
        (r.ROOT / ".env").write_text("excluded")
        (r.ROOT / "src/new.ts").write_text("untracked")
        (r.ROOT / "src/link.ts").symlink_to(r.ROOT / ".env")
        r.git("add", self.path)
        self.file.write_text("const add = a-b; // unstaged\n")
        data, excluded = r.snapshot("HEAD", [], [])
        self.assertEqual(set(data["files"]), {self.path, "src/new.ts"})
        self.assertIn("unstaged", data["diff"])
        self.assertIn(".env", excluded)
        self.assertIn("src/link.ts", excluded)

    def test_edit_validation(self):
        for path, before in [("../src/add.ts", "a-b"), (self.path, "missing"), (self.path, "a")]:
            with self.assertRaises(ValueError):
                r.make_patch({self.path: self.file.read_text()},
                             [r.Edit(path=path, before=before, after="b")])

    def test_review_fix_verify(self):
        original = r.run_graph
        finding = r.Finding(severity="high", path=self.path, line=1, problem="wrong sum",
                            evidence="uses subtraction", regression_test="add 1 and 2")
        fixtures = dict(review=r.Review(findings=[finding], unverified=[]),
                        fix=r.Proposal(reason="sum", edits=[
                            r.Edit(path=self.path, before="a-b", after="a+b")]),
                        verify=r.Verdict(status="fixed", evidence="sum", remaining=[]))

        async def offline(mode, payload):
            return await original(mode, payload, fixtures[mode])

        def invoke(*args):
            with patch.object(sys, "argv", ["review.py", *args, "--send"]):
                return asyncio.run(r.main())

        with patch.dict(os.environ, GOOGLE_API_KEY="fixture"), patch.object(r, "run_graph", offline):
            invoke("review")
            invoke("fix", "1")
            self.assertIn("a-b", self.file.read_text())
            proposal = next(r.RUNS.glob("*.patch"))
            subprocess.run(["git", "apply", str(proposal)], cwd=r.ROOT, check=True)
            self.assertIn("a+b", self.file.read_text())
            with self.assertRaises(SystemExit):
                invoke("fix", "1")
            with patch.object(r, "checks", return_value={"jest": 1}):
                self.assertEqual(invoke("verify", "1"), 1)
            with patch.object(r, "checks", return_value={"jest": 0}):
                self.assertEqual(invoke("verify", "1"), 0)


if __name__ == "__main__":
    unittest.main()
