import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CANVAS, layerRaster, WRAPPER_LAYERS, type writePsdFixture as writePsd } from '../../fixtures/synthetic.ts';
import type { PartsError } from '../../src/errors.ts';
import { readPsdLayers, templateLayerNames, templatePsdBytes } from '../../src/layers.ts';
import { AUTHOR_LABEL_RULE, BODY_TAGS, HEAD_TAGS, readLayerTag, SPLIT_TAGS, V3_TAGS } from '../../src/tags.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type Refusals = (run: () => unknown) => PartsError | null;
type Codes = (err: PartsError | null) => string;

function runPsdSuite(writePsdFixture: typeof writePsd, refusals: Refusals, codes: Codes): number {
  section('layers: the upstream PSD form');
  const { say, bad } = counter();
  const dir = temp('psd');
  try {
    const hair = layerRaster({ ...WRAPPER_LAYERS[2] });
    const face = layerRaster({ ...WRAPPER_LAYERS[0] });
    const brow = layerRaster({ ...WRAPPER_LAYERS[1] });
    const good = join(dir, 'good.psd');
    writePsdFixture(good, CANVAS.w, CANVAS.h, [
      { name: 'back hair', left: 10, top: 0, pixels: hair },
      {
        name: 'head parts',
        left: 0,
        top: 0,
        pixels: face,
        children: [
          { name: 'face', left: 20, top: 8, pixels: face },
          { name: 'eyebrow-l', left: 34, top: 12, pixels: brow },
        ],
      },
    ]);
    const set = readPsdLayers(good);
    const names = set.layers.map((l) => `${l.drawOrder}:${l.name}`).join(' ');
    const facePixels = set.layers.find((l) => l.name === 'face')?.pixels;
    const intact = facePixels !== undefined && Buffer.from(facePixels.data).equals(Buffer.from(face.data));
    say(
      'PS01_A_PSD_READS_IN_STACKING_ORDER_WITH_GROUPS_FLATTENED_AND_PIXELS_INTACT',
      names === '0:back hair 1:face 2:eyebrow-l' && set.layers.every((l) => l.depth === null) && intact,
      `${names}; depth ${set.layers.map((l) => String(l.depth)).join(',')}; face pixels ${intact ? 'identical' : 'CHANGED'}`,
      'the stacking order IS the draw order for a PSD, bottom first, and a PSD carries no depth, so the reader says null rather than inventing one',
    );

    const hidden = join(dir, 'faults.psd');
    writePsdFixture(hidden, CANVAS.w, CANVAS.h, [
      { name: 'back hair', left: 10, top: 0, pixels: hair, hidden: true },
      { name: 'face', left: 20, top: 8, pixels: face, blendMode: 'multiply' },
      { name: 'hair', left: 20, top: 8, pixels: face },
    ]);
    const e = refusals(() => readPsdLayers(hidden));
    const got = e?.problems.map((p) => `${p.code} ${p.object}`) ?? [];
    say(
      'PS02_A_HIDDEN_LAYER_A_BLEND_MODE_AND_AN_UNKNOWN_TAG_ARE_EACH_REFUSED_BY_NAME',
      e !== null && got.includes('PSD_LAYER_PLAIN PSD layer "back hair"') && got.includes('PSD_LAYER_PLAIN PSD layer "face"') && got.includes('LAYERS_TAG_KNOWN PSD layer "hair"'),
      got.join('; '),
      'each of these changes what the composite looks like, and the reader cannot see which the author meant, so it refuses instead of interpreting',
    );

    // PS122 — issue #256: the PSD reader admits an author-made layer as the wrapper's does, in stacking order, and
    // refuses an `author:` name with no label by name.
    const authored = join(dir, 'author.psd');
    writePsdFixture(authored, CANVAS.w, CANVAS.h, [
      { name: 'back hair', left: 10, top: 0, pixels: hair },
      { name: 'author:lock', left: 34, top: 12, pixels: brow },
      { name: 'face', left: 20, top: 8, pixels: face },
    ]);
    const aset = readPsdLayers(authored);
    const anames = aset.layers.map((l) => `${l.drawOrder}:${l.name}:${l.tag.group}`).join(' ');
    const emptyLabel = join(dir, 'author-empty.psd');
    writePsdFixture(emptyLabel, CANVAS.w, CANVAS.h, [
      { name: 'back hair', left: 10, top: 0, pixels: hair },
      { name: 'author:', left: 34, top: 12, pixels: brow },
    ]);
    const e122 = refusals(() => readPsdLayers(emptyLabel));
    say(
      'PS122_A_PSD_READS_AN_AUTHOR_MADE_LAYER_IN_STACKING_ORDER_AND_REFUSES_ONE_WITH_NO_LABEL',
      anames === '0:back hair:body 1:author:lock:author 2:face:head' &&
        e122 !== null &&
        e122.problems.length === 1 &&
        e122.problems[0].code === 'LAYERS_TAG_KNOWN' &&
        e122.problems[0].object === 'PSD layer "author:"' &&
        e122.problems[0].detail.includes(AUTHOR_LABEL_RULE),
      `${anames}; a layer named "author:" -> ${codes(e122)}`,
      'issue #256: the two readers are one contract, so a layer the author made reads the same from a PSD as from the wrapper',
    );

    // PS123 — issue #359: a hidden-art layer in a PSD is read apart from the drawn layers, switched off or not, and a
    // switched-off layer that is not one is still refused; one whose layer the file does not hold is refused by name.
    const art = join(dir, 'hidden-art.psd');
    writePsdFixture(art, CANVAS.w, CANVAS.h, [
      { name: 'back hair', left: 10, top: 0, pixels: hair },
      { name: 'face:hidden', left: 20, top: 30, pixels: brow, hidden: true },
      { name: 'face', left: 20, top: 8, pixels: face },
      { name: 'back hair:hidden', left: 10, top: 0, pixels: brow },
    ]);
    const hset = readPsdLayers(art);
    const orphan = join(dir, 'hidden-orphan.psd');
    writePsdFixture(orphan, CANVAS.w, CANVAS.h, [
      { name: 'face', left: 20, top: 8, pixels: face, hidden: true },
      { name: 'topwear:hidden', left: 20, top: 30, pixels: brow },
    ]);
    const e123 = refusals(() => readPsdLayers(orphan));
    say(
      'PS123_A_HIDDEN_ART_LAYER_READS_APART_SWITCHED_OFF_OR_NOT_AND_ONE_WITHOUT_ITS_LAYER_IS_REFUSED',
      hset.layers.map((l) => `${l.drawOrder}:${l.name}`).join(' ') === '0:back hair 1:face' &&
        hset.hidden.map((h) => `${h.name}>${h.of}:${h.opaquePx}`).join(' ') === `face:hidden>face:${WRAPPER_LAYERS[1].painted} back hair:hidden>back hair:${WRAPPER_LAYERS[1].painted}` &&
        e123?.problems.map((q) => `${q.code} ${q.object}`).join(' | ') === 'PSD_LAYER_PLAIN PSD layer "face" | LAYERS_HIDDEN_OF_PRESENT PSD layer "topwear:hidden"',
      `drawn ${hset.layers.map((l) => `${l.drawOrder}:${l.name}`).join(' ')}; hidden ${hset.hidden.map((h) => `${h.name} of ${h.of}, ${h.opaquePx} px`).join('; ')}; a switched-off face and a topwear:hidden with no topwear -> ${codes(e123)}`,
      'issue #359: the art under a sleeve is painted to be read, not drawn, so an artist keeps it switched off; it never enters the draw order, and it must say whose art it is with a layer the file holds',
    );

    // PS124 — issue #359: the template. Its names are every v3 tag less head, the six split tags as their halves:
    // 24 - 1 - 6 + 12 = 29, each one readLayerTag accepts; two writes on one canvas are one byte string; read back, every
    // layer is refused once as empty, in the template's order, and nothing else is.
    const tnames = templateLayerNames();
    const derived = [...V3_TAGS].filter((t) => t !== 'head').flatMap((t) => ((SPLIT_TAGS as readonly string[]).includes(t) ? [`${t}-r`, `${t}-l`] : [t]));
    const tpl = join(dir, 'template.psd');
    const bytes = templatePsdBytes(48, 48);
    writeFileSync(tpl, bytes);
    const e124 = refusals(() => readPsdLayers(tpl));
    say(
      'PS124_THE_TEMPLATE_HOLDS_THE_29_NAMES_THE_RIG_READS_IS_DETERMINISTIC_AND_READS_BACK_AS_29_EMPTY_LAYERS',
      V3_TAGS.length === 24 &&
        BODY_TAGS.length + HEAD_TAGS.length === 24 &&
        tnames.length === 29 &&
        [...tnames].sort().join(',') === [...derived].sort().join(',') &&
        tnames.every((n) => readLayerTag(n) !== null) &&
        Buffer.from(bytes).equals(Buffer.from(templatePsdBytes(48, 48))) &&
        e124?.problems.length === 29 &&
        e124.problems.every((q) => q.code === 'PSD_LAYER_HAS_PIXELS') &&
        e124.problems.map((q) => q.object).join('|') === tnames.map((n) => `PSD layer "${n}"`).join('|'),
      `${V3_TAGS.length} v3 tags (${BODY_TAGS.length} body + ${HEAD_TAGS.length} head) -> ${tnames.length} names, the derivation's set ${[...tnames].sort().join(',') === [...derived].sort().join(',') ? 'equal' : 'DIFFERENT'}; two writes ${Buffer.from(bytes).equals(Buffer.from(templatePsdBytes(48, 48))) ? 'identical' : 'DIFFER'} (${bytes.length} bytes); read back -> ${e124?.problems.length ?? 0} problem(s), ${[...new Set(e124?.problems.map((q) => q.code))].join(', ')}`,
      'issue #359: the card counted 24 names; the rig reads the split tags by side (the eye bones come from eyewhite-r and eyewhite-l) and never reads head, so the template carries 29, derived from src/tags.ts rather than typed; an empty layer is refused by the reader, so the template says by name which layers are still to paint or delete',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runPsdSuite };
