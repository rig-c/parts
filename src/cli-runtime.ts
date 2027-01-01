import type { RigcRunner } from './check.ts';
import type { RunStampPackage } from './runstamp.ts';

/** Effects supplied by the entry point at each stage's existing call sites. */
export interface CliRuntime {
  findRigc(): string;
  rigcRunner(bin: string): RigcRunner;
  readPackageIdentity(): RunStampPackage;
  runStampClock(): string | undefined;
  now(): string;
  cwd(): string;
  writeStdout(text: string): void;
}
