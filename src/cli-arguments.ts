import { DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, type LoopSeamRequest, PACK_SHAPES, type PackShape, PAGE_EDGES, type PageEdges } from './check.ts';

type CliFlagTable = Readonly<Record<string, { valued: readonly string[]; switches: readonly string[] }>>;

/** Bind the shared parsers to the command table declared by the entry point. */
export function cliArguments(TAKES: CliFlagTable) {
  /** Whether `command` takes `flag` as a valued flag, read off its {@link TAKES} row. */
  function takesValued(command: string, flag: string): boolean {
    return TAKES[command].valued.includes(flag);
  }

  /** The unknown-flag refusal: the flag, and every flag the command's {@link TAKES} row holds, valued then bare (keeping `--help` out of non-compose refusals so no non-help output byte changes, issue #1360). */
  function notTaken(command: string, flag: string): string {
    const row = TAKES[command];
    const switches = command === 'compose' ? row.switches : row.switches.filter((f) => f !== '--help');
    return `${command} does not take "${flag}"; it takes ${[...row.valued, ...switches].join(', ')}`;
  }

  /** Read the command's required and optional `--flag value` pairs, and collect its bare switches in `on` when supplied. A string is a usage error. */
  function flags(args: string[], command: string, required: readonly string[], on?: Set<string>, got = new Map<string, string>()): Map<string, string> | string {
    const switches: readonly string[] = TAKES[command].switches;
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (on !== undefined && switches.includes(flag)) {
        if (on.has(flag)) return `${flag} is given twice`;
        on.add(flag);
        continue;
      }
      if (!takesValued(command, flag)) return notTaken(command, flag);
      if (args[i + 1] === undefined) return `${flag} needs a value`;
      if (got.has(flag)) return `${flag} is given twice`;
      got.set(flag, args[i + 1]);
      i++;
    }
    for (const k of required) if (!got.has(k)) return `${command} needs ${k} <value>`;
    return got;
  }

  return { TAKES, takesValued, notTaken, flags };
}

export type CliArguments = ReturnType<typeof cliArguments>;

/** `--page-edges`, or its default; a value rig-c does not take is a usage error naming the two it does. */
export function pageEdgesOf(value: string | undefined): PageEdges | string {
  const edges = value ?? DEFAULT_PAGE_EDGES;
  return (PAGE_EDGES as readonly string[]).includes(edges) ? (edges as PageEdges) : `--page-edges ${edges}; one of ${PAGE_EDGES.join(', ')} is required`;
}

export function isPageEdges(v: PageEdges | string): v is PageEdges {
  return (PAGE_EDGES as readonly string[]).includes(v);
}

/** `--pack-shape`, or its default; a value rig-c does not take is a usage error naming the two it does. */
export function packShapeOf(value: string | undefined): PackShape | string {
  const shape = value ?? DEFAULT_PACK_SHAPE;
  return (PACK_SHAPES as readonly string[]).includes(shape) ? (shape as PackShape) : `--pack-shape ${shape}; one of ${PACK_SHAPES.join(', ')} is required`;
}

export function isPackShape(v: PackShape | string): v is PackShape {
  return (PACK_SHAPES as readonly string[]).includes(v);
}

export function parseLoopSeamFlags(values: ReadonlyMap<string, string>): LoopSeamRequest | string | undefined {
  const bar = values.get('--loop-seam-bar');
  const capText = values.get('--loop-seam-cap');
  if (bar === undefined && capText === undefined) return undefined;
  if (bar === undefined || capText === undefined) return '--loop-seam-bar and --loop-seam-cap must be given together';

  const match = /^(\d+),(\d+)$/.exec(bar);
  const channelDelta = Number(match?.[1]);
  const pixelsAbove = Number(match?.[2]);
  if (!Number.isInteger(channelDelta) || channelDelta > 255 || !Number.isSafeInteger(pixelsAbove)) {
    return `--loop-seam-bar ${JSON.stringify(bar)}: expected <channel-delta,pixels>, with delta in 0..255 and a nonnegative safe integer pixel count`;
  }
  const cap = Number(capText);
  if (!/^\d+$/.test(capText) || !Number.isSafeInteger(cap)) {
    return `--loop-seam-cap ${JSON.stringify(capText)}: expected a nonnegative safe integer number of loops`;
  }
  if (values.has('--environment')) return '--loop-seam-bar takes no --environment';
  return { channelDelta, pixelsAbove, cap };
}

export function parseCanvas(v: string): { w: number; h: number } | null {
  const m = /^(\d+)x(\d+)$/.exec(v);
  return m === null ? null : { w: Number(m[1]), h: Number(m[2]) };
}
