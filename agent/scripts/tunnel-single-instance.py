"""Hold an OS lock across exec; no credentials are read, printed, or put in argv."""
import fcntl
import os
from pathlib import Path
import re
import sys

tunnel_id, executable, action = sys.argv[1:]
if not re.fullmatch(r"tunnel_(?:[a-z0-9]{32}|[a-z0-9]{4}_[a-z0-9]{32})", tunnel_id):
    sys.exit("Invalid tunnel ID")
if action not in ("run", "doctor"):
    sys.exit("Expected run or doctor")
if action == "doctor":
    # Diagnostics must remain usable while the one daemon owns its lock.
    os.execv(executable, [executable, "doctor", "--explain", "--json"])
state = Path.home() / ".komlan-agent"
state.mkdir(mode=0o700, exist_ok=True)
fd = os.open(state / (tunnel_id + ".lock"), os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
try:
    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit("A tunnel-client instance already owns this tunnel ID.")
os.set_inheritable(fd, True)
if action == "run":
    (state / "openai-tunnel-health.url").unlink(missing_ok=True)
os.execv(executable, [executable, action])
