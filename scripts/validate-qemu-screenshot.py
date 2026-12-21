#!/usr/bin/env python3
"""Reject QEMU boot captures that contain only a blank framebuffer/cursor."""
from __future__ import annotations

import argparse
import math
from pathlib import Path


def parse_ppm(data: bytes) -> tuple[int, int, bytes]:
    """Parse the binary P6 PPM subset emitted by QEMU's screendump command."""
    position = 0

    def token() -> bytes:
        nonlocal position
        while position < len(data):
            if data[position] in b" \t\r\n\v\f":
                position += 1
                continue
            if data[position] == ord("#"):
                newline = data.find(b"\n", position)
                if newline < 0:
                    raise ValueError("unterminated PPM comment")
                position = newline + 1
                continue
            break
        start = position
        while position < len(data) and data[position] not in b" \t\r\n\v\f#":
            position += 1
        if start == position:
            raise ValueError("missing PPM header token")
        return data[start:position]

    if token() != b"P6":
        raise ValueError("QEMU screenshot is not a binary P6 PPM image")
    try:
        width = int(token())
        height = int(token())
        maximum = int(token())
    except ValueError as error:
        raise ValueError("invalid PPM dimensions or color range") from error
    if width <= 0 or height <= 0 or maximum != 255:
        raise ValueError("unsupported PPM dimensions or max color value")
    if position >= len(data) or data[position] not in b" \t\r\n\v\f":
        raise ValueError("PPM header has no pixel-data separator")
    if data[position:position + 2] == b"\r\n":
        position += 2
    else:
        position += 1
    pixels = data[position:]
    expected = width * height * 3
    if len(pixels) != expected:
        raise ValueError(f"PPM pixel payload has {len(pixels)} bytes; expected {expected}")
    return width, height, pixels


def inspect_screenshot(path: Path, *, min_width: int = 640, min_height: int = 480,
                       minimum_visible_ratio: float = 0.001,
                       channel_threshold: int = 8) -> dict[str, int | float]:
    width, height, pixels = parse_ppm(path.read_bytes())
    if width < min_width or height < min_height:
        raise ValueError(f"screenshot is too small: {width}x{height}")
    total = width * height
    visible = sum(
        1 for offset in range(0, len(pixels), 3)
        if max(pixels[offset], pixels[offset + 1], pixels[offset + 2]) > channel_threshold
    )
    minimum = max(1000, math.ceil(total * minimum_visible_ratio))
    ratio = visible / total
    if visible < minimum:
        raise ValueError(
            f"screenshot is blank: only {visible}/{total} pixels exceed channel threshold "
            f"{channel_threshold} (need at least {minimum})"
        )
    return {"width": width, "height": height, "visible_pixels": visible,
            "total_pixels": total, "visible_ratio": ratio}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("screenshot", type=Path)
    args = parser.parse_args()
    try:
        result = inspect_screenshot(args.screenshot)
    except (OSError, ValueError) as error:
        print(f"FAIL: {error}")
        return 1
    print("PASS: rendered desktop pixels verified " + " ".join(
        f"{key}={value}" for key, value in result.items()
    ))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
