"""Tests for measure-memory.py. Run with: python3 -m unittest discover -s tools -p 'test_*.py'"""
import json, os, subprocess, sys, time, unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "measure-memory.py")


def run(*args):
    return subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True, timeout=60)


class PidMode(unittest.TestCase):
    def setUp(self):
        # A fixed two-process tree: a parent that starts an http.server child and burns a little CPU.
        parent = ("import subprocess, sys, time\n"
                  "subprocess.Popen([sys.executable, '-m', 'http.server', '0', '--bind', '127.0.0.1'],"
                  " stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)\n"
                  "while True:\n    sum(range(20000)); time.sleep(0.01)\n")
        self.proc = subprocess.Popen([sys.executable, "-c", parent], start_new_session=True)
        time.sleep(1)

    def tearDown(self):
        os.killpg(self.proc.pid, 9)
        self.proc.wait()

    def test_samples_a_running_tree_without_killing_it(self):
        r = run("--pid", str(self.proc.pid), "--label", "t", "--samples", "3", "--interval", "1")
        self.assertEqual(r.returncode, 0, r.stderr)
        res = json.loads(r.stdout.strip().splitlines()[-1])
        self.assertEqual(res["label"], "t")
        self.assertEqual(res["pid"], self.proc.pid)
        self.assertNotIn("freed_on_quit_mb", res)
        self.assertNotIn("ready", res)
        self.assertGreater(res["total_pss_mb"], 0)
        self.assertEqual(res["by_type"]["main"]["processes"], 2)
        # CPU time over the sampling window, per type and in total.
        self.assertIn("cpu_seconds", res["by_type"]["main"])
        self.assertGreater(res["cpu_seconds"], 0)
        self.assertAlmostEqual(res["cpu_seconds"], sum(t["cpu_seconds"] for t in res["by_type"].values()), places=2)
        # Nothing was killed.
        self.assertIsNone(self.proc.poll())

    def test_needs_a_binary_or_a_pid(self):
        r = run("--label", "x")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("--pid", r.stderr)

    def test_rejects_both_a_binary_and_a_pid(self):
        r = run("/bin/true", "--pid", str(self.proc.pid))
        self.assertNotEqual(r.returncode, 0)


if __name__ == "__main__":
    unittest.main()
