import { describe, expect, it } from 'vitest';
import { parseLegalMetrologyText } from '../../src/utils/declarationValidator';
import {
  evaluateIngredientsDeterministically,
  inferCategoryFromOcrText,
} from '../../src/utils/scanEngine';
import {
  computeGstinCheckDigit,
  doesLegalNameMatchBrand,
  extractGstinCandidates,
  extractGstinFromText,
  validateGstinChecksum,
  validateGstinSyntax,
} from '../../src/utils/gstValidator';
import { inspectImageBufferTelemetry } from '../../src/utils/imageTelemetry';
import { INITIAL_RULES_DATASET } from '../../src/data/rulesData';

function buildValidGstin(first14: string): string {
  const check = computeGstinCheckDigit(first14);
  if (!check) throw new Error(`Invalid first14 for GSTIN: ${first14}`);
  return `${first14}${check}`;
}

function buildSyntheticAvifBuffer(width: number, height: number): Buffer {
  // Minimal ISO BMFF buffer with 'ftyp' ('avif') and an 'ispe' full-box carrying width/height
  const buf = Buffer.alloc(64, 0);
  // Box 1: ftyp (size 24)
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('avif', 8, 'ascii');
  buf.writeUInt32BE(0, 12);
  buf.write('mif1', 16, 'ascii');
  buf.write('avif', 20, 'ascii');
  // Box 2: ispe full-box (size 20 at offset 24: 4 size + 4 type + 4 version/flags + 4 width + 4 height)
  buf.writeUInt32BE(20, 24);
  buf.write('ispe', 28, 'ascii');
  buf.writeUInt32BE(0, 32); // version & flags
  buf.writeUInt32BE(width, 36);
  buf.writeUInt32BE(height, 40);
  return buf;
}

describe('Packaged Food Classification, GSTIN Validation & AVIF Telemetry', () => {
  it('classifies a Britannia-style packaged biscuit wrapper as Food & Beverage (never General Merchandise) and runs Schedule B', () => {
    const biscuitWrapperText = `
      BRITANNIA GOOD DAY CASHEW COOKIES
      INGREDIENTS: Refined Wheat Flour (Maida) (61%), Sugar, Refined Palm Oil, Butter (3.5%),
      Cashew Nuts (4%), Invert Sugar Syrup, Milk Solids, Salt, Raising Agents (INS 503(ii), INS 500(ii)),
      Emulsifiers (INS 322 from Soy), Artificial Flavouring Substances (Vanilla).
      ALLERGEN ADVICE: Contains Wheat, Milk, Soy and Cashew Nuts.
      NUTRITION INFORMATION (Per 100g approx.): Energy 502 kcal, Protein 6.8g, Carbohydrate 65.2g, Total Fat 23.5g, Trans Fat 0g.
      Net Weight: 400g
      BRITANNIA INDUSTRIES LTD.
      5/1A, Hungerford Street, Kolkata - 700017
      FSSAI Lic. No. 10015043001129
      Consumer Care: 1800-425-4449 | feedback@britindia.com
      Barcode: 8901063004139
    `;

    expect(inferCategoryFromOcrText(biscuitWrapperText, 'Good Day Cashew')).toBe('Food & Beverage');

    const parsed = parseLegalMetrologyText(biscuitWrapperText);
    expect(parsed.category).toBe('Food & Beverage');
    expect(parsed.parsedFields.netQuantity).toMatch(/400\s*g/i);
    expect(parsed.parsedFields.netQuantityEquivalent).toBe('0.4 kg');
    expect(parsed.parsedFields.fssaiLicense).toBe('10015043001129');
    expect(parsed.parsedFields.consumerCareEmail).toBe('feedback@britindia.com');
    expect(parsed.barcode).toBe('8901063004139');
    expect(parsed.parsedFields.manufacturer).toMatch(/BRITANNIA INDUSTRIES LTD/i);
    expect(parsed.declaredIngredients.length).toBeGreaterThanOrEqual(5);

    const scheduleB = evaluateIngredientsDeterministically(
      parsed.declaredIngredients,
      parsed.productName,
      parsed.category,
      INITIAL_RULES_DATASET,
      {
        rawText: biscuitWrapperText,
        fssaiLicense: parsed.parsedFields.fssaiLicense,
      }
    );

    expect(scheduleB.ingredientOnlyVerdict).not.toBe('NOT_APPLICABLE');
    expect(scheduleB.fssaiNumber).toBe('10015043001129');
    expect(scheduleB.fssaiFormatValid).toBe(true);
    expect(scheduleB.detectedAllergens).toEqual(
      expect.arrayContaining(['Wheat / Gluten', 'Milk / Dairy', 'Soy / Soya', 'Tree Nuts'])
    );
    expect(scheduleB.nutritionHighlights?.length).toBeGreaterThan(0);
  });

  it('validates Indian GSTIN Mod-36 checksum, extracts noisy labeled GSTINs, and matches legal names', () => {
    const validKarnataka = buildValidGstin('29AABCB1234E1Z');
    const validMaharashtra = buildValidGstin('27AAACN2345B1Z');

    const check = validateGstinChecksum(validKarnataka);
    expect(check.validFormat).toBe(true);
    expect(check.checksumValid).toBe(true);
    expect(check.stateCode).toBe('29');
    expect(check.stateName).toBe('Karnataka');
    expect(check.pan).toBe('AABCB1234E');
    expect(check.entityType).toBe('Company');

    // Corrupt check digit must fail checksum
    const badCheckDigit = validKarnataka.slice(0, 14) + (validKarnataka[14] === '5' ? '6' : '5');
    const badResult = validateGstinChecksum(badCheckDigit);
    expect(badResult.validFormat).toBe(true);
    expect(badResult.checksumValid).toBe(false);
    expect(badResult.expectedCheckDigit).toBe(validKarnataka[14]);

    // Invalid state code '99' must fail format validation
    const invalidState = validateGstinChecksum('99AABCB1234E1Z5');
    expect(invalidState.validFormat).toBe(false);
    expect(invalidState.checksumValid).toBe(false);

    // Extracts spaced/labeled GSTIN from noisy text
    const spaced = `${validMaharashtra.slice(0, 2)} ${validMaharashtra.slice(2, 7)} ${validMaharashtra.slice(7, 12)} ${validMaharashtra.slice(12)}`;
    const extracted = extractGstinFromText(`Tax Invoice Ref\nGSTIN: ${spaced}\nTotal Paid`);
    expect(extracted).toBe(validMaharashtra);

    expect(doesLegalNameMatchBrand('Britannia Industries Limited', 'BRITANNIA GOOD DAY')).toBe(true);
    expect(doesLegalNameMatchBrand('Apex Logistics LLP', 'BRITANNIA GOOD DAY')).toBe(false);

    const syntaxValid = validateGstinSyntax(validKarnataka);
    expect(syntaxValid.isValidFormat).toBe(true);
    expect(syntaxValid.isChecksumValid).toBe(true);
    expect(syntaxValid.reason).toBeNull();

    const syntaxBadDigit = validateGstinSyntax(badCheckDigit);
    expect(syntaxBadDigit.isValidFormat).toBe(true);
    expect(syntaxBadDigit.isChecksumValid).toBe(false);
    expect(syntaxBadDigit.reason).toMatch(/check digit/i);

    const candidates = extractGstinCandidates(`Refs: ${validKarnataka}, ${validMaharashtra}, ${validKarnataka}`);
    expect(candidates).toEqual([validKarnataka, validMaharashtra]);
  });

  it('parses ISO BMFF AVIF dimensions from ftyp + ispe boxes in inspectImageBufferTelemetry', () => {
    const avifBuf = buildSyntheticAvifBuffer(1080, 1440);
    const telemetry = inspectImageBufferTelemetry(avifBuf, 'image/avif');
    expect(telemetry.mimeType).toBe('image/avif');
    expect(telemetry.width).toBe(1080);
    expect(telemetry.height).toBe(1440);
    expect(telemetry.byteSize).toBe(64);
  });
});
