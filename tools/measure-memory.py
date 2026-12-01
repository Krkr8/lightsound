#!/usr/bin/env python3
"""Measure LightSound's memory: start it, let it settle, sample, quit, and see what quitting freed.

Memory is the proportional set size (PSS, from /proc/<pid>/smaps_rollup) summed over every
process of the app, so memory shared between Chromium's processes is counted once. Processes
are grouped by Electron's --type (main, renderer, gpu, zygote, network, ...).

The app is ready when it prints "player engine ready" to its log; sampling starts after that,
plus the settle time. Sign in once before measuring, or the player never starts.

Run it like this, from outside another Electron app's terminal if possible:

    tools/measure-memory.py /usr/bin/lightsound --label idle --runs 3

Prints one JSON object per run. Linux only; needs nothing beyond Python 3.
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


def pss_kb(pid):
    try:
        for line in open(f"/proc/{pid}/smaps_rollup"):
            if line.startswith("Pss:"):
                return int(line.split()[1])
    except OSError:
        pass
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

    totals, counts = {}, {}
    for i in range(samples):
        for p in tree(proc.pid):
            kb = pss_kb(p)
            if kb is not None:
                t = kind(argv(p))
                totals[t] = totals.get(t, 0) + kb
                counts[t] = max(counts.get(t, 0), 0) + 1
        if i + 1 < samples:
            time.sleep(interval)

    before = mem_available_kb()
    try:
        os.killpg(proc.pid, signal.SIGTERM)
        proc.wait(timeout=20)
    except (ProcessLookupError, subprocess.TimeoutExpired):
        pass
    time.sleep(3)
    after = mem_available_kb()

    mb = lambda kb: round(kb / samples / 1024, 1)
    return {
        "ready": ready,
        "total_pss_mb": mb(sum(totals.values())),
        "by_type": {t: {"pss_mb": mb(v), "processes": counts[t] // samples}
                    for t, v in sorted(totals.items(), key=lambda x: -x[1])},
        "freed_on_quit_mb": round((after - before) / 1024, 1),
        "log": log_path,
    }


def main():
    ap = argparse.ArgumentParser(
        description="Measure the memory (PSS) of every LightSound process, grouped by process type.")
    ap.add_argument("binary", help="path to the app, for example /usr/bin/lightsound")
    ap.add_argument("app_args", nargs="*", help="extra arguments for the app")
    ap.add_argument("--label", default="run", help="name stored in the output (default: run)")
    ap.add_argument("--settle", type=int, default=60, help="seconds to wait after the app is ready (default: 60)")
    ap.add_argument("--samples", type=int, default=6, help="samples per run, averaged (default: 6)")
    ap.add_argument("--interval", type=int, default=5, help="seconds between samples (default: 5)")
    ap.add_argument("--runs", type=int, default=1, help="how many times to start the app (default: 1)")
    ap.add_argument("--ready-timeout", type=int, default=120,
                    help='seconds to wait for the "player engine ready" log line (default: 120)')
    ap.add_argument("--log-dir", help="where the app's output is saved (default: a new temporary folder)")
    a = ap.parse_args()

    log_dir = a.log_dir or tempfile.mkdtemp(prefix="lightsound-mem-")
    os.makedirs(log_dir, exist_ok=True)
    for n in range(a.runs):
        res = run_once(a.binary, a.app_args, a.settle, a.samples, a.interval, a.ready_timeout, log_dir)
        res["label"] = a.label
        res["run"] = n + 1
        print(json.dumps(res), flush=True)
        if not res["ready"]:
            print("warning: the app never logged 'player engine ready'; is it signed in?", file=sys.stderr)


if __name__ == "__main__":
    main()
