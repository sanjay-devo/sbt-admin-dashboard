#!/usr/bin/env python3
"""Bytes the browser must download before first paint: files referenced by dist/index.html (entry + modulepreloads + css)."""
import gzip, os, re, sys
dist = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'dist')
html = open(os.path.join(dist, 'index.html')).read()
files = sorted(set(re.findall(r'assets/[^"]+\.(?:js|css)', html)))
raw = sum(os.path.getsize(os.path.join(dist, f)) for f in files)
gz = sum(len(gzip.compress(open(os.path.join(dist, f), 'rb').read(), 9)) for f in files)
allraw = sum(os.path.getsize(os.path.join(dist, 'assets', f)) for f in os.listdir(os.path.join(dist, 'assets')) if f.endswith('.js'))
print(f'initial files: {", ".join(files)}')
print(f'initial raw {raw/1024:.1f} KB, gzip {gz/1024:.1f} KB; all JS raw {allraw/1024:.1f} KB')
