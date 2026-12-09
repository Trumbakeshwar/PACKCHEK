export type ComplianceStatus = 'COMPLIANT' | 'NON_COMPLIANT' | 'WARNING' | 'NOT_APPLICABLE' | 'NOT_VERIFIABLE';

export type OverallVerdict = 'COMPLIANT' | 'MINOR_NON_COMPLIANCE' | 'SERIOUS_VIOLATION' | 'INCOMPLETE';

export type InspectionSource = 'GEMINI' | 'SAMPLE_DEMO' | 'MANUAL' | 'FALLBACK_HEURISTIC';

export type ScanSourceMode = 'vision' | 'ocr-fallback' | 'heuristic-fallback';

export type ScanQualityStatus = 'ok' | 'low-res' | 'blur-or-glare' | 'low-text';

export interface ImageTelemetry {
  width: number | null;
  height: number | null;
  byteSize: number;
  bytesPerPixel: number | null;
  mimeType: string;
}

export interface ScanValidationSummary {
  verdict: OverallVerdict;
  complianceScore: number | null;
  packagingScore: number | null;
  verifiedFieldsCount: number;
  missingFieldsCount: number;
  missingRequiredRules: string[];
  violationsCount: number;
  warningsCount: number;
}

export type EnforcementStatus = 'PENDING_REVIEW' | 'NOTICE_ISSUED' | 'HEARING_SCHEDULED' | 'COMPOUNDED' | 'CLOSED';

export interface BoundingBox {
  top: number;    // % from top (0-100)
  left: number;   // % from left (0-100)
  width: number;  // % width (0-100)
  height: number; // % height (0-100)
}

export interface DeclarationItem {
  id: string;
  ruleCode: string; // e.g. "Rule 6(1)(a)"
  ruleTitle: string; // e.g. "Name & Complete Address of Manufacturer"
  requiredByLaw: string;
  extractedText: string | null;
  isDetected: boolean;
  status: ComplianceStatus;
  fontSizeMmEstimated?: number | null;
  minFontSizeRequiredMm?: number | null;
  fontCompliant: boolean;
  legibilityScore: number; // 0 - 100
  violationReason?: string;
  legalImplication?: string;
  boundingBox?: BoundingBox | null;
}

export interface FlaggedIngredient {
  name: string;
  category: 'BANNED_SUBSTANCE' | 'RESTRICTED_ADDITIVE' | 'DECEPTIVE_ADULTERANT' | 'MISSING_ALLERGEN' | 'MISLABELED';
  whyIllegal: string; // Specific legal and toxicological reason why this ingredient makes the product illegal
  statutoryViolation: string; // e.g., "Section 36(2) Legal Metrology Act & FSSAI Banned Additives Schedule"
  fineInr: number; // Exact statutory fine imposed for this specific ingredient
  severity: 'CRITICAL' | 'HIGH' | 'MODERATE';
  remediationSuggestion: string; // Actionable recommendation to reformulate legally
}

export interface IngredientAnalysis {
  declaredIngredients: string[];
  hasIllegalOrBannedIngredient: boolean;
  ingredientOnlyVerdict: 'LEGAL' | 'ILLEGAL' | 'RESTRICTED' | 'UNVERIFIED' | 'NOT_APPLICABLE';
  flaggedIngredients: FlaggedIngredient[];
  ingredientLegalityScore: number; // 0 - 100 based strictly on ingredients
  totalIngredientFineInr: number; // Total fine calculated solely on ingredients
  legalVerdictSummary: string; // Executive statement on why the product is illegal based strictly on ingredients
  actionableSuggestions: string[]; // Specific suggestions to fix the formulation
  allergenCompliance: boolean;
  vegNonVegLogoDetected: boolean;
  detectedAllergens?: string[];
  fssaiNumber?: string | null;
  fssaiFormatValid?: boolean;
  nutritionHighlights?: string[];
}

export interface GstVerificationResult {
  detectedOnLabel: boolean;
  gstin: string | null;
  checksumValid: boolean;
  stateCode: string | null;
  stateName: string | null;
  pan: string | null;
  entityType: string | null;
  verificationStatus:
    | 'VERIFIED'
    | 'VERIFIED_INACTIVE'
    | 'ACTIVE_CHECKSUM_ONLY'
    | 'INVALID_FORMAT'
    | 'INVALID_CHECKSUM'
    | 'NOT_PRINTED_ON_PACK_FACE';
  providerStatus: 'VERIFIED' | 'NOT_FOUND' | 'NOT_CONFIGURED' | 'ERROR';
  legalName?: string | null;
  tradeName?: string | null;
  registrationStatus?: string | null;
  taxpayerType?: string | null;
  legalNameMatchesBrand?: boolean | null;
  provider?: string | null;
  cached?: boolean;
  summary: string;
  verifiedAt: string;
}

export interface BarcodeAnalysis {
  code: string;
  format: string; // e.g., 'EAN-13', 'UPC-A', 'CODE-128', 'QR_CODE'
  isValidChecksum: boolean;
  gs1Country: string; // e.g. "India (GS1 Prefix 890)"
  isGs1India: boolean;
  registeredManufacturer?: string;
  mismatchWithLabelBrand: boolean;
  rawConfidence: number;
}

export interface InspectionRecord {
  id: string;
  inspectionDate: string; // ISO string
  inspectorId: string;
  inspectorName: string;
  jurisdiction: string;
  productName: string;
  brandName: string;
  category:
    | 'Food & Beverage'
    | 'Cosmetics & Personal Care'
    | 'Electronics'
    | 'Household Goods'
    | 'Pharmaceuticals & Health'
    | 'Stationery & Books'
    | 'General Merchandise'
    | 'Unidentified';
  batchNumber?: string;
  barcode?: string;
  barcodeDetails?: BarcodeAnalysis;
  ingredientAnalysis?: IngredientAnalysis;
  gstAnalysis?: GstVerificationResult;
  fssaiLicense?: string | null;
  fssaiValid?: boolean;
  detectedAllergens?: string[];
  nutritionHighlights?: string[];
  visionStatus?: 'OK' | 'RATE_LIMITED_VISION' | 'TIMEOUT' | 'UNCONFIGURED' | 'ERROR';
  retryAfterMs?: number | null;
  imageUrl: string;
  declarations: DeclarationItem[];
  complianceScore: number | null; // 0 - 100, or null when INCOMPLETE / NOT_VERIFIABLE
  packagingScore?: number | null; // 0 - 100 packaging-only score, or null when INCOMPLETE
  verdict: OverallVerdict;
  enforcementStatus: EnforcementStatus;
  violationsCount: number;
  warningsCount: number;
  potentialFineInr: number;
  applicableSections: string[]; // e.g. ["Section 18", "Section 36(1)"]
  inspectorNotes?: string;
  aiSuggestions?: string[]; // Non-authoritative advisory suggestions extracted by AI
  missingRequiredRules?: string[]; // Mandatory Rule 6 declarations missing or unreadable
  source: InspectionSource;
  sourceMode?: ScanSourceMode;
  qualityStatus?: ScanQualityStatus;
  qualityHints?: string[];
  fallbackReason?: string | null;
  rawText?: string | null;
  frameFingerprint?: string | null;
  imageTelemetry?: ImageTelemetry;
  validationResult?: ScanValidationSummary;
  modelName: string | null;
  analysedAt: string; // ISO string
  confidence: number | null; // 0 - 100, or null for non-AI / unverified
  imageRef: string;
  rulesVersionApplied?: string; // Dynamic ruleset version active at time of audit
  rulesSyncedAtApplied?: string; // ISO timestamp of regulatory rules dataset
  appliedGazetteCitations?: string[];
  statutoryAuditSummary?: string;
  noticeDetails?: {
    noticeNumber: string;
    issuedDate: string;
    recipientName: string;
    recipientAddress: string;
    recipientEmail?: string;
    replyDeadlineDate: string;
    officerDesignation: string;
    dispatchStatus: 'SENT' | 'DRAFT' | 'ACKNOWLEDGED' | 'PENDING_EXTERNAL_DISPATCH' | 'FAILED';
    emailMessageId?: string;
    emailError?: string;
  };
}

export interface ScanRequest {
  image: string; // base64 or URL
  productNameHint?: string;
  categoryHint?: string;
  locationHint?: string;
  ocrText?: string;
  clientBarcode?: string;
  frameFingerprint?: string;
  opticalMetrics?: {
    brightnessMean?: number;
    contrastStdDev?: number;
    sharpnessScore?: number;
    glarePercent?: number;
    motionBlurRisk?: boolean;
  };
}

export interface ScanResponse {
  success: boolean;
  inspection: InspectionRecord;
  sourceMode?: ScanSourceMode;
  qualityStatus?: ScanQualityStatus;
  qualityHints?: string[];
  fallbackReason?: string | null;
  visionStatus?: 'OK' | 'RATE_LIMITED_VISION' | 'TIMEOUT' | 'UNCONFIGURED' | 'ERROR';
  retryAfterMs?: number | null;
  gstAnalysis?: GstVerificationResult;
  rawText?: string | null;
  frameFingerprint?: string | null;
  imageTelemetry?: ImageTelemetry;
  validationResult?: ScanValidationSummary;
  fallbackNotice?: string;
  error?: string;
}

export interface ScanErrorResponse {
  status: 'ANALYSIS_FAILED';
  reason: string;
  error?: string;
}

export interface RuleReference {
  code: string;
  title: string;
  description: string;
  mandatoryRequirements: string[];
  commonViolations: string[];
  penaltyProvision: string;
  amendmentReference: string;
  effectiveDate: string;
  lastUpdated: string;
  statutorySection: string;
  eCommerceApplicable?: boolean;
  isAmendedRecently?: boolean;
  sourceUrl?: string;
}

export interface FontSizeScheduleRow {
  netQuantityRange: string;
  pdpAreaRange: string;
  minPrintedHeightMm: number;
  minMouldedHeightMm: number;
}

export interface PenaltyScheduleItem {
  offenceCode: string;
  provision: string;
  description: string;
  firstOffenceFineInr: number;
  secondOffenceFineInr: number;
  subsequentPenalty: string;
  compoundingEligible: boolean;
  janVishwasUpdate: string;
}

export interface ProhibitedIngredientRule {
  id: string;
  name: string;
  keywords: string[];
  requiredContextKeywords?: string[];
  requiredCategoryMatch?: string;
  category: FlaggedIngredient['category'];
  whyIllegal: string;
  statutoryViolation: string;
  fineInr: number;
  severity: FlaggedIngredient['severity'];
  remediationSuggestion: string;
  amendmentReference: string;
  active: boolean;
}

export interface GazetteNotification {
  id: string;
  gazetteNumber: string;
  title: string;
  authority: string;
  publishedDate: string;
  effectiveDate: string;
  summary: string;
  affectedRules: string[];
  sourceUrl?: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface DynamicRulesDataset {
  version: string;
  lastSyncedAt: string;
  syncStatus: 'BASELINE' | 'SYNCHRONIZED' | 'MANUAL_AMENDMENT';
  syncAuthorityNote: string;
  rules: RuleReference[];
  fontSizeTable: FontSizeScheduleRow[];
  penaltySchedule: PenaltyScheduleItem[];
  prohibitedIngredients: ProhibitedIngredientRule[];
  gazetteNotifications: GazetteNotification[];
  groundingSources: GroundingSource[];
}

export type ActivityEventType = 'SCAN' | 'STATUS_UPDATE' | 'NOTICE_ISSUED' | 'RULES_UPDATED';

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  timestamp: string; // ISO string
  inspectionId: string;
  productName: string;
  brandName: string;
  actor: string;
  title: string;
  description: string;
  verdict?: OverallVerdict;
  complianceScore?: number | null;
  previousStatus?: EnforcementStatus;
  newStatus?: EnforcementStatus;
  fineInr?: number;
}

export interface Gs1RegisteredSpec {
  gtin: string;
  gs1CompanyPrefix: string;
  gs1LicenseeName: string;
  gs1Country: string;
  isGs1India: boolean;
  gs1Status: 'ACTIVE_VERIFIED' | 'PROVISIONAL' | 'SUSPENDED' | 'UNREGISTERED';
  gs1DigitalLinkUrl: string;
  registeredProductName: string;
  registeredBrand: string;
  registeredCategory: InspectionRecord['category'];
  registeredNetQuantity: string;
  registeredMrpInr: number;
  registeredCountryOfOrigin: string;
  registeredManufacturerAddress: string;
  lastVerifiedAt: string;
}

export interface Gs1FieldComparison {
  field:
    | 'Product Name'
    | 'Manufacturer / Brand'
    | 'Net Quantity'
    | 'MRP (Inclusive of Taxes)'
    | 'Country of Origin'
    | 'Category';
  declaredValue: string;
  registeredValue: string;
  status: 'MATCHED' | 'MISMATCH' | 'MISSING_ON_LABEL' | 'NOT_IN_REGISTRY';
  note: string;
}

export interface Gs1ParsedMetadata {
  gtin?: string;
  batch?: string;
  expDate?: string;
  mfgDate?: string;
  mrp?: string;
  serial?: string;
  digitalLinkUrl?: string;
}

export interface Gs1ValidationResult {
  rawInput: string;
  extractedGtin: string;
  symbology:
    | 'EAN-13'
    | 'EAN-8'
    | 'UPC-A'
    | 'GTIN-14'
    | 'QR_GS1_DIGITAL_LINK'
    | 'QR_STRUCTURED'
    | 'CODE-128'
    | 'UNKNOWN';
  parsedQrMetadata?: Gs1ParsedMetadata;
  checksumValid: boolean;
  expectedCheckDigit: number | null;
  actualCheckDigit: number | null;
  gs1Country: string;
  isGs1India: boolean;
  registrationFound: boolean;
  registeredSpec?: Gs1RegisteredSpec;
  matchedInspectionIds: string[];
  alignmentStatus:
    | 'ALIGNED'
    | 'SPEC_MISMATCH'
    | 'REGISTERED_NO_LABEL'
    | 'UNREGISTERED_GTIN'
    | 'INVALID_CHECKSUM';
  alignmentScore: number;
  comparisons: Gs1FieldComparison[];
  summary: string;
  verifiedAt: string;
  externalRegistryStatus?: 'VERIFIED' | 'NOT_FOUND' | 'NOT_CONFIGURED' | 'ERROR';
  externalRegistryNote?: string;
  registrySource?: 'EXTERNAL_GS1_API' | 'SAMPLE_CATALOG' | 'NONE';
}

export type SyntheticGroundTruthStatus = 'COMPLIANT' | 'NON-COMPLIANT';

export interface SyntheticDatasetRecord {
  product_id: string;
  sku_gtin: string;
  product_name: string;
  category: string;
  mrp_declared: string;
  net_quantity: string;
  mfg_date: string;
  expiry_date: string;
  manufacturer_details: string;
  consumer_care: string;
  country_of_origin: string;
  expected_qr_payload: string;
  ground_truth_status: SyntheticGroundTruthStatus;
  violation_reason: string;
}

export interface DatasetGroundTruthMatch {
  matched: boolean;
  matchBasis: 'SKU_GTIN' | 'QR_PAYLOAD' | 'PRODUCT_NAME' | 'NONE';
  record: SyntheticDatasetRecord | null;
  verdictStatus:
    | 'MATCHES_COMPLIANT_SPEC'
    | 'MATCHES_DEFECTIVE_SPEC'
    | 'SPEC_VIOLATION_DETECTED'
    | 'UNREGISTERED';
  summary: string;
  discrepancies: string[];
}


