# The Python AI worker, with Tesseract for OCR, LibreOffice for old Word files
# and PDFs (with the CV templates' fonts), Node for CV Studio's Word renderer,
# and whisper.cpp for dictation.

# whisper.cpp, built on the same base by deploy/whisper-cpp.sh (a pinned
# release, for any x86-64 processor, with OpenBLAS): only what it built is
# kept, not the compiler.
FROM python:3.13-slim AS whisper-cpp
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates cmake g++ make pkgconf libopenblas-dev \
 && rm -rf /var/lib/apt/lists/*
COPY deploy/whisper-cpp.sh /tmp/whisper-cpp.sh
RUN bash /tmp/whisper-cpp.sh /opt/whisper.cpp

FROM python:3.13-slim
# The fonts: look-alikes of those the CV templates use (Arial, Times New Roman,
# Calibri, Cambria, Quattrocento Sans), the same width letter for letter, so a
# CV's PDF breaks its lines where Word does (hiringplug_ai/fonts.py).
# Debian's security fixes released since the base image was made come in
# first (upgrade, without questions). The base image's own pip goes: nothing
# here uses it (the worker runs from /app/.venv, which uv makes), and it
# carries old copies of other packages that scanners rightly flag.
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng antiword libreoffice-writer-nogui nodejs npm \
    libopenblas0-pthread libgomp1 fontconfig fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea \
 && rm -rf /var/lib/apt/lists/* \
 && python -m pip uninstall --yes --root-user-action=ignore pip
COPY deploy/fonts/quattrocento-sans/ /usr/local/share/fonts/hyplug/quattrocento-sans/
RUN fc-cache -f
COPY --from=whisper-cpp /opt/whisper.cpp /opt/whisper.cpp
ENV HP_AI_DICTATION_CPP=/opt/whisper.cpp
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv
WORKDIR /app
COPY ai/pyproject.toml ai/uv.lock ai/README.md ./
RUN uv sync --frozen --no-dev --no-install-project
# Search by meaning's model, pinned and checked (SHA-256), part of the image:
# the worker never downloads anything while it runs. Fetched with only the two
# files that name it, so a change to the worker's code does not fetch it again.
ENV HP_AI_MEANING_MODEL_DIR=/app/meaning-model
COPY ai/src/hiringplug_ai/meaning/fetch.py ai/src/hiringplug_ai/meaning/folder.py /tmp/fetch/hiringplug_ai/meaning/
RUN touch /tmp/fetch/hiringplug_ai/__init__.py /tmp/fetch/hiringplug_ai/meaning/__init__.py \
 && PYTHONPATH=/tmp/fetch /app/.venv/bin/python -m hiringplug_ai.meaning.fetch /app/meaning-model \
 && rm -rf /tmp/fetch
# Dictation's speech model (HP_AI_DICTATION_MODEL: turbo, small or tiny),
# pinned and checked the same way, part of the image: for faster-whisper and
# for whisper.cpp, and the speech finder whisper.cpp skips silences with.
ARG HP_AI_DICTATION_MODEL=turbo
ENV HP_AI_DICTATION_MODEL=${HP_AI_DICTATION_MODEL} HP_AI_DICTATION_MODEL_DIR=/app/dictation-model
COPY ai/src/hiringplug_ai/dictation/fetch.py ai/src/hiringplug_ai/dictation/folder.py /tmp/fetch/hiringplug_ai/dictation/
RUN touch /tmp/fetch/hiringplug_ai/__init__.py /tmp/fetch/hiringplug_ai/dictation/__init__.py \
 && PYTHONPATH=/tmp/fetch /app/.venv/bin/python -m hiringplug_ai.dictation.fetch /app/dictation-model \
 && rm -rf /tmp/fetch
COPY ai/src ./src
RUN uv sync --frozen --no-dev
# CV Studio's engine (rules, prompts, renderer and template), unchanged.
COPY ai/cvstudio ./cvstudio
# Which version it runs, reported to Settings > System (heartbeat.py finds it above the package).
COPY VERSION ./VERSION
RUN npm ci --omit=dev --prefix cvstudio/engine
# LibreOffice (old .doc files) needs a writable home.
ENV HOME=/tmp
USER nobody
CMD ["/app/.venv/bin/hiringplug-ai"]
