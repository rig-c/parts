import { type ProposeFixturePart } from '../../fixtures/propose.ts';
import { measurePhase } from '../../scripts/selftest_measure.ts';
import { build as originalBuild } from '../../src/build.ts';
import { PartsError } from '../../src/errors.ts';
import { type Proposal } from '../../src/propose.ts';

type Temp = (label: string) => string;
type Refusals = (run: () => unknown) => PartsError | null;
type Codes = (err: PartsError | null) => string;
type FixtureGeneration = () => Record<string, unknown>;
type RunCli = (args: string[]) => { status: number; out: string };
type ProposalConfig = (parts: readonly ProposeFixturePart[], prop: Proposal) => Record<string, unknown>;

const build = (...args: Parameters<typeof originalBuild>): ReturnType<typeof originalBuild> =>
  measurePhase('producer', 'build', () => originalBuild(...args));

export { type Temp, type Refusals, type Codes, type FixtureGeneration, type RunCli, type ProposalConfig, build };

export const one75 = (e: PartsError | null, code: string, object: string, detail?: string): boolean =>
  e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === object && (detail === undefined || e.problems[0].detail.includes(detail));

export const show75 = (e: PartsError | null): string =>
  e === null ? 'loads' : e.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join('; ');
