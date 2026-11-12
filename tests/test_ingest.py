"""Tests for filename parsing, JPEG trailer trimming, decoding and the slot gap rule."""

from datetime import datetime

import cv2
import numpy as np

from pipeline.ingest import (
    cluster_rounds,
    decode_bytes,
    is_truncated_jpeg,
    missing_between,
    parse_filename,
    sniff_format,
    trim_jpeg,
)

HTML = b"<html><body>gateway error</body></html>" * 15


def _jpeg() -> bytes:
    img = np.full((24, 32, 3), 120, dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return buf.tobytes()


def _png() -> bytes:
    ok, buf = cv2.imencode(".png", np.full((10, 20, 3), 255, dtype=np.uint8))
    assert ok
    return buf.tobytes()


def test_parse_filename_basic():
    name = "915_TF-KS-01-วงเวียนใหญ่_วงเวียนใหญ่_20260825_061505.jpg"
    cam, ts = parse_filename(name)
    assert cam == "915"
    assert ts == datetime(2026, 8, 25, 6, 15, 5)


def test_parse_filename_underscores_in_location():
    cam, ts = parse_filename("12_a_b_c_d_20260831_205959.jpg")
    assert cam == "12"
    assert ts == datetime(2026, 8, 31, 20, 59, 59)


def test_parse_filename_rejects_garbage():
    assert parse_filename("readme.txt") is None
    assert parse_filename("1_loc_det_20261340_061505.jpg") is None  # invalid date


def test_sniff_format():
    assert sniff_format(_jpeg()) == "jpeg"
    assert sniff_format(_png()) == "png"
    assert sniff_format(b"<html>") == "unknown"


def test_trim_jpeg_removes_trailer():
    data = _jpeg()
    trimmed, had = trim_jpeg(data + HTML)
    assert had is True
    assert trimmed == data
    trimmed, had = trim_jpeg(data)
    assert had is False and trimmed == data


def test_decode_jpeg_with_html_trailer():
    img, fmt, trailer, err = decode_bytes(_jpeg() + HTML)
    assert err is None and fmt == "jpeg" and trailer is True
    assert img.shape[:2] == (24, 32)


def test_decode_png_named_jpg():
    img, fmt, trailer, err = decode_bytes(_png())
    assert err is None and fmt == "png" and trailer is False
    assert img.shape[:2] == (10, 20)


def test_decode_unknown_and_truncated():
    assert decode_bytes(b"<html>nope</html>")[3] == "unknown magic bytes"
    img, fmt, _, err = decode_bytes(_jpeg()[:20])
    assert img is None and fmt == "jpeg" and err == "decode failed"


def test_cluster_rounds_gap():
    t0 = datetime(2026, 8, 25, 6, 0, 0)
    secs = [0, 30, 80, 300, 330, 600]
    times = [datetime.fromtimestamp(t0.timestamp() + s) for s in secs]
    assert cluster_rounds(times, 100) == [0, 0, 0, 1, 1, 2]
    # unsorted input keeps alignment
    assert cluster_rounds(times[::-1], 100) == [2, 1, 1, 0, 0, 0]


def test_missing_between_slot_rule():
    assert missing_between(600) == 0
    assert missing_between(660) == 0
    assert missing_between(900) == 0  # +5 min phase shift, not a lost frame
    assert missing_between(1049) == 0
    assert missing_between(1200) == 1
    assert missing_between(1800) == 2


def test_is_truncated_jpeg():
    assert is_truncated_jpeg(_jpeg()[:-2]) is True
    assert is_truncated_jpeg(_jpeg() + HTML) is False
    assert is_truncated_jpeg(_png()) is False
