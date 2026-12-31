/**
 * Booking.com often shows room prices EXCLUDING taxes, e.g.
 * "Excluded: 15 % VAT, 1 % Tourism fee". Quoting those prices as-is
 * under-quotes guests, so convert them to tax-inclusive prices.
 */
export function excludedTaxMultiplier(text: string): number {
  const excluded = text.match(/Excluded:\s*([^|]*)/i)?.[1];
  if (!excluded) return 1;
  let pct = 0;
  const re = /(\d+(?:[.,]\d+)?)\s*%\s*(?:VAT|Tourism fee|City tax)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(excluded)) !== null) pct += parseFloat(m[1].replace(',', '.'));
  return pct > 0 && pct < 50 ? 1 + pct / 100 : 1;
}

/** Room rows that only sleep one person must not set a 2-person rate. */
export function isSingleGuestOnly(text: string): boolean {
  return /Only for 1 guest/i.test(text) || /Max\.\s*people:\s*1\b/i.test(text);
}
