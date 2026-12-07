export function landedCostUsd(productUsd, shippingUsd, extrasUsd = 0) {
  for (const n of [productUsd, shippingUsd, extrasUsd]) {
    if (!Number.isFinite(n) || n < 0) throw new Error('Costs must be finite nonnegative amounts');
  }
  return Math.round((productUsd + shippingUsd + extrasUsd) * 100) / 100;
}

export function recommendPrice({ landedUsd, usdToCurrency, multiplier = 3, charmEnding = 0.95 }) {
  if (![landedUsd, usdToCurrency, multiplier].every((n) => Number.isFinite(n) && n > 0)) {
    throw new Error('Cost, FX rate and multiplier must be positive');
  }
  if (!Number.isFinite(charmEnding) || charmEnding < 0 || charmEnding >= 1) throw new Error('Invalid charm ending');
  const floor = landedUsd * multiplier * usdToCurrency;
  const rounded = Math.ceil(floor - charmEnding - 1e-9) + charmEnding;
  return Math.round(rounded * 100) / 100;
}

export function priceDecision(current, proposed, tolerance = 0.1) {
  if (!Number.isFinite(current) || current <= 0) throw new Error('Current price must be positive');
  const change = (proposed - current) / current;
  return { changePct: Math.round(change * 1000) / 10,
    action: change > tolerance ? 'raise' : change < -tolerance ? 'lower' : 'hold' };
}

export function chooseShipping(options, serviceName) {
  const option = options.find((o) => o.service === serviceName);
  if (!option) return null;
  return option;
}
