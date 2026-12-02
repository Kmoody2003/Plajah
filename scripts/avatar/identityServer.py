"""identityServer.py — DEVELOPMENT-ONLY identity scoring service for the look fitter (127.0.0.1:51130).

    python -P scripts/avatar/identityServer.py

POST /identity {look, image: dataURL}  →  {cos}: ArcFace cosine between the rendered avatar face and the look's
reference face (heads/<look>-face.png). Uses the non-commercial InsightFace weights in D:\\Plajah Models\\dev-only:
a measuring tool on this PC only, never shipped.
"""
import base64
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import faceScore as fs  # noqa: E402  (loads the models; its scoring pass runs only as a script)

_refs: dict = {}


def ref(look):
    if look not in _refs:
        img = fs.load(os.path.join(fs.HEADS, f"{look}-face.png"))
        _refs[look] = fs.embed(img) if img is not None else None
    return _refs[look]


class H(BaseHTTPRequestHandler):
    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self._send(204, {})

    def do_POST(self):
        try:
            n = int(self.headers.get("content-length", 0))
            req = json.loads(self.rfile.read(n))
            b = base64.b64decode(req["image"].split(",", 1)[-1])
            rgb = cv2.cvtColor(cv2.imdecode(np.frombuffer(b, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
            r = ref(req["look"])
            e = fs.embed(rgb)
            if r is None or e is None:
                return self._send(200, {"cos": None, "why": "no reference" if r is None else "no face"})
            self._send(200, {"cos": float(e @ r)})
        except Exception as ex:  # noqa: BLE001
            self._send(500, {"error": str(ex)})

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print("identity server on 127.0.0.1:51130 (dev only)")
    ThreadingHTTPServer(("127.0.0.1", 51130), H).serve_forever()
