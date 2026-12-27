"""Exercise an installed wheel or use PYTHONPATH=python from the project root."""

import json
from pathlib import Path
import subprocess
import unittest

from rai import Machine, RaiError, run

ROOT = Path(__file__).resolve().parents[1]


class PythonAPI(unittest.TestCase):
    def test_state(self):
        with Machine.from_file(ROOT / "examples/track.rai", strict=True) as m:
            self.assertEqual(m.info["version"], "0.10.0-alpha.1")
            self.assertEqual(m.preview({"sample": 80})["outputs"], {"level": 20})
            self.assertEqual(m.snapshot(), {"level": 0})
            got = [m.tick({"sample": x})["outputs"]["level"] for x in (80, 80, 80, 0)]
            self.assertEqual(got, [20, 35, 46, 34])
            with self.assertRaises(RaiError):
                m.tick()
            with self.assertRaises(ValueError):
                m.tick({"sample": float("nan")})
            with self.assertRaises(TypeError):
                m.tick({"sample": True})
            self.assertEqual(m.snapshot(), {"level": 34})
            m.reset()
            self.assertEqual(m.tick({"sample": 80})["tick"], 1)
        m.close()
        with self.assertRaises(RuntimeError):
            m.snapshot()

    def test_diagnostics(self):
        with self.assertRaises(RaiError) as ctx:
            Machine("input sample=3\noutput result = missing")
        self.assertEqual(ctx.exception.line, 2)
        with Machine("input x=1\nstate a=0\na=a+x\ncheck x>0") as m:
            m.tick()
            with self.assertRaises(RaiError) as ctx:
                m.tick({"x": -37})
            self.assertEqual(ctx.exception.line, 4)
            self.assertEqual(m.snapshot(), {"a": 1})

    def test_bangla_and_modules(self):
        self.assertEqual(
            run("ইনপুট মান=৩\nআউটপুট ফল=মান*২", {"মান": 7})["outputs"], {"ফল": 14}
        )
        with Machine(
            "use gain\noutput x=gain.twice(7)", modules={"gain": "fn twice(v)=>v*2"}
        ) as m:
            self.assertEqual(m.tick()["outputs"], {"x": 14})

    def test_clock(self):
        with Machine.from_file(ROOT / "examples/rover.rai") as m:
            self.assertEqual(m.poll(4)["outputs"]["pwm"], 135)
            self.assertIsNone(m.poll(100))
            self.assertEqual(m.poll(30005)["missed"], 2)

    def test_examples(self):
        # Compare the installed release with the checkout in one Node process.
        js = """const fs=require('fs'),rai=require('./');
        const results={};
        for(const name of fs.readdirSync('examples').filter(n=>n.endsWith('.rai'))){
          const src=fs.readFileSync('examples/'+name,'utf8');
          const {ports,traces,state}=rai.run(src);
          results[name]={outputs:Object.fromEntries(ports.map(p=>[p.name,p.value])),traces,state};
        }
        console.log(JSON.stringify(results))"""
        expected = json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT))
        for name, reference in expected.items():
            with (
                self.subTest(name=name),
                Machine.from_file(ROOT / "examples" / name) as m,
            ):
                actual = m.tick()
                self.assertEqual({k: actual[k] for k in reference}, reference)
        print(len(expected), "Python programs matched the checkout")


if __name__ == "__main__":
    unittest.main()
