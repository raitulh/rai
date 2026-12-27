"""Freestanding C backend and CPU-emulation checks, independent of board SDKs."""

import os, tempfile, subprocess
from pathlib import Path
import ziglang
from elftools.elf.elffile import ELFFile
from unicorn import (
    Uc,
    UC_ARCH_ARM,
    UC_MODE_THUMB,
    UC_MODE_MCLASS,
    UC_ARCH_RISCV,
    UC_MODE_RISCV32,
)
import unicorn.arm_const as arm
import unicorn.riscv_const as rv

os.chdir(Path(__file__).resolve().parents[1])
zig = os.getenv("ZIG") or Path(ziglang.__file__).parent / (
    "zig.exe" if os.name == "nt" else "zig"
)
platforms = {
    "thumb-freestanding-eabi": ["-mcpu=cortex_m4"],
    "riscv32-freestanding": ["-mcpu=generic_rv32+m"],
    "wasm32-freestanding": [],
    "aarch64-macos": [],
    "x86_64-windows-gnu": [],
    "x86_64-linux-gnu": [],
}
checks = {
    "sparse16": ("int8_t", list(range(-128, 128))),
    "bench16": ("int8_t", list(range(-128, 128))),
    "track": ("int32_t", [80, 80, 80, 0, -48, -82, 100, -341] * 8),
    "rover": ("uint16_t", [420, 150, 660, 420, 90, 380] * 10),
    "robot": ("uint16_t", [420, 150, 660, 420, 90, 380] * 10),
    "classifier": ("int8_t", list(range(-32, 32))),
    "fixed": ("int32_t", [i * 65536 for i in range(-32, 32)]),
}


def harness(name, ctype, values):
    import json, re

    if name in ("bench16", "sparse16"):
        w = json.loads(
            re.search(
                r"^weights = (.+)$", Path("examples/" + name + ".rai").read_text(), re.M
            )[1]
        )
    results = []
    level = carry = 0
    for i, x in enumerate(values):
        if name in ("bench16", "sparse16"):
            v = [x] + list(range(-7, 8))
            results.append(
                max(sum(v[i] * w[i][j] for i in range(16)) for j in range(16))
            )
        elif name == "track":
            total = level * 3 + x + carry
            level = int(total / 4)
            carry = total - 4 * level
            results.append(level)
        elif name in ("robot", "rover"):
            results.append(min(255, max(0, (x - 150) // 2)) if i % 6 != 3 else 0)
        elif name == "classifier":
            results.append(0 if x >= 5 else 1)
        elif name == "fixed":
            results.append(x // 4)
    field, answer = {
        "sparse16": ("x0", "peak"),
        "bench16": ("x0", "peak"),
        "track": ("sample", "level"),
        "rover": ("distance", "pwm"),
        "robot": ("distance", "pwm"),
        "classifier": ("left", "direction"),
        "fixed": ("demand", "scaled"),
    }[name]
    return (
        """
int verify(void){
    static volatile const """
        + ctype
        + """ samples[]={"""
        + ",".join(map(str, values))
        + """};
    static const int32_t expected[]={"""
        + ",".join(map(str, results))
        + """};
    RaiInputs in = RAI_DEFAULT_INPUTS;
    RaiState memory = RAI_DEFAULT_STATE;
    RaiOutputs out = {0};
    for (unsigned i=0; i<sizeof(samples)/sizeof(samples[0]); ++i) {
        in.p0_"""
        + field
        + """=samples[i];
        """
        + ("in.p1_valid=i%6!=3;" if name in ("robot", "rover") else "")
        + """
        if(rai_tick(&in,&out,&memory)||out."""
        + ("p1_" if name in ("bench16", "sparse16") else "p0_")
        + answer
        + """!=expected[i])return i+1;
    }
    return 0;
}
"""
    )


def emulate(file, thumb):
    if thumb:
        vm = Uc(UC_ARCH_ARM, UC_MODE_THUMB | UC_MODE_MCLASS)
        sp, result, lr, pc = (
            arm.UC_ARM_REG_SP,
            arm.UC_ARM_REG_R0,
            arm.UC_ARM_REG_LR,
            arm.UC_ARM_REG_PC,
        )
    else:
        vm = Uc(UC_ARCH_RISCV, UC_MODE_RISCV32)
        sp, result, lr, pc = (
            rv.UC_RISCV_REG_SP,
            rv.UC_RISCV_REG_A0,
            rv.UC_RISCV_REG_RA,
            rv.UC_RISCV_REG_PC,
        )
    vm.mem_map(0x10000, 0x100000)
    with open(file, "rb") as f:
        elf = ELFFile(f)
        entry = elf.header.e_entry
        for seg in elf.iter_segments(type="PT_LOAD"):
            vm.mem_write(seg.header.p_vaddr, seg.data())
    vm.reg_write(sp, 0xF0000)
    vm.reg_write(lr, 0x80000 + thumb)
    vm.emu_start(entry, 0x80000, count=2000000)
    assert vm.reg_read(pc) == 0x80000
    assert vm.reg_read(result) == 0, vm.reg_read(result)


with tempfile.TemporaryDirectory() as tmp:
    directory = Path(tmp)
    for name in [
        *checks,
        "dense-int8",
        "low-precision",
        "voltage",
        "neuron",
        "pulse",
        "track-bn",
        "filter",
    ]:
        dest = directory / (name + ".c")
        subprocess.run(
            ["node", "rai.js", "c", "examples/" + name + ".rai", dest], check=True
        )
    for target, flags in platforms.items():
        cmd = [
            zig,
            "cc",
            "-target",
            target,
            *flags,
            "-ffreestanding",
            "-std=c99",
            "-O2",
            "-ffp-contract=off",
            "-Wall",
            "-Wextra",
            "-Werror",
        ]
        for f in sorted(directory.glob("*.c")):
            subprocess.run([*cmd, "-c", f, "-o", directory / "kernel.o"], check=True)
        print(target, len(list(directory.glob("*.c"))), "object builds", flush=True)
        if target.startswith(("thumb", "riscv", "wasm")):
            for name, args in checks.items():
                f = directory / "test.src"
                f.write_text(
                    (directory / (name + ".c")).read_text() + harness(name, *args)
                )
                binary = directory / "test.elf"
                link = (
                    ["-Wl,--no-entry", "-Wl,--export=verify"]
                    if target.startswith("wasm")
                    else ["-Wl,-e,verify"]
                )
                subprocess.run(
                    [*cmd, "-x", "c", f, "-nostdlib", *link, "-o", binary], check=True
                )
                if target.startswith("wasm"):
                    subprocess.run(
                        [
                            "node",
                            "-e",
                            "const e=new WebAssembly.Instance(new WebAssembly.Module(require('fs').readFileSync(process.argv[1]))).exports.verify();if(e)throw Error('Mismatch at '+e)",
                            binary,
                        ],
                        check=True,
                    )
                else:
                    emulate(binary, target.startswith("thumb"))
                print(name, len(args[1]), "matched", flush=True)
