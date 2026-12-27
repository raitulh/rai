'use strict';
const $ = (id) => document.getElementById(id),
  code = $('code'),
  drafts = { ...examples, blank: '' },
  keys = Object.keys(drafts);
const tabs = Array.from(document.querySelectorAll('[data-view]')),
  choices = Array.from(document.querySelectorAll('[data-n]'));
let id = 'track',
  info = null,
  vm = null,
  dirty = true,
  bn = false,
  rows = [],
  timer = null,
  events = [],
  values = {},
  view = 'scope',
  runStatus = '',
  stats = '',
  bad = false,
  operation = 0;
const lang = (a, b) => (bn ? b : a);
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const title = (k) =>
  ({
    track: lang('Two-line filter', 'দুই লাইনের ফিল্টার'),
    'track-bn': 'বাংলা ফিল্টার',
    bench16: lang('INT8 · 16 channels', 'INT8 · ১৬ চ্যানেল'),
    imported: lang('Sensor classifier · ONNX', 'সেন্সর শ্রেণিবিন্যাস · ONNX'),
    edges: 'Edge detector · INT8',
    'edges-bn': 'প্রান্ত শনাক্তকরণ',
    ai: 'Dense + Softmax',
    'ai-bn': 'বাংলা শ্রেণিবিন্যাস',
    classifier: lang('INT8 classifier', 'INT8 শ্রেণিবিন্যাস'),
    rover: lang('Rover · modules', 'রোভার · মডিউল'),
    'rover-bn': 'বাংলা রোভার',
    robot: lang('Robot controller', 'রোবট কন্ট্রোলার'),
    hello: lang('First calculation', 'প্রথম হিসাব'),
    bangla: 'বাংলা মোটর',
    blank: lang('Blank program', 'নতুন প্রোগ্রাম'),
  })[k] || k[0].toUpperCase() + k.slice(1).replaceAll('-', ' ');
function paint() {
  const f = document.createDocumentFragment(),
    s = code.value;
  $('lines').textContent = s
    .split('\n')
    .map((_, i) => i + 1)
    .join('\n');
  try {
    let end = 0;
    for (const t of Rai.lex(s)) {
      f.append(
        s.slice(end, t.start),
        el(
          'span',
          t.raw,
          /^(conv1d|maxpool1d|transpose|half|softmax|quantize|dequantize|dense|add_bias|dot8|mac8|matmul|relu|argmax|sat8|sat_i8|f32|q16|raw|at|i32)$/.test(
            t.k,
          )
            ? 'fn'
            : t.t,
        ),
      );
      end = t.end;
    }
    f.append('\n');
    $('paint').replaceChildren(f);
  } catch {
    $('paint').textContent = s + '\n';
  }
  sync();
  position();
}
function sync() {
  $('paint').scrollTop = $('lines').scrollTop = code.scrollTop;
  $('paint').scrollLeft = code.scrollLeft;
}
function position() {
  const lines = code.value.slice(0, code.selectionStart).split('\n');
  $('pos').textContent = 'Ln ' + lines.length + ', Col ' + (lines.at(-1).length + 1);
}
function stop() {
  clearInterval(timer);
  timer = null;
  $('play').textContent = lang('Play', 'চালাও');
}
function status() {
  const lab = view === 'scope';
  $('status').className = !lab && bad ? 'bad' : '';
  $('status').textContent = lab ? lang('64 samples', '৬৪টি নমুনা') : runStatus;
  $('stats').textContent = lab ? lang('Independent simulation', 'আলাদা সিমুলেশন') : stats;
}
function show(k) {
  if (k !== 'scope') stop();
  view = k;
  for (const b of tabs) {
    const name = b.dataset.view;
    $(name).hidden = name !== k;
    b.setAttribute('aria-pressed', String(name === k));
  }
  status();
}
function jump(line, column = 1) {
  const a = code.value.split('\n'),
    offset = a.slice(0, line - 1).reduce((v, l) => v + l.length + 1, 0);
  code.focus();
  code.setSelectionRange(offset + column - 1, offset + column - 1);
  code.scrollTop = Math.max(0, (line - 3) * parseFloat(getComputedStyle(code).lineHeight));
  sync();
  position();
}
function error(e) {
  bad = true;
  stats = '';
  runStatus = lang('Stopped', 'থেমেছে');
  show('output');
  $('result').replaceChildren(el('pre', e.report ? e.report(code.value) : e.message, 'err'));
  if (e.line) {
    const go = el('button', lang('Go to line ', 'লাইনে যাও ') + e.line, 'jump');
    go.onclick = () => jump(e.line, e.column);
    $('result').append(go);
  }
  events = [];
  debug(0);
  $('output').scrollTop = 0;
}
function debug(i) {
  operation = Math.max(0, Math.min(events.length - 1, i));
  const e = events[operation];
  $('pc').max = Math.max(1, events.length);
  $('pc').value = operation + 1;
  $('pc').disabled = !e;
  $('back').disabled = operation <= 0;
  $('step').disabled = operation >= events.length - 1;
  $('event').textContent = e
    ? 'Step ' +
      (operation + 1) +
      ' / ' +
      events.length +
      '    Line ' +
      e.line +
      '    ' +
      e.op +
      '\n' +
      code.value.split('\n')[e.line - 1].trim() +
      (e.reg == null ? '' : '\nr' + e.reg + ' = ' + JSON.stringify(e.value))
    : 'Run a valid program to inspect steps.';
  const list = $('ir');
  list.replaceChildren();
  for (let j = Math.max(0, operation - 4); j < Math.min(events.length, operation + 12); j++) {
    const x = events[j];
    list.append(
      el(
        j === operation ? 'b' : 'span',
        String(j + 1).padStart(4) +
          '   ' +
          x.op.padEnd(9) +
          '  ' +
          (x.reg == null ? '' : 'r' + x.reg + ' = ' + JSON.stringify(x.value)) +
          '\n',
      ),
    );
  }
}
$('pc').oninput = () => debug($('pc').valueAsNumber - 1);
$('step').onclick = () => debug(operation + 1);
$('back').onclick = () => debug(operation - 1);
function render(commit) {
  if (!vm) return;
  try {
    const res = commit ? vm.tick(values) : vm.preview(values);
    bad = false;
    const root = $('result');
    root.replaceChildren();
    const add = (k, v) => {
      const row = el('div', null, 'entry row spread');
      row.append(el('span', k), el('strong', v));
      root.append(row);
    };
    const model = id === 'imported' && code.value === examples.imported;
    if (model) {
      const names = bn ? ['বাম', 'মাঝ', 'ডান'] : ['Left', 'Center', 'Right'];
      const card = el('section', null, 'scores');
      card.setAttribute('aria-label', lang('Model scores', 'মডেলের স্কোর'));
      const best = res.ports[3].value;
      const title = el('div', null, 'row spread');
      title.append(el('strong', lang('Prediction', 'অনুমান')), el('b', names[best] + ' · ' + best));
      card.append(title);
      for (let i = 0; i < 3; i++) {
        const val = res.ports[i].value;
        const row = el('div', null, 'scoreRow' + (i === best ? ' winner' : ''));
        const bar = el('div', null, 'trackbar'),
          fill = el('div');
        fill.style.width = 100 * val + '%';
        bar.append(fill);
        row.append(el('span', names[i]), bar, el('b', (100 * val).toFixed(2) + '%'));
        card.append(row);
      }
      card.append(
        el(
          'small',
          lang(
            'Three simulated sensors · 1,024 training samples',
            'তিনটি কৃত্রিম সেন্সর · ১,০২৪টি প্রশিক্ষণ নমুনা',
          ),
        ),
      );
      root.append(card);
    }
    for (const port of model ? [] : res.ports) {
      const card = el('div', null, 'card'),
        row = el('div', null, 'row spread');
      row.append(
        el('span', port.name + ' · ' + port.type, 'outputName'),
        el('b', port.value + port.unit, 'value'),
      );
      card.append(row);
      if (['i8', 'u8'].includes(port.type)) {
        const bits = el('div', null, 'bits');
        for (const bit of (port.value & 255).toString(2).padStart(8, '0'))
          bits.append(el('span', bit, bit === '1' ? 'on' : ''));
        card.append(bits);
      }
      if (port.name === 'pwm' && port.type === 'u8')
        card.append(el('small', ((port.value * 100) / 255).toFixed(1) + '% simulated duty'));
      root.append(card);
    }
    if (Object.keys(res.state).length) {
      root.append(
        el('h2', commit ? lang('Saved state', 'সংরক্ষিত মান') : lang('Next state', 'পরের মান')),
      );
      Object.entries(res.state).forEach(([k, v]) => add(k, v));
    }
    if (res.traces.length) {
      root.append(el('h2', lang('Console', 'প্রিন্ট')));
      for (const t of res.traces) add(t.label || 'Line ' + t.line, t.value + t.unit);
    }
    if (res.traceCount > 256) root.append(el('small', 'Showing the first 256 trace values.'));
    if (!root.childNodes.length)
      root.append(
        el(
          'p',
          lang('Use print or output to display a value.', 'ফল দেখতে দেখাও বা আউটপুট ব্যবহার করো।'),
        ),
      );
    runStatus =
      (commit ? 'Tick ' : 'Preview · tick ') +
      res.tick +
      (res.timeUs === null ? '' : ' · ' + res.timeUs + ' us');
    stats = res.steps + ' ops · ' + res.checks + ' checks';
    events = res.events;
    debug(0);
    status();
  } catch (e) {
    error(e);
  }
}
function controls() {
  const root = $('inputs');
  root.replaceChildren();
  $('inlabel').textContent = info.inputs.length ? lang('Inputs', 'ইনপুট') : lang('Result', 'ফলাফল');
  info.inputs.forEach((x, i) => {
    const row = el('div', null, 'control'),
      label = el('label', x.name + (x.unit ? ' (' + x.unit + ')' : '')),
      slider = el('input'),
      box = el('input');
    label.htmlFor = box.id = 'port' + i;
    slider.type = 'range';
    slider.setAttribute('aria-label', 'Adjust ' + x.name);
    box.type = 'number';
    box.step = slider.step = ['f32', 'q16'].includes(x.type) ? '0.01' : '1';
    values[x.name] ??= x.initial;
    box.value = values[x.name];
    const low = x.type.startsWith('u') ? 0 : -128,
      hi = x.type === 'i8' ? 127 : x.type === 'u8' ? 255 : Math.max(255, 2 * Math.abs(x.initial));
    slider.min = Math.min(low, x.initial);
    slider.max = hi;
    const demo = id === 'imported' && code.value === examples.imported;
    if (demo || id === 'ai' || id === 'ai-bn') {
      slider.min = Math.min(-1, x.initial);
      slider.max = Math.max(1, x.initial);
    }
    if (demo)
      label.textContent = (bn ? ['বাম', 'মাঝ', 'ডান'] : ['Left', 'Center', 'Right'])[i] + ' · ' + i;
    slider.value = values[x.name];
    slider.oninput = () => {
      box.value = slider.value;
      values[x.name] = slider.valueAsNumber;
      render(false);
    };
    box.oninput = () => {
      values[x.name] = box.valueAsNumber;
      slider.value = box.value;
      render(false);
    };
    row.append(label, slider, box);
    root.append(row);
  });
  if (id === 'imported' && code.value === examples.imported) {
    const options = el('div', null, 'presets');
    (bn ? ['বাম', 'মাঝ', 'ডান'] : ['Left', 'Center', 'Right']).forEach((name, k) => {
      const button = el('button', name);
      button.onclick = () => {
        info.inputs.forEach((x, i) => {
          const v = i === k ? 0.85 : 0.1;
          values[x.name] = v;
          $('port' + i).value = v;
          root.querySelectorAll('input[type="range"]')[i].value = v;
        });
        render(true);
      };
      options.append(button);
    });
    root.append(options);
  }
}
const svg = (type, attrs, txt) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', type);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (txt != null) n.textContent = txt;
  return n;
};
const X = (i) => 41 + (i * 470) / 63,
  Y = (v) => 179 - (168 * v) / 255;
for (const v of [0, 64, 128, 192, 255])
  $('grid').append(
    svg('path', { d: 'M41 ' + Y(v) + 'H511' }),
    svg('text', { x: 31, y: Y(v) + 4, 'text-anchor': 'end' }, v),
  );
for (const v of [1, 16, 32, 48, 64])
  $('grid').append(
    svg('path', { d: 'M' + X(v - 1) + ' 11V179', 'stroke-dasharray': '3 5' }),
    svg('text', { x: X(v - 1), y: 202, 'text-anchor': 'middle' }, v),
  );
function draw() {
  const t = $('tick').valueAsNumber,
    r = rows[t - 1];
  if (!r) return;
  $('raw').textContent = r.sample;
  $('clean').textContent = r.filtered;
  $('time').textContent = t + ' / 64';
  const path = (k) =>
    'M' +
    rows
      .slice(0, t)
      .map((v, i) => X(i).toFixed(2) + ' ' + Y(v[k]).toFixed(2))
      .join('L');
  $('unfiltered').setAttribute('d', path('sample'));
  $('smoothed').setAttribute('d', path('filtered'));
  $('area').setAttribute('d', path('filtered') + 'V179H41Z');
  $('cursor').setAttribute('d', 'M' + X(t - 1) + ' 11V179');
  for (const [k, v] of [
    ['dot1', r.sample],
    ['dot2', r.filtered],
  ]) {
    $(k).setAttribute('cx', X(t - 1));
    $(k).setAttribute('cy', Y(v));
  }
  $('tick').setAttribute(
    'aria-valuetext',
    'Sample ' + t + ', input ' + r.sample + ', filtered ' + r.filtered,
  );
}
let windowToken = null;
function lab() {
  stop();
  rows = [];
  tabs[0].disabled = true;
  const t = Rai.lex(code.value).filter(
    (t) => !['line', 'end', 'comment'].includes(t.t) && t.k !== ';',
  );
  if (
    info.inputs.length !== 1 ||
    info.outputs.length !== 1 ||
    t.length !== 10 ||
    t[0].k !== 'input' ||
    t[4].k !== 'track' ||
    t[7].k !== t[1].k ||
    t[8].k !== 'over' ||
    t[3].dim
  )
    return false;
  windowToken = t[9];
  const m = Rai.createMachine(code.value);
  const noise = [
    -9, 18, -13, 9, 17, -22, 20, 5, -17, 13, -7, 15, -21, 11, 23, -16, 3, -19, 15, -8, 6, 22, -12,
  ];
  const shape = $('wave').value;
  for (let i = 0; i < 64; i++) {
    const base =
      shape === 'sine'
        ? 127 + Math.round(90 * Math.sin((i * Math.PI) / 13))
        : shape === 'pulse'
          ? i % 16 >= 4 && i % 16 <= 6
            ? 220
            : 40
          : [48, 48, 171, 171, 171, 105, 105, 207, 207, 207, 57, 57, 142, 142, 94, 94][
              Math.floor(i / 4)
            ];
    const sample = base + noise[i % noise.length],
      filtered = m.tick({ [info.inputs[0].name]: sample }).ports[0].value;
    rows.push({ tick: i + 1, sample, filtered });
  }
  choices.forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.n === windowToken.num)));
  tabs[0].disabled = false;
  draw();
  return true;
}
$('wave').onchange = lab;
$('tick').oninput = () => {
  stop();
  draw();
};
$('play').onclick = () => {
  if (timer !== null) return stop();
  if ($('tick').value === '64') $('tick').value = 1;
  draw();
  $('play').textContent = lang('Pause', 'থামাও');
  timer = setInterval(() => {
    $('tick').value = $('tick').valueAsNumber + 1;
    draw();
    if ($('tick').value === '64') stop();
  }, 112);
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
});
function edit() {
  stop();
  dirty = true;
  vm = null;
  drafts[id] = code.value;
  paint();
  $('inputs').replaceChildren();
  $('warning').textContent = '';
  $('inlabel').textContent = '';
  $('optimize').disabled = $('saveC').disabled = tabs[0].disabled = true;
  $('memory').textContent = '';
  $('csource').textContent = 'Run your edits first.';
  $('result').textContent = lang('Press Run to check your edits.', 'কোড পরীক্ষা করতে Run চাপো।');
  events = [];
  debug(0);
  runStatus = 'Edited';
  bad = false;
  stats = '';
  show('output');
}
function displayNative() {
  const optimize = $('optimize').checked;
  const baseline = Rai.check(code.value, { optimize: false });
  const active = optimize ? info : baseline;
  $('csource').textContent = Rai.emitC(code.value, { optimize });
  const root = $('memory');
  root.replaceChildren();
  const title = el('div', null, 'row spread');
  title.append(el('b', lang('Scratch array', 'অস্থায়ী অ্যারে')), el('b', active.scratchBytes + ' B'));
  const bars = el('div', null, 'native-track');
  const bar = el('div');
  bar.style.width =
    (100 * active.scratchBytes) / Math.max(info.scratchBytes, baseline.scratchBytes) + '%';
  bars.append(bar);
  const note =
    lang('Reference', 'সাধারণ') +
    ' ' +
    baseline.scratchBytes +
    ' B · ' +
    lang('Optimized', 'অপ্টিমাইজড') +
    ' ' +
    info.scratchBytes +
    ' B · ' +
    lang('Direct constants', 'ধ্রুবক') +
    ' ' +
    active.constantBytes +
    ' B';
  root.append(title, bars, el('small', note));
  if (info.modules.length) root.append(el('div', info.modules.join(', ')));
}
$('optimize').onchange = () => {
  if (!dirty) displayNative();
};
function run(reset = false, preferLab = false) {
  stop();
  show('output');
  try {
    if (reset || dirty) {
      vm = null;
      values = Object.create(null);
      info = Rai.check(code.value);
      vm = Rai.createMachine(code.value, { debug: true });
      controls();
      $('output').scrollTop = 0;
      $('warning').textContent = info.warnings
        .map((w) => 'Line ' + w.line + ' · ' + w.message)
        .join('\n');
      displayNative();
      $('optimize').disabled = false;
      $('saveC').disabled = false;
      dirty = false;
      lab();
    }
    render(true);
    if (preferLab && !bad && !tabs[0].disabled) show('scope');
  } catch (e) {
    error(e);
  }
}
function lesson() {
  const idx = keys.indexOf(id);
  const hints = {
    track: [
      'How much smoothing?',
      'Choose Strong to change over 4 to over 8. The green line smooths out the noise and takes longer to catch up.',
    ],
    'track-bn': [
      'ধাপে ৪ মানে কী?',
      'নতুন মানের এক ভাগের সঙ্গে আগের ফলের তিন ভাগ মেলে। Strong চাপলে ধাপে ৮ হবে। সবুজ রেখার পরিবর্তন দেখো।',
    ],
    bench16: [
      lang('Where do the weights go?', 'ওজনগুলো কোথায় থাকে?'),
      lang(
        'Open C99 and toggle Optimize tensors. The scratch array drops from 1,152 to 128 bytes. The model uses 256 bytes of constant weights.',
        'C99 খুলে টেনসর অপ্টিমাইজেশন চালু করে দেখো। অস্থায়ী অ্যারে ১,১৫২ থেকে ১২৮ বাইটে নেমে আসে। ধ্রুবক ওজনের জন্য লাগে ২৫৬ বাইট।',
      ),
    ],
    imported: [
      lang('Which reading is largest?', 'কোন সেন্সরের মান বেশি?'),
      lang(
        'Choose a preset or move a slider. The network learned to identify the strongest signal. At equal readings, the scores can still differ.',
        'যেকোনো দিক বেছে নাও বা স্লাইডার সরাও। মডেলটি সবচেয়ে বড় মান চিনতে শিখেছে। সব ইনপুট সমান হলেও স্কোর আলাদা হতে পারে।',
      ),
    ],
    ai: ['Change the prediction', 'Raise right to 1.0. The winning class should move from 0 to 2.'],
    'ai-bn': ['ফলাফল বদলাও', 'ডান ইনপুট ১ করলে দিক ০ থেকে ২ হবে।'],
    rover: [
      'How does a module work?',
      'Set valid to 0. The motion module turns duty off, so mode changes from Drive (1) to Stop (0). Open C99 to see the scratch budget.',
    ],
    'rover-bn': [
      'মডিউল কী করে?',
      'সচল ইনপুট ০ করে Run চাপো। গতি ও অবস্থা দুটোই ০ হবে। C99 ট্যাবে অস্থায়ী মেমোরির হিসাব দেখো।',
    ],
    robot: [
      'When does the motor stop?',
      'Set distance to 150 mm or valid to 0. Watch the simulated duty fall to zero. Run advances the logical clock by 10 ms.',
    ],
    classifier: [
      'Which sensor wins?',
      'Raise right to 60. The winning class changes from 0 (left) to 2 (right). The three weights are illustrative.',
    ],
    neuron: [
      'Find the upper limit',
      'Set x0 to 100. The sum is 243 and the signed INT8 output saturates at 127.',
    ],
    hello: [
      'Your first calculation',
      'Set quantity to 6. Press Run to see 150. Try print 6 * 7 on another line.',
    ],
    blank: ['Try a new idea', 'Start with print 6 * 7 or write দেখাও ৬ * ৭. Click Run to see 42.'],
  };
  const [a, b] = hints[id] || [
    title(id),
    lang(
      'Edit one value, press Run and inspect the executed operations in Debugger.',
      'একটি মান বদলে Run চাপো। Debugger থেকে প্রতিটি ধাপ দেখো।',
    ),
  ];
  $('lessonTitle').textContent = a;
  $('hint').textContent = b;
  const next = keys[(idx + 1) % keys.length];
  $('next').textContent = lang('Next · ', 'পরেরটি · ') + title(next);
  $('next').onclick = () => openExample(next);
  $('count').textContent = idx + 1 + ' / ' + keys.length;
  $('headline').textContent = id.startsWith('track')
    ? lang('Smooth a signal in two lines.', 'দুই লাইনে সেন্সরের মান মসৃণ করো।')
    : title(id);
  $('sub').textContent = id.startsWith('track')
    ? lang(
        'Compare raw readings with your filter, then take the C99 code with you.',
        'গ্রাফে ফল দেখো, কোড বদলাও আর C99 ফাইল নাও।',
      )
    : lang(
        'Change a reading, step through the program or export C99.',
        'ইনপুট বদলাও, হিসাব দেখো আর C99 কোড নাও।',
      );
}
function openExample(k) {
  id = k;
  $('example').value = id;
  $('name').textContent = (id === 'blank' ? 'main' : id) + '.rai';
  code.value = drafts[id];
  code.setSelectionRange(0, 0);
  code.scrollTop = code.scrollLeft = 0;
  lesson();
  edit();
  run(true, true);
}
for (const b of choices)
  b.onclick = () => {
    const t = windowToken,
      n = b.dataset.n;
    code.value =
      code.value.slice(0, t.start) +
      (/[০-৯]/.test(t.raw) ? '০১২৩৪৫৬৭৮৯'[+n] : n) +
      code.value.slice(t.end);
    edit();
    run(true, true);
  };
tabs.forEach((b) => (b.onclick = () => show(b.dataset.view)));
code.oninput = edit;
code.onscroll = sync;
code.onkeyup = code.onselect = code.onclick = position;
code.onkeydown = (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    run();
    return;
  }
  const last = code.value.slice(0, code.selectionStart).split('\n').at(-1);
  const indent = last.match(/^[ \t]*/)[0] + (last.trimEnd().endsWith('{') ? '    ' : '');
  if (indent) {
    e.preventDefault();
    code.setRangeText('\n' + indent, code.selectionStart, code.selectionEnd, 'end');
    edit();
  }
};
$('run').onclick = () => {
  run();
  if (innerWidth <= 850) $('output').parentElement.scrollIntoView({ block: 'nearest' });
};
$('restart').onclick = () => run(true);
$('restore').onclick = () => {
  if (code.value !== (examples[id] || '') && !confirm('Discard edits to this example?')) return;
  drafts[id] = examples[id] || '';
  openExample(id);
};
$('fmt').onclick = () => {
  try {
    const s = Rai.format(code.value);
    code.value = s;
    edit();
    run(true, true);
  } catch (e) {
    error(e);
  }
};
$('example').onchange = (e) => openExample(e.target.value);
function save(data, name) {
  const a = el('a'),
    url = URL.createObjectURL(new Blob([data], { type: 'text/plain;charset=utf-8' }));
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
$('csv').onclick = () =>
  save(
    'tick,sample,filtered\n' +
      rows.map((r) => [r.tick, r.sample, r.filtered].join(',')).join('\n') +
      '\n',
    'rai-' + $('wave').value + '.csv',
  );
$('save').onclick = () => save(code.value, $('name').textContent);
$('saveC').onclick = () =>
  save($('csource').textContent, $('name').textContent.replace('.rai', '.c'));
$('open').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = '';
  try {
    if (f.size > 768000) throw Error('File too large.');
    const source = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer());
    if (source.length > 192000) throw Error('Use up to 192,000 characters.');
    if (drafts.blank && !confirm('Replace the blank draft?')) return;
    drafts.blank = '';
    openExample('blank');
    code.value = source;
    edit();
  } catch (e) {
    alert(e.message);
  }
};
$('aiQuick').onclick = () => openExample('imported');
if (!location.pathname.endsWith('Rai-Playground.html')) $('reference').href = './language.md';
$('guide').onclick = () => {
  stop();
  $('help').showModal();
};
$('close').onclick = () => $('help').close();
function translate() {
  document.documentElement.lang = lang('en', 'bn');
  for (const [key, list] of Object.entries({
    lang: ['বাংলা', 'English'],
    guide: ['Guide', 'গাইড'],
    optLabel: ['Optimize tensors', 'টেনসর অপ্টিমাইজেশন'],
    aiQuick: ['Try AI', 'AI চালাও'],
    open: ['Open', 'খোলো'],
    save: ['Save', 'রাখো'],
    fmt: ['Format', 'সাজাও'],
    restore: ['Restore', 'ফেরাও'],
    restart: ['Reset tick', 'শুরু'],
    scopeNote: [
      'Orange shows 64 synthetic samples. Green shows your code running on those samples. The Output tab keeps a separate state.',
      'কমলা রেখায় ৬৪টি কৃত্রিম ইনপুট। সবুজ রেখায় তোমার প্রোগ্রামের ফল। ফলাফল ট্যাবে আলাদা হিসাব চলে।',
    ],
    bottom: [
      'Runs locally in your browser · No hardware connected',
      'ব্রাউজারে চলছে · কোনো যন্ত্র সংযুক্ত নেই',
    ],
  }))
    $(key).textContent = list[+bn];
  tabs[1].textContent = lang('Output', 'ফলাফল');
  $('example').replaceChildren(...keys.map((k) => new Option(title(k), k)));
}
$('lang').onclick = () => {
  bn = !bn;
  translate();
  if (['imported', 'bench16'].includes(id) && code.value === examples[id] && !dirty && vm) {
    $('example').value = id;
    lesson();
    controls();
    displayNative();
    render(false);
    return;
  }
  openExample(
    (bn
      ? { ai: 'ai-bn', track: 'track-bn', motor: 'bangla', rover: 'rover-bn' }
      : { 'ai-bn': 'ai', 'track-bn': 'track', bangla: 'motor', 'rover-bn': 'rover' })[id] || id,
  );
};
translate();
openExample('imported');
