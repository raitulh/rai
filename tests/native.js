'use strict';
const assert = require('node:assert/strict'),
  fs = require('fs'),
  path = require('path'),
  os = require('os'),
  { execFileSync } = require('child_process');
const rai = require('..'),
  { host } = require('../src/native');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rai native ')),
  cc = process.env.CC || 'cc';
const flags = [
  '-std=c99',
  '-pedantic',
  '-O2',
  '-ffp-contract=off',
  '-Wall',
  '-Wextra',
  '-Werror',
  '-fno-inline',
];
if (process.platform === 'linux' && !process.env.RAI_NO_SANITIZER)
  flags.push('-fsanitize=undefined', '-fno-sanitize-recover=all');
function execute(code, args = []) {
  const f = path.join(dir, 'kernel.c'),
    out = path.join(dir, 'prog');
  fs.writeFileSync(f, code);
  execFileSync(cc, [...flags, f, '-lm', '-o', out], { timeout: 30000 });
  return execFileSync(out, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60000,
  });
}
const read = (name) => fs.readFileSync('examples/' + name + '.rai', 'utf8');
function test(src, body) {
  execute(
    rai.emitC(src) +
      '\nint main(void){\nRaiInputs in=RAI_DEFAULT_INPUTS;\nRaiOutputs out={0};\n' +
      body +
      '\nreturn 0;}\n',
  );
}
try {
  test(
    read('shared'),
    `
   RaiState state=RAI_DEFAULT_STATE;
   static RaiSlot buffer[RAI_SCRATCH_WORDS+1];
   buffer[RAI_SCRATCH_WORDS].i=97;
   out.p0_first=33;
   if(rai_tick_into(&in,&out,&state,0,RAI_SCRATCH_WORDS)!=-2)return 1;
   if(rai_tick_into(&in,&out,&state,buffer,RAI_SCRATCH_WORDS-1)!=-3)return 2;
   if(out.p0_first!=33||RAI_CONSTANT_BYTES!=4)return 3;
   if(rai_tick_into(&in,&out,&state,buffer,RAI_SCRATCH_WORDS))return 4;
   if(out.p0_first!=13||out.p1_second!=-20||buffer[RAI_SCRATCH_WORDS].i!=97)return 5;`,
  );
  const files = fs.readdirSync('examples').filter((x) => x.endsWith('.rai'));
  for (const file of files) {
    const src = read(file.slice(0, -4));
    try {
      const actual = execute(host(rai.compile(src)))
        .trim()
        .split('\n')
        .filter(Boolean);
      const { ports } = rai.run(src);
      assert.equal(ports.length, actual.length);
      ports.forEach((port, i) => {
        const [name, value] = actual[i].split(' = ');
        assert.equal(name, port.name);
        assert.ok(Math.abs(+value - port.value) <= Math.max(1, Math.abs(port.value)) * 1e-8);
      });
    } catch (e) {
      console.error(file);
      throw e;
    }
  }
  console.log('C99 host builds and default outputs matched for ' + files.length + ' examples.');
  execute(
    '#define RAI_ACCEL_I8 test_accel\n' +
      rai.emitC(read('dense-int8')) +
      `
static int abort_call;
int32_t test_accel(const RaiSlot *x,const RaiSlot *w,RaiSlot *y,uint32_t m,uint32_t k,uint32_t n) {
    if(abort_call)return 1;
    for(uint32_t i=0;i<m;i++)for(uint32_t j=0;j<n;j++){
        int32_t s=0;
        for(uint32_t t=0;t<k;t++)s+=x[i*k+t].i*w[t*n+j].i;
        y[i*n+j].i=s;
    }
    return 0;
}
int main(void){
    RaiInputs in=RAI_DEFAULT_INPUTS;
    RaiOutputs out={0};
    if(rai_step(&in,&out)||out.p0_action!=0||out.p1_score!=14)return 1;
    abort_call=1;
    if(rai_step(&in,&out)<=0||out.p1_score!=14)return 2;
    return 0;
}
`,
  );
  test(
    'input x:f32=1.0\noutput q=quantize(x,1.0)\noutput rounded=half(x)',
    `
    for(int i=-256;i<256;i++){
      in.p0_x=i+0.5f;
      int y=i+(i%2!=0);
      if(y>127)y=127;
      if(y<-128)y=-128;
      if(rai_step(&in,&out)||out.p0_q!=y||out.p1_rounded!=in.p0_x)return 1;
    }
    in.p0_x=65520.0f;
    if(rai_step(&in,&out)<=0)return 2;
  `,
  );
  test(
    read('motor'),
    `for(unsigned d=0;d<65536;d++)for(unsigned g=0;g<256;g++){
 in.p0_distance_cm=d;in.p1_gain=g;
 unsigned x=d>15?(d-15)*g:0;
 if(rai_step(&in,&out)||out.p0_pwm!=(x>255?255:x))return 1;
 }`,
  );
  test(
    read('neuron'),
    `for(int a=-128;a<=127;a++)for(int b=-128;b<=127;b++)for(int c=-128;c<=127;c++){
 in.p0_x0=a;in.p1_x1=b;in.p2_x2=c;
 int x=2*a-3*b+4*c+3;
 if(rai_step(&in,&out)||out.p0_activation!=(x<-128?-128:x>127?127:x))return 1;
 }`,
  );
  test(
    read('track').trim() + '\ncheck sample>=0',
    `RaiState s=RAI_DEFAULT_STATE;
 for(int i=0;i<100;i++){if(rai_tick(&in,&out,&s))return 1;}
 if(out.p0_level!=80)return 2;
 in.p0_sample=-9;
 if(rai_tick(&in,&out,&s)!=3 || out.p0_level!=80 || s.p0_level!=80 || s.p1!=0)return 3;`,
  );
  test(
    read('robot'),
    `RaiState s=RAI_DEFAULT_STATE;RaiClock clock={0};uint32_t missed;
 if(rai_poll(0,&clock,&in,&out,&s,&missed)||out.p0_pwm!=135)return 1;
 if(rai_poll(1,&clock,&in,&out,&s,&missed)!=-1)return 2;
 in.p1_valid=0;if(rai_poll(31000,&clock,&in,&out,&s,&missed)||missed!=2||out.p0_pwm)return 3;
 clock.last=UINT32_MAX-1000;
 if(rai_poll(8999,&clock,&in,&out,&s,&missed)||missed)return 4;`,
  );
  test('input idx=1\noutput y=at([6,8],idx)', 'in.p0_idx=-1;if(rai_step(&in,&out)!=2)return 1;');
  test(
    'input x = 0\noutput ok = x != 0 and 7 / x > 0',
    'if(rai_step(&in,&out)||out.p0_ok)return 1;',
  );
  test('input x = 0\noutput y = -2147483648 / x', 'in.p0_x=-1;if(rai_step(&in,&out)!=2)return 1;');
  test(
    'input d:q16=5.5\noutput outval=d/q16(2)',
    'if(rai_step(&in,&out)||out.p0_outval!=180224)return 1;',
  );
  // Full matrix output, branch-local constants, mixed dynamic lanes and fault rollback.
  for (const optimize of [true, false]) {
    for (const k of [1, 3, 16, 31]) {
      const x = Array.from({ length: 2 }, (_, i) =>
        Array.from({ length: k }, (_, j) => ((i * 79 + j * 27) % 256) - 128),
      );
      const w = Array.from({ length: k }, (_, i) =>
        Array.from({ length: 7 }, (_, j) => ((i * 91 + j * 101) % 256) - 128),
      );
      const y = x.flatMap((row) => w[0].map((_, j) => row.reduce((a, v, t) => a + v * w[t][j], 0)));
      const src =
        'z=matmul(' +
        JSON.stringify(x) +
        ',' +
        JSON.stringify(w) +
        ')\n' +
        y.map((_, i) => 'output lane' + i + '=at(z,' + i + ')').join('\n');
      execute(
        rai.emitC(src, { optimize }) +
          'int main(void){RaiInputs a=RAI_DEFAULT_INPUTS; RaiOutputs b={0};if(rai_step(&a,&b))return 1;' +
          y.map((v, i) => 'if(b.p' + i + '_lane' + i + '!=(' + v + '))return 2;').join('') +
          'return 0;}',
      );
    }
    const src = [
      'input x=0',
      'state count=0',
      'count=count+1',
      'output y=0',
      'if x!=0 {',
      'v=matmul([x,2],[[1,2,3,4],[5,6,7,8]])',
      'y=at(v,3)',
      '}',
    ].join('\n');
    execute(
      rai.emitC(src, { optimize }) +
        `
int main(void) {
    RaiInputs a=RAI_DEFAULT_INPUTS; RaiOutputs out={0}; RaiState s=RAI_DEFAULT_STATE;
    for(int i=-131;i<=131;i++){
      a.p0_x=i;
      int old=s.p0_count,prev=out.p0_y;
      int e=rai_tick(&a,&out,&s);
      if(i < -128 || i>127){if(e!=6||old!=s.p0_count||prev!=out.p0_y)return 1;}
      else if(e||s.p0_count!=old+1||out.p0_y!=(i?4*i+16:0))return 2;
    }
    return 0;
}`,
    );
  }
  test(
    'x=[-128,0,127]\noutput y=sum(dequantize(x,1.0))',
    'if(rai_step(&in,&out)||out.p0_y!=-1.0f)return 1;',
  );
  test(
    'input x=0\noutput y=0\nif x>0 { y=dot8([1],[128]) }',
    'if(rai_step(&in,&out)){return 1;} in.p0_x=1;if(rai_step(&in,&out)!=3)return 2;',
  );
  test(
    'output y=at([-2147483648,2147483647],0)',
    'if(rai_step(&in,&out)||out.p0_y!=INT32_MIN)return 1;',
  );
  const vector = Array(32).fill(1),
    data = JSON.stringify(Array(32).fill(vector));
  test(
    'y=matmul(' + data + ',' + JSON.stringify(vector) + ')\noutput total=sum(y)',
    'if(rai_step(&in,&out)||out.p0_total!=1024)return 1;',
  );
  console.log(
    'OK | 33,554,432 fixed PWM and INT8 input combinations, bounds, timer wrap, fault rollback and 32x32 matvec',
  );
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
