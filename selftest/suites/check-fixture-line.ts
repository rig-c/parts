/** Generated fixture groups share code, never a built rig or rendered output. */
function checkFixtureLine(o: string, name: string): string {
  return o.split('\n').find((line) => line.startsWith(`  ${name}: `))?.trim() ?? `no ${name} line`;
}

export { checkFixtureLine };
