#!/usr/bin/env python3
"""Construit public/langue/fr.bin, les vecteurs de mots français de la recherche par le sens.

Source : vecteurs « Explosion fastText » du modèle spaCy fr_core_news_md 3.8 (Common Crawl et OSCAR), licence CC0.
Réduction : centrage, retrait des deux composantes dominantes (elles portent la fréquence des mots, pas leur sens), 128 dimensions, entiers sur 8 bits.
Usage : python3 scripts/build-vectors.py <low_words.npy> <low_rows.npy> <fichier vectors du modèle>
"""
import gzip, json, re, struct, sys, unicodedata
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np

DIMS = 128
words, rows, source = np.load(sys.argv[1], allow_pickle=True), np.load(sys.argv[2]), Path(sys.argv[3])
raw = np.load(source, allow_pickle=False).astype(np.float32)
strip = lambda s: ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn').replace('œ', 'oe').replace('æ', 'ae')
groups = defaultdict(list)
for w, r in zip(words, rows):
    w = str(w)
    if r < 0 or not re.fullmatch(r"[a-zà-öø-ÿœæ]{2,28}", w): continue
    groups[strip(w)].append((w, int(r)))
vocab = {}
for k, l in groups.items():
    n = Counter(r for _, r in l); best = max(n.values())
    accented = [r for w, r in l if w != k and n[r] == best]
    vocab[k] = accented[0] if accented else next(r for _, r in l if n[r] == best)
used = sorted(set(vocab.values())); index = {r: i for i, r in enumerate(used)}
m = raw[used]; m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9); m -= m.mean(0)
_, s, vt = np.linalg.svd(m, full_matrices=False)
low = m @ vt[2:2 + DIMS].T
low /= np.maximum(np.linalg.norm(low, axis=1, keepdims=True), 1e-9)
q = np.clip(np.round(low * 127 / np.abs(low).max()), -127, 127).astype(np.int8)
keys = sorted(vocab); body = bytearray(); prev = ''
for k in keys:
    n = 0
    while n < min(len(k), len(prev), 255) and k[n] == prev[n]: n += 1
    body += bytes([n]) + k[n:].encode('ascii') + b'\n'; prev = k
head = json.dumps({'version': 1, 'dims': DIMS, 'rows': len(used), 'words': len(keys), 'text': len(body), 'source': 'spaCy fr_core_news_md 3.8, vecteurs Explosion fastText', 'licence': 'CC0-1.0'}).encode()
head += b' ' * (-len(head) % 4)
blob = b'ADJV' + struct.pack('<I', len(head)) + head + bytes(body) + b'\0' * (-len(body) % 4) + np.array([index[vocab[k]] for k in keys], dtype='<u2').tobytes() + (b'\0\0' if len(keys) % 2 else b'') + q.tobytes()
out = Path(__file__).resolve().parent.parent / 'public/langue/fr.bin'
out.write_bytes(gzip.compress(blob, 9, mtime=0))
print(len(keys), 'mots', len(used), 'lignes', round(out.stat().st_size / 1e6, 2), 'Mo ; variance gardée', round(float((s[2:2 + DIMS] ** 2).sum() / (s ** 2).sum()), 3))
