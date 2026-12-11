#!/usr/bin/env python3
"""Verify G01's committed source pair without modifying either checkout."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

here = Path(__file__).resolve().parent
manifest = json.loads((here / 'g01-release-manifest.json').read_text())
frontend = Path(sys.argv[1]) if len(sys.argv) > 1 else here.parents[2]
backend = Path(sys.argv[2]) if len(sys.argv) > 2 else frontend.parent / 'iqterminal-server'


def blob(repo, commit, path):
    return subprocess.check_output(['git', '-C', str(repo), 'show', f'{commit}:{path}'])


digest = hashlib.sha256()
for name in manifest['sharedContract']['canonicalFiles']:
    source = blob(frontend, manifest['frontend']['featureCommit'], f'src/aggregation/{name}')
    target = blob(backend, manifest['backend']['featureCommit'], f'src/shared/aggregation/{name}')
    expected = re.sub(rb"from '(\./[^']+)'", lambda match: b"from '" + match[1] + b".ts'", source)
    if expected != target:
        raise SystemExit(f'Contract differs: {name}')
    digest.update(name.encode() + b'\0')
    digest.update(source)
if digest.hexdigest() != manifest['sharedContract']['sha256']:
    raise SystemExit('Shared contract digest differs')
for role, repo in [('frontend', frontend), ('backend', backend)]:
    commit = manifest[role]['featureCommit']
    subprocess.run(['git', '-C', str(repo), 'cat-file', '-e', f'{commit}^{{commit}}'], check=True)
    print(f'{role}: {commit}')
print(f'Contract matches: {digest.hexdigest()}')
print('Source verification only; staging acceptance remains separate.')
