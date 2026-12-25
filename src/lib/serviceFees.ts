// Central service-fee rules for Travel Affordable quotes.
// Fees are internal and never shown to clients.

// Fee per adult, by the number of adults in the booking.
export function getAdultServiceFeeRate(adults: number): number {
  if (adults <= 1) return 800;
  if (adults <= 4) return 650;
  if (adults <= 8) return 500;
  if (adults <= 12) return 350;
  if (adults <= 16) return 300;
  return 250;
}

// Total adult service fees for the whole booking.
export function getAdultServiceFeeTotal(adults: number): number {
  const n = Math.max(0, Math.floor(adults || 0));
  if (n === 0) return 0;
  return n * getAdultServiceFeeRate(n);
}

// Child service fee by age: under 3 free, 3-12 R40, 13-17 R70.
export function getChildServiceFee(age: number): number {
  if (age <= 2) return 0;
  if (age <= 12) return 40;
  if (age <= 17) return 70;
  return 0;
}

export function getChildServiceFeeTotal(childrenAges: number[]): number {
  return childrenAges.reduce((sum, age) => sum + getChildServiceFee(age), 0);
}
