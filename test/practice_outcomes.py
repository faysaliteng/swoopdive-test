"""Local negative controls for practice/outcomes.py and its independent readers."""
import math
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "practice"))
import independent_readers as readers
import outcomes


class Recovery(unittest.TestCase):
    def test_dialog(self):
        calls = []
        def reacquire():
            calls.append("dialog")
            return True
        def inspect():
            calls.append("verify")
            return "present"
        self.assertEqual(outcomes.recover("missing-dialog", inspect,
                                        reacquire=reacquire), "verified")
        self.assertEqual(calls, ["dialog", "verify"])
        self.assertEqual(outcomes.recover("missing-dialog", inspect,
                                        reacquire=lambda: False), "blocked")
        self.assertEqual(calls, ["dialog", "verify"])

    def test_ignored_edit_verified_before_and_after(self):
        with tempfile.TemporaryDirectory() as root:
            draft = Path(root) / "draft"
            draft.write_text("old")
            inspect = Mock(side_effect=lambda: "present" if draft.read_text() == "new" else "absent")
            redraft = Mock(side_effect=lambda: draft.write_text("new"))
            self.assertEqual(outcomes.recover("ignored", inspect, redraft=redraft), "recovered")
            self.assertEqual(inspect.call_count, 2)
            self.assertEqual(outcomes.recover("ignored", inspect, redraft=redraft), "verified")
            redraft.assert_called_once()

    def test_ignored_retry_is_bounded(self):
        redraft = Mock()
        self.assertEqual(outcomes.recover("ignored", lambda: "absent", redraft=redraft), "needs-review")
        redraft.assert_called_once()

    def test_external_and_uncertain_never_repeat(self):
        for status, external, seen in [("ignored", True, "absent"), ("uncertain", True, "unknown"),
                                       ("ignored", False, "unknown"), ("uncertain", False, "absent")]:
            inspect, redraft = Mock(return_value=seen), Mock()
            self.assertEqual(outcomes.recover(status, inspect, redraft=redraft,
                                             external=external), "needs-review")
            inspect.assert_called_once()
            redraft.assert_not_called()


class Detection(unittest.TestCase):
    def test_bad_audio(self):
        for frequency in (0, 120, 1100):
            pcm = [int(4095 * math.sin(2 * math.pi * i * frequency / 8000)) for i in range(8000)]
            with self.assertRaisesRegex(ValueError, "test tone"):
                readers.tone(pcm, 8000)
        with self.assertRaisesRegex(ValueError, "duration"):
            readers.tone([0] * 7999, 8000)

    def test_empty_formula_cache_is_not_recalculation(self):
        with tempfile.TemporaryDirectory() as root:
            src, dst = (Path(root) / (x + ".xlsx") for x in ("source", "edited"))
            outcomes.sheet(src, dst)
            with patch.object(readers, "office", return_value=(src, dst)):
                with self.assertRaisesRegex(ValueError, "recalculation"):
                    readers.xlsx(src, dst)

    def test_text_outside_title_box(self):
        import fitz
        with tempfile.TemporaryDirectory() as root:
            pdf = Path(root) / "broken.pdf"
            with fitz.open() as doc:
                doc.new_page().insert_text((420, 100), "Quarterly totals")
                doc.save(pdf)
            with patch.object(readers, "office", return_value=[pdf]):
                with self.assertRaisesRegex(ValueError, "slide shape"):
                    readers.pptx(None, None)


if __name__ == "__main__":
    unittest.main()
