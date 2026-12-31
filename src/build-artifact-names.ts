import { PartsError, type Problem } from './errors.ts';

const BUILD_ARTIFACT_PRESENT = 'BUILD_ARTIFACT_PRESENT';

/** Select the packed files, using the directory reader's identity for each file. */
export function packedArtifactNames(
  buildDir: string,
  files: ReadonlyMap<string, string>,
  pack: unknown,
  modelFile: string,
  runFile: string,
): string[] {
  const problems: Problem[] = [];
  const names = [...files.keys()].sort();
  const json = names.filter((n) => n.endsWith('.json') && n !== modelFile && n !== runFile);
  const atlas = names.filter((n) => n.endsWith('.atlas'));
  const owners = new Map<string, string>();
  const pages: string[] = [];
  const pageObject = `${buildDir} packed page`;
  if (json.length !== 1) problems.push({ code: BUILD_ARTIFACT_PRESENT, object: `${buildDir} skeleton JSON`, detail: `holds ${json.length} .json file(s) [${json.join(', ')}]; the packed build writes exactly one besides rigc's ${modelFile} and ${runFile}` });
  if (atlas.length !== 1) problems.push({ code: BUILD_ARTIFACT_PRESENT, object: `${buildDir} atlas`, detail: `holds ${atlas.length} .atlas file(s) [${atlas.join(', ')}]; the packed build writes exactly one` });

  const claim = (name: string, identity: string, object: string, owner: string): void => {
    const previous = owners.get(identity);
    if (previous !== undefined) {
      problems.push({ code: BUILD_ARTIFACT_PRESENT, object, detail: `${owner} names ${JSON.stringify(name)}, which shares the same file as ${previous}; each packed artifact must be a distinct file` });
    } else {
      owners.set(identity, `${owner} ${JSON.stringify(name)}`);
    }
  };
  if (json.length === 1) claim(json[0], files.get(json[0])!, `${buildDir} skeleton JSON`, 'the skeleton JSON');
  if (atlas.length === 1) claim(atlas[0], files.get(atlas[0])!, `${buildDir} atlas`, 'the atlas');

  if (!Array.isArray(pack)) {
    problems.push({ code: BUILD_ARTIFACT_PRESENT, object: pageObject, detail: 'pack must be an array of pack lines' });
  } else if (pack.length === 0) {
    problems.push({ code: BUILD_ARTIFACT_PRESENT, object: pageObject, detail: 'rigc printed no pack line, so no packed page is named; the build runs with --pack and must print one' });
  } else {
    for (let i = 0; i < pack.length; i++) {
      const row: unknown = Object.hasOwn(pack, i) ? pack[i] : undefined;
      const page = typeof row === 'object' && row !== null && Object.hasOwn(row, 'page')
        ? (row as { page: unknown }).page : undefined;
      if (typeof page !== 'string' || page.length === 0) {
        problems.push({ code: BUILD_ARTIFACT_PRESENT, object: pageObject, detail: `pack[${i}].page must be an own, nonempty filename on a present pack line` });
        continue;
      }
      const identity = files.get(page);
      if (identity === undefined) {
        problems.push({ code: BUILD_ARTIFACT_PRESENT, object: pageObject, detail: `the pack line names ${page}, which is not on disk` });
        continue;
      }
      claim(page, identity, pageObject, `pack[${i}]`);
      pages.push(page);
    }
  }
  if (problems.length > 0) throw new PartsError(problems);
  return [json[0], atlas[0], ...pages];
}
