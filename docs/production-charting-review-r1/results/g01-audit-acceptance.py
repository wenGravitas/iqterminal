#!/usr/bin/env python3
"""Recheck G01 source/recorded evidence; --live adds read-only staging checks."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import urllib.request

parser = argparse.ArgumentParser()
parser.add_argument('--live', action='store_true')
args = parser.parse_args()
here = Path(__file__).resolve().parent
repo = here.parents[2]
evidence = here / 'g01-evidence'
load = lambda name: json.loads((evidence / name).read_text())
manifest = json.loads((here / 'g01-release-manifest.json').read_text())
subprocess.run(['python3', str(here / 'g01-verify-manifest.py')], check=True)
release = load('g01-deployed-release.json')
deployment = load('g01-deployment-state.json')
browser = json.loads(gzip.decompress((evidence / 'g01-staging-browser.json.gz').read_bytes()))
matrix = load('g01-staging-matrix.json')
oracle = load('g01-independent-oracle.json')
reads = load('g01-read-scope.json')
assert release['releaseId'] == deployment['releaseId'] == manifest['candidateDeployment']['releaseId']
assert release['frontend']['commit'] == manifest['frontend']['releaseCommit']
assert release['backend']['commit'] == manifest['backend']['releaseCommit']
assert browser['status'] == matrix['status'] == oracle['status'] == 'passed'
assert browser['release']['releaseId'] == release['releaseId']
assert browser['assetHashesVerified'] == release['assets']['files'] == 72
assert browser['diagnosticGlobalPresent'] is False
assert browser['errors'] == []
assert release['configuration']['diagnostics'] is False
assert len(oracle['samples']) == 3 and oracle['rawRecords'] == 47
assert reads['directRawReadTotal'] == 72
assert reads['materializerLogicalExecutionReadUpperBound'] == 179188 < 250000
assert all(case['crossDetailOverlappingIds'] > 0 for case in matrix['cases'] if 'crossDetailOverlappingIds' in case)
assert {case['version'] for case in matrix['cases'] if 'version' in case} == {4, 5, 6}
assert matrix['oldClientNewServer'].startswith('actual pre-G01 decoder')
for role, path in [('frontend', repo), ('backend', repo.parent / 'iqterminal-server')]:
    subprocess.run(['git', '-C', str(path), 'diff', '--exit-code', manifest[role]['featureCommit'], manifest[role]['releaseCommit'], '--', 'src', 'scripts', 'tests', 'package.json', 'pnpm-lock.yaml', 'package-lock.json'], check=True)

if args.live:
    origin = deployment['loopbackUrl'].rstrip('/')
    with urllib.request.urlopen(origin + '/__staging/release.json', timeout=10) as response:
        served = json.load(response)['release']
    assert served == release
    for item in release['assets']['sha256']:
        with urllib.request.urlopen(origin + '/' + item['path'], timeout=10) as response:
            data = response.read()
        assert len(data) == item['bytes'] and hashlib.sha256(data).hexdigest() == item['sha256']
    for row in deployment['containers']:
        current = json.loads(subprocess.check_output(['docker', 'inspect', row['name']]))[0]
        assert current['Image'] == row['imageId']
        if '-g01-rollback-' in row['name']:
            assert current['State']['Status'] == 'exited'
        else:
            assert current['State']['Status'] == 'running'
            if row['health']:
                assert current['State']['Health']['Status'] == 'healthy'
    for market in ['perpetual', 'spot']:
        url = origin + '/market-data/v2/history/aggregation/capabilities?market=' + market + '&capabilityVersion=2'
        with urllib.request.urlopen(url, timeout=10) as response:
            capability = json.load(response)
        assert capability['version'] == 2 and 'session-vwap' in capability['details']
print('G01 source pair and acceptance evidence verified' + ('; live immutable assets/runtime/capabilities verified' if args.live else ''))
print('Scope: bounded charting contract baseline, not complete history or performance qualification.')
