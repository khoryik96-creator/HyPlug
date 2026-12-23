"""PDFium, the library that reads and draws PDFs, does one thing at a time.

It keeps its state in the process, not in the document: two threads in it at
once, even on two PDFs, end the whole worker, with every job it has. So
everything the worker does with pypdfium2 is done under this lock, closing
included: what is not closed there, Python closes whenever it clears it away,
on whichever thread that is.
"""

from __future__ import annotations

import threading

ONE_AT_A_TIME = threading.RLock()
