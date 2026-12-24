"""Decoding a recording (dictation/audio.py). That it sounds as it should is
in test_dictation_cpp.py."""

from __future__ import annotations

import gc

from hiringplug_ai.dictation import audio, check


def test_a_decoded_recording_is_let_go_without_looking_through_all_the_worker_holds() -> None:
    clip = check.CLIP.read_bytes()
    audio.decode(clip)  # what is loaded with the first
    gc.collect()
    looked_through_all: list[str] = []

    def watch(phase: str, info: dict[str, int]) -> None:
        if phase == "start" and info["generation"] == 2:
            looked_through_all.append(phase)

    gc.disable()  # only what decode itself does
    gc.callbacks.append(watch)
    try:
        for _ in range(3):
            audio.decode(clip)
        left = sum(type(thing).__name__ == "Graph" for thing in gc.get_objects())  # FFmpeg's resampler
    finally:
        gc.callbacks.remove(watch)
        gc.enable()
    assert left == 0, "a call's pieces would fill the memory"
    assert not looked_through_all, "a sixth of a second for every piece of a call"
