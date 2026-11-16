import importlib.util
from pathlib import Path

_spec = importlib.util.spec_from_file_location(
    "check_claims", Path(__file__).resolve().parents[1] / "scripts" / "check_claims.py")
cc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cc)


def test_banned_phrases_hit():
    assert cc.check_text("crash risk is high here") == ["risk"]
    assert cc.check_text("traffic flow peaks at 9") == ["flow"]
    assert cc.check_text("rain caused fewer motorcycles") == ["causal rain"]
    assert cc.check_text("the download time of the image") == ["download time"]
    assert cc.check_text("this junction is dangerous") == ["danger"]


def test_negated_and_marked_lines_pass():
    assert cc.check_text("counts of records, not risk; never a crash rate") == []
    assert cc.check_text("Do not say traffic flow") == []
    assert cc.check_text("a dangerous example <!-- claims-ok -->") == []
    assert cc.check_text("camera clock setting differs from the file-name time") == []


def test_repo_text_is_clean():
    assert cc.scan() == []
