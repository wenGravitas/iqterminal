"""Negative controls for a captured G06b mirror trace."""

import json
from pathlib import Path
import runpy
import sys
import unittest

verify = runpy.run_path(str(Path(__file__).with_name("verify-durable-live.py")))["verify"]


class Verification(unittest.TestCase):
    def setUp(self):
        self.raw = json.loads((root / "input.json").read_bytes())
        self.data = json.loads((root / "mirror.json").read_bytes())

    def rejected(self):
        with self.assertRaises(AssertionError):
            verify(self.raw, self.data, "mirror")

    def test_control(self):
        self.assertEqual(verify(self.raw, self.data, "mirror")["rows"], 664)

    def test_side(self):
        self.data["inputs"][0]["side"] = "buy" if self.raw[0]["m"] else "sell"
        self.rejected()

    def test_intermediate_delta(self):
        self.data["frames"][0][3][0]["quoteDelta"] = "999999999"
        self.rejected()

    def test_missing_ack(self):
        self.data["acknowledgements"].pop()
        self.data["mirrorMs"].pop()
        self.rejected()

    def test_predurable_send(self):
        first = self.data["points"][0]
        first[3] = first[2] - 1
        self.rejected()


if __name__ == "__main__":
    root = Path(sys.argv.pop(1))
    unittest.main()
