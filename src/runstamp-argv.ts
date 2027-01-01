import nodePath from 'node:path';
import { PartsError } from './errors.ts';
import { argvPathFromOut, linkRuleFor, type PlatformPath } from './outputpaths.ts';
import type { RunRecordCommand } from './runstamp-types.ts';

/** One command's flags as its parser takes them: the flag-table order, which values are paths, and values that hold paths inside them. */
export interface ArgvTable {
  valued: readonly string[];
  switches: readonly string[];
  /** The valued flags whose value is one path. `--out` is written as `.`. */
  paths: readonly string[];
  /** Valued flags whose value holds paths inside it (`build --alt <name>=<source>:<full>[:<head>]`): rewrite each path with `path`. */
  compound?: Readonly<Record<string, (value: string, path: (p: string) => string) => string>>;
}

function refuseArgv(object: string, detail: string): never {
  throw new PartsError([{ code: 'RUN_RECORD_ARGV', object, detail }]);
}

function argvToken(args: readonly string[], index: number): string {
  const token = Object.hasOwn(args, index) ? args[index] : undefined;
  if (typeof token !== 'string') {
    refuseArgv(`argv[${index}]`, `found ${token === null ? 'null' : typeof token}; an explicit argument string is required`);
  }
  return token;
}

export function copyRunArgv(command: RunRecordCommand, args: readonly string[]): string[] {
  const actual = argvToken(args, 0);
  if (actual !== command) {
    refuseArgv('argv[0]', `is ${JSON.stringify(actual)}; ${JSON.stringify(command)} is required`);
  }
  return Array.from({ length: args.length }, (_, i) => argvToken(args, i));
}

function compoundFor(table: ArgvTable, flag: string): NonNullable<ArgvTable['compound']>[string] | undefined {
  const handlers = table.compound;
  if (handlers === undefined || !Object.hasOwn(handlers, flag)) return undefined;
  const handler = handlers[flag];
  if (typeof handler !== 'function') {
    refuseArgv(flag, `compound rewriter is ${typeof handler}; a function is required`);
  }
  return handler;
}

/** The accepted arguments, as given: valued flags as `[flag, value]` in the order given, and the switches present. */
function argvPairs(args: readonly string[], table: ArgvTable): { values: Array<[string, string]>; on: Set<string> } {
  const values: Array<[string, string]> = [];
  const on = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const flag = argvToken(args, i);
    if (table.switches.includes(flag)) on.add(flag);
    else if (table.valued.includes(flag)) values.push([flag, argvToken(args, ++i)]);
    else refuseArgv(`argv[${i}]`, `${JSON.stringify(flag)} is not an argument the parser accepted`);
  }
  return { values, on };
}

/**
 * The `argv` a run record holds: the command, then the options as given, in the command's flag-table order (valued
 * flags, a repeated one in the order given, then the switches present), every path written by
 * {@link argvPathFromOut} and `--out` as `.`. Defaults the run used and did not take as an argument are not written.
 */
export function recordArgv(command: RunRecordCommand, args: readonly string[], table: ArgvTable, out: string, cwd: string, api: PlatformPath = nodePath, real: (path: string) => string = linkRuleFor(api)): string[] {
  const { values, on } = argvPairs(args, table);
  const path = (p: string): string => argvPathFromOut(p, out, cwd, api, real);
  const argv: string[] = [command];
  for (const flag of table.valued) {
    for (const [f, v] of values) {
      if (f !== flag) continue;
      const compound = compoundFor(table, f);
      argv.push(f, f === '--out' ? '.' : table.paths.includes(f) ? path(v) : compound === undefined ? v : compound(v, path));
    }
  }
  for (const flag of table.switches) if (on.has(flag)) argv.push(flag);
  return argv;
}

/**
 * The options a parse of `args` from `cwd` takes, each path resolved to where it points: valued flags as their
 * values in the order given, switches as present. Two argument lists that resolve to the same map ask for the same run.
 */
export function effectiveArgv(args: readonly string[], table: ArgvTable, cwd: string, api: PlatformPath = nodePath): Map<string, string[]> {
  const { values, on } = argvPairs(args, table);
  const at = (p: string): string => api.resolve(cwd, p);
  const got = new Map<string, string[]>();
  for (const [f, v] of values) {
    const compound = compoundFor(table, f);
    got.set(f, [...(got.get(f) ?? []), table.paths.includes(f) ? at(v) : compound === undefined ? v : compound(v, at)]);
  }
  for (const flag of on) got.set(flag, ['on']);
  return got;
}

/**
 * Where a recorded `argv`, replayed from the `--out` directory, asks for another run than the arguments as given
 * from `cwd`: one line per flag whose effective values differ, empty when the replay is the same run.
 */
export function argvReplayProblems(command: RunRecordCommand, args: readonly string[], recorded: readonly string[], table: ArgvTable, out: string, cwd: string, api: PlatformPath = nodePath): string[] {
  if (Object.hasOwn(recorded, 0) && typeof recorded[0] === 'string' && recorded[0] !== command) {
    return [`argv[0] is ${JSON.stringify(recorded[0])}; ${JSON.stringify(command)} is required`];
  }
  let replay: Map<string, string[]>;
  try {
    replay = effectiveArgv(copyRunArgv(command, recorded).slice(1), table, api.resolve(cwd, out), api);
  } catch (err) {
    return [(err as Error).message];
  }
  const given = effectiveArgv(args, table, cwd, api);
  const flags = [...new Set([...given.keys(), ...replay.keys()])];
  return flags.filter((f) => JSON.stringify(given.get(f) ?? null) !== JSON.stringify(replay.get(f) ?? null))
    .map((f) => `${f}: given ${JSON.stringify(given.get(f) ?? null)}, replayed ${JSON.stringify(replay.get(f) ?? null)}`);
}
