'use strict';
const { fail } = require('./parser');
const { compile } = require('./compiler');
const { simulate } = require('./sim');

// One forward-mode derivative of a straight-line, stateless FP32 computation.
// Follow the same executed instructions instead of approximating with a step size.
function gradient(source, wrt, inputs = {}, options = {}) {
  const p = compile(source, options);
  const origin = { line: 1, column: 1 };
  if (!p.inputs.some((x) => x.name === wrt && x.type === 'f32'))
    fail(origin, 'Differentiate with respect to one f32 input.');
  if (p.states.length || p.periodUs)
    fail(origin, 'Use a stateless, unscheduled expression for grad.');
  const outputs = p.outputs.filter((x) => x.type === 'f32');
  if (!outputs.length) fail(origin, 'Expose at least one f32 output.');
  const tangent = new Float64Array(p.regs);
  function visit(o, r) {
    const { op, to, args } = o;
    if (['jmp', 'jz', 'jnz', 'half', 'quantize', 'dequantize', 'cast'].includes(op))
      fail(o, 'Unsupported gradient operation ' + op + '.');
    if (!to || to.type !== 'f32') return;
    const dst = to.i,
      A = args[0],
      B = args[1],
      x = A?.i,
      y = B?.i;
    const dx = tangent[x],
      dy = tangent[y];
    let v;
    switch (op) {
      case 'lit':
      case 'data':
        return;
      case 'read':
        v = +(p.inputs[o.index].name === wrt);
        break;
      case 'store':
      case 'raw':
        v = dx;
        break;
      case 'neg':
        v = -dx;
        break;
      case '+':
        v = dx + dy;
        break;
      case '-':
        v = dx - dy;
        break;
      case '*':
        v = dx * r[y] + r[x] * dy;
        break;
      case '/':
        v = (dx * r[y] - dy * r[x]) / (r[y] * r[y]);
        break;
      case 'pack':
        args.forEach((a, j) => (tangent[dst + j] = tangent[a.i]));
        break;
      case 'at':
        v = tangent[x + r[y]];
        break;
      case 'sum':
        v = 0;
        for (let j = 0; j < A.count; j++) v += tangent[x + j];
        break;
      case 'relu':
        for (let j = 0; j < (A.count || 1); j++)
          tangent[dst + j] = r[x + j] > 0 ? tangent[x + j] : 0;
        break;
      case 'bias':
        for (let j = 0; j < A.count; j++) tangent[dst + j] = tangent[x + j] + tangent[y + j];
        break;
      case 'transpose':
        for (let i = 0; i < o.rows; i++)
          for (let j = 0; j < o.cols; j++)
            tangent[dst + j * o.rows + i] = tangent[x + i * o.cols + j];
        break;
      case 'conv1d':
        for (let j = 0; j < to.count; j++) {
          let acc = 0;
          for (let k = 0; k < o.width; k++) {
            const a = x + j * o.stride + k,
              b = y + k;
            acc += tangent[a] * r[b] + r[a] * tangent[b];
          }
          tangent[dst + j] = acc;
        }
        break;
      case 'maxpool1d':
        for (let j = 0; j < to.count; j++) {
          const start = x + j * o.stride;
          let best = start;
          for (let k = 1; k < o.width; k++) if (r[start + k] > r[best]) best = start + k;
          tangent[dst + j] = tangent[best];
        }
        break;
      case 'matmul':
        for (let i = 0; i < o.m; i++)
          for (let j = 0; j < o.cols; j++) {
            let total = 0;
            for (let k = 0; k < o.k; k++) {
              const left = x + i * o.k + k,
                right = y + k * o.cols + j;
              total += tangent[left] * r[right] + r[left] * tangent[right];
            }
            tangent[dst + i * o.cols + j] = total;
          }
        break;
      case 'softmax': {
        let total = 0;
        for (let j = 0; j < A.count; j++) total += r[dst + j] * tangent[x + j];
        for (let j = 0; j < A.count; j++) tangent[dst + j] = r[dst + j] * (tangent[x + j] - total);
        break;
      }
      default:
        fail(o, 'No derivative for ' + op + '.');
    }
    if (v !== undefined) tangent[dst] = v;
    for (let j = 0; j < (to.count || 1); j++)
      if (!Number.isFinite(tangent[dst + j])) fail(o, 'Gradient overflow.');
  }
  simulate(p, inputs, {}, options, visit);
  return Object.fromEntries(outputs.map((x) => [x.name, tangent[x.r.i]]));
}

function kernels(src, options = {}) {
  const p = compile(src, options);
  return p.ops
    .filter((o) => o.op === 'matmul')
    .map(({ m, k, cols: n, to, line }) => {
      const t = to.type;
      const wgsl = [
        '// Row-major ' +
          m +
          'x' +
          k +
          ' times ' +
          k +
          'x' +
          n +
          '. Use ' +
          Math.ceil((m * n) / 64) +
          ' workgroups.',
        '@group(0) @binding(0) var<storage, read> lhs: array<' + t + '>;',
        '@group(0) @binding(1) var<storage, read> rhs: array<' + t + '>;',
        '@group(0) @binding(2) var<storage, read_write> result: array<' + t + '>;',
        '@compute @workgroup_size(64)',
        'fn main(@builtin(global_invocation_id) id: vec3<u32>) {',
        '  let index = id.x;',
        '  if (index >= ' + m * n + 'u) { return; }',
        '  let row = index / ' + n + 'u;',
        '  let col = index % ' + n + 'u;',
        '  var total: ' + t + ' = ' + (t === 'i32' ? '0i' : '0.0') + ';',
        '  for (var p = 0u; p < ' + k + 'u; p++) {',
        '    total += lhs[row * ' + k + 'u + p] * rhs[p * ' + n + 'u + col];',
        '  }',
        '  result[index] = total;',
        '}',
        '',
      ].join('\n');
      return { line, type: t, m, k, n, workgroups: Math.ceil((m * n) / 64), wgsl };
    });
}
module.exports = { gradient, kernels };
