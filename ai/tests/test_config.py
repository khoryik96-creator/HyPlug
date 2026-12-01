from __future__ import annotations

from pathlib import Path

import pytest

from hiringplug_ai.config import ConfigError, load_config


def test_defaults() -> None:
    config = load_config({"HP_AI_DATABASE_URL": "postgresql://hp_ai:x@localhost/hiringplug"})
    assert config.ocr_enabled
    assert config.ocr_languages == "eng"
    assert config.lease_seconds == 600
    assert config.worker_id.startswith("py:")
    assert config.concurrency == 3, "a slow AI call does not hold up reading a new CV"


def test_concurrency_is_bounded() -> None:
    with pytest.raises(ConfigError, match="HP_AI_CONCURRENCY"):
        load_config({"HP_AI_DATABASE_URL": "postgresql://x@localhost/h", "HP_AI_CONCURRENCY": "0"})


def test_every_problem_is_reported_at_once() -> None:
    with pytest.raises(ConfigError) as err:
        load_config({"HP_AI_OCR": "maybe", "HP_AI_POLL_SECONDS": "soon", "HP_LOG_LEVEL": "loud"})
    for key in ("HP_AI_DATABASE_URL", "HP_AI_OCR", "HP_AI_POLL_SECONDS", "HP_LOG_LEVEL"):
        assert key in str(err.value)


def test_one_long_ai_answer_must_fit_in_a_lease() -> None:
    config = load_config({"HP_AI_DATABASE_URL": "postgresql://x@localhost/h"})
    assert config.ai_long_timeout_seconds == 300, "a long CV, read or anonymised, takes minutes"
    with pytest.raises(ConfigError, match="HP_AI_LONG_TIMEOUT_SECONDS"):
        load_config({"HP_AI_DATABASE_URL": "postgresql://x@localhost/h", "HP_AI_LONG_TIMEOUT_SECONDS": "580"})


def test_hp_ai_paid_off_pauses_paid_ai() -> None:
    base = {"HP_AI_DATABASE_URL": "postgresql://ai@localhost/hp"}
    assert load_config(base).ai_paid is True
    assert load_config({**base, "HP_AI_PAID": "off"}).ai_paid is False
    with pytest.raises(ConfigError, match="HP_AI_PAID must be on or off"):
        load_config({**base, "HP_AI_PAID": "maybe"})


def test_the_allowance_is_counted_as_the_api_counts_it() -> None:
    base = {"HP_AI_DATABASE_URL": "postgresql://x@localhost/h"}
    config = load_config(base)
    assert (config.monthly_tokens, config.time_zone) == (2_000_000, "Asia/Kuala_Lumpur"), "the API's defaults"
    config = load_config({**base, "HP_AI_MONTHLY_TOKENS": "5000", "HP_TIME_ZONE": "Europe/London"})
    assert (config.monthly_tokens, config.time_zone) == (5000, "Europe/London")
    with pytest.raises(ConfigError, match="HP_TIME_ZONE"):
        load_config({**base, "HP_TIME_ZONE": "Mars/Base"})


def test_whisper_cpp_is_where_it_is_built(tmp_path: Path) -> None:
    base = {"HP_AI_DATABASE_URL": "postgresql://ai@localhost/hp"}
    assert load_config({**base, "HP_AI_DICTATION_CPP": str(tmp_path)}).dictation_cpp == tmp_path
    checkout = Path(__file__).resolve().parents[1] / ".whisper.cpp"
    assert load_config(base).dictation_cpp == (checkout if checkout.is_dir() else None), (
        "a checkout's, where `task setup` builds it; none when it is not built"
    )
