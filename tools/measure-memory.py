#!/usr/bin/env python3
"""Measure LightSound's memory: start it, let it settle, sample, quit, and see what quitting freed.

Two memory figures, both from /proc/<pid>/smaps_rollup and summed over every process of the app:

- Private memory (`total_private_mb`, `private_mb` per type): Private_Clean + Private_Dirty,
  the memory that belongs to one process only (USS). It is the figure that compares with
  Windows' "Memory (private working set)", which tools/measure-memory.ps1 reports.
- PSS (`total_pss_mb`, `pss_mb` per type): private memory plus a share of the memory shared with
  other processes (libraries, shared memory between Chromium's processes), so shared memory is
  counted once. Kept for comparisons with older Linux-only numbers.

Processes are grouped by Electron's --type (main, renderer, gpu, zygote, network, ...).

The app is ready when it prints "player engine ready" to its log; sampling starts after that,
plus the settle time. Sign in once before measuring, or the player never starts.

Each run also reports CPU time (utime + stime from /proc/<pid>/stat) used between the first and
the last sample, per process type (`cpu_seconds`) and in total.

Run it like this, from outside another Electron app's terminal if possible:

    tools/measure-memory.py /usr/bin/lightsound --label idle --runs 3

Or, from a source checkout (`npm run build` first):

    tools/measure-memory.py ./node_modules/electron/dist/electron . --label idle --runs 3

With --pid it samples an app that is already running instead (give the main process's pid). It
doesn't wait for the ready line, doesn't settle unless --settle is given, and leaves the app
running, so there is no `freed_on_quit_mb`. Use it for states a person has to set up first:

    Browse: start the app, open Liked Songs (or a playlist with 1,000+ songs), scroll to the very
    bottom, open three album pages and go back to Home. Then:
        tools/measure-memory.py --pid <main pid> --label <name>-browse

    Hidden CPU: start playback, close the window to the tray, wait 30 s. Then:
        tools/measure-memory.py --pid <main pid> --label <name>-hidden --samples 12

The main pid is the process without a --type flag, for example `pgrep -of 'electron \\.$'`.

Prints one JSON object per run. Linux only; needs nothing beyond Python 3.
Tests: python3 -m unittest discover -s tools -p 'test_*.py'
"""
import argparse, json, os, signal, subprocess, sys, tempfile, time

READY = "player engine ready"


def children():
    """Map parent pid -> child pids, from /proc/<pid>/stat."""
    m = {}
    for pid in os.listdir("/proc"):
        if pid.isdigit():
            try:
                s = open(f"/proc/{pid}/stat").read()
                m.setdefault(int(s[s.rfind(")") + 2:].split()[1]), []).append(int(pid))
            except OSError:
                pass
    return m


def tree(root):
    m, out, todo = children(), [], [root]
    while todo:
        p = todo.pop()
        out.append(p)
        todo.extend(m.get(p, []))
    return out


def parse_rollup(text):
    """PSS and private memory (Private_Clean + Private_Dirty), in kB, from smaps_rollup text."""
    f = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[0].endswith(":") and parts[1].isdigit():
            f[parts[0][:-1]] = int(parts[1])
    return {"pss": f.get("Pss", 0), "private": f.get("Private_Clean", 0) + f.get("Private_Dirty", 0)}


def mem_kb(pid):
    try:
        return parse_rollup(open(f"/proc/{pid}/smaps_rollup").read())
    except OSError:
        return None


def argv(pid):
    try:
        args = [a.decode(errors="replace") for a in open(f"/proc/{pid}/cmdline", "rb").read().split(b"\0") if a]
    except OSError:
        return []
    # Chromium rewrites its command line into one space-separated string.
    return args[0].split(" ") if len(args) == 1 else args


UTILITY = {
    "network.mojom.NetworkService": "network",
    "storage.mojom.StorageService": "storage",
    "media.mojom.CdmServiceBroker": "widevine-cdm",
    "audio.mojom.AudioService": "audio",
}


def kind(args):
    """Name a process by its Electron/Chromium type."""
    flag = lambda name: next((a.split("=", 1)[1] for a in args if a.startswith(name + "=")), "")
    t = flag("--type") or "main"
    if t == "utility":
        sub = flag("--utility-sub-type")
        t = UTILITY.get(sub, "utility:" + sub)
    return {"gpu-process": "gpu"}.get(t, t)


def mem_available_kb():
    for line in open("/proc/meminfo"):
        if line.startswith("MemAvailable:"):
            return int(line.split()[1])


def cpu_ticks(pid):
    """utime + stime of one process, in clock ticks (fields 14 and 15 of /proc/<pid>/stat)."""
    try:
        s = open(f"/proc/{pid}/stat").read()
        f = s[s.rfind(")") + 2:].split()
        return int(f[11]) + int(f[12])
    except (OSError, IndexError, ValueError):
        return None


def sample(root, samples, interval):
    """Average PSS and private memory per process type over the samples, and CPU time used
    between the first and the last sample. A process that starts during the window counts all
    of its CPU time."""
    totals, private, counts, first, last, kinds = {}, {}, {}, {}, {}, {}
    for i in range(samples):
        for p in tree(root):
            kb = mem_kb(p)
            if kb is None:
                continue
            t = kind(argv(p))
            totals[t] = totals.get(t, 0) + kb["pss"]
            private[t] = private.get(t, 0) + kb["private"]
            counts[t] = counts.get(t, 0) + 1
            ticks = cpu_ticks(p)
            if ticks is not None:
                if i == 0:
                    first[p] = ticks
                if i + 1 == samples:
                    last[p], kinds[p] = ticks, t
        if i + 1 < samples:
            time.sleep(interval)

    hz = os.sysconf("SC_CLK_TCK")
    cpu = {}
    for p, ticks in last.items():
        cpu[kinds[p]] = cpu.get(kinds[p], 0) + max(ticks - first.get(p, 0), 0) / hz
    mb = lambda kb: round(kb / samples / 1024, 1)
    return {
        "total_private_mb": mb(sum(private.values())),
        "total_pss_mb": mb(sum(totals.values())),
        "cpu_seconds": round(sum(cpu.values()), 2),
        "by_type": {t: {"private_mb": mb(private[t]), "pss_mb": mb(totals[t]), "processes": counts[t] // samples,
                        "cpu_seconds": round(cpu.get(t, 0), 2)}
                    for t in sorted(private, key=lambda t: -private[t])},
    }


def run_once(binary, extra_args, settle, samples, interval, ready_timeout, log_dir):
    log_path = os.path.join(log_dir, f"run-{int(time.time())}.log")
    with open(log_path, "w") as log:
        # castLabs Electron breaks its sandbox when CHROME_DESKTOP is set (electron-releases#165).
        env = {k: v for k, v in os.environ.items() if k != "CHROME_DESKTOP"}
        proc = subprocess.Popen([binary, *extra_args], stdout=log, stderr=log, start_new_session=True, env=env)
    ready = False
    deadline = time.time() + ready_timeout
    while time.time() < deadline and proc.poll() is None:
        if READY in open(log_path, errors="replace").read():
            ready = True
            break
        time.sleep(1)
    time.sleep(settle)

    res = sample(proc.pid, samples, interval)

    before = mem_available_kb()
    try:
        os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=20)
    except (ProcessLookupError, subprocess.TimeoutExpired):
        pass
    time.sleep(3)
    after = mem_available_kb()

    return {"ready": ready, **res, "freed_on_quit_mb": round((after - before) / 1024, 1), "log": log_path}


def run_attached(pid, settle, samples, interval):
    """Sample an app that is already running. It is left running."""
    if not os.path.exists(f"/proc/{pid}"):
        sys.exit(f"error: no process {pid}")
    time.sleep(settle)
    return {"pid": pid, **sample(pid, samples, interval)}


def main():
    ap = argparse.ArgumentParser(
        description="Measure the memory (private and PSS) of every LightSound process, grouped by process type.")
    ap.add_argument("binary", nargs="?", help="path to the app, for example /usr/bin/lightsound")
    ap.add_argument("app_args", nargs="*", help="extra arguments for the app")
    ap.add_argument("--pid", type=int, help="sample this already running app (its main process) instead of starting one")
    ap.add_argument("--label", default="run", help="name stored in the output (default: run)")
    ap.add_argument("--settle", type=int, default=None,
                    help="seconds to wait after the app is ready (default: 60; 0 with --pid)")
    ap.add_argument("--samples", type=int, default=6, help="samples per run, averaged (default: 6)")
    ap.add_argument("--interval", type=int, default=5, help="seconds between samples (default: 5)")
    ap.add_argument("--runs", type=int, default=1, help="how many times to start the app (default: 1)")
    ap.add_argument("--ready-timeout", type=int, default=120,
                    help='seconds to wait for the "player engine ready" log line (default: 120)')
    ap.add_argument("--log-dir", help="where the app's output is saved (default: a new temporary folder)")
    a = ap.parse_args()
    if (a.binary is None) == (a.pid is None):
        ap.error("give either the app's binary or --pid PID of a running app")

    if a.pid is not None:
        for n in range(a.runs):
            res = run_attached(a.pid, a.settle or 0, a.samples, a.interval)
            res["label"] = a.label
            res["run"] = n + 1
            print(json.dumps(res), flush=True)
        return

    settle = 60 if a.settle is None else a.settle
    log_dir = a.log_dir or tempfile.mkdtemp(prefix="lightsound-mem-")
    os.makedirs(log_dir, exist_ok=True)
    for n in range(a.runs):
        res = run_once(a.binary, a.app_args, settle, a.samples, a.interval, a.ready_timeout, log_dir)
        res["label"] = a.label
        res["run"] = n + 1
        print(json.dumps(res), flush=True)
        if not res["ready"]:
            print("warning: the app never logged 'player engine ready'; is it signed in?", file=sys.stderr)


if __name__ == "__main__":
    main()
