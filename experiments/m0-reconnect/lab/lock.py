"""Local macOS-only launcher for a disposable per-run workspace."""
import fcntl, os, stat, sys
fd=os.open("owner.lock",os.O_RDWR|os.O_CREAT,0o600)
try:
    fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit(73)
if os.path.lexists("writer.sock"):
    assert stat.S_ISSOCK(os.lstat("writer.sock").st_mode)
    os.unlink("writer.sock")
os.set_inheritable(fd,True)
os.execv(sys.argv[1],sys.argv[1:])
