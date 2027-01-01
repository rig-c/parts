import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FixtureCaseReporter } from '../../selftest.ts';

// ---------------------------------------------------------------------------
// the stability statement, held to the code it describes (TY13, TY14)
// ---------------------------------------------------------------------------

/** The page that states what 1.0.0-rc.1 holds stable (issue #126 item 7). */
export const STABILITY_DOC = 'docs/STABILITY.md';

type StabilityReaders = Pick<typeof import('../../selftest.ts'), 'cliSurface' | 'sortedUnique'>;

/** The text between `<!-- stable:<name> -->` and `<!-- /stable:<name> -->`, or null when either marker is missing. */
function stableBlock(doc: string, name: string): string | null {
  const open = `<!-- stable:${name} -->`;
  const close = `<!-- /stable:${name} -->`;
  const from = doc.indexOf(open);
  const to = from < 0 ? -1 : doc.indexOf(close, from + open.length);
  return from < 0 || to < 0 ? null : doc.slice(from + open.length, to);
}

/** `a` less `b`, each named with `what`. */
function oneWay(a: readonly string[], b: readonly string[], what: (x: string) => string): string[] {
  return a.filter((x) => !b.includes(x)).map(what);
}

/** Every difference between the page's command table and `cli.ts`, in both directions; empty when they agree. */
function commandDrift({ cliSurface, sortedUnique }: StabilityReaders, cli: string, doc: string): string[] {
  const block = stableBlock(doc, 'commands');
  if (block === null) return [`${STABILITY_DOC} holds no block between <!-- stable:commands --> and <!-- /stable:commands -->`];
  const rows = block.split('\n').filter((l) => l.startsWith('|') && !l.startsWith('| command |') && !l.startsWith('| ---'));
  const unread = rows.filter((l) => !/^\| (`[a-z][a-z-]*`|\(none\)) \|/.test(l));
  const commands = sortedUnique(rows.map((l) => /^\| `([a-z][a-z-]*)` \|/.exec(l)?.[1]).filter((c): c is string => c !== undefined));
  const flags = sortedUnique([...block.matchAll(/`(--[a-z0-9][a-z0-9-]*)`/g)].map((m) => m[1]));
  const cliSide = cliSurface(cli);
  // TAKES is the parser's own flag table. Repeated modes share a command;
  // comfy's two subcommands keep separate rows.
  const listed = new Map<string, string[]>();
  for (const row of rows) {
    const command = /^\| `([a-z][a-z-]*)` \|/.exec(row)?.[1];
    if (command === undefined) continue;
    const key = command === 'comfy' ? `comfy ${/^\| `comfy` \| `([^`]+)`/.exec(row)?.[1] ?? ''}` : command;
    listed.set(key, sortedUnique([...(listed.get(key) ?? []), ...[...row.matchAll(/`(--[a-z0-9][a-z0-9-]*)`/g)].map(m => m[1])]));
  }
  const takes = /const TAKES = \{([\s\S]*?)\n\} as const/.exec(cli)?.[1];
  const pairFaults: string[] = takes === undefined ? ['cli.ts holds no readable TAKES table'] : [];
  for (const row of takes?.split('\n').filter(l => l.trim() !== '') ?? []) {
    const parsed = /^\s*(?:'([^']+)'|([a-z][a-z-]*)): \{ valued: \[([^\]]*)\], switches: \[([^\]]*)\] \},$/.exec(row);
    if (parsed === null) { pairFaults.push(`a TAKES row the reader cannot read: ${row.trim().slice(0, 60)}`); continue; }
    const command = parsed[1] ?? parsed[2];
    const accepted = sortedUnique([...`${parsed[3]},${parsed[4]}`.matchAll(/'(--[a-z0-9][a-z0-9-]*)'/g)].map(m => m[1]));
    const named = listed.get(command) ?? [];
    pairFaults.push(
      ...oneWay(accepted, named, f => `command ${command} accepts ${f} and its row does not list it`),
      ...oneWay(named, accepted, f => `command ${command} lists ${f} and does not accept it`),
    );
  }
  return [
    ...pairFaults,
    ...unread.map((l) => `a row the reader cannot read: ${l.slice(0, 60)}`),
    ...oneWay(cliSide.commands, commands, (c) => `command ${c} is in cli.ts and not in the table`),
    ...oneWay(commands, cliSide.commands, (c) => `command ${c} is in the table and not in cli.ts`),
    ...oneWay(cliSide.flags, flags, (f) => `flag ${f} is in cli.ts and not in the table`),
    ...oneWay(flags, cliSide.flags, (f) => `flag ${f} is in the table and not in cli.ts`),
  ];
}

function githubHeadingSlug(rawHeading: string): string {
  return rawHeading
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s/g, '-');
}

function skillRouterFaults(
  cliSurface: StabilityReaders['cliSurface'],
  skillFile: string,
  skillText: string,
  cli: string,
  tracked: ReadonlyArray<readonly [string, string]>,
  shippedAllowlist: readonly string[],
): { commands: number; flags: number; links: number; faults: string[] } {
  const faults: string[] = [];
  const cliSide = cliSurface(cli);
  const validCommands = new Set<string>(cliSide.commands);
  const validFlags = new Set<string>(cliSide.flags);
  const commandFlags = new Map<string, Set<string>>();
  const takes = /const TAKES = \{([\s\S]*?)\n\} as const/.exec(cli)?.[1] ?? '';
  for (const row of takes.split('\n').filter((l) => l.trim() !== '')) {
    const parsed = /^\s*(?:'([^']+)'|([a-z][a-z-]*)): \{ valued: \[([^\]]*)\], switches: \[([^\]]*)\] \},$/.exec(row);
    if (parsed === null) continue;
    const key = parsed[1] ?? parsed[2];
    const accepted = new Set([...`${parsed[3]},${parsed[4]}`.matchAll(/'(--[a-z0-9][a-z0-9-]*)'/g)].map((m) => m[1]));
    commandFlags.set(key, accepted);
    validCommands.add(key);
  }
  const trackedMap = new Map<string, string>(tracked);
  const isShipped = (p: string): boolean =>
    shippedAllowlist.some((entry) => {
      const clean = entry.replace(/\/+$/, '');
      return p === clean || p.startsWith(`${clean}/`);
    });

  // Skip YAML frontmatter on lines 1..closing `---`.
  const lines = skillText.split('\n');
  let bodyStart = 0;
  if (lines[0] === '---') {
    const closeIdx = lines.indexOf('---', 1);
    if (closeIdx > 0) bodyStart = closeIdx + 1;
  }
  const bodyLines = lines.map((l, i) => (i < bodyStart ? '' : l));
  const bodyJoined = bodyLines.join('\n');

  let commands = 0;
  let flags = 0;
  let links = 0;

  for (const m of bodyJoined.matchAll(/`([^`]+)`/g)) {
    const idx = m.index ?? 0;
    const line = bodyJoined.slice(0, idx).split('\n').length;
    const span = m[1].replace(/\s+/g, ' ').trim();
    const spelled =
      /^(?:rig-parts\s+(comfy\s+[a-z][a-z-]*|[a-z][a-z-]*)\b|(comfy\s+[a-z][a-z-]*)\b|(?!rig-parts\b|npm\b|bun\b|bunx\b)([a-z][a-z-]*)(?=\s+--[a-z]))/.exec(
        span,
      );
    const cmd = spelled === null ? null : (spelled[1] ?? spelled[2] ?? spelled[3] ?? null);
    if (cmd !== null) {
      commands++;
      if (!validCommands.has(cmd)) {
        faults.push(
          `${skillFile}:${line} spells \`${span.startsWith('rig-parts') ? `rig-parts ${cmd}` : cmd}\`, and cli.ts offers ${[...validCommands].sort().join(', ')}`,
        );
      }
    }
    for (const fm of span.matchAll(/(?:^|\s)(--[a-z0-9][a-z0-9-]*)\b/g)) {
      const flag = fm[1];
      flags++;
      const cmdSet = cmd !== null ? commandFlags.get(cmd) : undefined;
      if (cmd !== null && cmdSet !== undefined && !cmdSet.has(flag)) {
        faults.push(
          `${skillFile}:${line} spells \`${flag}\` on \`${cmd.startsWith('comfy ') ? cmd : `rig-parts ${cmd}`}\`, which takes ${[...cmdSet].sort().join(', ')}`,
        );
      }
      if (!validFlags.has(flag)) {
        faults.push(`${skillFile}:${line} spells \`${flag}\`, and no rig-parts command takes that flag`);
      }
    }
  }

  for (const m of bodyJoined.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const idx = m.index ?? 0;
    const line = bodyJoined.slice(0, idx).split('\n').length;
    const href = m[1].trim();
    const repoMatch = /^https:\/\/github\.com\/rig-c\/parts\/blob\/main\/([^#]+)(?:#(.+))?$/.exec(href);
    const relMatch = /^https?:\/\//.test(href) ? null : /^([^#]+)(?:#(.+))?$/.exec(href);
    const resolved = repoMatch ?? relMatch;
    if (resolved === null) continue;
    links++;
    const targetPath = resolved[1];
    const anchor = resolved[2];
    const targetContent = trackedMap.get(targetPath);
    if (targetContent === undefined || !isShipped(targetPath)) {
      faults.push(`${skillFile}:${line} links \`${targetPath}\`, which is not a tracked and shipped file`);
      continue;
    }
    if (anchor !== undefined) {
      const slugs = new Set<string>();
      for (const tl of targetContent.split('\n')) {
        const hm = /^#{1,6}\s+(.*)$/.exec(tl);
        if (hm !== null) slugs.add(githubHeadingSlug(hm[1]));
        for (const am of tl.matchAll(/<a\s+id="([^"]+)"\s*><\/a>/g)) slugs.add(am[1]);
      }
      if (!slugs.has(anchor)) {
        faults.push(`${skillFile}:${line} links \`${targetPath}#${anchor}\`, and \`${targetPath}\` has no heading or anchor \`#${anchor}\``);
      }
    }
  }

  return { commands, flags, links, faults };
}

/** The quoted identifiers in a piece of source. */
const quotedNames = (src: string): string[] => [...src.matchAll(/'([A-Za-z_][A-Za-z0-9_]*)'/g)].map((m) => m[1]);

/** The text of the call whose `(` is at `open`, without its parentheses, or null when it never closes. */
function callArguments(src: string, open: number): string | null {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')' && --depth === 0) return src.slice(open + 1, i);
  }
  return null;
}

/** A call's arguments split at its top-level commas. */
function topLevelArguments(args: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(args.slice(from, i));
      from = i + 1;
    }
  }
  out.push(args.slice(from));
  return out;
}

/**
 * The field names the config loader spells: every key list handed to `c.object(path, value, required, optional)`
 * in `src/config.ts`, with the constants those lists name resolved from their declarations — `TOP_KEYS`,
 * `GENERATION_REQUIRED`, a region's shape fields (`own`), and the required lists derived from `CONFIG_REQUIRES`.
 * A key list naming anything else is `unread`, so a new object check cannot pass unseen.
 */
function loaderFieldNames(sortedUnique: StabilityReaders['sortedUnique'], src: string): { names: string[]; unread: string[]; calls: number } {
  const arrayOf = (name: string): string[] => quotedNames(new RegExp(`const ${name}\\b[^=]*=\\s*\\[([^\\]]*)\\]`).exec(src)?.[1] ?? '');
  const shapes = [...src.matchAll(/const own = ([^;]*);/g)].flatMap((m) => [...m[1].matchAll(/\[([^\]]*)\]/g)].flatMap((a) => quotedNames(a[1])));
  const requires = /CONFIG_REQUIRES\b[^=]*=\s*\{([^}]*)\}/.exec(src)?.[1] ?? '';
  const required = [...requires.matchAll(/'([A-Za-z_][\w.]*)'/g)].map((m) => m[1].split('.').pop() as string);
  const topKeys = arrayOf('CONFIG_SECTIONS').length > 0 ? arrayOf('CONFIG_SECTIONS') : arrayOf('TOP_KEYS');
  const resolves: Record<string, string[]> = { CONFIG_SECTIONS: topKeys, TOP_KEYS: topKeys, GENERATION_REQUIRED: arrayOf('GENERATION_REQUIRED'), own: shapes, required, sectionRequired: required };
  const glue = new Set(['door', 'filter', 'includes', 'k']);
  const names: string[] = [];
  const unread: string[] = [];
  let calls = 0;
  for (const m of src.matchAll(/\bc\.object\(/g)) {
    const args = callArguments(src, (m.index ?? 0) + m[0].length - 1);
    const lists = args === null ? null : topLevelArguments(args).slice(2);
    if (lists === null || lists.length !== 2) {
      unread.push(`a c.object call at offset ${m.index ?? 0} whose key lists cannot be read`);
      continue;
    }
    calls++;
    for (const list of lists) {
      names.push(...quotedNames(list));
      for (const id of list.replace(/'[^']*'/g, '').match(/[A-Za-z_$][\w$]*/g) ?? []) {
        if (id in resolves) names.push(...resolves[id]);
        else if (!glue.has(id)) unread.push(`a key list names ${id}, which this reader does not resolve: ${list.trim().slice(0, 60)}`);
      }
    }
  }
  return { names: sortedUnique(names), unread: sortedUnique(unread), calls };
}

/** Every difference between the page's config field list and the loader, in both directions; empty when they agree. */
function fieldDrift(sortedUnique: StabilityReaders['sortedUnique'], loader: string, doc: string): string[] {
  const block = stableBlock(doc, 'config');
  if (block === null) return [`${STABILITY_DOC} holds no block between <!-- stable:config --> and <!-- /stable:config -->`];
  const lines = block.split('\n').filter((l) => l.trim() !== '');
  const unreadLines = lines.filter((l) => !l.startsWith('- **'));
  const listed = sortedUnique(lines.filter((l) => l.startsWith('- **')).flatMap((l) => [...l.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((m) => m[1])));
  const read = loaderFieldNames(sortedUnique, loader);
  return [
    ...read.unread,
    ...unreadLines.map((l) => `a line of the list the reader cannot read: ${l.slice(0, 60)}`),
    ...oneWay(read.names, listed, (f) => `field ${f} is in the loader and not in the list`),
    ...oneWay(listed, read.names, (f) => `field ${f} is in the list and not in the loader`),
  ];
}

export function runTreeStabilityCases(
  text: ReadonlyArray<readonly [string, string]>,
  say: FixtureCaseReporter,
  guideText: string,
  skill24: string,
  pkg: { files: string[] },
  { ROOT, ...readers }: StabilityReaders & { ROOT: string },
): void {
  const { cliSurface, sortedUnique } = readers;
  // TY13 — docs/STABILITY.md's command table, held to the commands cli.ts dispatches and the flags it spells.
  const cliText = readFileSync(join(ROOT, 'cli.ts'), 'utf8');
  const stabilityText = existsSync(join(ROOT, STABILITY_DOC)) ? readFileSync(join(ROOT, STABILITY_DOC), 'utf8') : '';
  const surface = cliSurface(cliText);
  const drift13 = commandDrift(readers, cliText, stabilityText);
  const docCommands = stableBlock(stabilityText, 'commands');
  const rowOf = (cmd: string): string => (docCommands ?? '').split('\n').find((l) => l.startsWith(`| \`${cmd}\``)) ?? '';
  const plants13 = [
    commandDrift(readers, cliText, stabilityText.replace(`${rowOf('inputs')}\n`, '')),
    commandDrift(readers, cliText, stabilityText.replace('| (none) |', '| `serve` | `--port` |\n| (none) |')),
    commandDrift(readers, cliText.replace("  if (command === 'compose') return cmdCompose(rest);", "  if (command === 'compose') return cmdCompose(rest);\n  if (command === 'serve') return cmdServe(['--port']);"), stabilityText),
    commandDrift(readers, cliText, stabilityText.replace('| `rig` | `--config`', '| rig | `--config`')),
    commandDrift(readers, cliText, stabilityText.replace('<!-- /stable:commands -->', '')),
    commandDrift(readers, cliText, stabilityText.replace(rowOf('sheet'), rowOf('sheet').replace('`--source`, ', ''))),
    commandDrift(readers, cliText, stabilityText.replace(rowOf('inputs'), rowOf('inputs').replace('`--out`', '`--out`, `--palette`'))),
    commandDrift(readers, cliText, stabilityText.replace(rowOf('comfy'), rowOf('comfy').replace('`--host`, ', ''))),
    commandDrift(readers, cliText.replace('const TAKES = {', 'const OTHER_TAKES = {'), stabilityText),
    commandDrift(readers, cliText.replace("layers: { valued:", "layers: { unknown:"), stabilityText),
    commandDrift(readers, cliText, stabilityText.replace(rowOf('layers'), rowOf('layers').replace('`--full`, ', ''))),
  ];
  const plantsHit13 =
    plants13[0].includes('command inputs is in cli.ts and not in the table') &&
    plants13[1].join() === 'command serve is in the table and not in cli.ts,flag --port is in the table and not in cli.ts' &&
    plants13[2].join() === 'command serve is in cli.ts and not in the table,flag --port is in cli.ts and not in the table' &&
    plants13[3].some((p) => p.startsWith('a row the reader cannot read:')) &&
    plants13[4].join() === `${STABILITY_DOC} holds no block between <!-- stable:commands --> and <!-- /stable:commands -->` &&
    plants13[5].includes('command sheet accepts --source and its row does not list it') &&
    plants13[6].includes('command inputs lists --palette and does not accept it') &&
    plants13[7].includes('command comfy paint accepts --host and its row does not list it') &&
    plants13[8].includes('cli.ts holds no readable TAKES table') &&
    plants13[9].some(p => p.startsWith('a TAKES row the reader cannot read:')) &&
    plants13[10].includes('command layers accepts --full and its row does not list it');
  say(
    'TY13_THE_STABILITY_COMMAND_TABLE_IS_THE_COMMANDS_CLI_TS_DISPATCHES_AND_THE_FLAGS_IT_SPELLS',
    surface.commands.length > 0 && surface.flags.length > 0 && drift13.length === 0 && plantsHit13,
    `${STABILITY_DOC}: ${drift13.length === 0 ? `the table names the ${surface.commands.length} command(s) cli.ts dispatches (${surface.commands.join(', ')}) and the ${surface.flags.length} flag(s) it spells` : drift13.join('; ')}` +
      `; planted: a row dropped -> ${plants13[0].join('; ') || 'not found'} | a row cli.ts lacks -> ${plants13[1].join('; ') || 'not found'} | a command and flag only cli.ts has -> ${plants13[2].join('; ') || 'not found'} | a command cell not in backticks -> ${plants13[3].join('; ') || 'not found'} | the closing marker gone -> ${plants13[4].join('; ') || 'not found'}` +
      `; per-command plants: sheet --source dropped -> ${plants13[5].join('; ') || 'not found'} | inputs --palette added -> ${plants13[6].join('; ') || 'not found'} | comfy paint --host dropped -> ${plants13[7].join('; ') || 'not found'} | TAKES marker gone -> ${plants13[8].join('; ') || 'not found'} | unread TAKES row -> ${plants13[9].join('; ') || 'not found'} | layers --full dropped -> ${plants13[10].join('; ') || 'not found'}`,
    "issue #126 item 7: the stability statement is a promise about the CLI, so it is read off the CLI and held to it in both directions — a command or flag the page omits is a surface nobody promised, and one it names that cli.ts does not is a promise the package cannot keep. Command flag unions are also held to the parser's TAKES rows, with comfy subcommands separate; mode combinations remain the CLI's and the cli suite reads them from the help",
  );

  // TY40 — issue #919: skills/rig-parts/SKILL.md is a router whose commands, flags and links are held to cli.ts and the
  // tracked/shipped docs on disk, with prose ("rig-parts is") ignored without an exception table.
  const skillAudit40 = skillRouterFaults(cliSurface, 'skills/rig-parts/SKILL.md', skill24, cliText, text, pkg.files);
  const skillPlants40 = [
    skillRouterFaults(cliSurface, 'skills/rig-parts/SKILL.md', `${skill24}\nRun \`rig-parts noncommand --out work\`.\n`, cliText, text, pkg.files).faults,
    skillRouterFaults(cliSurface, 'skills/rig-parts/SKILL.md', `${skill24}\nRun \`rig-parts assemble --no-such-flag\`.\n`, cliText, text, pkg.files).faults,
    skillRouterFaults(cliSurface, 'skills/rig-parts/SKILL.md', `${skill24}\nRun \`rig-parts compare --left a --right b --seam silhouette\`.\n`, cliText, text, pkg.files).faults,
    skillRouterFaults(cliSurface, 'skills/rig-parts/SKILL.md', `${skill24}\nSee [dead](https://github.com/rig-c/parts/blob/main/docs/AUTHORING.md#no-such-heading) and [gone](https://github.com/rig-c/parts/blob/main/docs/NOWHERE.md).\n`, cliText, text, pkg.files).faults,
    skillRouterFaults(cliSurface, 'skills/rig-parts/SKILL.md', `${skill24}\nrig-parts is a router and nothing more.\n`, cliText, text, pkg.files).faults,
  ];
  const plantsHit40 =
    skillPlants40[0].length === 1 && skillPlants40[0][0].includes('spells `rig-parts noncommand`') &&
    skillPlants40[1].length === 2 && skillPlants40[1][0].includes('spells `--no-such-flag` on `rig-parts assemble`') &&
    skillPlants40[2].length === 1 && skillPlants40[2][0].includes('spells `--seam` on `rig-parts compare`') &&
    skillPlants40[3].length === 2 && skillPlants40[3][0].includes('has no heading or anchor `#no-such-heading`') && skillPlants40[3][1].includes('links `docs/NOWHERE.md`') &&
    skillPlants40[4].length === 0;
  say(
    'TY40_THE_SKILL_ROUTER_HOLDS_EVERY_COMMAND_FLAG_AND_LINK_TO_THE_TREE',
    skillAudit40.commands > 0 && skillAudit40.flags > 0 && skillAudit40.links > 0 && skillAudit40.faults.length === 0 && plantsHit40,
    `skills/rig-parts/SKILL.md: ${skillAudit40.commands} command mention(s), ${skillAudit40.flags} flag mention(s), ${skillAudit40.links} link(s) — ${skillAudit40.faults.length === 0 ? 'all resolve against cli.ts and shipped docs' : skillAudit40.faults.join('; ')}` +
      `; planted: unknown command -> ${skillPlants40[0].join('; ') || 'MISSED'} | unknown flag -> ${skillPlants40[1].join('; ') || 'MISSED'} | wrong-command flag -> ${skillPlants40[2].join('; ') || 'MISSED'} | dead anchor and file -> ${skillPlants40[3].join('; ') || 'MISSED'} | prose "rig-parts is" -> ${skillPlants40[4].join('; ') || 'quiet'}`,
    'issue #919: every rig-parts command, --flag and guide link in skills/rig-parts/SKILL.md is held to cli.ts and the tracked/shipped docs on disk',
  );

  // TY14 — docs/STABILITY.md's config field list, held to the names the loader's object checks spell.
  const loaderText = readFileSync(join(ROOT, 'src', 'config.ts'), 'utf8');
  const loader = loaderFieldNames(sortedUnique, loaderText);
  const drift14 = fieldDrift(sortedUnique, loaderText, stabilityText);
  const plants14 = [
    fieldDrift(sortedUnique, loaderText, stabilityText.replace('- **meshes.&lt;part&gt;.auto.motion.residual** — required: `maxResidual`\n', '')),
    fieldDrift(sortedUnique, loaderText, stabilityText.replace('optional: `minAngle`', 'optional: `minAngle`, `maxEdgeRatio`')),
    fieldDrift(sortedUnique, loaderText.replace("['maxResidual'], []", "['maxResidual'], ['tension']"), stabilityText),
    fieldDrift(sortedUnique, loaderText.replace("c.object(`${at}.budget`, o.budget, ['maxCandidates'], [])", 'c.object(`${at}.budget`, o.budget, BUDGET_KEYS, [])'), stabilityText),
    fieldDrift(sortedUnique, loaderText, stabilityText.replace('<!-- /stable:config -->', 'a sentence the list reader cannot read\n<!-- /stable:config -->')),
  ];
  const plantsHit14 =
    plants14[0].join() === 'field maxResidual is in the loader and not in the list' &&
    plants14[1].join() === 'field maxEdgeRatio is in the list and not in the loader' &&
    plants14[2].join() === 'field tension is in the loader and not in the list' &&
    plants14[3].some((p) => p.includes('BUDGET_KEYS')) &&
    plants14[4].join() === 'a line of the list the reader cannot read: a sentence the list reader cannot read';
  say(
    'TY14_THE_STABILITY_CONFIG_LIST_IS_THE_FIELDS_THE_LOADER_SPELLS',
    loader.names.length > 0 && loader.unread.length === 0 && drift14.length === 0 && plantsHit14,
    `${STABILITY_DOC}: ${drift14.length === 0 ? `the list names the ${loader.names.length} field(s) the ${loader.calls} object check(s) in src/config.ts spell` : drift14.join('; ')}` +
      `; planted: the residual line dropped -> ${plants14[0].join('; ') || 'not found'} | a field the loader lacks -> ${plants14[1].join('; ') || 'not found'} | a field only the loader has -> ${plants14[2].join('; ') || 'not found'} | a key list named by a constant the reader does not resolve -> ${plants14[3].join('; ') || 'not found'} | a stray line in the list -> ${plants14[4].join('; ') || 'not found'}`,
    "issue #126 item 7: the config contract is the loader's, so the page's field names are read off it in both directions; a key list the reader cannot resolve is named rather than skipped, so a new object check cannot pass this unread. It holds the names, not their nesting or which are required: the config suite holds those, refusal by refusal",
  );

  // TY1672 — issue #1672: checkSeeThrough's required/optional split agrees with docs/STABILITY.md and docs/AUTHORING.md §3/§4.
  {
    const seeThroughDocFaults = (cfgSrc: string, stabDoc: string, authDoc: string): string[] => {
      const faults: string[] = [];
      const m = /function checkSeeThrough\([\s\S]*?c\.object\('config\.seethrough',\s*v,\s*\[([^\]]*)\],\s*\[([^\]]*)\]\)/.exec(cfgSrc);
      if (m === null) return ['src/config.ts checkSeeThrough c.object call cannot be read'];
      const req = quotedNames(m[1]).sort();
      const opt = quotedNames(m[2]).sort();
      const stabLine = (stableBlock(stabDoc, 'config') ?? '').split('\n').find((l) => l.startsWith('- **seethrough** — '));
      if (stabLine === undefined) faults.push('docs/STABILITY.md stable:config has no seethrough line');
      else {
        const [reqHalf = '', optHalf = ''] = stabLine.split('; optional:');
        const stabReq = [...reqHalf.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((x) => x[1]).sort();
        const stabOpt = [...optHalf.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((x) => x[1]).sort();
        if (stabReq.join(',') !== req.join(',')) faults.push(`STABILITY seethrough required [${stabReq.join(', ')}] != loader [${req.join(', ')}]`);
        if (stabOpt.join(',') !== opt.join(',')) faults.push(`STABILITY seethrough optional [${stabOpt.join(', ')}] != loader [${opt.join(', ')}]`);
      }
      const row3 = authDoc.split('\n').find((l) => l.startsWith('| `seethrough.steps`, `.seed`, `.offload` |')) ?? '';
      if (!row3.includes('comfy seethrough') || !row3.includes('optional')) {
        faults.push('AUTHORING §3 seethrough.steps/.seed/.offload row does not state optional and comfy seethrough');
      }
      const sec4Start = authDoc.indexOf('## 4. The command order');
      const artistsStart = authDoc.indexOf('### For artists: your own layered file');
      const loopStart = authDoc.indexOf('### The correction loop');
      const tableZone = sec4Start >= 0 && artistsStart > sec4Start ? authDoc.slice(sec4Start, artistsStart) : '';
      const artistsZone = artistsStart >= 0 && loopStart > artistsStart ? authDoc.slice(artistsStart, loopStart) : '';
      if (!tableZone.includes('`seethrough: { "resolution": N }`')) {
        faults.push('AUTHORING §4 requirements section does not state `seethrough: { "resolution": N }`');
      }
      if (!artistsZone.includes('`seethrough: { "resolution": N }`')) {
        faults.push('AUTHORING §4 For artists section does not state `seethrough: { "resolution": N }`');
      }
      return faults;
    };
    const live1672 = seeThroughDocFaults(loaderText, stabilityText, guideText);
    const plantLoader1672 = seeThroughDocFaults(
      loaderText.replace("['resolution'], ['steps',", "['resolution', 'steps'], ["),
      stabilityText,
      guideText,
    );
    const plantStab1672 = seeThroughDocFaults(
      loaderText,
      stabilityText.replace('required: `resolution`; optional: `steps`, ', 'required: `resolution`, `steps`; optional: '),
      guideText,
    );
    const plantAuth1672 = seeThroughDocFaults(
      loaderText,
      stabilityText,
      guideText.replaceAll('`seethrough: { "resolution": N }`', '`seethrough`'),
    );
    say(
      'TY1672_SEETHROUGH_OPTIONAL_RUN_SETTINGS_HOLD_ACROSS_LOADER_STABILITY_AND_AUTHORING',
      live1672.length === 0 &&
        plantLoader1672.length === 2 &&
        plantStab1672.length === 2 &&
        plantAuth1672.length === 2,
      `live faults: ${live1672.join('; ') || 'none'}; planted loader steps required -> ${plantLoader1672.join(' | ')}; planted STABILITY steps required -> ${plantStab1672.join(' | ')}; planted AUTHORING §4 without resolution-only block -> ${plantAuth1672.join(' | ')}`,
      'issue #1672: checkSeeThrough, STABILITY.md and AUTHORING.md §3/§4 agree that only resolution is required in config.seethrough while steps, seed and offload are optional for comfy seethrough',
    );
  }
}
