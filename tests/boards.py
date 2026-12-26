"""Execute two linked Arduino loops with synthetic time and serial calls.
Use builds made with the toolchains in boards/README.md. Symbols and ABI are SDK-specific.
"""

from pathlib import Path
import os
import tempfile

os.chdir(Path(__file__).resolve().parents[1])
from elftools.elf.elffile import ELFFile
import unicorn as u, unicorn.riscv_const as rv, unicorn.arm_const as arm, subprocess


def validate(board, folder):
    stm = board == "stm32f4"
    if stm:
        vm = u.Uc(u.UC_ARCH_ARM, u.UC_MODE_THUMB | u.UC_MODE_MCLASS)
        r0, r1, pc, sp, lr = (
            arm.UC_ARM_REG_R0,
            arm.UC_ARM_REG_R1,
            arm.UC_ARM_REG_PC,
            arm.UC_ARM_REG_SP,
            arm.UC_ARM_REG_LR,
        )
    else:
        vm = u.Uc(u.UC_ARCH_RISCV, u.UC_MODE_RISCV32)
        r0, r1, pc, sp, lr = (
            rv.UC_RISCV_REG_A0,
            rv.UC_RISCV_REG_A1,
            rv.UC_RISCV_REG_PC,
            rv.UC_RISCV_REG_SP,
            rv.UC_RISCV_REG_RA,
        )
    pages = set()
    with open("boards/.pio/build/" + board + "/firmware.elf", "rb") as stream:
        elf = ELFFile(stream)
        syms = {
            s.name: s["st_value"]
            for s in elf.get_section_by_name(".symtab").iter_symbols()
        }
        for seg in elf.iter_segments():
            if seg["p_type"] != "PT_LOAD" or not seg["p_memsz"]:
                continue
            base = seg["p_vaddr"]
            for page in range(base & ~4095, base + seg["p_memsz"], 4096):
                if page not in pages:
                    vm.mem_map(page, 4096)
                    pages.add(page)
            if seg["p_filesz"]:
                vm.mem_write(base, seg.data())
    if not stm:
        vm.reg_write(rv.UC_RISCV_REG_GP, syms["__global_pointer$"])
    vm.mem_map(0x10000000, 0x11000)
    vm.reg_write(sp, 0x10010000)
    loop = syms["loop" if stm else "_Z4loopv"]
    out = []

    def fake_io(vm, addr, size, name):
        if name == "micros":
            vm.reg_write(r0, now)
        else:
            arg = vm.reg_read(r1)
            out.append(chr(arg) if name.endswith("printEc") else str(arg))
            if "println" in name:
                out.append("\n")
            vm.reg_write(r0, 1)
        vm.reg_write(pc, vm.reg_read(lr))

    for name, addr in syms.items():
        if name == "micros" or ("5Print5printE" in name or "5Print7printlnEli" in name):
            vm.hook_add(
                u.UC_HOOK_CODE, fake_io, user_data=name, begin=addr & ~1, end=addr & ~1
            )
    for i in range(240):
        now = (0xFFFF0000 + i * 2500) & 0xFFFFFFFF
        vm.reg_write(lr, 0x10010000 | stm)
        try:
            vm.emu_start(loop, 0x10010000, count=4096)
        except Exception:
            print(board, "PC", hex(vm.reg_read(pc)), i)
            raise
        assert vm.reg_read(pc) == 0x10010000
        assert vm.reg_read(sp) == 0x10010000
        assert (
            int.from_bytes(vm.mem_read(syms["_ZL8sequence"], 4), "little") == 1 + i // 4
        )
    serial = "".join(out)
    assert len(serial.strip().splitlines()) == 60
    path = Path(folder) / (board + "-emulated.csv")
    path.write_text(serial)
    subprocess.run(["node", "tools/verify-serial.js", str(path)], check=True)
    print(
        board,
        "240 polls, 60 emitted rows, 180 early polls, counter wrap passed",
        flush=True,
    )


with tempfile.TemporaryDirectory() as folder:
    for target in ("stm32f4", "esp32-c3"):
        validate(target, folder)
