export function microsToCurrency(micros) {
  if (micros === undefined || micros === null) return null;
  return Number(micros) / 1_000_000;
}

export function safeDivide(numerator, denominator) {
  if (!denominator) return null;
  return numerator / denominator;
}

export function emitSuccess(meta, rows) {
  console.log(JSON.stringify({ meta, rows }, null, 2));
}

export function emitError(message, details) {
  const payload = details ? { error: message, details } : { error: message };
  console.error(JSON.stringify(payload));
  process.exit(1);
}
