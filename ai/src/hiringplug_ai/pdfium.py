"""PDFium, the library that reads and draws PDFs, works in a program of its own.

It keeps its state in the process, not in the document: two threads in it at
once, even on two PDFs, end the whole process. And one page can keep it for
minutes (30 see-through shapes over one another: 40 seconds), which nothing in
the same process can stop. So the worker never uses it itself: it starts this
Python on one of our modules (this one draws a page, pdf_check.py compares a
PDF with its Word file), hands it the file and ends it when its time is up.
One that is ended, or crashes, costs the worker that page, and no other job
waits for it.

Starting one takes about a tenth of a second, so each page has its own.
"""

from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import Callable
from typing import Any


class TooSlowError(RuntimeError):
    """It was not done in its time, and was ended."""


class StoppedError(RuntimeError):
    """It could not read the file, or crashed on it."""


def apart(module: str, *args: str, data: bytes, seconds: float) -> bytes:
    """What `python -m hiringplug_ai.<module> <args>` makes of data, which it reads from its
    standard input. Raises TooSlowError or StoppedError."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("HP_")}  # none of the worker's settings
    try:
        done = subprocess.run(  # noqa: S603 # this Python, our own module: no shell
            [sys.executable, "-m", f"hiringplug_ai.{module}", *args],
            input=data,
            env=env,
            capture_output=True,
            timeout=seconds,
            check=False,
        )
    except subprocess.TimeoutExpired as late:
        raise TooSlowError(f"{module} was not done within {seconds:g} seconds") from late
    if done.returncode != 0:
        said = done.stderr.decode(errors="replace").strip().splitlines()
        raise StoppedError(f"{module} ended with {done.returncode}: {said[-1][:200] if said else ''}")
    return done.stdout


def answer(work: Callable[[bytes, list[str]], bytes]) -> None:
    """The other side of apart(): what a module that is started that way does. A failure is told by its
    name alone: its words can be the document's, and end up in the worker's log."""
    try:
        said = work(sys.stdin.buffer.read(), sys.argv[1:])
    except Exception as error:  # noqa: BLE001
        sys.exit(type(error).__name__)
    sys.stdout.buffer.write(said)
    sys.stdout.buffer.flush()


_TOO_LARGE = b"too large"


def draw(data: bytes, number: int, *, scale: float, most_pixels: int, seconds: float) -> Any | None:
    """One page of a PDF (from 1) as a picture in greys; None when it has more pixels than that at
    this scale. Raises TooSlowError or StoppedError."""
    from PIL import Image  # noqa: PLC0415

    drawn = apart("pdfium", str(number), repr(scale), str(most_pixels), data=data, seconds=seconds)
    if drawn == _TOO_LARGE:
        return None
    size, _, greys = drawn.partition(b"\n")
    width, height = map(int, size.split())
    return Image.frombytes("L", (width, height), greys)


def _draw(data: bytes, args: list[str]) -> bytes:
    import pypdfium2  # noqa: PLC0415

    number, scale, most_pixels = int(args[0]), float(args[1]), int(args[2])
    page = pypdfium2.PdfDocument(data)[number - 1]
    width, height = page.get_size()
    if width * scale * height * scale > most_pixels:
        return _TOO_LARGE
    picture = page.render(scale=scale).to_pil().convert("L")
    greys: bytes = picture.tobytes()
    return f"{picture.width} {picture.height}\n".encode() + greys


if __name__ == "__main__":
    answer(_draw)
