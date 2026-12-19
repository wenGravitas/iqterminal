// Only keep bounded, known Server-Timing fields in the diagnostics receipt.
export function readTiming(header) {
  const result = {};
  for (const [,key,value] of header.matchAll(/(?:^|,\s*)(total|upstream|serialize|nativeQueue|admission|chartAdmission|venueQueue|venuePace|venueFetch|venueDecode|venueBody|venueParse|nativeJoin);dur=([\d.]+)/g)) {
    if (Number.isFinite(Number(value))) result[key+'Ms'] = Number(value);
  }
  const source = /(?:^|,\s*)nativeRead;desc=(cache|venue|shared)(?=,|$)/.exec(header);
  if (source) result.nativeRead = source[1];
  if (/(?:^|,\s*)venueOverlap;desc=body(?=,|$)/.test(header)) result.venueOverlap = true;
  return result;
}
