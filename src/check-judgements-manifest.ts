import type { AlternatePartsRecord, PartRecord, PartsFile } from './parts.ts';
import { tagWords } from './check-idle.ts';
import type { ReportedLine } from './check.ts';
import type { RequirementsFile } from './requirements.ts';
import type { Problem } from './errors.ts';
import { boxText } from './check-pixels.ts';

type Dependencies = {
  FEET_TAGS: typeof import('./instruments.ts').FEET_TAGS;
  SWING_TAGS: typeof import('./instruments.ts').SWING_TAGS;
} & Pick<typeof import('./assemble.ts'), 'scenePhrase'>
  & Pick<typeof import('./instruments.ts'), 'partsTagged'>;

/** Read hole reports and resolve declared exceptions against the manifest. */
export function bindManifestLines({ FEET_TAGS, SWING_TAGS, partsTagged, scenePhrase }: Dependencies) {
  /**
   * `RECOMPOSITE_HOLES`: `parts.json`'s `recomposite` block as a line — the
   * uncovered error pixels, how many holes they make, and the largest hole's box
   * and bordering parts. Read, not measured: the block is what assemble measured
   * on the painting, which check never sees. REPORTED, never FAIL, because no
   * bar for a hole is derivable by the rule the judgement bars follow: both
   * public examples hold hundreds of holes of a few dozen pixels along part
   * edges (453 on demo, the largest 70 px; 259 on sample, the largest 94 px),
   * and whether a hole matters depends on where it is — which the box and the
   * bordering parts say and a count cannot (AUTHORING §7).
   */
  function holesLine(parts: PartsFile): ReportedLine {
    const r = parts.recomposite;
    if (r === undefined) return { status: 'SKIP', reason: 'parts.json has no "recomposite" block (a parts.json the reference wrote has none); re-run assemble, which writes it' };
    return {
      status: 'REPORTED',
      // Issue #242: a scene's figures were read inside the figure, and the line says so first.
      ...(parts.scene === undefined ? {} : { declared_scene: scenePhrase(parts.scene, parts.rig_size[0] * parts.rig_size[1]) }),
      error_px: r.error_px,
      uncovered_error_px: r.uncovered_error_px,
      hole_count: r.hole_count,
      largest: r.holes.length === 0 ? null : { px: r.holes[0].px, box: boxText(r.holes[0]), borders: r.holes[0].borders.map((b) => `${b.part} ${b.px} px`) },
    };
  }

  /** `RECOMPOSITE_HOLES` for an alternate set (issue #454), carrying its assemble `mean_abs` and hole figures. */
  function altHolesLine(parts: PartsFile, alt: AlternatePartsRecord): ReportedLine {
    const r = alt.recomposite;
    return {
      status: 'REPORTED',
      ...(alt.scene === undefined ? {} : { declared_scene: scenePhrase(alt.scene, parts.rig_size[0] * parts.rig_size[1]) }),
      mean_abs: r.mean_abs,
      error_px: r.error_px,
      uncovered_error_px: r.uncovered_error_px,
      hole_count: r.hole_count,
      largest: r.holes.length === 0 ? null : { px: r.holes[0].px, box: boxText(r.holes[0]), borders: r.holes[0].borders.map((b) => `${b.part} ${b.px} px`) },
    };
  }

  /**
   * The scene file's three exceptions (issue #231), read against parts.json
   * before anything is built: each name must be a part parts.json lists
   * (`REQUIREMENTS_RESOLVES`), and one the bar it relaxes reads — a `footwear`
   * part for `not_planted` (`REQUIREMENTS_NOT_PLANTED`), a `handwear` or
   * `bottomwear` part for `not_swinging`, `rises` and `rests` (issue #245)
   * (`REQUIREMENTS_TIP_EXCEPTION`): an exception that excepts nothing is a miss,
   * refused by name. With no parts.json every name is refused. Whether a `rises`
   * part's chain does rise is read off the idle's geometry by `TIP_OVER_ROOT`.
   */
  function exceptionProblems(file: Pick<RequirementsFile, 'not_planted' | 'not_swinging' | 'rises' | 'rests' | 'path'>, parts: PartsFile | null, noParts: string | null): Problem[] {
    const out: Problem[] = [];
    // Issue #231: not_swinging and rises name swinging parts, the ones TIP_OVER_ROOT reads; whether a rises part's chain does rise is read off the idle's geometry, in the line. Issue #245: rests too.
    for (const key of ['not_swinging', 'rises', 'rests'] as const) {
      file[key].forEach((name, i) => {
        const object = `${file.path} field "${key}"[${i}]`;
        if (parts === null) {
          out.push({ code: 'REQUIREMENTS_TIP_EXCEPTION', object, detail: `names part "${name}", and the swinging parts are chosen by parts.json's See-through tags, of which none was read: ${noParts ?? 'no parts.json'}` });
          return;
        }
        const rec = parts.parts.find((p) => p.name === name);
        if (rec === undefined) {
          out.push({ code: 'REQUIREMENTS_RESOLVES', object, detail: `names part "${name}", which parts.json does not list; it lists ${parts.parts.map((p) => `"${p.name}"`).join(', ') || 'none'}` });
          return;
        }
        const swing = partsTagged(parts, SWING_TAGS).map((p) => p.name);
        if (!swing.includes(name)) {
          out.push({
            code: 'REQUIREMENTS_TIP_EXCEPTION',
            object,
            detail: `names part "${name}" (from "${rec.from}"), which TIP_OVER_ROOT does not read; only a part from a See-through ${tagWords(SWING_TAGS)} layer is (${swing.map((n) => `"${n}"`).join(', ') || 'none here'}), so declaring it excepts nothing`,
          });
        }
      });
    }
    file.not_planted.forEach((name, i) => {
      const object = `${file.path} field "not_planted"[${i}]`;
      if (parts === null) {
        out.push({ code: 'REQUIREMENTS_NOT_PLANTED', object, detail: `names part "${name}", and the feet are chosen by parts.json's See-through tags, of which none was read: ${noParts ?? 'no parts.json'}` });
        return;
      }
      const rec = parts.parts.find((p) => p.name === name);
      if (rec === undefined) {
        out.push({ code: 'REQUIREMENTS_RESOLVES', object, detail: `names part "${name}", which parts.json does not list; it lists ${parts.parts.map((p) => `"${p.name}"`).join(', ') || 'none'}` });
        return;
      }
      const feet = partsTagged(parts, FEET_TAGS).map((p) => p.name);
      if (!feet.includes(name)) {
        out.push({
          code: 'REQUIREMENTS_NOT_PLANTED',
          object,
          detail: `names part "${name}" (from "${rec.from}"), which is not read as a planted foot; only a part from a See-through ${tagWords(FEET_TAGS)} layer is (${feet.map((n) => `"${n}"`).join(', ') || 'none here'}), so declaring it excepts nothing`,
        });
      }
    });
    return out;
  }

  /** The feet a line holds still (issue #231): the `footwear` parts less those the scene file declares not planted, and the declared ones, in parts.json's order. */
  function plantedFeet(parts: PartsFile, notPlanted: readonly string[]): { all: PartRecord[]; held: PartRecord[]; declared: string[] } {
    const all = partsTagged(parts, FEET_TAGS);
    return { all, held: all.filter((p) => !notPlanted.includes(p.name)), declared: all.filter((p) => notPlanted.includes(p.name)).map((p) => p.name) };
  }

  return { holesLine, altHolesLine, exceptionProblems, plantedFeet };
}
