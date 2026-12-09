import {
  DatasetGroundTruthMatch,
  InspectionRecord,
  SyntheticDatasetRecord,
} from '../types/metrology';
import type { SimulatedPacketSpec } from '../utils/conveyorOpticalAnalyzer';

/**
 * Computes the standard GS1 Mod-10 check digit for a 12-digit GTIN-13 base.
 */
export function computeGs1Mod10CheckDigit(digits12: string): number {
  const clean = digits12.replace(/\D/g, '').slice(0, 12).padStart(12, '0');
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(clean[11 - i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

export function makeGs1Gtin13(prefix12: string): string {
  const clean12 = prefix12.replace(/\D/g, '').slice(0, 12).padStart(12, '0');
  return `${clean12}${computeGs1Mod10CheckDigit(clean12)}`;
}

export function normalizeGtin13(raw: string | null | undefined): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 14 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export const DATASET_METADATA = {
  name: 'Synthetic Legal Metrology Packaged Commodities Dataset (v1.0)',
  complianceStandard: 'Legal Metrology (Packaged Commodities) Rules, 2011 (India)',
  version: 'v1.0',
  bundledPackCheckCsvPath: '/assets/aistudio/PackCheck_Legal_Metrology_Synthetic_Dataset_1000_6bb92bc4.csv',
};

/**
 * Built-in preloaded 20-record synthetic Indian packaged commodity dataset
 * spanning Packaged Food, FMCG, Electronics, Cosmetics, and Pharmaceuticals.
 */
export const PRELOADED_LEGAL_METROLOGY_DATASET: SyntheticDatasetRecord[] = [
  // --- PACKAGED FOOD (4) ---
  {
    product_id: 'LM-FD-001',
    sku_gtin: '8909876543210',
    product_name: 'Herbal Green Tea (100 g)',
    category: 'Packaged Food',
    mrp_declared: '₹180.00 (Incl. of all taxes)',
    net_quantity: '100 g',
    mfg_date: '11/2026',
    expiry_date: '10/2028',
    manufacturer_details: 'Valley Leaf Tea Pvt Ltd, Rajpur Road, Dehradun, Uttarakhand - 248001',
    consumer_care: '+91-1800-103-4422 | care@valleyleaftea.in',
    country_of_origin: 'India',
    expected_qr_payload: 'https://id.gs1.org/01/08909876543210/10/VL-2026-09?mrp=180.00',
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-FD-002',
    sku_gtin: makeGs1Gtin13('890103084512'),
    product_name: 'Darjeeling First Flush Tea (250 g)',
    category: 'Packaged Food',
    mrp_declared: '₹140.00 (Incl. of all taxes)',
    net_quantity: '250 g',
    mfg_date: '11/2026',
    expiry_date: '11/2027',
    manufacturer_details: 'Brahmaputra Estates Ltd, Zoo Road, Guwahati, Assam - 781024',
    consumer_care: '+91-1800-345-8821 | care@brahmaputratea.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890103084512')}/10/BG-26-104?mrp=140.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-FD-003',
    sku_gtin: makeGs1Gtin13('890412340019'),
    product_name: 'Royal Garam Masala Pouch (200 gms)',
    category: 'Packaged Food',
    mrp_declared: '₹90.00 (Incl. of all taxes)',
    net_quantity: '200 gms.',
    mfg_date: '10/2026',
    expiry_date: '09/2027',
    manufacturer_details: 'Kaveri Spice Mills, Hingna Ring Road, Nagpur, Maharashtra - 440018',
    consumer_care: '0712-2244110 | care@kaverispices.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890412340019')}/10/KSM-882A?mrp=90.00`,
    ground_truth_status: 'NON-COMPLIANT',
    violation_reason:
      'Rule 6(1)(c) & Rule 12: Non-standard unit "gms." used instead of SI symbol "g"; Rule 6(1)(da): Unit Sale Price omitted.',
  },
  {
    product_id: 'LM-FD-004',
    sku_gtin: makeGs1Gtin13('890208011442'),
    product_name: 'Shakti Whole Wheat Chakki Atta (5 kg)',
    category: 'Packaged Food',
    mrp_declared: '₹265.00',
    net_quantity: '5 kg',
    mfg_date: '',
    expiry_date: '04/2027',
    manufacturer_details: 'GreenHarvest Flour Mills Pvt Ltd, GIDC Phase II, Ahmedabad, Gujarat - 382445',
    consumer_care: '+91-79-26851200 | support@greenharvest.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890208011442')}/10/GH-26-5K?mrp=265.00`,
    ground_truth_status: 'NON-COMPLIANT',
    violation_reason:
      'Rule 6(1)(e): Missing "Incl. of all taxes" suffix on MRP; Rule 6(1)(d): Month & year of packing not declared.',
  },

  // --- FMCG (4) ---
  {
    product_id: 'LM-FM-005',
    sku_gtin: makeGs1Gtin13('890149110183'),
    product_name: 'FreshCare Herbal Liquid Handwash (500 ml)',
    category: 'FMCG',
    mrp_declared: '₹115.00 (Incl. of all taxes)',
    net_quantity: '500 ml',
    mfg_date: '09/2026',
    expiry_date: '08/2028',
    manufacturer_details: 'Sunrise Homecare Ltd, Plot 45, Sector 6, Noida, Uttar Pradesh - 201301',
    consumer_care: '+91-1800-209-4400 | care@sunrisehomecare.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890149110183')}/10/SH-HW-500?mrp=115.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-FM-006',
    sku_gtin: makeGs1Gtin13('890103071240'),
    product_name: 'SparkClean Enzymatic Detergent Powder (1 kg)',
    category: 'FMCG',
    mrp_declared: '₹145.00 (Incl. of all taxes)',
    net_quantity: '1 kg',
    mfg_date: '10/2026',
    expiry_date: '09/2028',
    manufacturer_details: 'Shakti Household Products, 16 GIDC Estate, Vatva, Ahmedabad, Gujarat - 382445',
    consumer_care: '+91-1800-233-9012 | consumer@shaktihousehold.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890103071240')}/10/SPK-1K-22?mrp=145.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-FM-007',
    sku_gtin: makeGs1Gtin13('890602112243'),
    product_name: 'PureDrop Citrus Toilet Cleaner (750 ml)',
    category: 'FMCG',
    mrp_declared: '₹135.00 (Incl. of all taxes)',
    net_quantity: '750 ml',
    mfg_date: '08/2026',
    expiry_date: '07/2028',
    manufacturer_details: 'Apex Hygiene Formulations, Peenya Stage III, Bengaluru, Karnataka - 56005',
    consumer_care: '+91-80-41129800 | help@apexhygiene.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890602112243')}/10/PD-750-11?mrp=135.00`,
    ground_truth_status: 'NON-COMPLIANT',
    violation_reason:
      'Rule 6(1)(a): Invalid 5-digit PIN code "56005" in manufacturer address; mandatory 6-digit Indian PIN code required.',
  },
  {
    product_id: 'LM-FM-008',
    sku_gtin: makeGs1Gtin13('890425600912'),
    product_name: 'EcoShine Lemon Dishwash Gel (500 ml)',
    category: 'FMCG',
    mrp_declared: '₹105.00 (Incl. of all taxes)',
    net_quantity: '500 ml',
    mfg_date: '11/2026',
    expiry_date: '10/2028',
    manufacturer_details: 'BluePeak Consumer Care Pvt Ltd, KIADB Industrial Area, Mysuru, Karnataka - 570016',
    consumer_care: 'Customer Care Desk [Phone & Email Missing]',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890425600912')}/10/EC-500-04?mrp=105.00`,
    ground_truth_status: 'NON-COMPLIANT',
    violation_reason:
      'Rule 6(1)(f): Mandatory consumer care telephone number and email address omitted on principal display panel.',
  },

  // --- ELECTRONICS (4) ---
  {
    product_id: 'LM-EL-009',
    sku_gtin: makeGs1Gtin13('890432180041'),
    product_name: 'SoundCore ANC Wireless Earbuds (1 N)',
    category: 'Electronics',
    mrp_declared: '₹2499.00 (Incl. of all taxes)',
    net_quantity: '1 N',
    mfg_date: '10/2026',
    expiry_date: 'N/A (Electronic Commodity)',
    manufacturer_details: 'Sonic Acoustics India Pvt Ltd, Electronic City Phase 1, Bengaluru, Karnataka - 560100',
    consumer_care: '+91-1800-419-7700 | support@sonicacoustics.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890432180041')}/10/SC-ANC-26?mrp=2499.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-EL-010',
    sku_gtin: makeGs1Gtin13('890432180098'),
    product_name: 'VoltMax 20W USB-C GaN Fast Charger (1 N)',
    category: 'Electronics',
    mrp_declared: '₹899.00 (Incl. of all taxes)',
    net_quantity: '1 N',
    mfg_date: '09/2026',
    expiry_date: 'N/A (Electronic Commodity)',
    manufacturer_details: 'VoltMax Power Systems Ltd, MIDC Chakan, Pune, Maharashtra - 410501',
    consumer_care: '+91-20-67120400 | care@voltmaxpower.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890432180098')}/10/VM-20W-99?mrp=899.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-EL-011',
    sku_gtin: makeGs1Gtin13('890432180155'),
    product_name: 'PulseSmart USB-C Braided Cable 1.5 m (1 N)',
    category: 'Electronics',
    mrp_declared: '₹499.00 (Incl. of all taxes)',
    net_quantity: '1 N',
    mfg_date: '07/2026',
    expiry_date: 'N/A (Electronic Commodity)',
    manufacturer_details: 'PulseSmart Imports LLP, Okhla Phase III, New Delhi - 110020',
    consumer_care: '+91-11-40902211 | support@pulsesmart.in',
    country_of_origin: '',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890432180155')}/10/PS-CB-15?mrp=499.00`,
    ground_truth_status: 'NON-COMPLIANT',
    violation_reason:
      'Rule 6(1)(g): Mandatory Country of Origin declaration missing on imported electronic accessory packaging.',
  },
  {
    product_id: 'LM-EL-012',
    sku_gtin: makeGs1Gtin13('890432180212'),
    product_name: 'Lumina 12W Cool Daylight LED Bulb (1 N)',
    category: 'Electronics',
    mrp_declared: '₹180.00 (Sticker over printed MRP ₹145.00)',
    net_quantity: '1 N',
    mfg_date: '06/2026',
    expiry_date: 'N/A (Electronic Commodity)',
    manufacturer_details: 'Lumina Electricals India, SIDCUL Sector 8, Haridwar, Uttarakhand - 249403',
    consumer_care: '+91-1800-120-6633 | help@luminaelectricals.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890432180212')}/10/LM-12W-06?mrp=145.00`,
    ground_truth_status: 'NON-COMPLIANT',
    violation_reason:
      'Section 18 & Rule 18(2): Over-stickering price tampering (₹180.00 sticker affixed over printed factory MRP ₹145.00).',
  },

  // --- COSMETICS (4) ---
  {
    product_id: 'LM-CS-013',
    sku_gtin: makeGs1Gtin13('890609022310'),
    product_name: 'VedaGlow Vitamin C Face Serum (30 ml)',
    category: 'Cosmetics',
    mrp_declared: '₹549.00 (Incl. of all taxes)',
    net_quantity: '30 ml',
    mfg_date: '10/2026',
    expiry_date: '09/2028',
    manufacturer_details: 'Veda Botanics India Pvt Ltd, Industrial Area Baddi, Solan, Himachal Pradesh - 173205',
    consumer_care: '+91-1800-102-8855 | care@vedabotanics.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890609022310')}/10/VG-VC-30?mrp=549.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-CS-014',
    sku_gtin: makeGs1Gtin13('890609022355'),
    product_name: 'LotusSilk Daily Moisturizing Lotion (400 ml)',
    category: 'Cosmetics',
    mrp_declared: '₹325.00 (Incl. of all taxes)',
    net_quantity: '400 ml',
    mfg_date: '11/2026',
    expiry_date: '10/2028',
    manufacturer_details: 'Nova Personal Care Ltd, 31 Okhla Industrial Estate, New Delhi - 110020',
    consumer_care: '+91-11-45609988 | customercare@novapersonal.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890609022355')}/10/LS-ML-400?mrp=325.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-CS-015',
    sku_gtin: makeGs1Gtin13('890609022331'),
    product_name: 'Herbal Aloe Hydrating Gel (150 ml)',
    category: 'Cosmetics',
    mrp_declared: '₹240.00 (Sticker over ₹195.00)',
    net_quantity: '150 ml',
    mfg_date: '09/2026',
    expiry_date: '08/2028',
    manufacturer_details: 'Veda Botanics India Pvt Ltd, SIDCUL, Haridwar, Uttarakhand - 249403',
    consumer_care: '+91-98110-22334 [Email Missing]',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890609022331')}/10/VB-AL-902?mrp=195.00`,
    ground_truth_status: 'NON-COMPLIANT',
    violation_reason:
      'Rule 6(1)(e): MRP over-stickered ₹240 over ₹195; Rule 6(1)(f): Consumer care email omitted; Rule 7: PDP font height 1.4mm < 2.0mm.',
  },
  {
    product_id: 'LM-CS-016',
    sku_gtin: makeGs1Gtin13('890609022488'),
    product_name: 'RoseMist Mineral Sunscreen SPF 50 (100 ml)',
    category: 'Cosmetics',
    mrp_declared: '₹420.00 (Incl. of all taxes)',
    net_quantity: '100 ml',
    mfg_date: '',
    expiry_date: '',
    manufacturer_details: 'Aarav Dermacare Labs, MIDC Taloja, Navi Mumbai, Maharashtra - 410208',
    consumer_care: '+91-22-27410088 | support@aaravderma.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890609022488')}/10/RM-SPF50?mrp=420.00`,
    ground_truth_status: 'NON-COMPLIANT',
    violation_reason:
      'Rule 6(1)(d): Mandatory Month/Year of Manufacture and Expiry Date declarations completely missing.',
  },

  // --- PHARMACEUTICALS (4) ---
  {
    product_id: 'LM-PH-017',
    sku_gtin: makeGs1Gtin13('890710550112'),
    product_name: 'VitaShield D3 + Calcium Tablets (60 N)',
    category: 'Pharmaceuticals',
    mrp_declared: '₹295.00 (Incl. of all taxes)',
    net_quantity: '60 N',
    mfg_date: '10/2026',
    expiry_date: '09/2028',
    manufacturer_details: 'MedCrest Healthcare Ltd, Plot 22, Industrial Area Baddi, Himachal Pradesh - 173205',
    consumer_care: '+91-1800-112-7744 | pv@medcresthealth.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890710550112')}/10/VS-D3-60?mrp=295.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-PH-018',
    sku_gtin: makeGs1Gtin13('890710550245'),
    product_name: 'NutriRelief WHO Oral Rehydration Salts (21 g)',
    category: 'Pharmaceuticals',
    mrp_declared: '₹22.00 (Incl. of all taxes)',
    net_quantity: '21 g',
    mfg_date: '11/2026',
    expiry_date: '10/2028',
    manufacturer_details: 'FreshNest Nutrition Pvt Ltd, Pharma City Selaqui, Dehradun, Uttarakhand - 248011',
    consumer_care: '+91-135-2698200 | care@freshnestnutrition.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890710550245')}/10/NR-ORS-21?mrp=22.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-PH-019',
    sku_gtin: makeGs1Gtin13('890710550318'),
    product_name: 'Curative Immunity Wellness Drops (30 ml)',
    category: 'Pharmaceuticals',
    mrp_declared: '₹190.00 (Incl. of all taxes)',
    net_quantity: '30 ml',
    mfg_date: '09/2026',
    expiry_date: '08/2028',
    manufacturer_details: 'AyurLife Formulations Pvt Ltd, Sitapura Industrial Area, Jaipur, Rajasthan - 302022',
    consumer_care: '+91-141-2771900 | help@ayurlife.in',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890710550318')}/10/CI-DR-30?mrp=190.00`,
    ground_truth_status: 'COMPLIANT',
    violation_reason: '',
  },
  {
    product_id: 'LM-PH-020',
    sku_gtin: makeGs1Gtin13('890710550490'),
    product_name: 'DermaHeal Antiseptic Topical Cream (50 g)',
    category: 'Pharmaceuticals',
    mrp_declared: '₹85.00',
    net_quantity: '50 g',
    mfg_date: '08/2026',
    expiry_date: '07/2028',
    manufacturer_details: 'DermaHeal Formulations (Address & PIN Omitted)',
    consumer_care: 'care@dermaheal.example',
    country_of_origin: 'India',
    expected_qr_payload: `https://id.gs1.org/01/0${makeGs1Gtin13('890710550490')}/10/DH-50G-08?mrp=85.00`,
    ground_truth_status: 'NON-COMPLIANT',
    violation_reason:
      'Rule 6(1)(a): Complete street address and 6-digit PIN code missing; Rule 6(1)(e): Missing "Incl. of all taxes" wording.',
  },
];

function extractNumericMrp(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const match = raw.replace(/,/g, '').match(/(?:₹|rs\.?|inr|mrp)?\s*(\d+(?:\.\d{1,2})?)/i);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeQuantityToken(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw
    .toLowerCase()
    .replace(/net\s*(?:qty|quantity|wt|weight|vol|volume)\s*[:-]?\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const match = cleaned.match(/(\d+(?:\.\d+)?)\s*(kg|gms\.?|g|l|ltr|ml|n|nos|units?|tabs?)/i);
  if (!match) return cleaned;
  return `${match[1]} ${match[2].replace(/\.$/, '').toLowerCase()}`;
}

/**
 * Matches a live webcam / QR / AI Vision scan against the active Compliance Dataset.
 */
export function matchScanAgainstDataset(
  input: {
    skuGtin?: string | null;
    productName?: string | null;
    qrRawText?: string | null;
    declaredMrp?: string | null;
    declaredNetQuantity?: string | null;
    isLiveViolation?: boolean;
  },
  dataset: SyntheticDatasetRecord[]
): DatasetGroundTruthMatch {
  const targetGtin = normalizeGtin13(input.skuGtin);
  const targetQr = (input.qrRawText || '').trim();
  const targetName = (input.productName || '').trim().toLowerCase();

  let matchedRecord: SyntheticDatasetRecord | undefined;
  let matchBasis: DatasetGroundTruthMatch['matchBasis'] = 'NONE';

  // 1. Exact GTIN / SKU match
  if (targetGtin) {
    matchedRecord = dataset.find((r) => normalizeGtin13(r.sku_gtin) === targetGtin);
    if (matchedRecord) matchBasis = 'SKU_GTIN';
  }

  // 2. Exact QR payload match (or GTIN inside QR payload)
  if (!matchedRecord && targetQr) {
    matchedRecord = dataset.find((r) => r.expected_qr_payload.trim() === targetQr);
    if (matchedRecord) {
      matchBasis = 'QR_PAYLOAD';
    } else {
      const qrDigitsMatch = targetQr.match(/\b(\d{13,14})\b/);
      if (qrDigitsMatch) {
        const qrGtin = normalizeGtin13(qrDigitsMatch[1]);
        matchedRecord = dataset.find((r) => normalizeGtin13(r.sku_gtin) === qrGtin);
        if (matchedRecord) matchBasis = 'QR_PAYLOAD';
      }
    }
  }

  // 3. Product Name fuzzy/exact match
  if (!matchedRecord && targetName && targetName !== 'unidentified' && targetName.length >= 4) {
    matchedRecord = dataset.find((r) => {
      const recName = r.product_name.toLowerCase();
      return (
        recName === targetName ||
        recName.includes(targetName) ||
        targetName.includes(recName.replace(/\s*\([^)]*\)\s*/g, '').trim())
      );
    });
    if (matchedRecord) matchBasis = 'PRODUCT_NAME';
  }

  if (!matchedRecord) {
    return {
      matched: false,
      matchBasis: 'NONE',
      record: null,
      verdictStatus: 'UNREGISTERED',
      summary: 'No matching SKU, product name, or QR payload found in the active Compliance Dataset.',
      discrepancies: [],
    };
  }

  const discrepancies: string[] = [];

  if (matchedRecord.ground_truth_status === 'NON-COMPLIANT' && matchedRecord.violation_reason) {
    discrepancies.push(`Dataset ground-truth violation: ${matchedRecord.violation_reason}`);
  }

  const expectedMrpNum = extractNumericMrp(matchedRecord.mrp_declared);
  const scannedMrpNum = extractNumericMrp(input.declaredMrp);
  if (expectedMrpNum !== null && scannedMrpNum !== null && Math.abs(expectedMrpNum - scannedMrpNum) > 0.01) {
    discrepancies.push(
      `MRP mismatch: Scanned ₹${scannedMrpNum.toFixed(2)} violates registered dataset MRP ₹${expectedMrpNum.toFixed(2)}.`
    );
  }

  const expectedQtyNorm = normalizeQuantityToken(matchedRecord.net_quantity);
  const scannedQtyNorm = normalizeQuantityToken(input.declaredNetQuantity);
  if (expectedQtyNorm && scannedQtyNorm && expectedQtyNorm !== scannedQtyNorm) {
    discrepancies.push(
      `Net quantity mismatch: Scanned "${scannedQtyNorm}" vs dataset spec "${expectedQtyNorm}".`
    );
  }

  let verdictStatus: DatasetGroundTruthMatch['verdictStatus'];
  let summary: string;

  if (discrepancies.some((d) => d.includes('mismatch'))) {
    verdictStatus = 'SPEC_VIOLATION_DETECTED';
    summary = `Matched ${matchedRecord.product_id} (${matchedRecord.product_name}) via ${matchBasis}, but live label declarations violate registered dataset specs.`;
  } else if (matchedRecord.ground_truth_status === 'NON-COMPLIANT') {
    verdictStatus = 'MATCHES_DEFECTIVE_SPEC';
    summary = `Matched NON-COMPLIANT dataset record ${matchedRecord.product_id} (${matchedRecord.product_name}) via ${matchBasis}.`;
  } else if (input.isLiveViolation) {
    verdictStatus = 'SPEC_VIOLATION_DETECTED';
    discrepancies.push('Live label inspection flagged mandatory LM-PCR 2011 declaration violation against compliant dataset SKU.');
    summary = `Matched ${matchedRecord.product_id} (${matchedRecord.product_name}) via ${matchBasis}, but live scan detected label defects.`;
  } else {
    verdictStatus = 'MATCHES_COMPLIANT_SPEC';
    summary = `Verified against COMPLIANT dataset record ${matchedRecord.product_id} (${matchedRecord.product_name}) via ${matchBasis}.`;
  }

  return {
    matched: true,
    matchBasis,
    record: matchedRecord,
    verdictStatus,
    summary,
    discrepancies,
  };
}

function mapDatasetCategoryToInspectionCategory(
  rawCat: string
): InspectionRecord['category'] {
  const c = rawCat.toLowerCase();
  if (c.includes('food') || c.includes('beverage') || c.includes('tea') || c.includes('rice') || c.includes('flour') || c.includes('oil') || c.includes('biscuit') || c.includes('coffee') || c.includes('water')) {
    return 'Food & Beverage';
  }
  if (c.includes('cosmetic') || c.includes('personal') || c.includes('shampoo') || c.includes('soap')) {
    return 'Cosmetics & Personal Care';
  }
  if (c.includes('electronic')) return 'Electronics';
  if (c.includes('pharma') || c.includes('health')) return 'Pharmaceuticals & Health';
  if (c.includes('fmcg') || c.includes('household')) return 'Household Goods';
  if (c.includes('stationery') || c.includes('book')) return 'Stationery & Books';
  return 'General Merchandise';
}

/**
 * Converts any SyntheticDatasetRecord into a SimulatedPacketSpec so the gantry canvas
 * can render and evaluate it with a real scannable QR code during live demonstrations.
 */
export function syntheticRecordToConveyorSpec(
  record: SyntheticDatasetRecord
): SimulatedPacketSpec {
  const mrpNum = extractNumericMrp(record.mrp_declared);
  const qtyLower = record.net_quantity.toLowerCase();
  const qtyDigitsMatch = qtyLower.match(/(\d+(?:\.\d+)?)/);
  const qtyVal = qtyDigitsMatch ? Number(qtyDigitsMatch[1]) : 1;
  const uspStr =
    mrpNum && qtyVal > 0
      ? `USP: ₹ ${(mrpNum / qtyVal).toFixed(2)} / unit`
      : 'USP: Derived per unit';

  const isNonCompliant = record.ground_truth_status === 'NON-COMPLIANT';
  const reasonLower = (record.violation_reason || '').toLowerCase();

  const violations: SimulatedPacketSpec['violations'] = [];
  if (isNonCompliant) {
    if (reasonLower.includes('pin') || reasonLower.includes('address') || reasonLower.includes('manufacturer')) {
      violations.push({
        ruleCode: 'Rule 6(1)(a)',
        reason: record.violation_reason || 'Incomplete manufacturer / importer name, street address, or 6-digit PIN code.',
        implication: 'Section 36(1) penalty for defective packer/manufacturer declaration.',
      });
    }
    if (reasonLower.includes('gms') || reasonLower.includes('unit') || reasonLower.includes('quantity')) {
      violations.push({
        ruleCode: 'Rule 6(1)(c) & Rule 12',
        reason: record.violation_reason || 'Non-standard SI metric unit or missing net quantity declaration.',
        implication: 'Section 36(1) offence (non-standard metric unit representation).',
      });
    }
    if (reasonLower.includes('usp') || reasonLower.includes('unit sale price')) {
      violations.push({
        ruleCode: 'Rule 6(1)(da)',
        reason: 'Mandatory Unit Sale Price (₹ / unit) missing adjacent to MRP.',
        implication: 'Breach of G.S.R. 779(E) USP declaration mandate under Section 36(1).',
      });
    }
    if (reasonLower.includes('month') || reasonLower.includes('date') || reasonLower.includes('expiry')) {
      violations.push({
        ruleCode: 'Rule 6(1)(d)',
        reason: record.violation_reason || 'Month and year of manufacture/packing or expiry omitted.',
        implication: 'Contravention of Rule 6(1)(d) date marking requirement.',
      });
    }
    if (
      reasonLower.includes('mrp') ||
      reasonLower.includes('tax') ||
      reasonLower.includes('sticker')
    ) {
      violations.push({
        ruleCode: 'Rule 6(1)(e)',
        reason: record.violation_reason || 'Defective MRP declaration or missing "Incl. of all taxes" wording.',
        implication: 'Section 18 / Rule 18(2) & Rule 6(1)(e) enforcement notice.',
      });
    }
    if (reasonLower.includes('care') || reasonLower.includes('email') || reasonLower.includes('phone')) {
      violations.push({
        ruleCode: 'Rule 6(1)(f)',
        reason: record.violation_reason || 'Consumer care contact phone or email omitted.',
        implication: 'Contravention of Rule 6(1)(f) grievance redressal disclosure.',
      });
    }
    if (reasonLower.includes('origin')) {
      violations.push({
        ruleCode: 'Rule 6(1)(g)',
        reason: record.violation_reason || 'Country of origin missing on package declaration.',
        implication: 'Contravention of Rule 6(1)(g) origin disclosure mandate.',
      });
    }
    if (violations.length === 0) {
      violations.push({
        ruleCode: 'Rule 6(1)(e)',
        reason: record.violation_reason || 'Dataset ground-truth non-compliance flagged.',
        implication: 'Section 36(1) Legal Metrology (Packaged Commodities) Rules, 2011 violation.',
      });
    }
  }

  const qrBatchMatch = record.expected_qr_payload.match(/\/10\/([^/?#]+)/);
  const batchNumber = qrBatchMatch ? decodeURIComponent(qrBatchMatch[1]) : `${record.product_id}-B1`;

  return {
    id: record.product_id,
    productName: record.product_name,
    brandName: record.manufacturer_details.split(',')[0] || record.product_name,
    category: mapDatasetCategoryToInspectionCategory(record.category),
    batchNumber,
    barcode: record.sku_gtin,
    expectedQrPayload: record.expected_qr_payload,
    mrpText: `MRP ${record.mrp_declared}`,
    uspText: reasonLower.includes('usp') ? '[MISSING USP]' : uspStr,
    netQtyText: `Net Quantity: ${record.net_quantity || '[MISSING]'}`,
    mfgDateText: `Mfg: ${record.mfg_date || '[MISSING]'} | Exp: ${record.expiry_date || 'N/A'}`,
    manufacturerText: `Mfd by: ${record.manufacturer_details || '[MISSING]'}`,
    consumerCareText: record.consumer_care || '[MISSING CONSUMER CARE]',
    originText: `Country of Origin: ${record.country_of_origin || '[MISSING]'}`,
    fontMm: reasonLower.includes('font') ? 1.4 : 4.2,
    minFontMm: 2.0,
    isNonCompliant,
    violations,
    opticalAnomaly: null,
    boxColor: isNonCompliant ? '#fff1f2' : '#ecfdf5',
    accentColor: isNonCompliant ? '#be123c' : '#047857',
  };
}
