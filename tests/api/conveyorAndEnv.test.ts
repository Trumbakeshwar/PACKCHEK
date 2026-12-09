import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../server.ts';
import { INITIAL_RULES_DATASET } from '../../src/data/rulesData.ts';
import {
  buildConveyorQrPayload,
  CONVEYOR_PACKAGE_TEMPLATES,
  crossVerifyQrAgainstLabel,
  evaluateRealCameraConveyorFrame,
} from '../../src/utils/conveyorOpticalAnalyzer.ts';
import {
  applyTiledClaheGray,
  classifyQrPayload,
  rgbaToGrayscale,
} from '../../src/utils/barcodeScanner.ts';
import { OpticalMetrics } from '../../src/types/conveyor.ts';
import { Gs1ValidationResult, InspectionRecord } from '../../src/types/metrology.ts';

const NOMINAL_METRICS: OpticalMetrics = {
  brightnessMean: 145,
  contrastStdDev: 46,
  sharpnessScore: 88,
  glarePercent: 1.5,
  isOccluded: false,
  motionBlurRisk: false,
  recommendedShutterNote: 'Nominal optical sync',
};

describe('Environment Model Validation & Conveyor Real-Camera QR Pipeline', () => {
  it('rejects API-key-like GEMINI_MODEL values, falls back to gemini-3.5-flash-lite, and never echoes the token', async () => {
    const fakeKeyLookalike = 'AQ.FakeApiKeyTokenAccidentallyInModelVar123456';
    const app = createApp({
      aiClient: null,
      geminiModel: fakeKeyLookalike,
      jwtSecret: 'test-jwt-secret',
    });

    const res = await request(app).get('/api/system/status');
    expect(res.status).toBe(200);
    expect(res.body.gemini.model).toBe('gemini-3.5-flash-lite');
    expect(res.body.gemini.warning).toMatch(/not a valid model ID/i);
    expect(JSON.stringify(res.body)).not.toContain(fakeKeyLookalike);
  });

  it('auto-upgrades retired gemini-2.5-flash GEMINI_MODEL values to gemini-3.5-flash-lite', async () => {
    const app = createApp({
      aiClient: null,
      geminiModel: 'gemini-2.5-flash',
      jwtSecret: 'test-jwt-secret',
    });

    const res = await request(app).get('/api/system/status');
    expect(res.status).toBe(200);
    expect(res.body.gemini.model).toBe('gemini-3.5-flash-lite');
    expect(res.body.gemini.warning).toMatch(/retired\/unavailable/i);
  });

  it('preserves valid explicit GEMINI_MODEL IDs without emitting warnings', async () => {
    const app = createApp({
      aiClient: null,
      geminiModel: 'gemini-4-hydrogen',
      jwtSecret: 'test-jwt-secret',
    });

    const res = await request(app).get('/api/system/status');
    expect(res.status).toBe(200);
    expect(res.body.gemini.model).toBe('gemini-4-hydrogen');
    expect(res.body.gemini.warning).toBeUndefined();
  });

  it('generates valid GS1 Digital Link QR payloads for simulated conveyor packages that verify via /api/gs1/verify', async () => {
    const payload = buildConveyorQrPayload(CONVEYOR_PACKAGE_TEMPLATES[0]);
    expect(payload).toBe('https://id.gs1.org/01/08901030845124/10/BG-26-104');

    const app = createApp({
      aiClient: null,
      jwtSecret: 'test-jwt-secret',
    });

    const res = await request(app).post('/api/gs1/verify').send({ rawCode: payload });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.validation.symbology).toBe('QR_GS1_DIGITAL_LINK');
    expect(res.body.validation.extractedGtin).toBe('8901030845124');
    expect(res.body.validation.parsedQrMetadata?.batch).toBe('BG-26-104');
  });

  it('returns honest INCOMPLETE / OPTICAL_UNCERTAIN when no QR/barcode is decoded from a real camera frame', () => {
    const result = evaluateRealCameraConveyorFrame({
      metrics: NOMINAL_METRICS,
      decoded: null,
      gs1Validation: null,
      rulesDataset: INITIAL_RULES_DATASET,
      cameraLabel: 'USB/Webcam Live',
      snapshotDataUrl: 'data:image/jpeg;base64,AAA',
      sequenceNumber: 1,
      retryAttempts: 0,
      forcedFault: null,
    });

    expect(result.outcome).toBe('OPTICAL_UNCERTAIN');
    expect(result.record.verdict).toBe('INCOMPLETE');
    expect(result.record.complianceScore).toBeNull();
    expect(result.record.productName).toMatch(/No QR\/Barcode Decoded/i);
    expect(result.record.productName).not.toMatch(/Assam Gold Leaf Tea/i);
  });

  it('returns PASS with verified product details when real camera decodes a valid GS1 QR code', () => {
    const gs1Valid: Gs1ValidationResult = {
      rawInput: 'https://id.gs1.org/01/08909876543210/10/VL-2026-09',
      symbology: 'QR_GS1_DIGITAL_LINK',
      extractedGtin: '8909876543210',
      checksumValid: true,
      expectedCheckDigit: 0,
      actualCheckDigit: 0,
      gs1Country: 'India (GS1 India 890)',
      isGs1India: true,
      registrationFound: true,
      registrySource: 'SAMPLE_CATALOG',
      parsedQrMetadata: {
        gtin: '8909876543210',
        batch: 'VL-2026-09',
      },
      registeredSpec: {
        gtin: '8909876543210',
        gs1LicenseeName: 'Valley Leaf Tea Pvt Ltd',
        gs1CompanyPrefix: '8909876',
        gs1Country: 'India (GS1 India 890)',
        isGs1India: true,
        gs1Status: 'ACTIVE_VERIFIED',
        gs1DigitalLinkUrl: 'https://id.gs1.org/01/08909876543210',
        registeredProductName: 'Herbal Green Tea (100 g)',
        registeredBrand: 'Valley Leaf',
        registeredCategory: 'Food & Beverage',
        registeredNetQuantity: '100 g',
        registeredMrpInr: 180,
        registeredCountryOfOrigin: 'India',
        registeredManufacturerAddress: 'Plot 14, Dehradun - 248001',
        lastVerifiedAt: '2026-03-01T00:00:00Z',
      },
      alignmentStatus: 'ALIGNED',
      alignmentScore: 100,
      comparisons: [],
      matchedInspectionIds: [],
      summary: 'QR GTIN 8909876543210 verified against GS1 registry.',
      verifiedAt: '2026-03-01T00:00:00Z',
    };

    const result = evaluateRealCameraConveyorFrame({
      metrics: NOMINAL_METRICS,
      decoded: {
        rawText: 'https://id.gs1.org/01/08909876543210/10/VL-2026-09',
        formatName: 'QR_CODE',
      },
      gs1Validation: gs1Valid,
      rulesDataset: INITIAL_RULES_DATASET,
      cameraLabel: 'USB/Webcam Live',
      snapshotDataUrl: 'data:image/jpeg;base64,AAA',
      sequenceNumber: 2,
      retryAttempts: 0,
      forcedFault: null,
    });

    expect(result.outcome).toBe('PASS');
    expect(result.record.verdict).toBe('COMPLIANT');
    expect(result.record.productName).toBe('Herbal Green Tea (100 g)');
    expect(result.record.brandName).toBe('Valley Leaf Tea Pvt Ltd');
    expect(result.record.batchNumber).toBe('VL-2026-09');
    expect(result.record.barcode).toBe('8909876543210');
  });

  it('triggers reject diverter when real camera decodes a GS1 mismatch or invalid checksum QR/barcode', () => {
    const gs1Invalid: Gs1ValidationResult = {
      rawInput: '8901234567890',
      symbology: 'EAN-13',
      extractedGtin: '8901234567890',
      checksumValid: false,
      expectedCheckDigit: 2,
      actualCheckDigit: 0,
      gs1Country: 'India (GS1 India 890)',
      isGs1India: true,
      registrationFound: false,
      registrySource: 'NONE',
      alignmentStatus: 'SPEC_MISMATCH',
      alignmentScore: 0,
      comparisons: [],
      matchedInspectionIds: [],
      summary: 'Invalid GS1 check digit.',
      verifiedAt: '2026-03-01T00:00:00Z',
    };

    const result = evaluateRealCameraConveyorFrame({
      metrics: NOMINAL_METRICS,
      decoded: {
        rawText: '8901234567890',
        formatName: 'EAN-13',
      },
      gs1Validation: gs1Invalid,
      rulesDataset: INITIAL_RULES_DATASET,
      cameraLabel: 'USB/Webcam Live',
      snapshotDataUrl: 'data:image/jpeg;base64,AAA',
      sequenceNumber: 3,
      retryAttempts: 0,
      forcedFault: null,
    });

    expect(result.outcome).toBe('LM_PCR_VIOLATION');
    expect(result.record.verdict).toBe('SERIOUS_VIOLATION');
    expect(result.actuatorAction).toMatch(/^TRIGGER_REJECT_DIVERTER/);
  });

  it('classifies GS1 Digital Link, JSON QR metadata, GS1 AI strings, URLs, and numeric GTINs accurately', () => {
    const dl = classifyQrPayload('https://id.gs1.org/01/08901030845124/10/BG-26-104?mrp=140.00');
    expect(dl.payloadType).toBe('GS1_DIGITAL_LINK');
    expect(dl.gtin).toBe('8901030845124');
    expect(dl.batch).toBe('BG-26-104');
    expect(dl.mrp).toBe('140.00');
    expect(dl.urlValid).toBe(true);

    const jsonMeta = classifyQrPayload('{"gtin":"8909876543210","batch":"VL-2026-09","mrp":180}');
    expect(jsonMeta.payloadType).toBe('QR_JSON_METADATA');
    expect(jsonMeta.gtin).toBe('8909876543210');
    expect(jsonMeta.batch).toBe('VL-2026-09');
    expect(jsonMeta.mrp).toBe('180');

    const aiMeta = classifyQrPayload('(01)08909876543210(10)BATCH-99(3922)250');
    expect(aiMeta.payloadType).toBe('GS1_AI_STRING');
    expect(aiMeta.gtin).toBe('8909876543210');
    expect(aiMeta.batch).toBe('BATCH-99');
    expect(aiMeta.mrp).toBe('250');

    const numMeta = classifyQrPayload('8909876543210');
    expect(numMeta.payloadType).toBe('GTIN_NUMERIC');
    expect(numMeta.gtin).toBe('8909876543210');
  });

  it('enhances washed-out low-contrast grayscale buffers with CLAHE while preserving dimensions', () => {
    const width = 32;
    const height = 32;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // Low-contrast washed-out values in [120..145]
        const v = 120 + ((x * 7 + y * 3) % 25);
        const idx = (y * width + x) * 4;
        rgba[idx] = v;
        rgba[idx + 1] = v;
        rgba[idx + 2] = v;
        rgba[idx + 3] = 255;
      }
    }

    const gray = rgbaToGrayscale(rgba, width, height);
    expect(gray.length).toBe(width * height);

    const clahe = applyTiledClaheGray(gray, width, height, 4, 4, 3.2);
    expect(clahe.length).toBe(width * height);

    let minV = 255;
    let maxV = 0;
    for (let i = 0; i < clahe.length; i++) {
      if (clahe[i] < minV) minV = clahe[i];
      if (clahe[i] > maxV) maxV = clahe[i];
    }
    expect(maxV - minV).toBeGreaterThan(15);
  });

  it('flags Label-to-QR mismatch (batch & MRP conflict) as a critical SERIOUS_VIOLATION and triggers reject diverter', () => {
    const aiInspection: InspectionRecord = {
      id: 'INSP-SCAN-MISMATCH',
      inspectionDate: '2026-03-01T00:00:00Z',
      inspectorId: 'SCAN-AI',
      inspectorName: 'Gemini Label Vision',
      jurisdiction: 'Assembly Line #1',
      productName: 'Herbal Green Tea (100 g)',
      brandName: 'Valley Leaf',
      category: 'Food & Beverage',
      batchNumber: 'VL-WRONG-99',
      barcode: '8909876543210',
      imageUrl: 'data:image/jpeg;base64,AAA',
      declarations: [
        {
          id: 'd-mrp',
          ruleCode: 'Rule 6(1)(e)',
          ruleTitle: 'Maximum Retail Price',
          requiredByLaw: 'MRP inclusive of all taxes',
          extractedText: 'MRP ₹ 220.00 (incl. of all taxes)',
          isDetected: true,
          status: 'COMPLIANT',
          fontCompliant: true,
          legibilityScore: 95,
        },
      ],
      complianceScore: 100,
      packagingScore: 100,
      verdict: 'COMPLIANT',
      enforcementStatus: 'CLOSED',
      violationsCount: 0,
      warningsCount: 0,
      potentialFineInr: 0,
      applicableSections: [],
      source: 'GEMINI',
      modelName: 'gemini-4-hydrogen',
      analysedAt: '2026-03-01T00:00:00Z',
      confidence: 92,
      imageRef: 'test://mismatch',
    };

    const checks = crossVerifyQrAgainstLabel({
      qrMetadata: {
        payloadType: 'QR_JSON_METADATA',
        gtin: '8909876543210',
        batch: 'VL-2026-09',
        mrp: '180.00',
      },
      aiInspection,
    });

    expect(checks.find((c) => c.field === 'Batch Number')?.status).toBe('MISMATCH');
    expect(checks.find((c) => c.field === 'MRP (₹)')?.status).toBe('MISMATCH');

    const evalRes = evaluateRealCameraConveyorFrame({
      metrics: NOMINAL_METRICS,
      decoded: {
        rawText: '{"gtin":"8909876543210","batch":"VL-2026-09","mrp":"180.00"}',
        formatName: 'QR_CODE',
        payloadMetadata: {
          payloadType: 'QR_JSON_METADATA',
          gtin: '8909876543210',
          batch: 'VL-2026-09',
          mrp: '180.00',
        },
      },
      gs1Validation: null,
      aiInspection,
      rulesDataset: INITIAL_RULES_DATASET,
      cameraLabel: 'USB/Webcam Live',
      snapshotDataUrl: 'data:image/jpeg;base64,AAA',
      sequenceNumber: 4,
      retryAttempts: 0,
      forcedFault: null,
    });

    expect(evalRes.outcome).toBe('LM_PCR_VIOLATION');
    expect(evalRes.record.verdict).toBe('SERIOUS_VIOLATION');
    expect(evalRes.actuatorAction).toMatch(/^TRIGGER_REJECT_DIVERTER/);
    expect(evalRes.violations.some((v) => v.includes('QR-Label Mismatch'))).toBe(true);
  });
});
