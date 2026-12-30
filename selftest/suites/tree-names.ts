

/**
 * The package's name (#222: the toolchain's npm scope), the command it installs — the package's name from 1.0.0-rc.1
 * to 1.5.3, published since as an alias — and the name it was published under before the first rename, spelled in
 * pieces so TY12 scans this file too.
 */
const PACKAGE_NAME = ['@rig-c', 'parts'].join('/');
const COMMAND_NAME = ['rig', 'parts'].join('-');
const FORMER_PACKAGE_NAME = ['spine', 'parts'].join('-');

/**
 * Spans that keep the former name wherever they appear: the examples repository, which was not renamed, and the spec
 * ids of the files authors write (requirements, scene, keypoints, bonemap) and this package writes (basis, scene
 * report). Those name a file format, not the tool, and a file written before the rename must still read.
 */
const FORMER_NAME_SPANS: readonly RegExp[] = [
  new RegExp(`${FORMER_PACKAGE_NAME}-examples`, 'g'),
  new RegExp(`${FORMER_PACKAGE_NAME}-(?:basis|bonemap|keypoints|requirements|scene-report|scene)/\\d+`, 'g'),
  ...aliasSpans(),
];

/**
 * The former name is also the alias every version is published under (RELEASING.md, *Two names, one tree*), which
 * is not a transition: it is spelled where it is introduced as the alias, where the pack step and the confirmation
 * name it, and where a cut confirms it on the registry — and nowhere else, so an install line or a command naming
 * it is still refused (AL06).
 */
function aliasSpans(): RegExp[] {
  return [
    new RegExp(`the alias \`?${FORMER_PACKAGE_NAME}\`?`, 'g'),
    new RegExp(`--(?:name|alias) ${FORMER_PACKAGE_NAME}(?![\\w-])`, 'g'),
    new RegExp(`npm view ${FORMER_PACKAGE_NAME} version`, 'g'),
  ];
}

/** Whole lines that keep the former name, by file, each with why; every one must still be found (`staleFormerNameLines`). */
const FORMER_NAME_LINES: ReadonlyArray<readonly [string, string, string]> = [
  ['package.json', `    "${FORMER_PACKAGE_NAME}": "./bin/${COMMAND_NAME}.cjs"`, 'the transition bin: the former command on the same launcher'],
  ['.gitignore', `/${FORMER_PACKAGE_NAME}-*.tgz`, 'npm pack in a checkout of a tag before the rename writes the tarball under the former name'],
  ['scripts/alias_tarball.ts', `export const ALIASES: readonly string[] = ['${COMMAND_NAME}', '${FORMER_PACKAGE_NAME}'];`, 'the one place a program reads the aliases the package is also published as (AL01)'],
  ['.github/workflows/release.yml', `          for name in ${[PACKAGE_NAME, COMMAND_NAME, FORMER_PACKAGE_NAME].join(' ')}; do`, 'the pre-checkout registry plan checks every publish name (AL09)'],
  ['.github/workflows/release.yml', `              case "$name" in ${PACKAGE_NAME}) canonical=true;; ${COMMAND_NAME}) rig_parts=true;; ${FORMER_PACKAGE_NAME}) spine_parts=true;; esac`, 'the registry plan maps each missing name to its own publish flag (AL09)'],

];

/** The lines of one file that name the former package outside every allowance, as `file:line: text`. */
function formerNameLines(file: string, text: string): string[] {
  if (file === 'CHANGELOG.md' || !text.includes(FORMER_PACKAGE_NAME)) return [];
  const kept = new Set(FORMER_NAME_LINES.filter(([f]) => f === file).map(([, line]) => line));
  const hits: string[] = [];
  text.split('\n').forEach((line, i) => {
    if (kept.has(line)) return;
    const rest = FORMER_NAME_SPANS.reduce((l, span) => l.replace(span, ''), line);
    if (rest.includes(FORMER_PACKAGE_NAME)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  return hits;
}

/**
 * The lines of one file whose install command names the command's name as the package (`npm install -g <command>`,
 * `bun add -d <command>`, `bunx <command>`), as `file:line: text`. The command keeps its name and so does the alias,
 * but an install line spells the package's name (#222); a command line (`<command> build …`) is not an install line.
 */
function installLineHits(file: string, text: string): string[] {
  if (file === 'CHANGELOG.md' || !text.includes(COMMAND_NAME)) return [];
  const install = new RegExp(`(?:\\b(?:npm|pnpm|yarn|bun) (?:i|install|add)|\\bbunx|\\bnpx)(?: +-[\\w-]+)* +${COMMAND_NAME}(?![\\w-])`);
  const hits: string[] = [];
  text.split('\n').forEach((line, i) => {
    if (install.test(line)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  return hits;
}

/** The kept lines of `FORMER_NAME_LINES` whose file no longer holds them, so an allowance cannot outlive its line. */
function staleFormerNameLines(files: ReadonlyArray<readonly [string, string]>): string[] {
  return FORMER_NAME_LINES.filter(([file, line]) => !(files.find(([f]) => f === file)?.[1] ?? '').split('\n').includes(line)).map(([file, line]) => `${file}: ${line.trim()}`);
}

export {
  PACKAGE_NAME, COMMAND_NAME, FORMER_PACKAGE_NAME, FORMER_NAME_SPANS, FORMER_NAME_LINES, formerNameLines,
  installLineHits, staleFormerNameLines,
};
