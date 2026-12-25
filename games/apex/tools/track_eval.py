"""Quasi-steady lap of a GT car round a closed line: corner speeds, where it brakes, where a car can pass. evaluate(xz, y, bank) -> dict.
    python tools/track_eval.py            every course in district_roads.json and track_roads.json"""
import json, math, os, sys
import numpy as np
from scipy.ndimage import gaussian_filter1d
G = 9.81
def resample(P, step=4.0):
    P = np.asarray(P, float); Q = np.vstack([P, P[:1]]); s = np.r_[0, np.cumsum(np.hypot(*np.diff(Q[:, :2], axis=0).T))]; n = int(s[-1] / step); si = np.arange(n) * s[-1] / n
    return np.c_[[np.interp(si, s, Q[:, k]) for k in range(Q.shape[1])]].T, s[-1] / n
def evaluate(xz, y=None, bank=None, half=6.2):
    P, st = resample(np.c_[np.asarray(xz, float)[:, :2], y if y is not None else np.zeros(len(xz))]); n = len(P)
    x, z = P[:, 0], P[:, 1]; d1x, d1z = np.gradient(np.r_[x[-9:], x, x[:9]])[9:-9] / st, np.gradient(np.r_[z[-9:], z, z[:9]])[9:-9] / st
    hd = np.unwrap(np.arctan2(d1z, d1x)); k = gaussian_filter1d(np.gradient(np.r_[hd[-9:] - (hd[-1] - hd[0] - 0), hd, hd[:9]])[9:-9] / st, 2, mode="wrap")
    dh = np.angle(np.exp(1j * (np.roll(hd, -1) - np.roll(hd, 1)))) / (2 * st); k = gaussian_filter1d(dh, 2, mode="wrap")
    # the racing line opens a corner out over the road's width: R' = R + w (1 / (1 - cos(a/2)) - 1), a = the corner's whole angle, capped at 3x
    R = 1 / np.maximum(np.abs(k), 1e-5); turn = np.abs(gaussian_filter1d(dh, 6, mode="wrap")) * 90; a = np.clip(turn, .15, 2.6); w = 2 * (half - 1.1) * .8
    R = np.minimum(R * 2.6, R + w * (1 / (1 - np.cos(a / 2)) - 1) * .5)
    gr = np.gradient(np.r_[P[-3:, 2], P[:, 2], P[:3, 2]])[3:-3] / st; vlim = np.minimum(88, np.sqrt(1.32 * G * R / np.maximum(.35, 1 - R * 1.32 * 0.00009 * G)))
    v = vlim.copy()
    for _ in range(3):
        for i in range(2 * n):
            a_, b = i % n, (i + 1) % n; u = v[a_]; lat = u * u / R[a_] / (1.32 * G); f = math.sqrt(max(0, 1 - lat * lat)); acc = min(8.2 * f, 330 / max(u, 8) * .92) - .00062 * u * u - G * gr[a_]
            v[b] = min(v[b], math.sqrt(max(16, u * u + 2 * acc * st)))
        for i in range(2 * n, 0, -1):
            a_, b = i % n, (i - 1) % n; u = v[a_]; lat = u * u / R[b] / (1.32 * G); f = math.sqrt(max(.05, 1 - lat * lat)); v[b] = min(v[b], math.sqrt(u * u + 2 * (12.5 * f + .0006 * u * u + G * gr[b]) * st))
    t = st / v; kmh = v * 3.6; dv = np.roll(v, -1) - v
    # braking zones: a run of deceleration; an overtaking zone loses 70 km/h or more after 250 m flat out
    zones, i0 = [], int(np.argmax(v)); i = 0
    while i < n:
        j = (i0 + i) % n
        if dv[j] < -.05:
            m = i
            while m < n + 60 and (dv[(i0 + m) % n] < -.02 or dv[(i0 + m + 2) % n] < -.05): m += 1
            e = (i0 + m) % n; drop = kmh[j] - kmh[e]
            if drop > 18: zones.append((round(kmh[j]), round(kmh[e]), round(P[e, 0]), round(P[e, 1]), int(((e - 0) % n) * st)))
            i = m
        i += 1
    zones.sort(key=lambda q: q[4])
    return {"km": round(n * st / 1000, 2), "lap": round(float(t.sum()), 1), "avg": round(n * st / t.sum() * 3.6), "top": round(kmh.max()), "slow": round(kmh.min()), "minR": round(float(1 / np.abs(k).max())), "flat%": round(100 * float((dv > -.02).mean())),
            "climb": round(float(np.clip(np.diff(P[:, 2]), 0, None).sum())), "range": round(float(np.ptp(P[:, 2]))), "grade%": round(100 * float(np.abs(gr).max()), 1), "pass": sum(a - b >= 70 for a, b, *_ in zones), "zones": zones}
if __name__ == "__main__":
    R = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "public", "games", "apex", "region")
    for f in ("district_roads.json", "track_roads.json"):
        if not os.path.exists(os.path.join(R, f)): continue
        for c in json.load(open(os.path.join(R, f)))["courses"]:
            P = np.array(c["xz"], float); Q, st = resample(P, 4.0); Q = np.c_[[gaussian_filter1d(Q[:, k], c["radius"] / 4 * .55 if c.get("kind") != "track" else .1, mode="wrap") for k in range(3)]].T
            r = evaluate(Q[:, :2], Q[:, 2], half=c.get("half", 6.2)); print(c["id"], {k: v for k, v in r.items() if k != "zones"}); print("    ", " | ".join(f"{a}>{b} @{x},{z}" for a, b, x, z, _ in r["zones"]))
