"""HyPlug's AI worker (worker.py) and its reader of recorded calls (speech_worker.py)."""

import os

# ONNX Runtime, which runs the speech and meaning models, reports to its maker
# how it is used, over a thread of its own, unless told not to before it is
# loaded: here, so that every program of this package tells it. Nothing goes
# out from a company's server, and the reader of recorded calls, which forks
# its children only while it has no thread besides its own (readers.py), starts.
os.environ["ORT_DISABLE_TELEMETRY"] = "1"
