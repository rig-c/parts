import { measurePhase } from '../scripts/selftest_measure.ts';

// The runner supplies its lazy rigc identity so reporting needs no dependency on the entry point.
let suiteRigcIdentityForReport: () => string | null = () => null;

export function setSuiteRigcIdentityForReport(identity: () => string | null): void {
  suiteRigcIdentityForReport = identity;
}

export function section(title: string): void {
  console.log(`\n── ${title} ──`);
}

function reportCase(name: string, ok: boolean, detail: string, why: string): number {
  return measurePhase('assertion', name, () => reportMeasuredCase(name, ok, detail, why));
}

export function reportMeasuredCase(name: string, ok: boolean, detail: string, why: string): number {
  if (ok) {
    console.log(`  PASS  ${name}`);
    console.log(`          ${detail}`);
    console.log(`          origin: ${why}`);
    return 0;
  }
  console.log(failText(name, detail, suiteRigcIdentityForReport()));
  return 1;
}

/**
 * A FAIL line: the case's name and detail, and — in a suite that ran rigc — which rigc that was, path and version
 * (issue #337: six face-axis controls failed on an error only a rigc older than 2.40.0 gives, and the line did not
 * say which rigc had run).
 */
export function failText(name: string, detail: string, rigc: string | null): string {
  return `  FAIL  ${name}: ${detail}${rigc === null ? '' : ` [this suite ran ${rigc}]`}`;
}

/** One suite's `say`, counting its own failures, so no call site keeps a `bad +=` of its own. */
export function counter(): { say: (name: string, ok: boolean, detail: string, why: string) => void; bad: () => number } {
  let bad = 0;
  return {
    say: (name, ok, detail, why) => {
      bad += reportCase(name, ok, detail, why);
    },
    bad: () => bad,
  };
}

export function threw(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}
