"""Every-snapshot export (contract 0.8.0): slot index rows, video size, validator checks."""

import json
from datetime import datetime

import polars as pl

from pipeline import snapshots, validate_contract


def _day(rows):
    return pl.DataFrame({"ts": [r[0] for r in rows], "path": [r[1] for r in rows], "status": [r[2] for r in rows]})


def test_slot_rows_frames_follow_decodable_photos_and_boxes_only_on_ok():
    d = datetime
    day = _day([(d(2026, 8, 27, 6, 0), "a.jpg", "ok"), (d(2026, 8, 27, 6, 10), None, "missing"),
                (d(2026, 8, 27, 6, 20), "b.jpg", "frozen"), (d(2026, 8, 27, 6, 30), "bad.jpg", "corrupt"),
                (d(2026, 8, 27, 6, 40), "c.jpg", "ok")])
    boxes = {"a.jpg": [[0, 1, 2, 3, 4], [1, 5, 6, 7, 8]], "b.jpg": [[0, 1, 1, 2, 2]], "c.jpg": []}
    rows, order = snapshots.slot_rows(day, boxes, {"a.jpg", "b.jpg", "c.jpg"})
    assert order == ["a.jpg", "b.jpg", "c.jpg"]
    assert [r["frame"] for r in rows] == [0, None, 1, None, 2]
    assert rows[0]["boxes"] == boxes["a.jpg"] and rows[0]["ai_vehicles"] == 2 and rows[0]["ai_motorcycles"] == 1
    assert rows[1]["boxes"] is None and rows[1]["ai_vehicles"] is None  # missing: no photo, not zero
    assert rows[2]["boxes"] is None  # frozen: photo shown, never counted
    assert rows[4]["boxes"] == [] and rows[4]["ai_vehicles"] == 0  # usable photo, AI found nothing
    assert rows[0]["ts"] == "2026-08-27T06:00:00"


def test_target_size_most_common_and_even():
    assert snapshots.target_size([(352, 288), (352, 288), (400, 266)]) == (352, 288)
    assert snapshots.target_size([(348, 261)]) == (348, 262)


def test_validator_snap_index(tmp_path):
    from tests.test_aggregate import _write_set

    _write_set(tmp_path)
    (tmp_path / "snaps" / "1").mkdir(parents=True)
    (tmp_path / "snaps" / "1" / "2026-08-27.mp4").write_bytes(b"x")
    good = {"camera_id": "1", "date": "2026-08-27", "video": "snaps/1/2026-08-27.mp4", "fps": 1, "width": 352,
            "height": 288, "box_scale": 1000, "classes": ["car", "motorcycle", "bus", "truck", "person"],
            "slots": [{"ts": "2026-08-27T06:00:00", "status": "ok", "frame": 0, "boxes": [[0, 1, 2, 3, 4]],
                       "ai_vehicles": 1, "ai_motorcycles": 0},
                      {"ts": "2026-08-27T06:10:00", "status": "missing", "frame": None, "boxes": None,
                       "ai_vehicles": None, "ai_motorcycles": None},
                      {"ts": "2026-08-27T06:20:00", "status": "frozen", "frame": 1, "boxes": None,
                       "ai_vehicles": None, "ai_motorcycles": None}]}
    (tmp_path / "snaps" / "1" / "2026-08-27.json").write_text(json.dumps(good))
    assert validate_contract.validate_dir(tmp_path, expect_mock=False) == []
    bad = json.loads(json.dumps(good))
    bad["video"] = "snaps/1/nope.mp4"
    bad["slots"][1]["frame"] = 1
    bad["slots"][2]["frame"] = 5
    bad["slots"][2]["boxes"] = [[0, 1, 1, 2, 2]]
    (tmp_path / "snaps" / "1" / "2026-08-27.json").write_text(json.dumps(bad))
    msgs = "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))
    for part in ("video snaps/1/nope.mp4 missing", "missing slot has a frame", "out of order", "boxes on a slot"):
        assert part in msgs, part


def test_bma_counts_clean_and_validator(tmp_path):
    from pipeline.sources import bma_traffic_counts as b
    from tests.test_aggregate import _write_set

    df = b.clean([{"Date": "2026-05-08T00:00:00", "Crossroads": "X (5 May)", "Road": "R", "Lat.": 13.7, "Lon.": " 100.5 ",
                   "Car_7-9": " 1,000 ", "Car_9-17": 2000, "Car_17-19": "-", "Van_7-9": 500, "Bus_9-17": " -   "}], "May")
    assert df.loc[0, "car"] == 3000 and df.loc[0, "van"] == 500 and df.loc[0, "bus"] == 0
    pts = b.point_summary(df)
    assert pts.loc[0, "crossroads"] == "X" and abs(pts.loc[0, "share_car"] - 3000 / 3500) < 1e-3

    _write_set(tmp_path)
    good = [{"camera_id": "1", "otp": {"name": "a", "dist_m": 10.0, "period": "2022"},
             "bma": {"dist_m": 20.0, "shares": {"car": 0.7, "van": 0.3}}}]
    (tmp_path / "traffic_counts.json").write_text(json.dumps(good))
    assert validate_contract.validate_dir(tmp_path, expect_mock=False) == []
    good[0]["bma"]["shares"]["car"] = 0.2
    (tmp_path / "traffic_counts.json").write_text(json.dumps(good))
    assert any("shares sum" in m for m in validate_contract.validate_dir(tmp_path, expect_mock=False))
