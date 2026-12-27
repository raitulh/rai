'use strict';
const { ranges } = require('./math');
const cname = (p, i) => 'p' + i + (/^[a-zA-Z0-9_]+$/.test(p.name) ? '_' + p.name.slice(0, 22) : '');
const ctypes = {
  i8: 'int8_t',
  u8: 'uint8_t',
  i16: 'int16_t',
  u16: 'uint16_t',
  i32: 'int32_t',
  q16: 'int32_t',
  f32: 'float',
};
const lit = (n, type) =>
  type === 'f32' ? n.toExponential(9) + 'f' : n === -2147483648 ? 'INT32_MIN' : String(n);
function generateC(p, { sparse = true } = {}) {
  const code = [
    '/* Rai ' +
      require('../package.json').version +
      '. Q16.16 fields use signed raw integer storage. */',
    '#define RAI_SCRATCH_BYTES ' + p.layout.scratchBytes + 'UL',
    '#define RAI_CONSTANT_BYTES ' + p.layout.constantBytes + 'UL',
    '#define RAI_SCRATCH_WORDS ' + p.layout.words + 'UL',
    '#include <stdint.h>',
    '#include <float.h>',
    '#ifndef RAI_TRACE',
    '#define RAI_TRACE(line, value) ((void)(value))',
    '#endif',
    '#define RAI_PERIOD_US ' + p.periodUs + 'UL',
  ];
  const line = (s) => code.push(s),
    put = (s) => line('    ' + s);
  if (p.ops.some((o) => o.op === 'softmax')) line('#include <math.h>');
  line('typedef union { int32_t i; float f; } RaiSlot;');
  if (p.ops.some((o) => o.op === 'matmul' && o.to.type === 'i32')) {
    line('#ifdef RAI_ACCEL_I8');
    line(
      'int32_t RAI_ACCEL_I8(const RaiSlot*,const RaiSlot*,RaiSlot*,uint32_t,uint32_t,uint32_t);',
    );
    line('#endif');
  }
  if (p.ops.some((o) => o.op === 'half' || o.op === 'quantize')) {
    line('static int32_t rai_round_even(float x){');
    put('float a=x<0?-x:x; int32_t n=(int32_t)a; float f=a-(float)n;');
    put('if(f>0.5f || (f==0.5f && (n&1)))++n;');
    put('return x<0?-n:n;');
    line('}');
  }
  for (const [type, fields] of [
    ['Inputs', p.inputs],
    ['Outputs', p.outputs],
    ['State', p.states],
  ]) {
    line('typedef struct {');
    fields.forEach((x, i) =>
      put(ctypes[x.type] + ' ' + cname(x, i) + ';' + (x.dim ? ' /* ' + x.dim + ' */' : '')),
    );
    if (!fields.length) put('uint8_t unused;');
    line('} Rai' + type + ';');
  }
  for (const [name, list] of [
    ['INPUTS', p.inputs],
    ['STATE', p.states],
  ])
    line(
      '#define RAI_DEFAULT_' +
        name +
        ' { ' +
        (list.map((x) => lit(x.value, x.type)).join(', ') || 0) +
        ' }',
    );
  line('int32_t rai_tick(const RaiInputs *in, RaiOutputs *out, RaiState *state);');
  line(
    'int32_t rai_tick_into(const RaiInputs *in, RaiOutputs *out, RaiState *state, RaiSlot *r, uint32_t words) {',
  );
  put('if (!in || !out || !state || !r) return -2;');
  put('if (words < RAI_SCRATCH_WORDS) return -3;');
  put(
    'typedef char RaiStorageCheck[sizeof(RaiSlot)*RAI_SCRATCH_WORDS==RAI_SCRATCH_BYTES ? 1 : -1];',
  );
  put('(void)sizeof(RaiStorageCheck);');
  put('int64_t w=0; uint32_t fuel=1000000UL;');
  put('(void)w; (void)fuel; (void)r; (void)in; (void)out; (void)state;');
  const { constants, owners, optimized } = p.layout;
  const data = new Map();
  for (const o of p.ops) {
    if (o.op !== 'data' || !constants[o.to.i]) continue;
    data.set(o.to.i, o.values);
    if (owners[o.to.i] !== o.to.i) continue;
    put(
      'static const ' +
        ctypes[constants[o.to.i]] +
        ' rai_d' +
        o.to.i +
        '[] = {' +
        o.values.map((x) => lit(x, o.to.type)).join(', ') +
        '};',
    );
    put('(void)rai_d' + o.to.i + ';');
  }
  const ref = (x) =>
    constants[x.i]
      ? 'rai_d' + owners[x.i] + '[0]'
      : 'r[' + p.layout.slot[x.i] + '].' + (x.type === 'f32' ? 'f' : 'i');
  const lane = (x, i) =>
    constants[x.i]
      ? 'rai_d' + owners[x.i] + '[' + i + ']'
      : 'r[' + p.layout.slot[x.i] + '+(' + i + ')].' + (x.type === 'f32' ? 'f' : 'i');
  const targets = new Set(p.ops.map((x) => x.target));
  const finite = (x) => '!(' + x + ' >= -FLT_MAX && ' + x + ' <= FLT_MAX)';
  p.ops.forEach((o, ix) => {
    const { op, to, args } = o,
      [a, b, c] = args.map(ref),
      [A, B] = args,
      d = to ? ref(to) : null;
    const assign = (x) => put(d + ' = ' + x + ';');
    const guard = (x) => put('if (' + x + ') return ' + o.line + ';');
    function wide(x) {
      put('w = ' + x + ';');
      guard('w < INT32_MIN || w > INT32_MAX');
      assign('(int32_t)w');
    }
    function range(x, lo, hi) {
      guard(x + ' < (' + lo + ') || ' + x + ' > ' + hi);
    }
    function loop(n, body) {
      put('for (uint32_t j=0; j<' + n + 'U; ++j) {');
      body();
      put('}');
    }
    if (targets.has(ix)) line('L' + ix + ':');
    put('/* ' + op + ' at line ' + o.line + ' */');
    const cost = o.cost ?? to?.count ?? 1;
    guard('fuel < ' + cost + 'U');
    put('fuel -= ' + cost + 'U;');
    switch (op) {
      case 'read':
      case 'load': {
        const input = op === 'read',
          ports = input ? p.inputs : p.states;
        assign((input ? 'in' : 'state') + '->' + cname(ports[o.index], o.index));
        break;
      }
      case 'store':
        if (['i8', 'i16', 'u8', 'u16'].includes(o.width)) range(a, ...ranges.get(o.width));
        assign(a);
        break;
      case 'lit':
        assign(lit(o.value, to.type));
        break;
      case 'track':
        put('w=(int64_t)' + d + ' * ' + (o.n - 1) + ' + ' + a + ' + ' + b + ';');
        assign('(int32_t)(w / ' + o.n + ')');
        put(b + '=(int32_t)(w % ' + o.n + ');');
        break;
      case 'neg':
        if (to.type === 'f32') assign('-' + a);
        else wide('-(int64_t)' + a);
        break;
      case 'bool':
        assign('!!' + a);
        break;
      case 'not':
        assign('!' + a);
        break;
      case '<':
      case '>':
      case '<=':
      case '>=':
      case '==':
      case '!=':
        assign(a + ' ' + op + ' ' + b);
        break;
      case '+':
      case '-':
      case '*':
      case '/':
      case '%': {
        if (op === '/' || op === '%') guard(b + ' == 0');
        if (to.type === 'f32') assign(a + ' ' + op + ' ' + b);
        else if (to.type === 'q16' && op === '*') wide('(int64_t)' + a + ' * ' + b + ' / 65536LL');
        else if (to.type === 'q16' && op === '/') wide('(int64_t)' + a + ' * 65536LL / ' + b);
        else wide('(int64_t)' + a + ' ' + op + ' ' + b);
        break;
      }
      case 'raw':
        assign(a);
        break;
      case 'cast': {
        if (to.type === A.type) assign(a);
        else if (to.type === 'f32') assign('(float)' + a + (A.type === 'q16' ? ' / 65536.0f' : ''));
        else if (A.type === 'f32') {
          const scale = to.type === 'q16' ? '65536.0' : '1.0';
          guard(
            '(double)' +
              a +
              ' * ' +
              scale +
              ' >= 2147483648.0 || (double)' +
              a +
              ' * ' +
              scale +
              ' < -2147483648.0',
          );
          assign('(int32_t)((double)' + a + ' * ' + scale + ')');
        } else if (to.type === 'q16') wide('(int64_t)' + a + ' * 65536LL');
        else assign(a + ' / 65536L');
        break;
      }
      case 'band':
      case 'bor':
      case 'bxor':
        range(a, 0, 65535);
        range(b, 0, 65535);
        assign(a + { band: ' & ', bor: ' | ', bxor: ' ^ ' }[op] + b);
        break;
      case 'shl':
      case 'shr':
        range(a, 0, 65535);
        range(b, 0, 15);
        assign('(int32_t)(((uint32_t)' + a + (op === 'shl' ? ' << ' : ' >> ') + b + ') & 65535UL)');
        break;
      case 'sat8':
      case 'sat_i8': {
        const [lo, hi] = ranges.get(op === 'sat8' ? 'u8' : 'i8');
        assign(
          a + ' < ' + lo + ' ? ' + lo + ' : (' + a + ' > ' + hi + ' ? ' + hi + ' : ' + a + ')',
        );
        break;
      }
      case 'mac8':
        range(b, -128, 127);
        range(c, -128, 127);
        wide('(int64_t)' + a + ' + (int64_t)' + b + ' * ' + c);
        break;
      case 'pack':
        args.forEach((x, i) => put(lane(to, i) + ' = ' + ref(x) + ';'));
        break;
      case 'data':
        if (constants[to.i]) break;
        put(
          '{ static const ' +
            ctypes[to.type] +
            ' data[] = {' +
            o.values.map((x) => lit(x, to.type)).join(', ') +
            '};',
        );
        loop(to.count, () => put(lane(to, 'j') + ' = data[j];'));
        put('}');
        break;
      case 'half':
      case 'quantize':
      case 'dequantize': {
        if (op !== 'half') guard(b + ' <= 0.0f');
        loop(A.count || 1, () => {
          const x = lane(A, 'j'),
            y = lane(to, 'j');
          if (op === 'half') {
            put('float x=' + x + '; float mag=x<0?-x:x;');
            guard('mag>=65520.0f');
            put('float q=0x1p-24f; while(mag>=2048.0f*q)q*=2.0f;');
            put(y + '=(float)rai_round_even(x/q)*q;');
          } else if (op === 'quantize') {
            put('double ratio=(double)' + x + '/(double)' + b + ';');
            put(y + '=ratio<=-128.0?-128:(ratio>=127.0?127:rai_round_even((float)ratio));');
          } else {
            if (constants[A.i] !== 'i8') range(x, -128, 127);
            put(y + '=(float)' + x + '*' + b + ';');
            guard(finite(y));
          }
        });
        break;
      }
      case 'softmax': {
        put('{ float top=' + a + '; float total=0;');
        loop(A.count, () => put('if(' + lane(A, 'j') + '>top)top=' + lane(A, 'j') + ';'));
        loop(A.count, () => {
          put('double diff=(double)' + lane(A, 'j') + '-top;');
          put(lane(to, 'j') + '=diff < -104.0 ? 0.0f : expf((float)diff);');
          put('total+=' + lane(to, 'j') + ';');
        });
        loop(A.count, () => put(lane(to, 'j') + '/=total;'));
        put('}');
        break;
      }
      case 'bias':
        loop(A.count, () => {
          const y = lane(to, 'j'),
            left = lane(A, 'j'),
            right = lane(B, 'j');
          if (A.type === 'f32') {
            put(y + '=' + left + '+' + right + ';');
            guard(finite(y));
          } else {
            put('w=(int64_t)' + left + '+' + right + ';');
            guard('w<INT32_MIN || w>INT32_MAX');
            put(y + '=(int32_t)w;');
          }
        });
        break;
      case 'transpose':
        loop(to.count, () =>
          put(
            lane(to, 'j') +
              '=' +
              lane(A, '(j%' + o.rows + 'U)*' + o.cols + 'U+j/' + o.rows + 'U') +
              ';',
          ),
        );
        break;
      case 'conv1d':
      case 'maxpool1d': {
        const conv = op === 'conv1d',
          fp = A.type === 'f32',
          start = 'j*' + o.stride + 'U';
        if (conv && !fp)
          for (const x of [A, B])
            if (constants[x.i] !== 'i8') loop(x.count, () => range(lane(x, 'j'), -128, 127));
        loop(to.count, () => {
          const x = lane(A, start + '+k');
          put((fp ? 'float' : 'int32_t') + ' total=' + (conv ? '0' : lane(A, start)) + ';');
          put('for(uint32_t k=' + (conv ? 0 : 1) + '; k<' + o.width + 'U; ++k){');
          if (!conv) put('if(' + x + '>total)total=' + x + ';');
          else if (fp) {
            put('volatile float product=' + x + '*' + lane(B, 'k') + '; total+=product;');
            guard(finite('total'));
          } else put('total+=' + x + '*' + lane(B, 'k') + ';');
          put('}');
          put(lane(to, 'j') + '=total;');
        });
        break;
      }
      case 'matmul': {
        const fp = A.type === 'f32';
        if (!fp) {
          // A lane is reused in several products. Validate it once per operand.
          // The compiler caps k at 4096, so every valid INT8 dot product fits i32.
          if (!optimized) put('#ifdef RAI_ACCEL_I8');
          for (const src of [A, B]) {
            if (constants[src.i] !== 'i8') loop(src.count, () => range(lane(src, 'j'), -128, 127));
          }
          if (optimized) put('#ifdef RAI_ACCEL_I8');
          put('{');
          // Keep the existing accelerator ABI. Adapters take contiguous 32-bit slots.
          for (const id of new Set([A.i, B.i])) {
            if (data.has(id))
              put(
                'static const RaiSlot wide' +
                  id +
                  '[] = {' +
                  data
                    .get(id)
                    .map((x) => '{' + lit(x, 'i32') + '}')
                    .join(', ') +
                  '};',
              );
          }
          const ptr = (x) => (data.has(x.i) ? 'wide' + x.i : '&r[' + p.layout.slot[x.i] + ']');
          guard('RAI_ACCEL_I8(' + [ptr(A), ptr(B), ptr(to), o.m, o.k, o.cols].join(',') + ')!=0');
          put('}');
          put('#else');
        }
        put('for (uint32_t i=0; i<' + o.m + 'U; ++i) {');
        // Bound emitted code size. Preserve the original fuel charge and validate
        // every source lane, even lanes with zero weight. FP32 order is unchanged.
        const weights =
          sparse &&
          !fp &&
          o.cols <= 32 &&
          B.count <= 256 &&
          constants[B.i] === 'i8' &&
          data.get(B.i);
        if (weights && weights.filter(Boolean).length * 4 <= weights.length) {
          put('/* sparse INT8 projection */');
          for (let j = 0; j < o.cols; j++) {
            const terms = [];
            for (let k = 0; k < o.k; k++) {
              const weight = weights[k * o.cols + j];
              if (weight) terms.push(lane(A, 'i*' + o.k + '+' + k) + ' * (' + weight + ')');
            }
            put(lane(to, 'i*' + o.cols + '+' + j) + ' = ' + (terms.join(' + ') || '0') + ';');
          }
        } else if (optimized && !fp && o.cols >= 4) {
          // Contiguous reads from each weight row, independent output columns.
          const y = lane(to, 'i*' + o.cols + '+j');
          // Shapes are nonempty. Seed from row zero to avoid a library memset
          // on freestanding targets that do not provide the C runtime.
          loop(o.cols, () => put(y + '=' + lane(A, 'i*' + o.k) + '*' + lane(B, 'j') + ';'));
          put('for(uint32_t k=1; k<' + o.k + 'U; ++k){');
          put('const int32_t x=' + lane(A, 'i*' + o.k + '+k') + ';');
          loop(o.cols, () => put(y + '+=x*' + lane(B, 'k*' + o.cols + '+j') + ';'));
          put('}');
        } else
          loop(o.cols, () => {
            put((fp ? 'float' : 'int32_t') + ' total=0;');
            put('for(uint32_t k=0; k<' + o.k + 'U; ++k){');
            const left = lane(A, 'i*' + o.k + '+k'),
              right = lane(B, 'k*' + o.cols + '+j');
            if (fp) {
              put('volatile float product=' + left + '*' + right + '; total+=product;');
              guard(finite('total'));
            } else {
              if (!optimized) {
                range(left, -128, 127);
                range(right, -128, 127);
              }
              put('total += ' + left + ' * ' + right + ';');
            }
            put('}');
            put(lane(to, 'i*' + o.cols + '+j') + ' = total;');
          });
        put('}');
        if (!fp) put('#endif');
        break;
      }
      case 'sum':
        assign('0');
        loop(A.count, () => {
          if (A.type === 'f32') {
            put(d + '+=' + lane(A, 'j') + ';');
            guard(finite(d));
          } else wide('(int64_t)' + d + ' + ' + lane(A, 'j'));
        });
        break;
      case 'at':
        range(b, 0, A.count - 1);
        assign(lane(A, b));
        break;
      case 'argmax':
        assign('0');
        loop(A.count, () =>
          put('if (' + lane(A, 'j') + ' > ' + lane(A, d) + ') ' + d + '=(int32_t)j;'),
        );
        break;
      case 'relu':
        if (A.shape)
          loop(A.count, () =>
            put(lane(to, 'j') + ' = ' + lane(A, 'j') + ' < 0 ? 0 : ' + lane(A, 'j') + ';'),
          );
        else assign(a + ' < 0 ? 0 : ' + a);
        break;
      case 'trace':
        put(
          'RAI_TRACE(' +
            o.line +
            ', ' +
            (A.type === 'q16' ? '((double)' + a + '/65536.0)' : a) +
            ');',
        );
        break;
      case 'count':
        range(a, 0, 1024);
        break;
      case 'check':
        guard('!' + a);
        break;
      case 'jz':
      case 'jnz':
      case 'jmp':
        put(
          (op === 'jmp' ? '' : 'if (' + (op === 'jz' ? '!' : '') + a + ') ') +
            'goto L' +
            o.target +
            ';',
        );
        break;
      default:
        throw Error('Unsupported instruction ' + op);
    }
    if (to?.type === 'f32') guard(finite(d));
  });
  if (targets.has(p.ops.length)) line('L' + p.ops.length + ':');
  for (const [name, list] of [
    ['out', p.outputs],
    ['state', p.states],
  ])
    list.forEach((x, i) =>
      put(name + '->' + cname(x, i) + ' = (' + ctypes[x.type] + ')' + ref(x.r) + ';'),
    );
  put('return 0;');
  line('}');
  line('int32_t rai_tick(const RaiInputs *in, RaiOutputs *out, RaiState *state) {');
  put('RaiSlot scratch[RAI_SCRATCH_WORDS];');
  put('return rai_tick_into(in, out, state, scratch, RAI_SCRATCH_WORDS);');
  line('}');
  line(
    'int32_t rai_step(const RaiInputs *in, RaiOutputs *out) { RaiState s = RAI_DEFAULT_STATE; return rai_tick(in, out, &s); }',
  );
  if (p.periodUs)
    line(`
typedef struct { uint32_t last; uint8_t started; } RaiClock;
/* 0 committed, -1 not due, positive source line on failure. Poll at least once per counter wrap. */
int32_t rai_poll(uint32_t now, RaiClock *clock, const RaiInputs *in, RaiOutputs *out, RaiState *state, uint32_t *missed) {
    if (!clock || !in || !out || !state || !missed) return -2;
    uint32_t elapsed = now - clock->last;
    *missed = 0;
    if (clock->started && elapsed < RAI_PERIOD_US) return -1;
    int32_t err = rai_tick(in, out, state);
    if (err) return err;
    if (clock->started) *missed = elapsed / RAI_PERIOD_US - 1;
    clock->last = clock->started ? now - elapsed % RAI_PERIOD_US : now;
    clock->started = 1;
    return 0;
}`);
  return code.join('\n') + '\n';
}
module.exports = { cname, ctypes, generateC };
