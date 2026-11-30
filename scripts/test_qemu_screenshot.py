#!/usr/bin/env python3
"""Regression tests for QEMU framebuffer screenshot acceptance."""
import importlib.util
from pathlib import Path
import tempfile
import unittest

SOURCE = Path(__file__).with_name("validate-qemu-screenshot.py")
SPEC = importlib.util.spec_from_file_location("validate_qemu_screenshot", SOURCE)
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


def ppm(width, height, color):
    return f"P6\n{width} {height}\n255\n".encode() + bytes(color) * (width * height)


class QemuScreenshotTests(unittest.TestCase):
    def test_accepts_real_dark_desktop_frame(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "desktop.ppm"
            path.write_bytes(ppm(800, 600, (2, 6, 23)))
            result = module.inspect_screenshot(path)
            self.assertEqual((result["width"], result["height"]), (800, 600))
            self.assertEqual(result["visible_pixels"], 480000)

    def test_rejects_black_framebuffer(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "black.ppm"
            path.write_bytes(ppm(1280, 800, (0, 0, 0)))
            with self.assertRaisesRegex(ValueError, "screenshot is blank"):
                module.inspect_screenshot(path)

    def test_rejects_cursor_only_capture(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "cursor.ppm"
            pixels = bytearray(ppm(1280, 800, (0, 0, 0)))
            start = len(b"P6\n1280 800\n255\n")
            for index in range(120):
                offset = start + index * 3
                pixels[offset:offset + 3] = b"\xff\xff\xff"
            path.write_bytes(pixels)
            with self.assertRaisesRegex(ValueError, "screenshot is blank"):
                module.inspect_screenshot(path)

    def test_rejects_truncated_payload(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "truncated.ppm"
            path.write_bytes(b"P6\n800 600\n255\n" + b"\x00" * 12)
            with self.assertRaisesRegex(ValueError, "pixel payload"):
                module.inspect_screenshot(path)

    def test_rejects_small_capture(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "small.ppm"
            path.write_bytes(ppm(320, 200, (255, 255, 255)))
            with self.assertRaisesRegex(ValueError, "too small"):
                module.inspect_screenshot(path)


if __name__ == "__main__":
    unittest.main()
