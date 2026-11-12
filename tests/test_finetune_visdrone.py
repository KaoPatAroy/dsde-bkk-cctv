"""Tests for the VisDrone label conversion (pure function, synthetic rows)."""

from pipeline.finetune_visdrone import convert_label


def test_convert_label_maps_and_drops_classes():
    rows = [
        "100,50,20,40,1,10,0,0",  # motor -> motorcycle (3)
        "10,10,30,30,1,5,0,0",  # van -> car (2)
        "0,0,10,10,1,7,0,0",  # tricycle -> dropped
        "0,0,10,10,0,0,0,0",  # ignored region -> dropped
        "5,5,10,10,1,1,0,0",  # pedestrian -> person (0)
    ]
    out = convert_label(rows, 200, 100)
    assert [r.split()[0] for r in out] == ["3", "2", "0"]
    cx, cy, bw, bh = (float(v) for v in out[0].split()[1:])
    assert (cx, cy, bw, bh) == (0.55, 0.7, 0.1, 0.4)


def test_convert_label_skips_degenerate_rows():
    assert convert_label(["1,2,0,5,1,4,0,0", "bad"], 100, 100) == []
