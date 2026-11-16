"""Pure-logic tests for pipeline.detect_resolution (fake models, no GPU, no optional deps)."""

import hashlib
import io
from types import SimpleNamespace

import numpy as np
import pytest

from pipeline import detect_resolution as D


def test_configs_are_the_fixed_five():
    assert list(D.CONFIGS) == ["yolo26m-up2-1280", "yolo26x-up2-1280", "yolo26m-sr4",
                               "yoloworld-l", "owlv2-base"]


def test_prompt_to_coco_maps_prompt_order_to_coco_ids():
    assert D.PROMPTS == ["car", "motorcycle", "bus", "truck", "person", "bicycle"]
    assert D.prompt_to_coco(np.array([0, 1, 2, 3, 4, 5])).tolist() == [2, 3, 5, 7, 0, 1]


def test_upscale_and_rescale_round_trip():
    img = np.zeros((288, 352, 3), np.uint8)
    big = D.upscale_lanczos(img, 2)
    assert big.shape == (576, 704, 3)
    b = D.rescale_boxes(np.array([[100.0, 200.0, 300.0, 400.0]]), 2, 2)
    assert b.tolist() == [[50.0, 100.0, 150.0, 200.0]]


class _T:
    def __init__(self, a):
        self.a = np.asarray(a)

    def cpu(self):
        return self

    def numpy(self):
        return self.a


class _FakeYolo:
    def __init__(self):
        self.seen = []

    def predict(self, imgs, **kw):
        self.seen.append((imgs[0].shape, kw["imgsz"]))
        # one motorcycle box in upscaled coordinates
        return [SimpleNamespace(boxes=SimpleNamespace(
            cls=_T([3]), conf=_T([0.8]), xyxy=_T([[100.0, 80.0, 140.0, 120.0]]))) for _ in imgs]


def test_yolo_predict_fn_returns_original_coordinates():
    m = _FakeYolo()
    out = D.yolo_predict_fn(1280, scale=2)(m, [np.zeros((288, 352, 3), np.uint8)])
    assert m.seen == [((576, 704, 3), 1280)]
    cls, conf, xyxy = out[0]
    assert cls.tolist() == [3] and np.isclose(conf[0], 0.8)
    assert xyxy.tolist() == [[50.0, 40.0, 70.0, 60.0]]


def test_yolo_predict_fn_custom_enhance_factor_from_shapes():
    m = _FakeYolo()
    enh = lambda im: D.upscale_lanczos(im, 4)
    out = D.yolo_predict_fn(1280, enhance=enh)(m, [np.zeros((288, 352, 3), np.uint8)])
    assert out[0][2].tolist() == [[25.0, 20.0, 35.0, 30.0]]


def test_owl_outputs_floor_nms_and_class_mapping():
    boxes = np.array([[0, 0, 10, 10], [1, 1, 10, 10], [50, 50, 60, 60], [0, 0, 5, 5]], np.float32)
    scores = np.array([0.9, 0.5, 0.4, 0.05], np.float32)
    labels = np.array([1, 1, 0, 0])  # motorcycle x2 (overlap), car, below floor
    c, p, b = D.owl_outputs(boxes, scores, labels, floor=0.10)
    assert sorted(c.tolist()) == [2, 3]
    assert len(b) == 2 and np.isclose(p[c == 3][0], 0.9)


def test_owl_outputs_empty():
    c, p, b = D.owl_outputs(np.zeros((0, 4)), np.zeros(0), np.zeros(0, int), floor=0.10)
    assert len(c) == len(p) == len(b) == 0


def test_owl_outputs_clips_boxes_to_frame():
    boxes = np.array([[-5.0, -2.0, 360.0, 300.0]], np.float32)
    _c, _p, b = D.owl_outputs(boxes, np.array([0.9], np.float32), np.array([0]), 0.10,
                              frame_wh=(352, 288))
    assert b.tolist() == [[0.0, 0.0, 352.0, 288.0]]


def test_esrgan_download_verifies_sha_and_is_atomic(tmp_path, monkeypatch):
    payload = b"fake weights"

    class _Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    seen = {}

    def fake_urlopen(url, timeout=None):
        seen["timeout"] = timeout
        return _Resp(payload)

    monkeypatch.setattr(D.urllib.request, "urlopen", fake_urlopen)
    good = hashlib.sha256(payload).hexdigest()
    p = D.esrgan_weights("http://x", good, tmp_path)
    assert p.read_bytes() == payload and not list(tmp_path.glob("*.part"))
    assert seen["timeout"] == D.DOWNLOAD_TIMEOUT_S
    assert D.esrgan_weights("http://x", good, tmp_path) == p  # cached and verified
    p.unlink()
    with pytest.raises(RuntimeError, match="SHA256 mismatch"):
        D.esrgan_weights("http://x", "0" * 64, tmp_path)
    assert not list(tmp_path.iterdir())  # nothing left behind
