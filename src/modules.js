'use strict';
const { parse, fail, RaiError } = require('./parser');
// These functions use the same parser and type checks as project code.
const library = Object.freeze({
  robotics:
    [
      'use signal',
      'fn deadband(x, band) => relu(x - band) - relu(-x - band)',
      'fn slew(previous, goal, step) => previous + signal.clip(goal - previous, -step, step)',
      'fn left(speed, turn) => signal.clip(speed - turn, -255, 255)',
      'fn right(speed, turn) => signal.clip(speed + turn, -255, 255)',
      'fn gate(command, valid) => (valid == 1) * command',
      'fn proportional(goal, measured, gain, limit) => signal.clip((goal - measured) * gain, -limit, limit)',
    ].join('\n') + '\n',
  motion:
    'fn duty(clearance, stop) => sat8(raw(clearance - stop) / 2)\nfn enabled(valid, pwm) => (valid == 1) * pwm\n',
  signal:
    'fn clip(x, low, high) => low + relu(x - low) - relu(x - high)\nfn mean(a, b) => (a + b) / 2\n',
});
function link(ast, opts, builtins) {
  const order = [],
    loaded = new Set(),
    active = new Set(),
    imports = new Set();
  let chars = 0;
  function load(at, id) {
    if (active.has(id)) fail(at, 'Cyclic import: ' + [...active, id].join(' → '));
    if (loaded.has(id)) return;
    if (active.size >= 12 || loaded.size + active.size >= 32)
      fail(at, 'Limit imports to 32 modules and 12 nested levels.');
    if (id.length > 64) fail(at, 'Module names cannot exceed 64 characters.');
    const source = Object.hasOwn(library, id)
      ? library[id]
      : opts.modules && Object.hasOwn(opts.modules, id)
        ? opts.modules[id]
        : opts.loadModule?.(id);
    if (typeof source !== 'string')
      fail(at, 'Module “' + id + '” not found. Add modules/' + id + '.rai.');
    if ((chars += source.length) > 192000) fail(at, 'Imported source exceeds 192,000 characters.');
    active.add(id);
    try {
      const nodes = parse(source);
      // Token positions stay local to the module for accurate diagnostics.
      walk(nodes, (n) => {
        if (n.at) n.at.module = id;
      });
      visit(nodes, id);
    } catch (e) {
      if (e instanceof RaiError && !e.module) e.module = id;
      throw e;
    }
    active.delete(id);
    loaded.add(id);
  }
  function walk(nodes, callback) {
    const stack = nodes.slice();
    while (stack.length) {
      const n = stack.pop();
      callback(n);
      for (const key of ['x', 'a', 'b']) if (n[key]) stack.push(n[key]);
      for (const key of ['args', 'yes', 'no', 'body'])
        if (n[key]) for (const x of n[key]) stack.push(x);
    }
  }
  function visit(nodes, unit) {
    const local = new Set(),
      allowed = unit ? new Set() : imports;
    let started = false;
    for (const n of nodes) {
      if (n.kind === 'use') {
        if (started) fail(n.at, 'Place use declarations at the beginning of a file.');
        if (allowed.has(n.id) || builtins.has(n.id))
          fail(n.at, 'Duplicate or reserved module name ' + n.id + '.');
        load(n.at, n.id);
        allowed.add(n.id);
        continue;
      }
      started = true;
      if (unit && n.kind !== 'fn')
        fail(n.at, 'A library may contain only use and fn declarations.');
      walk([n], (e) => {
        if (e.kind === 'use') fail(e.at, 'Use modules at the beginning of a file.');
        if (e.kind !== 'call') return;
        const dot = e.id.indexOf('.');
        if (dot >= 0) {
          const owner = e.id.slice(0, dot);
          if (!allowed.has(owner))
            fail(e.at, 'Add “use ' + owner + '” before calling ' + e.id + '.');
        } else if (unit && !builtins.has(e.id)) {
          if (!local.has(e.id))
            fail(e.at, 'Declare ' + e.id + ' before calling it in ' + unit + '.');
          e.id = unit + '.' + e.id;
        }
      });
      if (unit) {
        if (builtins.has(n.id) || allowed.has(n.id)) fail(n.at, 'Reserved name ' + n.id + '.');
        local.add(n.id);
        n.id = unit + '.' + n.id;
      }
      order.push(n);
    }
  }
  visit(ast, null);
  return { body: order, imports, modules: [...loaded] };
}
module.exports = { link, library };
