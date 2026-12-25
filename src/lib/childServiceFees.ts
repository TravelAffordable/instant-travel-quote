/**
 * Child Service Fee Calculator
 *
 * Same rules for every booking:
 * - Under 3 years: FREE
 * - Ages 3-12: R40 per child
 * - Ages 13-17: R70 per child
 */

function feeForAge(age: number): number {
  if (!Number.isFinite(age) || age < 3) return 0;
  if (age <= 12) return 40;
  if (age <= 17) return 70;
  return 0;
}

// Total child service fees for a booking.
export function calculateChildServiceFees(_adults: number, childrenAges: number[]): number {
  return childrenAges.reduce((sum, age) => sum + feeForAge(age), 0);
}

// Fee for a single child (the extra inputs are kept so other files still work).
export function getChildServiceFeeForAge(
  _adults: number,
  childAge: number,
  _isFirstEligibleChild: boolean,
  _totalEligibleChildren: number = 0
): number {
  return feeForAge(childAge);
}
