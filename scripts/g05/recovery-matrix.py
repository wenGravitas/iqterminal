"""Run from the server checkout with Node 22 and tsx. Requires isolated fault-test approval."""
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys

if not __debug__:
    raise SystemExit("Assertions required")
wide, root = map(lambda arg: Path(arg).resolve(strict=True), sys.argv[1:])
assert root != wide and root not in wide.parents and wide not in root.parents
os.umask(0o077)
receipt = json.loads((wide / "create.json").read_bytes())
source = wide / "products" / ("formation-v1-" + receipt["product"])
manifest = json.loads((source / ("object-" + receipt["manifest"])).read_bytes())
omit = {"commit-65", "object-" + receipt["manifest"], "object-" + manifest["checkpoint"]["hash"]}
omit.update("object-" + s["object"]["hash"] for s in manifest["segments"] if s["sourceCut"] == receipt["cursor"])
assert len(omit) == 5 and receipt["revision"] == 65
cases = ("data-before", "data-partial", "data-written", "data-synced", "manifest-linked",
         "manifest-durable", "commit-partial", "commit-synced", "commit-linked", "commit-durable")


def guard():
    subprocess.run([sys.executable, root / "health.py"], check=True)
    used = sum(p.stat().st_blocks * 512 for p in root.rglob("*"))
    assert used <= 512 * 1024**2 and shutil.disk_usage(root).free >= 50 * 1024**3 + 512 * 1024**2
    return used


for case in cases:
    assert guard() + 52 * 1024**2 <= 512 * 1024**2
    copy = root / case
    copy.mkdir(mode=0o700)
    target = copy / source.name
    target.mkdir(mode=0o700)
    for path in source.iterdir():
        if path.name not in omit:
            shutil.copyfile(path, target / path.name)
    cmd = ["node", "--import", "tsx", Path(__file__).with_name("recovery-probe.mts").resolve(),
           Path.cwd(), wide, copy]
    result = subprocess.run([*cmd, case], timeout=45)
    assert result.returncode == -signal.SIGKILL, case
    published = case in ("commit-linked", "commit-durable")
    recovered = json.loads(subprocess.check_output([*cmd, "recover", "published" if published else "pending"], timeout=45))
    for path in source.iterdir():
        assert path.read_bytes() == (target / path.name).read_bytes(), path.name
    print(json.dumps(dict(case=case, **recovered, allocatedBytes=guard())), flush=True)
