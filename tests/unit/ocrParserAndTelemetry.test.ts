import { describe, expect, it } from 'vitest';
import { parseLegalMetrologyText } from '../../src/utils/declarationValidator';
import {
  evaluateDeclarationDeterministically,
  evaluateIngredientsDeterministically,
} from '../../src/utils/scanEngine';
import {
  evaluateImageQuality,
  inspectImageBufferTelemetry,
} from '../../src/utils/imageTelemetry';
import {
  computeFingerprintDistance,
  computeFrameFingerprint,
  hasFrameChangedSignificantly,
} from '../../src/utils/frameFingerprint';
import { INITIAL_RULES_DATASET } from '../../src/data/rulesData';

describe('Hardened Legal Metrology OCR Field Parser & Telemetry', () => {
  it('parses noisy curved-wrapper Maggi-style multi-line OCR text with 1NR/INR, Net Wt 709 glare typo, DD/MM/YY, and multi-line Manufacturer/Consumer Care', () => {
    const noisyWrapperText = `
      MAGGI 2-MINUTE MASALA NOODLES
      M.R.P.
      1NR 14.00
      (Incl. of all taxes)
      Net Wt: 709
      Pkd: 15/02/26 | Best Before 9 months from packing
      Batch No: B-6042K9
      Mfd by: Nestle India Limited
      Plot 709, Tahliwal Industrial Area, Una, HP 174 301
      FSSAI Lic. No. 10012011000168
      Customer Care: 1800 103 1947
      wecare@in.nestle.com
      Ingredients: Wheat flour, Palm oil, Salt, Spices
    `;

    const parsed = parseLegalMetrologyText(noisyWrapperText);

    expect(parsed.parsedFields.mrpAmount).toBe(14);
    expect(parsed.parsedFields.mrp).toMatch(/INR\s*14\.00/i);
    expect(parsed.parsedFields.mrp).toMatch(/Incl\. of all taxes/i);

    // Context-aware 709 -> 70 g ONLY in Net Wt context; Plot 709 in address remains untouched!
    expect(parsed.parsedFields.netQuantity).toMatch(/70\s*g\b/i);
    expect(parsed.parsedFields.manufacturer).toContain('Plot 709');
    expect(parsed.parsedFields.manufacturer).toContain('174 301');
    expect(parsed.parsedFields.fssaiLicense).toBe('10012011000168');

    expect(parsed.parsedFields.batchNumber).toBe('B-6042K9');
    expect(parsed.parsedFields.dates).toMatch(/15\/02\/26/);
    expect(parsed.parsedFields.consumerCareEmail).toBe('wecare@in.nestle.com');
    expect(parsed.parsedFields.consumerCarePhone).toMatch(/1800\s*103\s*1947/);
    expect(parsed.declaredIngredients.length).toBeGreaterThanOrEqual(4);
    expect(parsed.detectedCount).toBeGreaterThanOrEqual(6);

    // Deterministic evaluation accepts the parsed fields cleanly
    const evaluated = parsed.declarations.map((d, idx) =>
      evaluateDeclarationDeterministically(d, idx)
    );
    const mrpItem = evaluated.find((d) => d.ruleCode === 'Rule 6(1)(e)');
    const qtyItem = evaluated.find((d) => d.ruleCode === 'Rule 6(1)(c)');
    const dateItem = evaluated.find((d) => d.ruleCode === 'Rule 6(1)(d)');
    const mfgItem = evaluated.find((d) => d.ruleCode === 'Rule 6(1)(a)');
    const careItem = evaluated.find((d) => d.ruleCode === 'Rule 6(1)(f)');

    expect(mrpItem?.status).toBe('COMPLIANT');
    expect(qtyItem?.status).toBe('COMPLIANT');
    expect(dateItem?.status).toBe('COMPLIANT');
    expect(mfgItem?.status).toBe('COMPLIANT');
    expect(careItem?.status).toBe('COMPLIANT');
  });

  it('tolerates Rs./INR variants, unspaced 70g, MM/YY dates, and preserves Rule 12 gms violation', () => {
    const rsText = `
      Masala Oats Pack
      MRP Rs. 20/- (Inclusive of all taxes)
      Net Qty: 200 gms
      Mfg: 03/26 | Lot: L9921
      Packed by: GrainTech Foods Pvt Ltd, Bengaluru 560058
      Consumer Cell: +91-80-41234567 | support@graintech.in
    `;
    const parsed = parseLegalMetrologyText(rsText);
    const evaluated = parsed.declarations.map((d, idx) =>
      evaluateDeclarationDeterministically(d, idx)
    );

    expect(parsed.parsedFields.mrpAmount).toBe(20);
    expect(evaluated.find((d) => d.ruleCode === 'Rule 6(1)(e)')?.status).toBe('COMPLIANT');
    expect(evaluated.find((d) => d.ruleCode === 'Rule 6(1)(c)')?.status).toBe('NON_COMPLIANT');
    expect(evaluated.find((d) => d.ruleCode === 'Rule 6(1)(d)')?.status).toBe('COMPLIANT');
    expect(parsed.batchNumber).toBe('L9921');
  });

  it('inspects PNG header dimensions & classifies low-res, blur-or-glare, and low-text accurately', () => {
    // 1x1 PNG buffer
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    const tinyTel = inspectImageBufferTelemetry(tinyPng, 'image/png');
    expect(tinyTel.width).toBe(1);
    expect(tinyTel.height).toBe(1);

    const lowResEval = evaluateImageQuality({
      telemetry: tinyTel,
      rawText: 'MRP Rs 14 Net Wt 70g',
      detectedFieldsCount: 2,
      confidence: 70,
    });
    expect(lowResEval.qualityStatus).toBe('low-res');
    expect(lowResEval.qualityHints.length).toBeGreaterThan(0);

    // Simulated high-res telemetry (1280x720, 45 KB) with high glare
    const hdTel = {
      width: 1280,
      height: 720,
      byteSize: 45_000,
      bytesPerPixel: 0.0488,
      mimeType: 'image/jpeg',
    };
    const glareEval = evaluateImageQuality({
      telemetry: hdTel,
      opticalMetrics: { glarePercent: 31, sharpnessScore: 68, contrastStdDev: 38 },
      rawText: 'M.R.P. 14.00 Net Wt 70 g Mfg 02/26',
      detectedFieldsCount: 3,
    });
    expect(glareEval.qualityStatus).toBe('blur-or-glare');
    expect(glareEval.qualityHints.some((h) => /glare/i.test(h))).toBe(true);

    // HD telemetry with short/empty text
    const lowTextEval = evaluateImageQuality({
      telemetry: hdTel,
      opticalMetrics: { glarePercent: 2, sharpnessScore: 85, contrastStdDev: 44 },
      rawText: 'MAGGI',
      detectedFieldsCount: 1,
    });
    expect(lowTextEval.qualityStatus).toBe('low-text');
  });

  it('classifies a notebook as Stationery & Books with NOT_APPLICABLE ingredients and never defaults empty OCR to Food & Beverage', () => {
    const notebookOcr = `
      Classmate Pulse Spiral Notebook 180 Pages
      Single Line Ruled Register · 29.7 cm x 21.0 cm
      M.R.P. ₹ 120.00 (Incl. of all taxes)
      Mfd: 01/2026
      Mfd by: ITC Limited - Education and Stationery Products Business, Chennai 600032
      Consumer Care: 1800-425-3242 | classmate@itc.in
    `;
    const parsed = parseLegalMetrologyText(notebookOcr);
    expect(parsed.category).toBe('Stationery & Books');
    expect(parsed.declaredIngredients).toEqual([]);

    const ingAudit = evaluateIngredientsDeterministically(
      parsed.declaredIngredients,
      parsed.productName,
      parsed.category,
      INITIAL_RULES_DATASET
    );
    expect(ingAudit.ingredientOnlyVerdict).toBe('NOT_APPLICABLE');
    expect(ingAudit.declaredIngredients).toEqual([]);
    expect(ingAudit.actionableSuggestions).toEqual([]);

    const emptyParsed = parseLegalMetrologyText('');
    expect(emptyParsed.productName).toBe('Unidentified Item');
    expect(emptyParsed.category).toBe('Unidentified');
    expect(emptyParsed.declaredIngredients).toEqual([]);
  });

  it('detects scene changes via perceptual frame fingerprinting while ignoring identical static frames', () => {
    const w = 32;
    const h = 32;
    const frameA = new Uint8ClampedArray(w * h * 4);
    const frameB = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        // Horizontal gradient for Frame A (e.g., white notebook page)
        const valA = Math.round((x / w) * 200 + 30);
        frameA[idx] = valA;
        frameA[idx + 1] = valA;
        frameA[idx + 2] = valA;
        frameA[idx + 3] = 255;

        // Inverted vertical stripes for Frame B (e.g., yellow/red snack wrapper)
        const valB = y < h / 2 ? 235 : 35;
        frameB[idx] = valB;
        frameB[idx + 1] = valB;
        frameB[idx + 2] = 40;
        frameB[idx + 3] = 255;
      }
    }

    const fpA1 = computeFrameFingerprint(frameA, w, h);
    const fpA2 = computeFrameFingerprint(new Uint8ClampedArray(frameA), w, h);
    const fpB = computeFrameFingerprint(frameB, w, h);

    expect(computeFingerprintDistance(fpA1, fpA2)).toBe(0);
    expect(hasFrameChangedSignificantly(fpA1, fpA2)).toBe(false);

    expect(computeFingerprintDistance(fpA1, fpB)).toBeGreaterThan(0.2);
    expect(hasFrameChangedSignificantly(fpA1, fpB)).toBe(true);
  });
});
