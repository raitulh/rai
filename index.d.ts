export const version: string;
export type Numeric = 'u8' | 'i8' | 'u16' | 'i16' | 'i32' | 'f32' | 'q16';
export type Values = Record<string, number>;
export interface Port {
  name: string;
  type: Numeric;
  unit: string;
  cName: string;
  initial?: number;
  internal: boolean;
}
export interface Diagnostic {
  line: number;
  column: number;
  message: string;
}
export interface Info {
  inputs: Port[];
  states: Port[];
  outputs: Port[];
  registers: number;
  scratchBytes: number;
  constantBytes: number;
  savedConstantBytes: number;
  optimized: boolean;
  originalBytes: number;
  modules: string[];
  instructions: number;
  periodUs: number;
  warnings: Diagnostic[];
}
export interface Options {
  strict?: boolean;
  optimize?: boolean;
  debug?: boolean;
  maxScratchBytes?: number;
  maxConstantBytes?: number;
  modules?: Record<string, string>;
  loadModule?: (id: string) => string | undefined;
}
export interface Result {
  tick: number;
  timeUs: number | null;
  steps: number;
  checks: number;
  traceCount: number;
  state: Values;
  ports: { name: string; type: Numeric; unit: string; value: number }[];
  traces: { line: number; label: string; value: number; unit: string }[];
  events: { line: number; op: string; reg?: number; value?: number | number[] }[];
}
export interface Machine {
  tick(inputs?: Values): Result;
  preview(inputs?: Values): Result;
  snapshot(): Values;
  reset(): void;
  poll(nowUs: number, inputs?: Values): (Result & { missed: number }) | null;
}
export class RaiError extends Error {
  module?: string;
  line: number;
  column: number;
  report(source: string): string;
}
export function run(source: string, inputs?: Values, options?: Options): Result;
export function check(source: string, options?: Options): Info;
export function createMachine(source: string, options?: Options): Machine;
export function emitSDK(source: string, options?: Options): string;
export function emitC(source: string, options?: Options): string;
export function format(source: string): string;
export function lex(source: string): unknown[];
export function compile(source: string, options?: Options): unknown;

export function gradient(source: string, wrt: string, inputs?: Values, options?: Options): Values;
export interface ComputeKernel {
  line: number;
  type: 'i32' | 'f32';
  m: number;
  k: number;
  n: number;
  workgroups: number;
  wgsl: string;
}
export function kernels(source: string, options?: Options): ComputeKernel[];
