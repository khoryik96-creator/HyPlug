# The Python AI worker, with Tesseract for OCR, LibreOffice for old Word files
# and PDFs (with look-alikes of the fonts CVs are written in), Node for CV
# Studio's Word renderer, and whisper.cpp and Parakeet for dictation.

# whisper.cpp, built on the same base by deploy/whisper-cpp.sh (a pinned
# release, for any x86-64 processor, with OpenBLAS): only what it built is
# kept, not the compiler.
FROM python:3.13-slim AS whisper-cpp
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates cmake g++ make pkgconf libopenblas-dev \
 && rm -rf /var/lib/apt/lists/*
COPY deploy/whisper-cpp.sh /tmp/whisper-cpp.sh
RUN bash /tmp/whisper-cpp.sh /opt/whisper.cpp

# Fonts no Debian package has (deploy/fonts/README.md), on the same base:
# Google Fonts (all in one request, with git) and Selawik at pinned versions,
# each checked (SHA-256) by fetch_fonts.py, variable fonts cut into static
# ones (about ten minutes, with half the processors, at most 4, while the
# server goes on serving; FONTS_JOBS instead, when given, as CI does); and
# three of Wine's fonts (Tahoma, Wingdings), not the rest. Only the fonts are
# kept: fontTools and Wine's other fonts stay here.
FROM python:3.13-slim AS fonts
ARG FONTS_JOBS
RUN apt-get update \
 && apt-get install -y --no-install-recommends fonts-wine git \
 && mkdir -p /out/wine \
 && cp /usr/share/wine/fonts/tahoma.ttf /usr/share/wine/fonts/tahomabd.ttf /usr/share/wine/fonts/wingding.ttf \
    /usr/share/doc/fonts-wine/copyright /out/wine/ \
 && rm -rf /var/lib/apt/lists/* \
 && python -m pip install --no-cache-dir --root-user-action=ignore fonttools==4.69.1
COPY deploy/fonts/downloads.txt deploy/fonts/fetch_fonts.py /tmp/fonts/
COPY deploy/fonts/licences/ /tmp/fonts/licences/
RUN python /tmp/fonts/fetch_fonts.py /out

FROM python:3.13-slim
# The fonts: look-alikes of those candidates' Word CVs and the CV templates
# use, the same width letter for letter where a free copy exists (Liberation
# for Arial, Carlito for Calibri), else the closest, so a CV's PDF breaks its
# lines where Word does and its text boxes keep their text. Packages here,
# downloads from the fonts stage, and fontconfig rules that map Word's names
# to them (deploy/fonts/README.md; hiringplug_ai/fonts.py checks them).
# Debian's security fixes released since the base image was made come in
# first (upgrade, without questions). The base image's own pip goes: nothing
# here uses it (the worker runs from /app/.venv, which uv makes), and it
# carries old copies of other packages that scanners rightly flag.
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y \
 && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng antiword libreoffice-writer-nogui nodejs npm \
    libopenblas0-pthread libgomp1 fontconfig fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea \
    fonts-liberation-sans-narrow fonts-urw-base35 fonts-dejavu-core fonts-open-sans fonts-lato \
    fonts-roboto-slab fonts-adf-gillius fonts-font-awesome fonts-noto-color-emoji fonts-wqy-microhei \
    fonts-hosny-amiri fonts-tlwg-loma-ttf fonts-lohit-taml fonts-lohit-deva fonts-lohit-mlym fonts-lohit-telu \
    fonts-lohit-knda fonts-lohit-beng-bengali fonts-lohit-gujr fonts-lohit-guru fonts-lohit-orya \
 && rm -rf /var/lib/apt/lists/* \
 && python -m pip uninstall --yes --root-user-action=ignore pip
COPY deploy/fonts/quattrocento-sans/ /usr/local/share/fonts/hyplug/quattrocento-sans/
COPY --from=fonts /out/ /usr/local/share/fonts/hyplug/
COPY deploy/fonts/60-hyplug-look-alikes.conf deploy/fonts/61-hyplug-symbols.conf /etc/fonts/conf.d/
RUN fc-cache -f
COPY --from=whisper-cpp /opt/whisper.cpp /opt/whisper.cpp
ENV HP_AI_DICTATION_CPP=/opt/whisper.cpp
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv
WORKDIR /app
COPY ai/pyproject.toml ai/uv.lock ai/README.md ./
RUN uv sync --frozen --no-dev --no-install-project
# Search by meaning's model, pinned and checked (SHA-256), part of the image:
# the worker never downloads anything while it runs. Fetched with only the
# files that name it and the one that downloads (model_files.py: it tries again
# when Hugging Face is busy), so a change to the worker's code does not fetch
# it again.
ENV HP_AI_MEANING_MODEL_DIR=/app/meaning-model
COPY ai/src/hiringplug_ai/model_files.py /tmp/fetch/hiringplug_ai/
COPY ai/src/hiringplug_ai/meaning/fetch.py ai/src/hiringplug_ai/meaning/folder.py /tmp/fetch/hiringplug_ai/meaning/
RUN touch /tmp/fetch/hiringplug_ai/__init__.py /tmp/fetch/hiringplug_ai/meaning/__init__.py \
 && PYTHONPATH=/tmp/fetch /app/.venv/bin/python -m hiringplug_ai.meaning.fetch /app/meaning-model \
 && rm -rf /tmp/fetch
# Dictation's speech model (HP_AI_DICTATION_MODEL: turbo, small or tiny),
# pinned and checked the same way, part of the image: for faster-whisper and
# for whisper.cpp, and the speech finder whisper.cpp skips silences with.
ARG HP_AI_DICTATION_MODEL=turbo
ENV HP_AI_DICTATION_MODEL=${HP_AI_DICTATION_MODEL} HP_AI_DICTATION_MODEL_DIR=/app/dictation-model
COPY ai/src/hiringplug_ai/model_files.py /tmp/fetch/hiringplug_ai/
COPY ai/src/hiringplug_ai/dictation/fetch.py ai/src/hiringplug_ai/dictation/folder.py /tmp/fetch/hiringplug_ai/dictation/
RUN touch /tmp/fetch/hiringplug_ai/__init__.py /tmp/fetch/hiringplug_ai/dictation/__init__.py \
 && PYTHONPATH=/tmp/fetch /app/.venv/bin/python -m hiringplug_ai.dictation.fetch /app/dictation-model \
 && rm -rf /tmp/fetch
# The fast readers of recorded calls: English (NVIDIA's Parakeet, CC BY 4.0)
# and, in folders inside its own, Malay (Scicom's Tiny Malaysian STT) and
# Chinese (the small half of FunAudioLLM's Fun-ASR-Nano; both Apache 2.0),
# each with its licence beside it, pinned and checked the same way. With a
# lighter model than turbo they are not fetched: that one reads alone.
ENV HP_AI_DICTATION_PARAKEET_DIR=/app/parakeet-model
COPY ai/src/hiringplug_ai/model_files.py /tmp/fetch/hiringplug_ai/
COPY ai/src/hiringplug_ai/dictation/fetch.py ai/src/hiringplug_ai/dictation/fetch_parakeet.py \
  ai/src/hiringplug_ai/dictation/folder.py /tmp/fetch/hiringplug_ai/dictation/
RUN touch /tmp/fetch/hiringplug_ai/__init__.py /tmp/fetch/hiringplug_ai/dictation/__init__.py \
 && PYTHONPATH=/tmp/fetch /app/.venv/bin/python -m hiringplug_ai.dictation.fetch_parakeet /app/parakeet-model \
 && rm -rf /tmp/fetch
COPY ai/src ./src
RUN uv sync --frozen --no-dev
# CV Studio's engine (rules, prompts, renderer and template), unchanged.
COPY ai/cvstudio ./cvstudio
RUN npm ci --omit=dev --prefix cvstudio/engine
# No VERSION here: an update that leaves the worker's code as it was builds
# the very same image, so compose leaves the running worker be (a recorded
# call's parts go on being read). Which version it runs with, reported to
# Settings > System, is read at every heartbeat from what bootstrap wrote at
# the deploy (a shared volume: docker-compose.yml). What it learnt (the speech
# check's choice) is kept in a volume of its own across restarts.
ENV HP_AI_VERSION_FILE=/app/version/VERSION HP_AI_STATE_DIR=/var/lib/hyplug-ai
# /app/version is bootstrap's user's (65532), should a fresh volume be
# filled from here: bootstrap writes the version there.
RUN mkdir -p /app/version /var/lib/hyplug-ai \
 && chown 65532:65532 /app/version && chown nobody:nogroup /var/lib/hyplug-ai
# LibreOffice (old .doc files) needs a writable home.
ENV HOME=/tmp
USER nobody
CMD ["/app/.venv/bin/hiringplug-ai"]
