/** Maximum copies of each source searched for a diagnostic hint. Acceptance compares the declared counts directly. */
export const WITH_IDLE_DIAGNOSTIC_COPY_LIMIT = 10_000;

type IdleRepeatSearchResult = { found: { idle_repeats: number; with_idle: number } } | { none: 'limit' | 'non_finite' };

export interface WithIdleDurationData {
  idle_period: number;
  clip_period: number;
  search: { limit: typeof WITH_IDLE_DIAGNOSTIC_COPY_LIMIT; result: IdleRepeatSearchResult };
}

export function compareRepeatDurations(left: number, right: number): -1 | 0 | 1 {
  return left === right ? 0 : left < right ? -1 : 1;
}

export function searchIdleRepeats(idlePeriod: number, clipPeriod: number): IdleRepeatSearchResult {
  if (!(Number.isFinite(idlePeriod) && idlePeriod > 0 && Number.isFinite(clipPeriod) && clipPeriod > 0)) return { none: 'non_finite' };
  let idleCount = 1;
  let clipCount = 1;
  while (idleCount <= WITH_IDLE_DIAGNOSTIC_COPY_LIMIT && clipCount <= WITH_IDLE_DIAGNOSTIC_COPY_LIMIT) {
    const idleDuration = idleCount * idlePeriod;
    const clipDuration = clipCount * clipPeriod;
    if (!Number.isFinite(idleDuration) || !Number.isFinite(clipDuration)) return { none: 'non_finite' };
    // Only the smaller product can catch the other, so the first match has the least idle count and then clip count.
    const order = compareRepeatDurations(idleDuration, clipDuration);
    if (order === 0) return { found: { idle_repeats: idleCount, with_idle: clipCount } };
    if (order < 0) idleCount++;
    else clipCount++;
  }
  return { none: 'limit' };
}

export function idleRepeatAdvice(name: string, data: WithIdleDurationData, scenePeriodMatchesIdle: boolean): string {
  const { idle_period: idlePeriod, clip_period: clipPeriod, search } = data;
  if ('found' in search.result) {
    const { idle_repeats: idleCount, with_idle: clipCount } = search.result.found;
    const idleDuration = idleCount * idlePeriod;
    const clipField = `with_idle.${name}: ${clipCount}`;
    const unknownScenePeriod = "Cannot name a scene.repeats count because the scene's own period is not declared.";
    if (idleCount === 1) {
      const sceneAdvice = scenePeriodMatchesIdle
        ? `Omit scene.repeats.idle and keep scene.animations.idle.duration: ${idleDuration} (camera terminal key ${idleDuration} s).`
        : unknownScenePeriod;
      return `Omit idle_repeats and write ${clipField} (${idleDuration} s). ${sceneAdvice}`;
    }
    if (scenePeriodMatchesIdle) {
      return `Write idle_repeats: ${idleCount}, ${clipField}, scene.repeats.idle: ${idleCount}, and scene.animations.idle.duration: ${idleDuration} ` +
        `(composed camera terminal key ${idleDuration} s, authored terminal key stays at ${idlePeriod} s).`;
    }
    return `Write idle_repeats: ${idleCount} and ${clipField} (${idleDuration} s). ${unknownScenePeriod}`;
  }
  const limit = String(search.limit).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `No pair within ${limit} copies of each for source idle ${idlePeriod} s and source clip ${clipPeriod} s. ` +
    'Retime the clip at its source in motion.animations_from, change the source idle\'s motion.duration, or declare false.';
}
