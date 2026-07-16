const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validateDateRange(start, end) {
  if (!ISO_DATE.test(start) || !ISO_DATE.test(end)) {
    throw new Error(`Dates must be in YYYY-MM-DD format, got start="${start}" end="${end}"`);
  }
  if (start > end) {
    throw new Error(`start (${start}) must not be after end (${end})`);
  }
  return { start, end };
}
