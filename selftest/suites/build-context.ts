import type { BuildSuiteDependencies } from '../../selftest.ts';
import type { assembleConfig } from '../../fixtures/assemble_fixture.ts';
import type { RigcRunner } from '../../src/check.ts';

/** State shared by the generated builds in one suite invocation. */
export type BuildContext = BuildSuiteDependencies & {
  dir: string;
  runBuildCli: (args: string[]) => { status: number; out: string };
  say: (name: string, ok: boolean, detail: string, why: string) => void;
  moving: ReturnType<typeof assembleConfig>;
  torsoTop: { x: number; y: number; w: number };
  out: string;
  green: { status: number; out: string };
  expectedTree: string[];
  reportRunner: RigcRunner;
  wideOut: string;
};
