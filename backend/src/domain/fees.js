// Delivery fee, same rule as Kabu Eats pricing.js:
// route distance rounded UP to the next step (500 m by default, at least one step),
// charged per km, plus a flat base. Whole shillings, rounded up.
export function deliveryFeeKes(distanceM, { deliveryBaseKes, deliveryPerKmKes, deliveryStepM }) {
  if (!Number.isFinite(distanceM) || distanceM < 0) throw new Error('distance must be a positive number of metres');
  const steps = Math.max(1, Math.ceil(distanceM / deliveryStepM));
  return Math.ceil((steps * deliveryStepM * deliveryPerKmKes) / 1000) + deliveryBaseKes;
}
