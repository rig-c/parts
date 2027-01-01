import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import corePackage from '@rig-c/core/package.json' with { type: 'json' };
import { PartsError } from './errors.ts';

export const COMPOSE_SEAMS_DIR = 'motion-seams';
export const COMPOSE_SEAMS_REQUEST = 'rig-parts-motion-seams-request/1';
export const COMPOSE_SEAMS_REPORT = 'rig-parts-motion-seams/1';
export const COMPOSE_SEAMS_CORE = corePackage.version;
const COMPOSE_SEAMS_NOT_JUDGED = 'COMPOSE_MOTION_SEAMS_NOT_JUDGED';
export const COMPOSE_SEAMS_OFF = `${COMPOSE_SEAMS_NOT_JUDGED} — bound render frames were not judged; use --motion-seams <request.json>`;

export interface ComposeSeamRequest {
  spec: typeof COMPOSE_SEAMS_REQUEST;
  animation: string;
  fps: number;
  preroll?: number;
  viewport?: [number, number, number, number];
}

type ComposeSeamRefusalCode =
  | 'COMPOSE_MOTION_SEAMS_ANIMATION'
  | 'COMPOSE_MOTION_SEAMS_BINDING'
  | 'COMPOSE_MOTION_SEAMS_BUILD'
  | 'COMPOSE_MOTION_SEAMS_FPS'
  | 'COMPOSE_MOTION_SEAMS_INVENTORY'
  | 'COMPOSE_MOTION_SEAMS_REQUEST'
  | 'COMPOSE_MOTION_SEAMS_SAMPLE';

export function refusal(code: ComposeSeamRefusalCode, object: string, detail: string): never {
  throw new PartsError([{ code, object, detail }]);
}

export function objectOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function bytesAt(path: string, code: ComposeSeamRefusalCode): Buffer {
  try {
    return readFileSync(path);
  } catch (err) {
    return refusal(code, path, `requires readable bytes: ${(err as Error).message}`);
  }
}

export function jsonOf(bytes: Uint8Array, path: string, code: ComposeSeamRefusalCode): Record<string, unknown> {
  try {
    return objectOf(JSON.parse(Buffer.from(bytes).toString('utf8')));
  } catch (err) {
    return refusal(code, path, `requires JSON: ${(err as Error).message}`);
  }
}

export function hash(bytes: string | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function readComposeSeamRequest(path: string): ComposeSeamRequest {
  return parseComposeSeamRequest(jsonOf(bytesAt(path, 'COMPOSE_MOTION_SEAMS_REQUEST'), path, 'COMPOSE_MOTION_SEAMS_REQUEST'), path);
}

export function parseComposeSeamRequest(value: unknown, path: string): ComposeSeamRequest {
  const raw = objectOf(value);
  const { spec, animation, fps, preroll, viewport } = raw;
  const fields = ['spec', 'animation', 'fps', 'preroll', 'viewport'];
  const inherited = fields.find(key => key in raw && !Object.hasOwn(raw, key));
  if (inherited !== undefined) {
    refusal(inherited === 'fps' ? 'COMPOSE_MOTION_SEAMS_FPS' : 'COMPOSE_MOTION_SEAMS_REQUEST', path,
      `${inherited} is inherited; an own request field is required`);
  }
  const extra = Object.keys(raw).filter(key => !fields.includes(key));
  if (extra.length > 0) refusal('COMPOSE_MOTION_SEAMS_REQUEST', path, `has unknown fields ${extra.join(', ')}`);
  if (spec !== COMPOSE_SEAMS_REQUEST || typeof animation !== 'string' || animation.trim() === '') {
    refusal('COMPOSE_MOTION_SEAMS_REQUEST', path, `requires spec "${COMPOSE_SEAMS_REQUEST}" and a literal composed animation name`);
  }
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 1) {
    refusal('COMPOSE_MOTION_SEAMS_FPS', path, `fps is ${JSON.stringify(fps)}; a finite number at least 1 is required`);
  }
  if (preroll !== undefined && (typeof preroll !== 'number' || !Number.isSafeInteger(preroll) || preroll < 1)) {
    refusal('COMPOSE_MOTION_SEAMS_REQUEST', path, `preroll is ${JSON.stringify(preroll)}; omit it or declare a positive whole number of loops`);
  }
  let view: ComposeSeamRequest['viewport'];
  if (viewport !== undefined) {
    if (!Array.isArray(viewport) || viewport.length !== 4 ||
      ![0, 1, 2, 3].every(i => Object.hasOwn(viewport, i) && typeof viewport[i] === 'number' && Number.isFinite(viewport[i])) ||
      !Number.isSafeInteger(viewport[2]) || !Number.isSafeInteger(viewport[3]) || viewport[2] < 1 || viewport[3] < 1) {
      refusal('COMPOSE_MOTION_SEAMS_REQUEST', path, 'viewport requires [x, y, width, height] in world units with positive whole pixel dimensions');
    }
    view = [viewport[0], viewport[1], viewport[2], viewport[3]];
  }
  return { spec, animation, fps, ...(preroll === undefined ? {} : { preroll }), ...(view === undefined ? {} : { viewport: view }) };
}
