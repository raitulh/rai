'use strict';
const { fail } = require('./parser');
// Non-overlapping live intervals can share slots in the native register array.
// Whole tensors are kept contiguous. Endpoints at the same instruction overlap.
function layout(p, options) {
  if (options.optimize !== undefined && typeof options.optimize !== 'boolean')
    throw new TypeError('optimize must be boolean.');
  // Each data instruction creates a unique immutable tensor. Keep its logical
  // register for the VM and debugger, but omit it from native live intervals.
  const optimized = options.optimize !== false;
  const constants = Object.create(null);
  let constantBytes = 0;
  if (optimized)
    for (const op of p.ops) {
      if (op.op !== 'data') continue;
      const compact = op.to.type === 'i32' && op.values.every((x) => x >= -128 && x <= 127);
      constants[op.to.i] = compact ? 'i8' : op.to.type;
      constantBytes += op.to.count * (compact ? 1 : 4);
    }
  const ranges = new Map(),
    loops = [];
  function touch(r, pc) {
    if (!r || constants[r.i]) return;
    let t = ranges.get(r.i);
    if (!t) ranges.set(r.i, (t = { id: r.i, size: r.count || 1, first: pc }));
    t.last = pc;
  }
  p.ops.forEach((o, i) => {
    touch(o.to, i);
    for (const arg of o.args) touch(arg, i);
    if (o.op === 'jmp' && o.target < i) loops.push([o.target, i]);
  });
  for (const x of [...p.states, ...p.outputs]) touch(x.r, p.ops.length);
  // Values originating outside a loop stay live across its back edge.
  const until = [],
    free = [],
    slot = Object.create(null);
  let end = 0;
  function release(t) {
    let i = 0;
    const base = slot[t.id];
    while (i < free.length && free[i].start < base) i++;
    let stop = base + t.size;
    if (free[i]?.start === stop) stop = free.splice(i, 1)[0].end;
    if (i && free[i - 1].end === base) free[i - 1].end = stop;
    else free.splice(i, 0, { start: base, end: stop });
  }
  let cursor = 0;
  for (const t of ranges.values()) {
    for (const [start, stop] of loops)
      if (t.first < start && t.last >= start) t.last = Math.max(t.last, stop);
    while (cursor < t.first) {
      for (const done of until[cursor] || []) release(done);
      cursor++;
    }
    const i = free.findIndex((b) => b.end - b.start >= t.size);
    if (i < 0) {
      slot[t.id] = end;
      end += t.size;
    } else {
      const b = free[i];
      slot[t.id] = b.start;
      b.start += t.size;
      if (b.start === b.end) free.splice(i, 1);
    }
    (until[t.last] ??= []).push(t);
  }
  const words = Math.max(1, end),
    scratchBytes = words * 4;
  if (options.maxScratchBytes !== undefined) {
    const budget = options.maxScratchBytes;
    if (!Number.isSafeInteger(budget) || budget < 0)
      throw new TypeError('Use a non-negative whole number of scratch bytes.');
    if (scratchBytes > budget)
      fail(
        { line: 1, column: 1 },
        'Kernel needs ' + scratchBytes + ' scratch bytes. Budget is ' + budget + '.',
      );
  }
  return {
    slot,
    words,
    scratchBytes,
    constants,
    constantBytes,
    optimized,
    originalBytes: Math.max(1, p.regs) * 4,
  };
}
module.exports = { layout };
