// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../server.ts';
import { INITIAL_RULES_DATASET } from '../../src/data/rulesData.ts';
import {
  parseLegalMetrologyText,
} from '../../src/utils/declarationValidator.ts';
import {
  applyCrossDeclarationRules,
  getScheduleIIMinFontHeightMm,
  parseNetQuantityMeasurement,
  parseUnitSalePrice,
  evaluateDeclarationDeterministically,
} from '../../src/utils/scanEngine.ts';
import {
  DEFAULT_VERCEL_DATA_URL_CHAR_CAP,
  compressCanvasToPayloadCap,
} from '../../src/utils/imageTelemetry.ts';

describe('Regulatory Parser Accuracy — Rule 12, Rule 6(1)(da), Rule 7 Schedule II', () => {
  describe('Rule 12: Strict SI Unit Symbol Validation', () => {
    it('flags non-standard and legacy symbols: gms, Gms, GM, Kgs, Kg., ml., g., ltr, ltrs, litre, litres', () => {
      const nonStandardSamples = [
        'Net Qty: 200 gms',
        'Net Weight: 500 Gms',
        'Net Wt: 100 GM',
        'Net Quantity: 1 Kgs',
        'Net Wt: 1 Kg.',
        'Net Content: 500 ml.',
        'Net Quantity: 250 g.',
        'Net Volume: 1 ltr',
        'Net Volume: 2 ltrs',
        'Net Qty: 1 litre',
        'Net Qty: 2 litres',
      ];

      for (const sample of nonStandardSamples) {
        const text = `
          Roasted Organic Snacks
          MRP ₹ 150.00 (Incl. of all taxes)
          ${sample}
          Mfg: 01/2026 | Exp: 12/2026
          Mfd by: GreenRoots Agro Ltd, Plot 4, MIDC, Nagpur 440016
          Customer Care: 1800-222-3333 | help@greenroots.in
        `;
        const parsed = parseLegalMetrologyText(text);
        const qtyDecl = parsed.declarations.find((d) => d.ruleCode === 'Rule 6(1)(c)');
        const evaluated = evaluateDeclarationDeterministically(qtyDecl!, 2);

        expect(
          evaluated.status === 'NON_COMPLIANT' || evaluated.status === 'WARNING',
          `Expected violation for non-standard symbol in "${sample}"`
        ).toBe(true);
        expect(evaluated.violationReason).toMatch(
          /Rule 12|non-standard|SI unit symbol|abbreviation|period|capitalized|formatted/i
        );
      }
    });

    it('accepts compliant SI unit symbols: g, kg, ml, mL, l, L without trailing periods', () => {
      const compliantSamples = [
        'Net Weight: 200 g',
        'Net Qty: 1 kg',
        'Net Content: 750 ml',
        'Net Volume: 250 mL',
        'Net Volume: 1 l',
        'Net Qty: 5 L',
      ];

      for (const sample of compliantSamples) {
        const text = `
          Classic Tea Leaves
          MRP ₹ 240.00 (Incl. of all taxes)
          ${sample}
          Mfg: 02/2026
          Mfd by: Assam Golden Gardens Pvt Ltd, Guwahati 781001
          Consumer Helpline: 1800-444-5555 | care@assamtea.in
        `;
        const parsed = parseLegalMetrologyText(text);
        const qtyDecl = parsed.declarations.find((d) => d.ruleCode === 'Rule 6(1)(c)');
        const evaluated = evaluateDeclarationDeterministically(qtyDecl!, 2);

        expect(evaluated.status, `Expected COMPLIANT for "${sample}"`).toBe('COMPLIANT');
      }
    });

    it('correctly parses measurement quantities and units', () => {
      expect(parseNetQuantityMeasurement('500 g')).toMatchObject({ value: 500, unit: 'g' });
      expect(parseNetQuantityMeasurement('1.5 kg')).toMatchObject({ value: 1.5, unit: 'kg' });
      expect(parseNetQuantityMeasurement('250 ml')).toMatchObject({ value: 250, unit: 'ml' });
      expect(parseNetQuantityMeasurement('2 L')).toMatchObject({ value: 2, unit: 'l' });
      expect(parseNetQuantityMeasurement('invalid text')).toBeNull();
    });
  });

  describe('Rule 6(1)(da): Unit Sale Price (USP) Math & Denominators', () => {
    it('supports both ₹/unit and ₹ per unit syntax', () => {
      const slashUsp = parseUnitSalePrice('USP ₹ 0.40/g');
      expect(slashUsp).not.toBeNull();
      expect(slashUsp?.amount).toBe(0.4);
      expect(slashUsp?.unit).toBe('g');

      const perUsp = parseUnitSalePrice('USP ₹ 150 per kg');
      expect(perUsp).not.toBeNull();
      expect(perUsp?.amount).toBe(150);
      expect(perUsp?.unit).toBe('kg');

      const rsPerUsp = parseUnitSalePrice('Rs. 0.25 per ml');
      expect(rsPerUsp).not.toBeNull();
      expect(rsPerUsp?.amount).toBe(0.25);
      expect(rsPerUsp?.unit).toBe('ml');
    });

    it('enforces denominator rules (< 1 kg/L must be /g or /ml; >= 1 kg/L must be /kg or /L)', () => {
      // 500 g pack (< 1 kg) declared with /kg denominator -> violation under G.S.R. 779(E)
      const baseDeclarations = [
        {
          id: 'dec-qty',
          ruleCode: 'Rule 6(1)(c)',
          ruleTitle: 'Net Quantity',
          requiredByLaw: 'SI unit',
          extractedText: 'Net Qty: 500 g',
          isDetected: true,
          status: 'COMPLIANT' as const,
          fontCompliant: true,
          legibilityScore: 90,
          minFontSizeRequiredMm: 4.0,
          fontSizeMmEstimated: 4.5,
        },
        {
          id: 'dec-mrp',
          ruleCode: 'Rule 6(1)(e)',
          ruleTitle: 'MRP',
          requiredByLaw: 'MRP',
          extractedText: 'MRP ₹ 200.00 (Incl. of all taxes)',
          isDetected: true,
          status: 'COMPLIANT' as const,
          fontCompliant: true,
          legibilityScore: 90,
          minFontSizeRequiredMm: 4.0,
          fontSizeMmEstimated: 4.5,
        },
        {
          id: 'dec-usp',
          ruleCode: 'Rule 6(1)(da)',
          ruleTitle: 'Unit Sale Price',
          requiredByLaw: 'USP',
          extractedText: 'USP ₹ 400.00 / kg', // Violates < 1 kg requirement (should be ₹ 0.40 / g)
          isDetected: true,
          status: 'COMPLIANT' as const,
          fontCompliant: true,
          legibilityScore: 90,
          minFontSizeRequiredMm: 4.0,
          fontSizeMmEstimated: 4.5,
        },
      ];

      const crossChecked = applyCrossDeclarationRules(baseDeclarations);
      const uspDecl = crossChecked.find((d) => d.ruleCode.includes('6(1)(da)'));
      expect(uspDecl?.status).toBe('NON_COMPLIANT');
      expect(uspDecl?.violationReason).toMatch(/packages\s*<\s*1\s*kg.*must declare.*per gram/i);
    });

    it('verifies mathematical consistency between MRP, Net Quantity, and Unit Sale Price', () => {
      // 2 kg pack at ₹ 300 should be ~₹ 150/kg. If declared as ₹ 450/kg, flag math mismatch
      const baseDeclarations = [
        {
          id: 'dec-qty',
          ruleCode: 'Rule 6(1)(c)',
          ruleTitle: 'Net Quantity',
          requiredByLaw: 'SI unit',
          extractedText: 'Net Qty: 2 kg',
          isDetected: true,
          status: 'COMPLIANT' as const,
          fontCompliant: true,
          legibilityScore: 90,
          minFontSizeRequiredMm: 6.0,
          fontSizeMmEstimated: 6.5,
        },
        {
          id: 'dec-mrp',
          ruleCode: 'Rule 6(1)(e)',
          ruleTitle: 'MRP',
          requiredByLaw: 'MRP',
          extractedText: 'MRP ₹ 300.00 (Incl. of all taxes)',
          isDetected: true,
          status: 'COMPLIANT' as const,
          fontCompliant: true,
          legibilityScore: 90,
          minFontSizeRequiredMm: 6.0,
          fontSizeMmEstimated: 6.5,
        },
        {
          id: 'dec-usp',
          ruleCode: 'Rule 6(1)(da)',
          ruleTitle: 'Unit Sale Price',
          requiredByLaw: 'USP',
          extractedText: 'USP ₹ 450.00 / kg', // 3x the math
          isDetected: true,
          status: 'COMPLIANT' as const,
          fontCompliant: true,
          legibilityScore: 90,
          minFontSizeRequiredMm: 6.0,
          fontSizeMmEstimated: 6.5,
        },
      ];

      const crossChecked = applyCrossDeclarationRules(baseDeclarations);
      const uspDecl = crossChecked.find((d) => d.ruleCode.includes('6(1)(da)'));
      expect(uspDecl?.status).toBe('NON_COMPLIANT');
      expect(uspDecl?.violationReason).toMatch(/mismatch/i);
    });
  });

  describe('Rule 7 Schedule II: Minimum Font Height Thresholds', () => {
    it('computes statutory minimum font height based on net quantity brackets', () => {
      // <= 50 g -> 1.0 mm
      expect(getScheduleIIMinFontHeightMm('40 g')).toBe(1.0);
      expect(getScheduleIIMinFontHeightMm('50 g')).toBe(1.0);

      // 50 g < qty <= 200 g -> 2.0 mm
      expect(getScheduleIIMinFontHeightMm('70 g')).toBe(2.0);
      expect(getScheduleIIMinFontHeightMm('200 g')).toBe(2.0);

      // 200 g < qty <= 1000 g -> 4.0 mm
      expect(getScheduleIIMinFontHeightMm('250 g')).toBe(4.0);
      expect(getScheduleIIMinFontHeightMm('500 g')).toBe(4.0);
      expect(getScheduleIIMinFontHeightMm('1 kg')).toBe(4.0);

      // > 1000 g / > 1 kg -> 6.0 mm
      expect(getScheduleIIMinFontHeightMm('1.5 kg')).toBe(6.0);
      expect(getScheduleIIMinFontHeightMm('5 kg')).toBe(6.0);
      expect(getScheduleIIMinFontHeightMm('2 L')).toBe(6.0);
    });

    it('flags declaration typography when estimated font height is below Schedule II minimum', () => {
      const decls = [
        {
          id: 'dec-qty',
          ruleCode: 'Rule 6(1)(c)',
          ruleTitle: 'Net Quantity',
          requiredByLaw: 'SI unit',
          extractedText: 'Net Qty: 500 g', // requires 4.0 mm
          isDetected: true,
          status: 'COMPLIANT' as const,
          fontCompliant: true,
          legibilityScore: 90,
          minFontSizeRequiredMm: null,
          fontSizeMmEstimated: 1.5, // Well below 4.0 mm
        },
      ];

      const crossChecked = applyCrossDeclarationRules(decls);
      const qtyDecl = crossChecked.find((d) => d.ruleCode === 'Rule 6(1)(c)');
      expect(qtyDecl?.fontCompliant).toBe(false);
      expect(qtyDecl?.status).toBe('NON_COMPLIANT');
      expect(qtyDecl?.minFontSizeRequiredMm).toBe(4.0);
      expect(qtyDecl?.violationReason).toMatch(/below Schedule II minimum/i);
    });
  });
});

describe('Vercel 4.5 MB Payload Protection & Server API JSON Resilience', () => {
  it('compressCanvasToPayloadCap restricts base64 output safely within Vercel body limits', () => {
    // Mock canvas with custom width and height
    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;

    // Simulate toDataURL returning a large string on initial call
    let callCount = 0;
    vi.spyOn(canvas, 'toDataURL').mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        // First call simulates high-res uncompressed image exceeding cap
        return 'data:image/jpeg;base64,' + 'A'.repeat(DEFAULT_VERCEL_DATA_URL_CHAR_CAP + 100_000);
      }
      // Successive calls simulate downscaled compressed image
      return 'data:image/jpeg;base64,' + 'B'.repeat(500_000);
    });

    const compressed = compressCanvasToPayloadCap(canvas, DEFAULT_VERCEL_DATA_URL_CHAR_CAP);
    expect(compressed.length).toBeLessThanOrEqual(DEFAULT_VERCEL_DATA_URL_CHAR_CAP);
    expect(compressed.startsWith('data:image/jpeg')).toBe(true);
  });

  it('all /api/* error routes return structured JSON (never HTML error pages)', async () => {
    const app = createApp();

    // 1. Missing endpoint returns JSON 404
    const res404 = await request(app).get('/api/unknown-endpoint');
    expect(res404.status).toBe(404);
    expect(res404.headers['content-type']).toMatch(/json/);
    expect(res404.body).toHaveProperty('error');
    expect(typeof res404.body.error).toBe('string');

    // 2. /api/scan with missing image returns JSON 422
    const resScanMissing = await request(app).post('/api/scan').send({});
    expect(resScanMissing.status).toBe(422);
    expect(resScanMissing.headers['content-type']).toMatch(/json/);
    expect(resScanMissing.body.status).toBe('ANALYSIS_FAILED');

    // 3. /api/check-ingredients with empty list returns JSON 400
    const resIngredientsEmpty = await request(app)
      .post('/api/check-ingredients')
      .send({ ingredients: [] });
    expect(resIngredientsEmpty.status).toBe(400);
    expect(resIngredientsEmpty.headers['content-type']).toMatch(/json/);
    expect(resIngredientsEmpty.body).toHaveProperty('error');
  });

  it('/api/check-ingredients respects customRuleset overrides immediately', async () => {
    const app = createApp();

    // Custom ruleset with newly enacted banned substance
    const customRuleset = {
      ...INITIAL_RULES_DATASET,
      prohibitedIngredients: [
        ...INITIAL_RULES_DATASET.prohibitedIngredients,
        {
          id: 'ING-CUSTOM-99',
          name: 'Synthetic Azorubine Food Dye',
          keywords: ['azorubine', 'carmoisine', 'e122'],
          category: 'BANNED_SUBSTANCE' as const,
          whyIllegal: 'Prohibited food coloring under amended health advisory.',
          statutoryViolation: 'FSSAI Act Sec 59 / LMPCR Rule 6(1)',
          fineInr: 75000,
          severity: 'CRITICAL' as const,
          remediationSuggestion: 'Substitute with beetroot powder or FSSAI approved red.',
          amendmentReference: 'Amended Gazette Notification 2026',
          active: true,
        },
      ],
    };

    const res = await request(app)
      .post('/api/check-ingredients')
      .send({
        ingredients: ['Wheat Flour', 'Sugar', 'E122 Food Dye'],
        category: 'Food & Beverage',
        productName: 'Colored Biscuits',
        customRuleset,
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.ingredientAnalysis.ingredientOnlyVerdict).toBe('ILLEGAL');
    expect(res.body.ingredientAnalysis.flaggedIngredients.some((v: any) => v.name.includes('Azorubine'))).toBe(true);
    expect(res.body.ingredientAnalysis.totalIngredientFineInr).toBeGreaterThanOrEqual(75000);
  });
});
