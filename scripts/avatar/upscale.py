"""upscale.py — RealESRGAN x4 (BSD-3) on this PC, from D:\\Plajah Models\\upscale\\RealESRGAN_x4plus.pth.

    python -I scripts/avatar/upscale.py <in.png> <out.png>
or  from upscale import upscale4

The network is the standard RRDBNet (23 blocks, 64 features, growth 32) the weights were trained with.
"""
import os
import sys

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image

WEIGHTS = os.environ.get("REALESRGAN_WEIGHTS", r"D:\Plajah Models\upscale\RealESRGAN_x4plus.pth")


class RDB5(nn.Module):
    def __init__(self, nf=64, gc=32):
        super().__init__()
        self.conv1 = nn.Conv2d(nf, gc, 3, 1, 1)
        self.conv2 = nn.Conv2d(nf + gc, gc, 3, 1, 1)
        self.conv3 = nn.Conv2d(nf + 2 * gc, gc, 3, 1, 1)
        self.conv4 = nn.Conv2d(nf + 3 * gc, gc, 3, 1, 1)
        self.conv5 = nn.Conv2d(nf + 4 * gc, nf, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, True)

    def forward(self, x):
        x1 = self.lrelu(self.conv1(x))
        x2 = self.lrelu(self.conv2(torch.cat((x, x1), 1)))
        x3 = self.lrelu(self.conv3(torch.cat((x, x1, x2), 1)))
        x4 = self.lrelu(self.conv4(torch.cat((x, x1, x2, x3), 1)))
        x5 = self.conv5(torch.cat((x, x1, x2, x3, x4), 1))
        return x5 * 0.2 + x


class RRDB(nn.Module):
    def __init__(self, nf=64, gc=32):
        super().__init__()
        self.rdb1, self.rdb2, self.rdb3 = RDB5(nf, gc), RDB5(nf, gc), RDB5(nf, gc)

    def forward(self, x):
        return self.rdb3(self.rdb2(self.rdb1(x))) * 0.2 + x


class RRDBNet(nn.Module):
    def __init__(self, nb=23, nf=64, gc=32):
        super().__init__()
        self.conv_first = nn.Conv2d(3, nf, 3, 1, 1)
        self.body = nn.Sequential(*[RRDB(nf, gc) for _ in range(nb)])
        self.conv_body = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up1 = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up2 = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_hr = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_last = nn.Conv2d(nf, 3, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, True)

    def forward(self, x):
        feat = self.conv_first(x)
        feat = feat + self.conv_body(self.body(feat))
        feat = self.lrelu(self.conv_up1(F.interpolate(feat, scale_factor=2, mode="nearest")))
        feat = self.lrelu(self.conv_up2(F.interpolate(feat, scale_factor=2, mode="nearest")))
        return self.conv_last(self.lrelu(self.conv_hr(feat)))


_NET = None


def _net():
    global _NET
    if _NET is None:
        net = RRDBNet()
        sd = torch.load(WEIGHTS, map_location="cpu", weights_only=True)
        sd = sd.get("params_ema", sd.get("params", sd))
        net.load_state_dict(sd, strict=True)
        _NET = net.eval().to("cuda" if torch.cuda.is_available() else "cpu").half() if torch.cuda.is_available() else net.eval()
    return _NET


@torch.no_grad()
def upscale4(img: Image.Image) -> Image.Image:
    rgb = img.convert("RGB")
    x = torch.from_numpy(np.asarray(rgb).astype(np.float32) / 255).permute(2, 0, 1)[None]
    net = _net()
    dev = next(net.parameters())
    y = net(x.to(dev.device, dev.dtype)).float().clamp(0, 1)[0].permute(1, 2, 0).cpu().numpy()
    out = Image.fromarray((y * 255 + 0.5).astype(np.uint8))
    if img.mode == "RGBA":
        out.putalpha(img.getchannel("A").resize(out.size, Image.LANCZOS))
    return out


if __name__ == "__main__":
    upscale4(Image.open(sys.argv[1])).save(sys.argv[2])
    print("ok", sys.argv[2])
