# Rai for Python

Run a Rai program in a persistent local Node.js 20+ process. Python 3.9+ and Node.js are required. The wheel bundles the matching Rai engine and requires no third-party Python packages at runtime.

~~~python
from rai import Machine

with Machine("input sample = 80\ntrack level = sample over 4", strict=True) as m:
    levels = [m.tick({"sample": x})["outputs"]["level"] for x in [80, 80, 80, 0]]
    assert levels == [20, 35, 46, 34]
~~~

Use `Machine.from_file(path)` for a UTF-8 file. Supply any project modules explicitly as `modules={"drive": source, "limits": other_source}`. Built-in modules work automatically. Use the context manager or call close() to stop the process. Input records are dictionaries of finite numbers. Calls on a single machine are serialized. No service or network is needed.
