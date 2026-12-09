import { z } from 'zod';
import {
  ComplianceStatus,
  DeclarationItem,
  DynamicRulesDataset,
  FlaggedIngredient,
  IngredientAnalysis,
  OverallVerdict,
} from '../types/metrology';

export const ALLOWED_CATEGORIES = [
  'Food & Beverage',
  'Cosmetics & Personal Care',
  'Electronics',
  'Household Goods',
  'Pharmaceuticals & Health',
  'Stationery & Books',
  'General Merchandise',
  'Unidentified',
] as const;

export const CONSUMABLE_INGREDIENT_CATEGORIES = [
  'Food & Beverage',
  'Cosmetics & Personal Care',
  'Pharmaceuticals & Health',
] as const;

export function isConsumableIngredientCategory(category: string | null | undefined): boolean {
  if (!category) return false;
  return (CONSUMABLE_INGREDIENT_CATEGORIES as readonly string[]).includes(category);
}

export function inferCategoryFromOcrText(
  rawText: string | null | undefined,
  productNameHint?: string | null
): (typeof ALLOWED_CATEGORIES)[number] {
  const combined = `${productNameHint || ''} ${rawText || ''}`.trim();
  const compactLen = combined.replace(/\s+/g, '').length;
  if (compactLen < 6) {
    return 'Unidentified';
  }

  const lower = combined.toLowerCase();

  if (
    /\b(notebook|exercise\s*book|long\s*book|spiral\s*pad|ruled|unruled|classmate|navneet|stationery|stationary|ball\s*pen|gel\s*pen|pencil|eraser|sharpener|register|diary|journal|loose\s*leaf|a4\s*paper|ream|copier\s*paper|gsm\s*paper|172\s*pages|180\s*pages|200\s*pages|pages\b)\b/i.test(
      lower
    )
  ) {
    return 'Stationery & Books';
  }

  const hasStrongFoodSignals =
    /\b(fssai|lic\.?\s*no\.?\s*\d{14}|nutritional|nutrition(?:\s+(?:info(?:rmation)?|facts|panel))?|serving\s*size|per\s*serve|%\s*rda|energy\s*\(?kcal|protein|carbohydrate|total\s*sugars|trans\s*fat|saturated\s*fat|dietary\s*fib(?:re|er)|allergen|contains\s+(?:wheat|milk|soy|soya|nuts)|refined\s*wheat\s*flour|maida|noodles|masala|biscuit|biscuits|cookies|cookie|crackers|rusk|wafer|good\s*day|marie|bourbon|chips|namkeen|snack|snacks|milk\s*solids|invert\s*sugar|wheat\s*flour|palm\s*oil|edible\s*(?:vegetable\s*)?oil|cashew|raising\s*agents|emulsifier|veg\b|non-veg|best\s*before|maggi|nestle|britannia|parle|sunfeast|mondelez|cadbury|haldiram|amul|dabur|mtr)\b/i.test(
      lower
    );

  if (hasStrongFoodSignals) {
    return 'Food & Beverage';
  }

  if (
    /\b(shampoo|conditioner|lotion|moisturizer|face\s*wash|body\s*wash|cosmetic|sunscreen|serum|lip\s*balm|soap|deodorant|perfume|aqua|paraben|glycerin)\b/i.test(
      lower
    )
  ) {
    return 'Cosmetics & Personal Care';
  }

  if (
    /\b(tablet|tablets|capsule|capsules|cough\s*syrup|medicinal\s*syrup|oral\s*syrup|herbal\s*syrup|pharma|dosage|medicine|paracetamol|ibuprofen|rx\b|ip\s*\d|ointment|antiseptic)\b/i.test(
      lower
    )
  ) {
    return 'Pharmaceuticals & Health';
  }

  if (
    /\b(charger|adapter|power\s*bank|usb|hdmi|cable|earphone|headphone|speaker|bluetooth|keyboard|mouse|led\s*bulb|electronics|appliance|watt|volts|mah|hz\b|bis\s*r-?\d)\b/i.test(
      lower
    )
  ) {
    return 'Electronics';
  }

  if (
    /\b(detergent|dishwash|floor\s*cleaner|toilet\s*cleaner|broom|mop|scrubber|household|utensil|container|storage\s*box)\b/i.test(
      lower
    )
  ) {
    return 'Household Goods';
  }

  if (
    /\b(ingredients|beverage|tea|coffee|milk|juice|honey|sugar|almond|chocolate)\b/i.test(lower) ||
    (/\b\d+(?:\.\d+)?\s*(?:g|kg|ml|l)\b/i.test(lower) &&
      /\b(kcal|flour|sugar|salt|butter|oil|spices|fat|sodium|pack|packs)\b/i.test(lower))
  ) {
    return 'Food & Beverage';
  }

  return 'General Merchandise';
}

export const BoundingBoxSchema = z.object({
  top: z.preprocess((val) => (typeof val === 'number' ? Math.max(0, Math.min(100, val)) : val), z.number()),
  left: z.preprocess((val) => (typeof val === 'number' ? Math.max(0, Math.min(100, val)) : val), z.number()),
  width: z.preprocess((val) => (typeof val === 'number' ? Math.max(0, Math.min(100, val)) : val), z.number()),
  height: z.preprocess((val) => (typeof val === 'number' ? Math.max(0, Math.min(100, val)) : val), z.number()),
});



export const GeminiDeclarationExtractionSchema = z.object({
  id: z.string().min(1).optional(),
  ruleCode: z.string().min(1),
  ruleTitle: z.string().min(1),
  requiredByLaw: z.string().optional(),
  extractedText: z.string().nullable(),
  isDetected: z.boolean(),
  fontSizeMmEstimated: z.number().min(0).max(50).nullable().optional(),
  minFontSizeRequiredMm: z.number().min(0).max(50).nullable().optional(),
  legibilityScore: z.number().min(0).max(100).nullable().optional(),
  boundingBox: BoundingBoxSchema.nullable().optional(),
  observations: z.string().nullable().optional(),
});

export const GeminiScanExtractionSchema = z.object({
  productName: z.string().trim().min(1, 'productName must be non-empty'),
  brandName: z.string().trim().nullable().optional().default(null),
  category: z.preprocess((val) => {
    if (typeof val === 'string') {
      const match = (ALLOWED_CATEGORIES as readonly string[]).find(
        (c) => c.toLowerCase() === val.toLowerCase() || c.toLowerCase().includes(val.toLowerCase()) || val.toLowerCase().includes(c.toLowerCase())
      );
      if (match) return match;
    }
    return val;
  }, z.enum(ALLOWED_CATEGORIES).nullable().optional().default(null)),
  batchNumber: z.string().trim().nullable().optional().default(null),
  barcode: z.string().trim().nullable().optional().default(null),
  confidence: z.number().min(0).max(100).nullable().optional().default(null),
  declaredIngredients: z.array(z.string().trim().min(1)).optional().default([]),
  rawText: z.string().nullable().optional().default(null),
  declarations: z.array(GeminiDeclarationExtractionSchema),
  aiSuggestions: z.array(z.string().trim().min(1)).optional().default([]),
  inspectorSummary: z.string().trim().nullable().optional().default(null),
});

export type GeminiScanExtraction = z.infer<typeof GeminiScanExtractionSchema>;

export const REQUIRED_DECLARATION_RULES: ReadonlyArray<{
  key: string;
  ruleCode: string;
  label: string;
}> = [
  { key: '6(1)(a)', ruleCode: 'Rule 6(1)(a)', label: 'Rule 6(1)(a) — Manufacturer / Packer / Importer' },
  { key: '6(1)(b)', ruleCode: 'Rule 6(1)(b)', label: 'Rule 6(1)(b) — Generic / Common Name' },
  { key: '6(1)(c)', ruleCode: 'Rule 6(1)(c)', label: 'Rule 6(1)(c) & Rule 12 — Net Quantity' },
  { key: '6(1)(d)', ruleCode: 'Rule 6(1)(d)', label: 'Rule 6(1)(d) — Date of Manufacture / Packing' },
  { key: '6(1)(e)', ruleCode: 'Rule 6(1)(e)', label: 'Rule 6(1)(e) — Maximum Retail Price (MRP)' },
  { key: '6(1)(f)', ruleCode: 'Rule 6(1)(f)', label: 'Rule 6(1)(f) — Consumer Care Details' },
];

const PLACEHOLDER_TEXT_PATTERNS = [
  /^\[?not\s+detected/i,
  /^\[?missing/i,
  /^not[_\s-]?verifiable$/i,
  /^unreadable$/i,
  /^n\/?a$/i,
  /^none$/i,
  /^null$/i,
];

export function isExtractedTextPresent(text: string | null | undefined): boolean {
  if (typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_TEXT_PATTERNS.some((re) => re.test(trimmed));
}

export function getActivePenaltyFine(
  rulesDataset: DynamicRulesDataset,
  offenceCode: string,
  fallbackInr: number
): number {
  const match = rulesDataset.penaltySchedule.find((p) => p.offenceCode === offenceCode);
  return match ? match.firstOffenceFineInr : fallbackInr;
}

export function evaluateDeclarationDeterministically(
  rawDecl: {
    id?: string;
    ruleCode: string;
    ruleTitle: string;
    requiredByLaw?: string;
    extractedText: string | null;
    isDetected: boolean;
    fontSizeMmEstimated?: number | null;
    minFontSizeRequiredMm?: number | null;
    legibilityScore?: number | null;
    boundingBox?: DeclarationItem['boundingBox'];
    fontCompliant?: boolean;
  },
  index: number
): DeclarationItem {
  const textPresent = isExtractedTextPresent(rawDecl.extractedText);
  const id = rawDecl.id || `dec-${index + 1}`;
  const minFont =
    typeof rawDecl.minFontSizeRequiredMm === 'number' ? rawDecl.minFontSizeRequiredMm : null;
  const estFont =
    typeof rawDecl.fontSizeMmEstimated === 'number' ? rawDecl.fontSizeMmEstimated : null;

  if (!rawDecl.isDetected || !textPresent) {
    return {
      id,
      ruleCode: rawDecl.ruleCode,
      ruleTitle: rawDecl.ruleTitle,
      requiredByLaw: rawDecl.requiredByLaw || `Mandatory declaration under ${rawDecl.ruleCode}`,
      extractedText: rawDecl.extractedText ?? null,
      isDetected: false,
      status: 'NOT_VERIFIABLE',
      fontSizeMmEstimated: estFont,
      minFontSizeRequiredMm: minFont,
      fontCompliant: false,
      legibilityScore: 0,
      violationReason: `${rawDecl.ruleTitle} was not detected or could not be extracted from the image.`,
      boundingBox: rawDecl.boundingBox ?? null,
    };
  }

  const text = (rawDecl.extractedText as string).trim();
  const normalizedSpaceText = text.replace(/\s+/g, ' ').trim();
  const lower = normalizedSpaceText.toLowerCase();
  const code = rawDecl.ruleCode.toLowerCase();

  let status: ComplianceStatus = 'COMPLIANT';
  let violationReason: string | undefined;
  let legalImplication: string | undefined;

  if (code.includes('6(1)(c)') || code.includes('rule 12')) {
    if (/\b(gms|kgs|mls|ltrs|grammes|grams|gm)\b\.?/i.test(normalizedSpaceText)) {
      status = 'NON_COMPLIANT';
      violationReason =
        'Illegal use of non-standard symbol ("gms"/"kgs"/"mls") instead of mandatory SI unit ("g", "kg", "ml", "l") under Rule 12.';
      legalImplication = 'Offence under Section 36(1) for non-standard quantity declaration.';
    } else if (!/\d+(?:\.\d+)?\s*(?:g|kg|ml|l|ltr|n|u|cm|m|pcs|pieces|nos|units)\b\.?/i.test(normalizedSpaceText)) {
      status = 'WARNING';
      violationReason =
        'Numeric value or standard SI unit symbol (g, kg, ml, l, N) not clearly formatted.';
    }
  } else if (code.includes('6(1)(e)')) {
    const hasSticker = /pasted|sticker|overprint|tamper/i.test(lower);
    const hasPrice =
      /(?:₹|rs\.?|r\.s\.?|inr|1nr|i\.n\.r\.?|m\.?r\.?p\.?)\s*[:\/-]?\s*\d+(?:[.,]\d{1,2})?/i.test(
        normalizedSpaceText
      ) || /\b\d+(?:\.\d{1,2})?\s*\/-\b/.test(normalizedSpaceText);
    const hasInclusive =
      /incl(?:usive)?\.?\s*(?:of)?\s*all\s*tax(?:es)?/i.test(lower);

    if (hasSticker) {
      status = 'NON_COMPLIANT';
      violationReason =
        'Overpricing sticker or altered MRP detected — strictly prohibited under Rule 18(2) & Section 18.';
      legalImplication = 'Punishable under Section 36(1) and Consumer Protection provisions.';
    } else if (!hasPrice) {
      status = 'NON_COMPLIANT';
      violationReason = 'Valid MRP numeric rate in ₹ is missing.';
      legalImplication = 'Offence under Section 36(1) for missing MRP declaration.';
    } else if (!hasInclusive) {
      status = 'WARNING';
      violationReason = 'Phrase "(inclusive of all taxes)" is missing or abbreviated improperly.';
    }
  } else if (code.includes('6(1)(da)')) {
    if (
      !/(?:₹|rs\.?|inr|1nr)\s*[\d.]+\s*\/\s*(?:g|kg|ml|l|piece|unit|n)/i.test(normalizedSpaceText)
    ) {
      status = 'WARNING';
      violationReason =
        'Unit Sale Price should follow format "₹ xx.xx / g" or "₹ xx.xx / kg" rounded to 2 decimal places.';
    }
  } else if (code.includes('6(1)(d)')) {
    const hasStructuredDate =
      /(?:\b\d{1,2}[\/\-.])?(?:0?[1-9]|1[0-2])[\/\-.](?:20)?\d{2}\b/.test(normalizedSpaceText) ||
      /(?:\b\d{1,2}[\s,-]+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,-]*(?:20)?\d{2}\b/i.test(
        normalizedSpaceText
      ) ||
      /(?:best\s*before|use\s*by)\s+\d+\s*(?:months?|days?|years?|m\b)/i.test(normalizedSpaceText);
    if (!hasStructuredDate) {
      status = 'WARNING';
      violationReason = 'Month and Year (MM/YYYY or DD/MM/YY) of manufacture/packing/best-before is unclear.';
    }
  } else if (code.includes('6(1)(f)')) {
    const hasEmail = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(normalizedSpaceText);
    const hasPhone =
      /(?:\+91[-\s]?)?(?:1800[-\s]?\d{2,4}[-\s]?\d{3,5}|0\d{2,4}[-\s]?\d{5,8}|[6-9]\d{4}[-\s]?\d{5}|\d{4,5}[-\s]?\d{4,6})/i.test(
        normalizedSpaceText
      );
    if (!hasEmail || !hasPhone) {
      status = 'NON_COMPLIANT';
      violationReason = !hasEmail
        ? 'Active consumer care email address is missing as required under Rule 6(1)(f).'
        : 'Toll-free or consumer care telephone number is missing.';
      legalImplication = 'Violation of Rule 6(1)(f) consumer redressal declaration.';
    }
  } else if (code.includes('6(1)(a)')) {
    const hasPin = /\b\d{3}\s?\d{3}\b/.test(normalizedSpaceText);
    if (normalizedSpaceText.length < 15 && !hasPin) {
      status = 'NON_COMPLIANT';
      violationReason =
        'Incomplete manufacturer/importer address: premises details and 6-digit PIN code missing under Rule 6(1)(a) & Rule 10.';
      legalImplication = 'Offence under Section 36(1).';
    } else if (!hasPin) {
      status = 'WARNING';
      violationReason =
        'Complete physical premises address with 6-digit Indian PIN code is recommended under Rule 6(1)(a) & Rule 10.';
    }
  } else if (code.includes('6(1)(g)')) {
    if (normalizedSpaceText.length < 4) {
      status = 'NON_COMPLIANT';
      violationReason = 'Country of Origin must be explicitly stated.';
    }
  }

  let fontCompliant = rawDecl.fontCompliant ?? true;
  if (estFont !== null && minFont !== null && estFont > 0 && estFont < minFont) {
    fontCompliant = false;
    if (status === 'COMPLIANT') {
      status = 'WARNING';
      violationReason = `Estimated font height (${estFont} mm) is below required minimum (${minFont} mm) under Rule 7 & Schedule II.`;
    }
  }

  const legibilityScore =
    typeof rawDecl.legibilityScore === 'number'
      ? Math.round(rawDecl.legibilityScore)
      : status === 'COMPLIANT'
      ? 90
      : status === 'WARNING'
      ? 72
      : 45;

  return {
    id,
    ruleCode: rawDecl.ruleCode,
    ruleTitle: rawDecl.ruleTitle,
    requiredByLaw: rawDecl.requiredByLaw || `Mandatory declaration under ${rawDecl.ruleCode}`,
    extractedText: text,
    isDetected: true,
    status,
    fontSizeMmEstimated: estFont,
    minFontSizeRequiredMm: minFont,
    fontCompliant,
    legibilityScore,
    violationReason,
    legalImplication,
    boundingBox: rawDecl.boundingBox ?? null,
  };
}

export function extractFssaiLicenseFromText(rawText: string | null | undefined): {
  fssaiNumber: string | null;
  fssaiFormatValid: boolean;
} {
  if (!rawText) return { fssaiNumber: null, fssaiFormatValid: false };
  const match = rawText.match(
    /(?:fssai\s*(?:lic\.?\s*(?:no\.?)?)?|lic\.?\s*no\.?)\s*[:\-#]?\s*(\d{14})\b/i
  );
  const fssaiNumber = match ? match[1] : null;
  const fssaiFormatValid = Boolean(fssaiNumber && /^[12]\d{13}$/.test(fssaiNumber));
  return { fssaiNumber, fssaiFormatValid };
}

export function extractAllergensFromIngredientsAndText(
  declaredIngredients: string[],
  rawText?: string | null
): string[] {
  const combined = `${declaredIngredients.join(' ')} ${rawText || ''}`.toLowerCase();
  const allergens: Array<{ label: string; pattern: RegExp }> = [
    { label: 'Wheat / Gluten', pattern: /\b(wheat|maida|refined\s*wheat\s*flour|gluten|atta|barley|rye)\b/i },
    { label: 'Milk / Dairy', pattern: /\b(milk|milk\s*solids|skim\s*milk|butter|lactose|whey|casein|ghee|cheese|paneer)\b/i },
    { label: 'Soy / Soya', pattern: /\b(soy|soya|soybean|soy\s*lecithin|322\(i\))\b/i },
    { label: 'Tree Nuts', pattern: /\b(cashew|almond|pistachio|walnut|hazelnut|pecan|tree\s*nuts?)\b/i },
    { label: 'Peanut', pattern: /\b(peanut|peanuts|groundnut|arachis)\b/i },
    { label: 'Sesame', pattern: /\b(sesame|til)\b/i },
    { label: 'Mustard', pattern: /\b(mustard)\b/i },
    { label: 'Sulphite', pattern: /\b(sulphite|sulfite|223|224|metabisulphite)\b/i },
    { label: 'Egg', pattern: /\b(egg|eggs|albumen)\b/i },
  ];

  const found: string[] = [];
  for (const item of allergens) {
    if (item.pattern.test(combined)) {
      found.push(item.label);
    }
  }
  return found;
}

export function extractNutritionHighlights(rawText?: string | null): string[] {
  if (!rawText) return [];
  const highlights: string[] = [];
  const patterns: Array<{ label: string; regex: RegExp }> = [
    { label: 'Energy', regex: /energy\s*[:\-]?\s*(\d+(?:\.\d+)?\s*k?cal)/i },
    { label: 'Protein', regex: /protein\s*[:\-]?\s*(\d+(?:\.\d+)?\s*g)/i },
    { label: 'Carbohydrate', regex: /carbohydrates?\s*[:\-]?\s*(\d+(?:\.\d+)?\s*g)/i },
    { label: 'Total Sugars', regex: /(?:total\s*)?sugars?\s*[:\-]?\s*(\d+(?:\.\d+)?\s*g)/i },
    { label: 'Total Fat', regex: /(?:total\s*)?fat\s*[:\-]?\s*(\d+(?:\.\d+)?\s*g)/i },
    { label: 'Sodium', regex: /sodium\s*[:\-]?\s*(\d+(?:\.\d+)?\s*mg)/i },
  ];
  for (const p of patterns) {
    const m = rawText.match(p.regex);
    if (m) {
      highlights.push(`${p.label}: ${m[1].replace(/\s+/g, ' ').trim()}`);
    }
  }
  return highlights;
}

export function evaluateIngredientsDeterministically(
  declaredIngredients: string[],
  productName: string,
  category: string,
  rulesDataset: DynamicRulesDataset,
  extraContext?: { rawText?: string | null; fssaiLicense?: string | null }
): IngredientAnalysis {
  const nonConsumableCategory = !isConsumableIngredientCategory(category);
  const nonFoodProductHint =
    /\b(notebook|exercise\s*book|register|diary|stationery|pen|pencil|charger|cable|adapter|unidentified)\b/i.test(
      productName || ''
    );

  const rawText = extraContext?.rawText || null;
  const fssaiMeta = extraContext?.fssaiLicense
    ? {
        fssaiNumber: extraContext.fssaiLicense,
        fssaiFormatValid: /^[12]\d{13}$/.test(extraContext.fssaiLicense),
      }
    : extractFssaiLicenseFromText(rawText);
  const detectedAllergens =
    nonConsumableCategory || nonFoodProductHint
      ? []
      : extractAllergensFromIngredientsAndText(declaredIngredients, rawText);
  const nutritionHighlights =
    nonConsumableCategory || nonFoodProductHint ? [] : extractNutritionHighlights(rawText);

  if (declaredIngredients.length === 0) {
    if (nonConsumableCategory || nonFoodProductHint) {
      return {
        declaredIngredients: [],
        hasIllegalOrBannedIngredient: false,
        ingredientOnlyVerdict: 'NOT_APPLICABLE',
        flaggedIngredients: [],
        ingredientLegalityScore: 100,
        totalIngredientFineInr: 0,
        legalVerdictSummary: `Not Applicable (${category || 'Non-Food Commodity'}): Ingredient formulation audit applies only to consumable food, beverage, cosmetic, and pharmaceutical items.`,
        actionableSuggestions: [],
        allergenCompliance: true,
        vegNonVegLogoDetected: false,
        detectedAllergens: [],
        fssaiNumber: null,
        fssaiFormatValid: false,
        nutritionHighlights: [],
      };
    }

    const foodCueNotes: string[] = [];
    if (fssaiMeta.fssaiNumber) {
      foodCueNotes.push(
        `FSSAI Lic. No. ${fssaiMeta.fssaiNumber} (${fssaiMeta.fssaiFormatValid ? '14-digit format valid' : 'invalid format'})`
      );
    }
    if (detectedAllergens.length > 0) {
      foodCueNotes.push(`Allergens detected: ${detectedAllergens.join(', ')}`);
    }
    if (nutritionHighlights.length > 0) {
      foodCueNotes.push(`Nutrition panel signals: ${nutritionHighlights.join(', ')}`);
    }

    return {
      declaredIngredients: [],
      hasIllegalOrBannedIngredient: false,
      ingredientOnlyVerdict: 'UNVERIFIED',
      flaggedIngredients: [],
      ingredientLegalityScore: 0,
      totalIngredientFineInr: 0,
      legalVerdictSummary:
        foodCueNotes.length > 0
          ? `Packaged food cues verified (${foodCueNotes.join(' · ')}), but full itemized ingredient list could not be extracted from this pack face.`
          : 'Ingredients list was not extracted or not visible on the scanned label. Ingredient legality cannot be verified without declared ingredients.',
      actionableSuggestions: [
        'Capture a clear close-up of the ingredients panel or enter ingredients in the direct tester to verify formulation legality.',
      ],
      allergenCompliance: detectedAllergens.length > 0,
      vegNonVegLogoDetected: false,
      detectedAllergens,
      fssaiNumber: fssaiMeta.fssaiNumber,
      fssaiFormatValid: fssaiMeta.fssaiFormatValid,
      nutritionHighlights,
    };
  }

  const text = (declaredIngredients.join(' ') + ' ' + productName).toLowerCase();
  const flagged: FlaggedIngredient[] = [];
  let totalFine = 0;
  let scoreDeduction = 0;

  for (const rule of rulesDataset.prohibitedIngredients) {
    if (!rule.active) continue;

    const keywordMatched = rule.keywords.some((kw) => text.includes(kw.toLowerCase()));
    if (!keywordMatched) continue;

    if (rule.requiredContextKeywords && rule.requiredContextKeywords.length > 0) {
      const hasContext = rule.requiredContextKeywords.some((ctx) =>
        text.includes(ctx.toLowerCase())
      );
      if (!hasContext) continue;
    }

    if (rule.requiredCategoryMatch) {
      if (!category.toLowerCase().includes(rule.requiredCategoryMatch.toLowerCase())) {
        continue;
      }
    }

    flagged.push({
      name: rule.name,
      category: rule.category,
      whyIllegal: rule.whyIllegal,
      statutoryViolation: `${rule.statutoryViolation} [${rule.amendmentReference}]`,
      fineInr: rule.fineInr,
      severity: rule.severity,
      remediationSuggestion: rule.remediationSuggestion,
    });

    totalFine += rule.fineInr;
    scoreDeduction += rule.severity === 'CRITICAL' ? 45 : rule.severity === 'HIGH' ? 30 : 18;
  }

  const hasIllegal = flagged.length > 0;
  const legalityScore = Math.max(10, 100 - scoreDeduction);

  const actionableSuggestions = flagged.map((f) => f.remediationSuggestion);
  if (!hasIllegal) {
    const fssaiNote = fssaiMeta.fssaiNumber
      ? ` FSSAI Lic. No. ${fssaiMeta.fssaiNumber} (${fssaiMeta.fssaiFormatValid ? '14-digit format valid' : 'check digits'}) verified.`
      : '';
    const allergenNote =
      detectedAllergens.length > 0
        ? ` Declared allergens identified: ${detectedAllergens.join(', ')}.`
        : '';
    actionableSuggestions.push(
      `Formulation conforms to active Indian statutory ruleset (${rulesDataset.version}).${fssaiNote}${allergenNote} Maintain batch COA and supplier purity certificates.`
    );
  }

  return {
    declaredIngredients,
    hasIllegalOrBannedIngredient: hasIllegal,
    ingredientOnlyVerdict: hasIllegal ? 'ILLEGAL' : 'LEGAL',
    flaggedIngredients: flagged,
    ingredientLegalityScore: legalityScore,
    totalIngredientFineInr: totalFine,
    legalVerdictSummary: hasIllegal
      ? `Based strictly on extracted ingredients under dataset ${rulesDataset.version}, this product contains flagged substances (${flagged
          .map((f) => f.name)
          .join(', ')}). Estimated statutory exposure: ₹ ${totalFine.toLocaleString('en-IN')} INR (requires verification against official sources).`
      : `Based strictly on extracted ingredients under dataset ${rulesDataset.version}, no prohibited substances on the active watchlist were detected.${
          detectedAllergens.length > 0 ? ` Allergens: ${detectedAllergens.join(', ')}.` : ''
        }${fssaiMeta.fssaiNumber ? ` FSSAI Lic. No. ${fssaiMeta.fssaiNumber} valid 14-digit format.` : ''}`,
    actionableSuggestions,
    allergenCompliance: !text.includes('contains allergen without warning'),
    vegNonVegLogoDetected: !text.includes('missing veg logo'),
    detectedAllergens,
    fssaiNumber: fssaiMeta.fssaiNumber,
    fssaiFormatValid: fssaiMeta.fssaiFormatValid,
    nutritionHighlights,
  };
}

export function findMissingRequiredDeclarations(declarations: DeclarationItem[]): string[] {
  const missing: string[] = [];
  for (const req of REQUIRED_DECLARATION_RULES) {
    const match = declarations.find((d) =>
      d.ruleCode.toLowerCase().includes(req.key.toLowerCase())
    );
    if (!match || !match.isDetected || !isExtractedTextPresent(match.extractedText)) {
      missing.push(req.label);
    }
  }
  return missing;
}

export function computeDeterministicComplianceResult(params: {
  declarations: DeclarationItem[];
  ingredientAnalysis: IngredientAnalysis;
  rulesDataset: DynamicRulesDataset;
}): {
  declarations: DeclarationItem[];
  missingRequiredRules: string[];
  verdict: OverallVerdict;
  complianceScore: number | null;
  packagingScore: number | null;
  violationsCount: number;
  warningsCount: number;
  potentialFineInr: number;
  applicableSections: string[];
} {
  const { declarations, ingredientAnalysis, rulesDataset } = params;
  const missingRequiredRules = findMissingRequiredDeclarations(declarations);
  const isIncomplete = declarations.length === 0 || missingRequiredRules.length > 0;

  const declViolations = declarations.filter((d) => d.status === 'NON_COMPLIANT').length;
  const declWarnings = declarations.filter((d) => d.status === 'WARNING').length;
  const declCompliant = declarations.filter((d) => d.status === 'COMPLIANT').length;

  const ingredientViolations = ingredientAnalysis.flaggedIngredients.length;
  const violationsCount = declViolations + ingredientViolations;

  const sec36FirstFine = getActivePenaltyFine(rulesDataset, 'SEC-36-1', 25000);
  const baseFine = declViolations > 0 ? sec36FirstFine : 0;
  const potentialFineInr = baseFine + ingredientAnalysis.totalIngredientFineInr;

  const sections = new Set<string>();
  if (declViolations > 0) {
    sections.add('Section 18');
    sections.add('Section 36(1) (Jan Vishwas Act, 2023)');
  }
  if (ingredientAnalysis.hasIllegalOrBannedIngredient) {
    sections.add('Section 36(2)');
  }

  if (isIncomplete) {
    return {
      declarations,
      missingRequiredRules,
      verdict: 'INCOMPLETE',
      complianceScore: null,
      packagingScore: null,
      violationsCount,
      warningsCount: declWarnings,
      potentialFineInr,
      applicableSections: Array.from(sections),
    };
  }

  const packagingScore = Math.max(
    0,
    Math.round(((declCompliant + declWarnings * 0.5) / declarations.length) * 100)
  );

  let complianceScore = packagingScore;
  if (ingredientAnalysis.hasIllegalOrBannedIngredient) {
    complianceScore = Math.min(packagingScore, ingredientAnalysis.ingredientLegalityScore);
    if (complianceScore > 60) complianceScore = 55;
  }

  const verdict: OverallVerdict =
    violationsCount > 0 || ingredientAnalysis.hasIllegalOrBannedIngredient
      ? 'SERIOUS_VIOLATION'
      : declWarnings > 0
      ? 'MINOR_NON_COMPLIANCE'
      : 'COMPLIANT';

  return {
    declarations,
    missingRequiredRules: [],
    verdict,
    complianceScore,
    packagingScore,
    violationsCount,
    warningsCount: declWarnings,
    potentialFineInr,
    applicableSections: Array.from(sections),
  };
}

export function getGs1Country(code: string): { country: string; isIndia: boolean } {
  if (!code || code.length < 3) return { country: 'Unknown / Non-standard', isIndia: false };
  const prefix3 = code.slice(0, 3);
  if (prefix3 === '890') {
    return { country: 'India (GS1 Prefix 890)', isIndia: true };
  } else if (prefix3 >= '690' && prefix3 <= '699') {
    return { country: 'China (GS1 Prefix 690-699)', isIndia: false };
  } else if (prefix3 >= '000' && prefix3 <= '139') {
    return { country: 'United States & Canada', isIndia: false };
  } else if (prefix3 >= '400' && prefix3 <= '440') {
    return { country: 'Germany (GS1 Prefix 400-440)', isIndia: false };
  } else if (prefix3 >= '500' && prefix3 <= '509') {
    return { country: 'United Kingdom (GS1 Prefix 500-509)', isIndia: false };
  } else if (prefix3 === '880') {
    return { country: 'South Korea (GS1 Prefix 880)', isIndia: false };
  } else if (prefix3 === '885') {
    return { country: 'Thailand (GS1 Prefix 885)', isIndia: false };
  } else if (prefix3 === '893') {
    return { country: 'Vietnam (GS1 Prefix 893)', isIndia: false };
  }
  return { country: `International GS1 (${prefix3}...)`, isIndia: false };
}

export function validateEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = parseInt(code[i], 10);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return checkDigit === parseInt(code[12], 10);
}

export function isSafeExternalHttpUrl(
  rawUrl: string,
  urlLabel = 'image URL'
): { safe: boolean; reason?: string } {
  const capLabel = urlLabel.charAt(0).toUpperCase() + urlLabel.slice(1);
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      safe: false,
      reason:
        urlLabel === 'image URL'
          ? 'Invalid image URL.'
          : `Invalid ${urlLabel} (must start with https:// or http://).`,
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Only http and https URLs are supported.' };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: `${capLabel} must not include embedded credentials.` };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { safe: false, reason: `${capLabel} hostname is empty.` };
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '::1' ||
    hostname === '0.0.0.0'
  ) {
    return { safe: false, reason: 'Loopback or internal network URLs are blocked.' };
  }

  // Block private IPv4 ranges & cloud metadata IPs
  const ipv4Match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((o) => Number(o));
    if (octets.some((o) => o < 0 || o > 255)) {
      return { safe: false, reason: `Invalid IPv4 address in ${urlLabel}.` };
    }
    const [a, b] = octets;
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return { safe: false, reason: 'Private or link-local IP addresses are blocked.' };
    }
  }

  // Block IPv6 link-local / ULA prefixes
  if (hostname.startsWith('fe80:') || hostname.startsWith('fc') || hostname.startsWith('fd')) {
    return { safe: false, reason: 'Private IPv6 addresses are blocked.' };
  }

  return { safe: true };
}
