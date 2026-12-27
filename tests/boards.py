"""Execute linked robot and inference firmware with synthetic time and serial calls.
Use builds made with the toolchains in boards/README.md. Symbols and ABI are SDK-specific.
"""

from pathlib import Path
import os
import tempfile

os.chdir(Path(__file__).resolve().parents[1])
from elftools.elf.elffile import ELFFile
import unicorn as u, unicorn.riscv_const as rv, unicorn.arm_const as arm, subprocess


def validate(board, folder, ai=False):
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
    with open(
        "boards/.pio/build/" + board + ("-ai" if ai else "") + "/firmware.elf", "rb"
    ) as stream:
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
    if board == 'esp32-c3-direct':
        return wheels(vm,syms,loop,pc,sp,lr,folder)
    if ai:
        return serial_ai(vm, syms, loop, board, r0, pc, sp, lr)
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


def wheels(vm,syms,loop,pc,sp,lr,folder):
    import struct
    rows=[]
    calls=0
    def trap(vm,addr,size,name):
        nonlocal calls
        if name=="rai_rv32_tick":
            calls+=1
            return
        if name=="micros":
            vm.reg_write(rv.UC_RISCV_REG_A0,now)
        else:
            regs=[vm.reg_read(rv.UC_RISCV_REG_A0+i) for i in range(4)]
            ins=struct.unpack("<iii",vm.mem_read(regs[1],12))
            outs=struct.unpack("<ii",vm.mem_read(regs[2],8))
            rows.append(",".join(map(str,[regs[0],*ins,*outs,regs[3]])))
        vm.reg_write(pc,vm.reg_read(lr))
    for name in ("rai_report","micros","rai_rv32_tick"):
        vm.hook_add(u.UC_HOOK_CODE,trap,user_data=name,begin=syms[name],end=syms[name])
    for i in range(1024):
        now=(0xffff0000+i*2500)&0xffffffff
        vm.reg_write(lr,0x10010000)
        vm.emu_start(loop,0x10010000,count=4096)
        assert vm.reg_read(pc)==vm.reg_read(sp)==0x10010000
        assert calls==len(rows)==i//4+1
    report=Path(folder)/'wheels.csv'
    report.write_text("\n".join(rows)+"\n")
    subprocess.run(["node","tools/verify-wheels.js",str(report)],check=True)
    print("esp32-c3-direct: 1024 polls, 256 native calls, 768 early returns, synthetic clock wrap")


def serial_ai(vm, syms, loop, board, r0, pc, sp, lr):
    from collections import deque
    import sys

    sys.path.insert(0, str(Path("tools").resolve()))
    import board_check as bc

    pending = deque()
    replies = []
    now = 0xFFFFFFF8

    def emulate_io(vm, addr, size, name):
        nonlocal now
        if name == "micros":
            vm.reg_write(r0, now)
            now = (now + 11) & 0xFFFFFFFF
        elif name == "rai_read_byte":
            vm.reg_write(r0, pending.popleft() if pending else 0xFFFFFFFF)
        elif name == "rai_send":
            ptr = vm.reg_read(r0)
            replies.append(bytes(vm.mem_read(ptr, 48)).split(b"\0", 1)[0])
        vm.reg_write(pc, vm.reg_read(lr))

    for name in ("micros", "rai_read_byte", "rai_send"):
        addr = syms[name] & ~1
        vm.hook_add(u.UC_HOOK_CODE, emulate_io, user_data=name, begin=addr, end=addr)

    def pump(data):
        pending.extend(data)
        vm.reg_write(lr, 0x10010000 | (board == "stm32f4"))
        try:
            vm.emu_start(loop, 0x10010000, count=60000)
        except u.UcError:
            print(board, "PC", hex(vm.reg_read(pc)), "return", hex(vm.reg_read(lr)))
            raise
        assert vm.reg_read(pc) == 0x10010000 and vm.reg_read(sp) == 0x10010000

    for payload, reply in [
        (b"BAD\n", b"E,frame\n"),
        (b"R" + b"0" * 37 + b"1\n", b"E,xor\n"),
        (b"?\n", b"RAI7,16\n"),
    ]:
        pump(payload)
        assert replies.pop() == reply
    xs = bc.vectors(256)
    for seq, (values, target) in enumerate(zip(xs, bc.reference(xs), strict=True)):
        msg = bc.request(seq, values)
        pump(msg[:9])
        assert not replies
        pump(msg[9:])
        assert len(replies) == 1 and not pending
        assert bc.check(replies.pop(), seq, target) == 11
    print(
        board,
        "256 serial inference replies matched the VM. Synthetic clock and UART.",
        flush=True,
    )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        for target in ("stm32f4", "esp32-c3"):
            validate(target, folder)
            validate(target, folder, ai=True)
        validate("esp32-c3-direct",folder)
