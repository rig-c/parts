import { type Json, type Check, show } from './config-check.ts';
import { SINGLE_PROPS } from './config-model.ts';
import { rawRegionBone } from './config-binding.ts';
import { checkBlinkGroups, eachMotionEntry, refuseSharedTargets } from './config-motion.ts';
import type { ObjectReaders } from './config-object-readers.ts';

export interface IdleReaders extends ObjectReaders<'blinkStill' | 'chainTrack' | 'singleTrack' | 'blink' | 'stop' | 'stopLower'> {
  motion: (c: Check, value: Json) => ReturnType<Check['object']>;
}

/**
 * `motion.blink.still`: part name -> `{row, bone}`. The part must be a region
 * whose bone the blink's `eyes` names — a cut on anything else holds nothing
 * still that was moving — and `bone` must be declared and must not be one of
 * the blink's eyes, or the still piece would blink with the rest.
 */
function checkBlinkStill(readers: IdleReaders, c: Check, v: Json, eyes: Json, bones: Set<string>, regions: Json): void {
  const at = 'config.motion.blink.still';
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    c.fail('CONFIG_FIELD_TYPE', at, `is ${show(v)}; an object of part name -> {row, bone} is required`);
    return;
  }
  const eyeList = Array.isArray(eyes) ? eyes.filter((e): e is string => typeof e === 'string') : [];
  const regionOf = typeof regions === 'object' && regions !== null && !Array.isArray(regions) ? (regions as Record<string, Json>) : {};
  for (const [part, entry] of Object.entries(v as Record<string, Json>)) {
    const e = readers.blinkStill(c, `${at}.${part}`, entry);
    if (e === null) continue;
    if ('row' in e) c.int(`${at}.${part}.row`, e.row, 0);
    if ('bone' in e) {
      if (typeof e.bone !== 'string' || !bones.has(e.bone)) c.fail('CONFIG_NAME_RESOLVES', `${at}.${part}.bone`, `is ${show(e.bone)}; a declared bone is required`);
      else if (eyeList.includes(e.bone)) {
        c.fail('CONFIG_STILL_OFF_THE_BLINK', `${at}.${part}.bone`, `is "${e.bone}", which config.motion.blink.eyes names, so the still piece would blink too; a bone the blink does not key is required (the eye bone's parent, as propose writes it)`);
      }
    }
    const rb = Object.prototype.hasOwnProperty.call(regionOf, part) ? rawRegionBone(regionOf[part]) : undefined;
    if (typeof rb !== 'string') {
      c.fail('CONFIG_NAME_RESOLVES', `${at}.${part}`, `names "${part}", which config.regions does not attach; a region part is required — a mesh is not cut`);
    } else if (!eyeList.includes(rb)) {
      c.fail(
        'CONFIG_STILL_OFF_THE_BLINK',
        `${at}.${part}`,
        `names a region on "${rb}", which config.motion.blink.eyes (${eyeList.join(', ') || 'none'}) does not name, so the blink never moves it and there is nothing to hold still; a region on a blinking eye bone is required`,
      );
    }
  }
}

export function checkMotion(readers: IdleReaders, c: Check, v: Json, bones: Set<string>, chains: Map<string, number>, regions: Json): void {
  const m = readers.motion(c, v);
  if (m === null) return;
  const p = 'config.motion';
  if ('animations_from' in m) c.string(`${p}.animations_from`, m.animations_from);
  // Every bone property the idle will key, and the tracks that key it, in the
  // order idleMotion writes them: single and chain tracks, then the eyes
  // group, then the brows group.
  const claims = new Map<string, string[]>();
  const claim = (target: string, by: string): void => {
    claims.set(target, [...(claims.get(target) ?? []), by]);
  };
  const duration = 'duration' in m && c.number(`${p}.duration`, m.duration, 'positive') ? (m.duration as number) : null;
  const periodFits = (at: string, period: Json): void => {
    if (!c.number(at, period, 'positive') || duration === null) return;
    const cycles = duration / period;
    if (Math.abs(cycles - Math.round(cycles)) > 1e-9) {
      c.fail(
        'CONFIG_PERIOD_DIVIDES_DURATION',
        at,
        `is ${period} s against a ${duration} s idle, ${cycles.toFixed(4)} cycles; a whole number of cycles is required or the loop's last frame is not its first`,
      );
    }
  };
  if ('tracks' in m && c.array(`${p}.tracks`, m.tracks, false)) {
    eachMotionEntry(c, `${p}.tracks`, m.tracks, (tr, i) => {
      const at = `${p}.tracks[${i}]`;
      if (typeof tr === 'object' && tr !== null && 'chain' in tr) {
        const t = readers.chainTrack(c, at, tr);
        if (t === null) return;
        if ('period' in t) periodFits(`${at}.period`, t.period);
        if ('phase' in t) c.number(`${at}.phase`, t.phase);
        if ('lag' in t) c.number(`${at}.lag`, t.lag);
        const links = typeof t.chain === 'string' ? chains.get(t.chain) : undefined;
        if (links === undefined) c.fail('CONFIG_NAME_RESOLVES', `${at}.chain`, `is ${show(t.chain)}; a chain declared in config.bones is required`);
        // A chain track keys rotate on every link (idleMotion), one link per point.
        else for (let k = 0; k < links; k++) claim(`${String(t.chain)}${k}.rotate`, `${at} (chain "${String(t.chain)}", link ${k})`);
        if ('amps' in t && c.array(`${at}.amps`, t.amps, true)) {
          const amps = t.amps as Json[];
          eachMotionEntry(c, `${at}.amps`, amps, (a, k) => c.number(`${at}.amps[${k}]`, a));
          if (links !== undefined && amps.length !== links) {
            c.fail('CONFIG_AMPS_MATCH_CHAIN', `${at}.amps`, `holds ${amps.length} amplitude(s) for the ${links}-link chain "${String(t.chain)}"; one per link is required`);
          }
        }
        return;
      }
      const t = readers.singleTrack(c, at, tr);
      if (t === null) return;
      if (typeof t.bone !== 'string' || !bones.has(t.bone)) c.fail('CONFIG_NAME_RESOLVES', `${at}.bone`, `is ${show(t.bone)}; a declared bone is required`);
      if ('prop' in t && !(SINGLE_PROPS as readonly string[]).includes(t.prop as string)) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.prop`, `is ${show(t.prop)}; one of ${SINGLE_PROPS.join(', ')} is required`);
      } else if ('prop' in t && typeof t.bone === 'string' && bones.has(t.bone)) claim(`${t.bone}.${String(t.prop)}`, at);
      if ('amp' in t) c.number(`${at}.amp`, t.amp);
      if ('period' in t) periodFits(`${at}.period`, t.period);
      if ('phase' in t) c.number(`${at}.phase`, t.phase);
      if ('base' in t) c.number(`${at}.base`, t.base);
    });
  }
  if ('blink' in m) {
    const b = readers.blink(c, `${p}.blink`, m.blink);
    if (b === null) return refuseSharedTargets(c, claims);
    checkBlinkGroups(c, p, b, bones, claim);
    if ('still' in b) {
      const start = c.problems.length;
      checkBlinkStill(readers, c, b.still, b.eyes, bones, regions);
      // All blinks use the same groups and cut-offs. Keep scalar diagnostics
      // unchanged; for multiple blinks name each entry owning a failed cut.
      if (Array.isArray(b.more) && b.more.length > 0) {
        const stillProblems = c.problems.splice(start);
        for (const problem of stillProblems) {
          if (problem.code !== 'CONFIG_STILL_OFF_THE_BLINK') { c.problems.push(problem); continue; }
          for (let i = 0; i <= b.more.length; i++) c.problems.push({ ...problem, object: `${problem.object} (${i === 0 ? `${p}.blink.t` : `${p}.blink.more[${i - 1}]`})` });
        }
      }
    }
  }
  refuseSharedTargets(c, claims);
}

/**
 * `config.stops` (issue #404): rig-c 2.56.0's `RigStop` entries, each holding
 * a swinging chain off a leg bone (`against`). `chain` resolves against the
 * chains `config.bones` declares; `links` (when given) and `against` resolve
 * against the bones `config.bones` declares (`CONFIG_NAME_RESOLVES`).
 */
export function checkStops(readers: IdleReaders, c: Check, v: Json, bones: Set<string>, chains: Map<string, number>): void {
  const p = 'config.stops';
  if (!c.array(p, v, false)) return;
  const declaredBones = [...bones].join(', ');
  const declaredChains = [...chains.keys()].join(', ') || 'none';
  eachMotionEntry(c, p, v, (entry, i) => {
    const at = `${p}[${i}]`;
    const o = readers.stop(c, at, entry);
    if (o === null) return;
    let chainLinks: number | undefined;
    if ('chain' in o && c.string(`${at}.chain`, o.chain)) {
      chainLinks = chains.get(o.chain);
      if (chainLinks === undefined) {
        c.fail('CONFIG_NAME_RESOLVES', `${at}.chain`, `names "${o.chain}", which config.bones does not declare as a chain; the chains that exist: ${declaredChains}`);
      }
    }
    let linkCount = chainLinks ?? 0;
    if ('links' in o && c.array(`${at}.links`, o.links, true)) {
      const list = o.links as Json[];
      linkCount = list.length;
      eachMotionEntry(c, `${at}.links`, list, (l, k) => {
        if (c.string(`${at}.links[${k}]`, l) && !bones.has(l)) {
          c.fail('CONFIG_NAME_RESOLVES', `${at}.links[${k}]`, `names "${l}", which config.bones does not declare; the bones that exist: ${declaredBones}`);
        }
      });
    }
    if ('against' in o && c.string(`${at}.against`, o.against) && !bones.has(o.against)) {
      c.fail('CONFIG_NAME_RESOLVES', `${at}.against`, `names "${o.against}", which config.bones does not declare; the bones that exist: ${declaredBones}`);
    }
    if ('at' in o) c.point(`${at}.at`, o.at);
    const inward = 'inward' in o && c.number(`${at}.inward`, o.inward) ? (o.inward as number) : null;
    const outward = 'outward' in o && c.number(`${at}.outward`, o.outward) ? (o.outward as number) : null;
    if (inward !== null && outward !== null && inward > outward) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.inward`, `is ${inward}, above outward ${outward}; inward <= outward is required`);
    }
    if ('lower' in o) {
      const lo = readers.stopLower(c, `${at}.lower`, o.lower);
      if (lo !== null) {
        const li = 'inward' in lo && c.number(`${at}.lower.inward`, lo.inward) ? (lo.inward as number) : null;
        const loOut = 'outward' in lo && c.number(`${at}.lower.outward`, lo.outward) ? (lo.outward as number) : null;
        if (li !== null && loOut !== null && li > loOut) {
          c.fail('CONFIG_FIELD_TYPE', `${at}.lower.inward`, `is ${li}, above lower.outward ${loOut}; inward <= outward is required`);
        }
      }
      if (linkCount === 1) {
        c.fail('CONFIG_FIELD_TYPE', `${at}.lower`, `is ${show(o.lower)} on a 1-link stop; lower holds the links below the first, so leave lower out when links has 1 bone`);
      }
    } else if (linkCount > 1) {
      c.fail('CONFIG_FIELD_PRESENT', `${at}.lower`, `is absent and required when the stop holds ${linkCount} links (more than 1); state lower: { inward, outward } for the links below the first`);
    }
  });
}
