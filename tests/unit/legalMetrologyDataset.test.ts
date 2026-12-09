import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeGs1Mod10CheckDigit,
  matchScanAgainstDataset,
  PRELOADED_LEGAL_METROLOGY_DATASET,
  syntheticRecordToConveyorSpec,
} from '../../src/data/legalMetrologyDataset';
import { exportDatasetToCsv, parseDatasetCsvOrTsv } from '../../src/utils/datasetCsv';

describe('Synthetic Legal Metrology Compliance Dataset & CSV Pipeline', () => {
  it('preloads 20 diverse Indian packaged commodities across 5 core categories with compliant & defective test cases', () => {
    expect(PRELOADED_LEGAL_METROLOGY_DATASET.length).toBeGreaterThanOrEqual(20);

    const categories = new Set(PRELOADED_LEGAL_METROLOGY_DATASET.map((r) => r.category));
    expect(categories.has('Packaged Food')).toBe(true);
    expect(categories.has('FMCG')).toBe(true);
    expect(categories.has('Electronics')).toBe(true);
    expect(categories.has('Cosmetics')).toBe(true);
    expect(categories.has('Pharmaceuticals')).toBe(true);

    const compliant = PRELOADED_LEGAL_METROLOGY_DATASET.filter(
      (r) => r.ground_truth_status === 'COMPLIANT'
    );
    const nonCompliant = PRELOADED_LEGAL_METROLOGY_DATASET.filter(
      (r) => r.ground_truth_status === 'NON-COMPLIANT'
    );
    expect(compliant.length).toBeGreaterThanOrEqual(10);
    expect(nonCompliant.length).toBeGreaterThanOrEqual(5);

    for (const rec of PRELOADED_LEGAL_METROLOGY_DATASET) {
      expect(rec.product_id).toBeTruthy();
      expect(rec.sku_gtin).toMatch(/^\d{13}$/);
      const expectedCheck = computeGs1Mod10CheckDigit(rec.sku_gtin.slice(0, 12));
      expect(Number(rec.sku_gtin[12])).toBe(expectedCheck);
      expect(rec.product_name).toBeTruthy();
      expect(rec.expected_qr_payload).toContain(rec.sku_gtin);
      if (rec.ground_truth_status === 'NON-COMPLIANT') {
        expect(rec.violation_reason.trim().length).toBeGreaterThan(5);
      }
    }
  });

  it('round-trips curated dataset via CSV export and standard CSV import', () => {
    const csv = exportDatasetToCsv(PRELOADED_LEGAL_METROLOGY_DATASET);
    const parsed = parseDatasetCsvOrTsv(csv);
    expect(parsed.detectedFormat).toBe('STANDARD_CSV');
    expect(parsed.records.length).toBe(PRELOADED_LEGAL_METROLOGY_DATASET.length);
    expect(parsed.records[0].product_id).toBe(PRELOADED_LEGAL_METROLOGY_DATASET[0].product_id);
    expect(parsed.records[0].sku_gtin).toBe(PRELOADED_LEGAL_METROLOGY_DATASET[0].sku_gtin);
    expect(parsed.records[2].ground_truth_status).toBe('NON-COMPLIANT');
  });

  it('parses the attached 1,000-record PackCheck TSV synthetic dataset cleanly', () => {
    const tsvPath = path.resolve(
      process.cwd(),
      'public/assets/aistudio/PackCheck_Legal_Metrology_Synthetic_Dataset_1000_6bb92bc4.csv'
    );
    const raw = fs.readFileSync(tsvPath, 'utf8');
    const parsed = parseDatasetCsvOrTsv(raw);

    expect(parsed.detectedFormat).toBe('PACKCHECK_DATASET');
    expect(parsed.records.length).toBe(1000);
    expect(parsed.records.some((r) => r.ground_truth_status === 'COMPLIANT')).toBe(true);
    expect(parsed.records.some((r) => r.ground_truth_status === 'NON-COMPLIANT')).toBe(true);
    expect(parsed.records[0].product_id).toBe('PC-0001');
  });

  it('matches live scans by GTIN, QR payload, and product name while catching MRP violations', () => {
    const byGtin = matchScanAgainstDataset(
      {
        skuGtin: '8909876543210',
        declaredMrp: 'MRP ₹ 180.00 (incl. of all taxes)',
        declaredNetQuantity: '100 g',
      },
      PRELOADED_LEGAL_METROLOGY_DATASET
    );
    expect(byGtin.matched).toBe(true);
    expect(byGtin.matchBasis).toBe('SKU_GTIN');
    expect(byGtin.verdictStatus).toBe('MATCHES_COMPLIANT_SPEC');

    const mrpTamper = matchScanAgainstDataset(
      {
        skuGtin: '8909876543210',
        declaredMrp: 'MRP ₹ 250.00',
        declaredNetQuantity: '100 g',
      },
      PRELOADED_LEGAL_METROLOGY_DATASET
    );
    expect(mrpTamper.matched).toBe(true);
    expect(mrpTamper.verdictStatus).toBe('SPEC_VIOLATION_DETECTED');
    expect(mrpTamper.discrepancies.some((d) => d.includes('250.00'))).toBe(true);

    const defectiveRec = PRELOADED_LEGAL_METROLOGY_DATASET.find(
      (r) => r.ground_truth_status === 'NON-COMPLIANT'
    )!;
    const byQr = matchScanAgainstDataset(
      { qrRawText: defectiveRec.expected_qr_payload },
      PRELOADED_LEGAL_METROLOGY_DATASET
    );
    expect(byQr.matched).toBe(true);
    expect(byQr.matchBasis).toBe('QR_PAYLOAD');
    expect(byQr.verdictStatus).toBe('MATCHES_DEFECTIVE_SPEC');

    const unknown = matchScanAgainstDataset(
      { skuGtin: '8900000000000', productName: 'Unlisted Mystery Box' },
      PRELOADED_LEGAL_METROLOGY_DATASET
    );
    expect(unknown.matched).toBe(false);
    expect(unknown.verdictStatus).toBe('UNREGISTERED');
  });

  it('converts synthetic dataset records into evaluable gantry specs cleanly', () => {
    const defective = PRELOADED_LEGAL_METROLOGY_DATASET.find((r) => r.product_id === 'LM-FD-003')!;
    const spec = syntheticRecordToConveyorSpec(defective);
    expect(spec.isNonCompliant).toBe(true);
    expect(spec.violations.length).toBeGreaterThanOrEqual(1);
    expect(spec.expectedQrPayload).toBe(defective.expected_qr_payload);
  });
});
