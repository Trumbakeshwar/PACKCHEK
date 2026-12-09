const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const GST_STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

const PAN_ENTITY_MAP: Record<string, string> = {
  C: 'Company',
  P: 'Individual / Proprietorship',
  H: 'Hindu Undivided Family (HUF)',
  F: 'Partnership Firm',
  A: 'Association of Persons (AOP)',
  T: 'Trust',
  B: 'Body of Individuals (BOI)',
  L: 'Local Authority',
  J: 'Artificial Juridical Person',
  G: 'Government Entity',
};

export const GSTIN_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export interface GstinChecksumValidation {
  normalizedGtinInput: string;
  validFormat: boolean;
  checksumValid: boolean;
  expectedCheckDigit: string | null;
  actualCheckDigit: string | null;
  stateCode: string | null;
  stateName: string | null;
  pan: string | null;
  entityType: string | null;
}

/**
 * Computes the official Indian GSTIN Mod-36 weighted check character for a 15-char GSTIN.
 */
export function computeGstinCheckDigit(first14: string): string | null {
  const upper = first14.toUpperCase();
  if (upper.length !== 14) return null;

  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const codePoint = GSTIN_CHARS.indexOf(upper[i]);
    if (codePoint === -1) return null;
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    const hash = Math.floor(product / 36) + (product % 36);
    sum += hash;
  }

  const checkCode = (36 - (sum % 36)) % 36;
  return GSTIN_CHARS[checkCode] || null;
}

export function validateGstinChecksum(rawGstin: string): GstinChecksumValidation {
  const normalized = String(rawGstin || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  const stateCode = normalized.length >= 2 ? normalized.slice(0, 2) : null;
  const stateName = stateCode ? GST_STATE_CODES[stateCode] || null : null;
  const validFormat = GSTIN_FORMAT_REGEX.test(normalized) && Boolean(stateName);

  if (normalized.length !== 15) {
    return {
      normalizedGtinInput: normalized,
      validFormat: false,
      checksumValid: false,
      expectedCheckDigit: null,
      actualCheckDigit: null,
      stateCode,
      stateName,
      pan: null,
      entityType: null,
    };
  }

  const pan = normalized.slice(2, 12);
  const entityChar = pan[3];
  const entityType = PAN_ENTITY_MAP[entityChar] || 'Registered Taxpayer';
  const actualCheckDigit = normalized[14];
  const expectedCheckDigit = computeGstinCheckDigit(normalized.slice(0, 14));
  const checksumValid =
    validFormat && Boolean(expectedCheckDigit) && actualCheckDigit === expectedCheckDigit;

  return {
    normalizedGtinInput: normalized,
    validFormat,
    checksumValid,
    expectedCheckDigit,
    actualCheckDigit,
    stateCode,
    stateName,
    pan,
    entityType,
  };
}

export interface GstinSyntaxResult {
  normalizedGtinInput: string;
  isValidFormat: boolean;
  isChecksumValid: boolean;
  stateCode: string | null;
  stateName: string | null;
  pan: string | null;
  entityType: string | null;
  expectedCheckDigit: string | null;
  actualCheckDigit: string | null;
  reason: string | null;
}

export function validateGstinSyntax(rawGstin: string): GstinSyntaxResult {
  const res = validateGstinChecksum(rawGstin);
  let reason: string | null = null;

  if (!res.validFormat) {
    reason =
      res.normalizedGtinInput.length !== 15
        ? `GSTIN "${res.normalizedGtinInput || ''}" must be exactly 15 alphanumeric characters.`
        : !res.stateName
        ? `GSTIN "${res.normalizedGtinInput}" has an unrecognized Indian state code (${res.stateCode}).`
        : `GSTIN "${res.normalizedGtinInput}" does not match Indian GSTIN PAN+entity structure.`;
  } else if (!res.checksumValid) {
    reason = `GSTIN ${res.normalizedGtinInput} (${res.stateName}) failed Mod-36 check digit verification (printed '${res.actualCheckDigit}', expected '${res.expectedCheckDigit}').`;
  }

  return {
    normalizedGtinInput: res.normalizedGtinInput,
    isValidFormat: res.validFormat,
    isChecksumValid: res.checksumValid,
    stateCode: res.stateCode,
    stateName: res.stateName,
    pan: res.pan,
    entityType: res.entityType,
    expectedCheckDigit: res.expectedCheckDigit,
    actualCheckDigit: res.actualCheckDigit,
    reason,
  };
}

export function extractGstinCandidates(text: string): string[] {
  if (!text || typeof text !== 'string') return [];
  const matches = text
    .toUpperCase()
    .match(/\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g);
  return matches ? Array.from(new Set(matches)) : [];
}

/**
 * Extracts a 15-character GSTIN from noisy packaging or invoice OCR text.
 * Prioritizes valid-checksum matches and tolerates whitespace inside labeled GSTIN blocks.
 */
export function extractGstinFromText(rawText: string | null | undefined): string | null {
  if (!rawText || typeof rawText !== 'string') return null;

  const candidates: string[] = [...extractGstinCandidates(rawText)];

  // Spaced/hyphenated GSTIN preceded by GST/GSTIN label
  const labeledMatches = rawText.matchAll(
    /(?:gstin|gst\s*(?:no\.?|reg\.?|in)?|tax\s*id)[:\s#-]*([0-9A-Z\s-]{15,24})/gi
  );
  for (const m of labeledMatches) {
    const compacted = m[1].toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (compacted.length >= 15) {
      candidates.push(compacted.slice(0, 15));
    }
  }

  if (candidates.length === 0) return null;

  const unique = Array.from(new Set(candidates));
  const validChecksumCandidate = unique.find((c) => validateGstinChecksum(c).checksumValid);
  if (validChecksumCandidate) return validChecksumCandidate;

  const validFormatCandidate = unique.find((c) => GSTIN_FORMAT_REGEX.test(c));
  return validFormatCandidate || unique[0];
}

export function doesLegalNameMatchBrand(
  legalOrTradeName: string | null | undefined,
  brandOrManufacturer: string | null | undefined
): boolean | null {
  if (!legalOrTradeName || !brandOrManufacturer) return null;
  const stopWords = new Set([
    'india',
    'limited',
    'ltd',
    'private',
    'pvt',
    'industries',
    'foods',
    'products',
    'enterprises',
    'company',
    'corp',
    'llp',
  ]);

  const legalTokens = legalOrTradeName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  const brandLower = brandOrManufacturer.toLowerCase();

  if (legalTokens.length === 0) return null;
  return legalTokens.some((tok) => brandLower.includes(tok));
}
