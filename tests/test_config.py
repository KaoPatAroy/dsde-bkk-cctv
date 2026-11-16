"""Path rules in pipeline.config: inputs may be relocated, committed outputs follow the repo."""

from __future__ import annotations

import importlib
import json
from pathlib import Path

import pytest

from pipeline import config
from pipeline.contract import CONTRACT_VERSION

REPO = Path(__file__).resolve().parents[1]


@pytest.fixture
def reload_config(monkeypatch):
    """Reload config under the given env; restore the pristine module afterwards."""
    def _reload(**env: str):
        for k in ("CCTV_DATA_DIR", "CCTV_GOLD_DIR", "CCTV_IMAGES_DIR"):
            monkeypatch.delenv(k, raising=False)
        for k, v in env.items():
            monkeypatch.setenv(k, v)
        return importlib.reload(config)
    yield _reload
    monkeypatch.undo()
    importlib.reload(config)


def test_data_dir_moves_inputs_not_committed_outputs(reload_config, tmp_path):
    c = reload_config(CCTV_DATA_DIR=str(tmp_path))
    assert c.BRONZE == tmp_path / "bronze"
    assert c.SILVER == tmp_path / "silver"
    assert c.RAW_WEB == tmp_path / "raw" / "web"
    assert c.GOLD == REPO / "data" / "gold"
    assert c.CONTRACT_DIR == REPO / "data" / "contract"
    assert c.MOCK_DIR == REPO / "data" / "contract" / "mock"


def test_gold_dir_override_moves_only_gold(reload_config, tmp_path):
    c = reload_config(CCTV_GOLD_DIR=str(tmp_path / "g"))
    assert c.GOLD == tmp_path / "g"
    assert c.MOCK_DIR == REPO / "data" / "contract" / "mock"
    assert c.BRONZE.name == "bronze"


def test_images_dir_env_wins(reload_config, tmp_path):
    assert reload_config(CCTV_IMAGES_DIR=str(tmp_path)).IMAGES_DIR == tmp_path


def test_defaults_without_env(reload_config):
    c = reload_config()
    assert c.GOLD == REPO / "data" / "gold"
    assert c.BRONZE.name == "bronze" and c.SILVER.name == "silver"


def test_schema_mentions_current_contract_version():
    schema = (REPO / "data" / "contract" / "schema.md").read_text(encoding="utf-8")
    assert f"- {CONTRACT_VERSION}:" in schema, "add a changelog line for the new contract version"


def test_mock_meta_uses_contract_constant():
    meta = json.loads((config.MOCK_DIR / "meta.json").read_text(encoding="utf-8"))
    assert meta["contract_version"] == CONTRACT_VERSION
