// Base for macOS Node subprocesses. Callers grant any additional access explicitly.
export const nodeProfile = `(version 1)(deny default)
  (allow process-exec (literal (param "NODE")))
  (allow sysctl-read mach-lookup file-read-metadata)
  (allow file-read* file-map-executable
    (literal "/") (subpath "/System/Library") (subpath "/System/Volumes/Preboot")
    (subpath "/private/preboot") (subpath "/private/var/db/dyld")
    (subpath "/System/Cryptexes") (subpath "/usr") (subpath "/Library/Apple")
    (literal "/dev/null" "/dev/urandom" "/dev/random" (param "NODE")))`
