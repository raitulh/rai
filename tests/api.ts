import { check, run, createMachine, emitC, emitSDK, format, type Port } from '../index';
const src = format('input sample = 80\ntrack level = sample over 4');
const port: Port = check(src).inputs[0];
const engine = createMachine(src, { strict: true, debug: true });
const sample: number = engine.tick({ [port.name]: 80 }).state.level;
const generated: string = emitC(src);
const trace: number = run('print 1').traces[0].value;
const header: string = emitSDK(src);
void [sample, generated, trace, header];
