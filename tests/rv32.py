"""Exercise direct ELF output using a 32-bit RISC-V CPU emulator."""
from pathlib import Path
import os, tempfile, json, subprocess, struct
from elftools.elf.elffile import ELFFile
from unicorn import Uc, UC_ARCH_RISCV, UC_MODE_RISCV32
from unicorn import riscv_const as rv

os.chdir(Path(__file__).resolve().parents[1])
CODE, END, BASE = 0x10000,0x100000,0x200000
IN, OUT, STATE, WORK = (BASE+4096*i for i in range(4))
def pack(words):
    return struct.pack('<'+'i'*len(words),*words)
def run(folder,case):
    with (folder/(str(case['key'])+'.o')).open('rb') as file:
        obj=ELFFile(file)
        assert obj.elfclass==32 and obj['e_machine']=='EM_RISCV' and obj['e_type']=='ET_REL'
        code=obj.get_section_by_name('.text').data()
        symbol=obj.get_section_by_name('.symtab').get_symbol_by_name('rai_rv32_tick')[0]
        assert symbol['st_size']==len(code) and symbol['st_value']==0
    vm=Uc(UC_ARCH_RISCV,UC_MODE_RISCV32)
    vm.mem_map(CODE,0x80000)
    vm.mem_write(CODE,code)
    vm.mem_map(END,4096)
    vm.mem_map(BASE,4096*4)
    cap=case['words']
    def call(p=IN,n=cap):
        for reg,v in enumerate([p,OUT,STATE,WORK,n],rv.UC_RISCV_REG_A0):
            vm.reg_write(reg,v)
        vm.reg_write(rv.UC_RISCV_REG_RA,END)
        vm.reg_write(rv.UC_RISCV_REG_SP,BASE+4000)
        vm.emu_start(CODE,END,count=2500000)
        assert vm.reg_read(rv.UC_RISCV_REG_PC)==END and vm.reg_read(rv.UC_RISCV_REG_SP)==BASE+4000
        return struct.unpack('<i',struct.pack('<I',vm.reg_read(rv.UC_RISCV_REG_A0)))[0]
    assert call(0)==-2 and call(IN+2)==-2 and call(n=cap-1)==-3
    vm.mem_write(STATE,pack(case['init'])+b'guard')
    vm.mem_write(WORK,bytes([170])*(cap*4)+b'guard')
    for i,(values,line,outputs,states) in enumerate(case['rows']):
        vm.mem_write(IN,pack(values)+b'guard')
        before=b'_'*(4*case['ports'])
        vm.mem_write(OUT,before+b'guard')
        rc=call()
        ctx=(case['name'],i,values)
        assert rc==line,(ctx,'status',rc,line)
        for addr,expected in [(OUT,before if line else pack(outputs)),(STATE,pack(states)),(IN,pack(values)),(WORK+cap*4,b'')]:
            got=vm.mem_read(addr,len(expected)+5)
            assert got==expected+b'guard',(ctx,hex(addr),got,expected)
    return len(case['rows'])
with tempfile.TemporaryDirectory() as folder:
    subprocess.run(['node','tests/rv32-vectors.js',folder],check=True)
    folder=Path(folder)
    cases=json.loads((folder/'cases.json').read_text())
    count=sum(run(folder,c) for c in cases)
    print(len(cases),'RV32IM objects,',count,'frames, parity + scratch guards + rollback passed')
