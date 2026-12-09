import {
  ALLOWED_CATEGORIES,
  applyCrossDeclarationRules,
  evaluateDeclarationDeterministically,
  evaluateIngredientsDeterministically,
  extractAllergensFromIngredientsAndText,
  extractFssaiLicenseFromText,
  extractNutritionHighlights,
  findMissingRequiredDeclarations,
  getActivePenaltyFine,
  getScheduleIIMinFontHeightMm,
  inferCategoryFromOcrText,
  isConsumableIngredientCategory,
  isExtractedTextPresent,
} from './scanEngine';
import { extractGstinFromText } from './gstValidator';
import { DeclarationItem, DynamicRulesDataset, InspectionRecord } from '../types/metrology';
import { INITIAL_RULES_DATASET } from '../data/rulesData';

export interface RawDeclarationCandidate {
  id: string;
  ruleCode: string;
  ruleTitle: string;
  requiredByLaw: string;
  extractedText: string | null;
  isDetected: boolean;
  fontSizeMmEstimated: number | null;
  minFontSizeRequiredMm: number | null;
  legibilityScore: number | null;
  boundingBox: DeclarationItem['boundingBox'];
}

export interface ParsedOcrFieldsSummary {
  mrp: string | null;
  mrpAmount: number | null;
  netQuantity: string | null;
  netQuantityEquivalent: string | null;
  dates: string | null;
  batchNumber: string | null;
  manufacturer: string | null;
  fssaiLicense: string | null;
  fssaiValid: boolean;
  gstin: string | null;
  detectedAllergens: string[];
  nutritionHighlights: string[];
  consumerCare: string | null;
  consumerCareEmail: string | null;
  consumerCarePhone: string | null;
  productName: string | null;
  unitSalePrice: string | null;
  countryOfOrigin: string | null;
  ocrNormalizations: string[];
}

export interface ParsedOcrMetrologyResult {
  rawText: string;
  productName: string;
  brandName: string;
  category: (typeof ALLOWED_CATEGORIES)[number];
  batchNumber: string | null;
  barcode: string | null;
  declaredIngredients: string[];
  declarations: RawDeclarationCandidate[];
  parsedFields: ParsedOcrFieldsSummary;
  detectedCount: number;
}

const MONTH_PATTERN = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_VALUE_PATTERN = `(?:\\b\\d{1,2}[\\/\\-.](?:0?[1-9]|1[0-2])[\\/\\-.](?:20)?\\d{2}\\b|\\b(?:0?[1-9]|1[0-2])[\\/\\-.](?:20)?\\d{2}\\b|\\b(?:\\d{1,2}[\\s,-]+)?${MONTH_PATTERN}[\\s,-]*(?:20)?\\d{2}\\b|\\d+\\s*(?:months?|days?|years?)\\s*(?:from\\s*(?:mfg|mfd|pkd|packing|manufacture))?)`;

/**
 * Normalizes common OCR noise inside a candidate numeric+unit Net Quantity snippet
 * ONLY when already inside a Net Wt / Net Qty / Net Content context.
 */
function normalizeNetQuantityOcrNoise(
  rawSegment: string,
  normalizations: string[]
): string {
  let cleaned = rawSegment.replace(/\s+/g, ' ').trim();

  // Fix O/o -> 0 inside digit groups before a unit (e.g., "50O g" -> "500 g")
  cleaned = cleaned.replace(/\b(\d+)[Oo](?=\s*(?:g|gm|gms|kg|kgs|ml|mls|l|ltr)\b)/gi, (_, d) => {
    normalizations.push(`Normalized OCR O->0 in Net Quantity (${d}O -> ${d}0)`);
    return `${d}0`;
  });

  // Fix "m1" -> "ml" when preceded by digits
  cleaned = cleaned.replace(/(\d)\s*m1\b/gi, (_, d) => {
    normalizations.push('Normalized OCR "m1" -> "ml"');
    return `${d} ml`;
  });

  // Context-aware digit/letter confusion: e.g. "Net Wt: 709" or "Net Qty 509" where trailing "9" is OCR misread of "g"
  // Only apply if there is NO existing standard unit (g/kg/ml/l/gm/gms/n/u) in the segment
  const hasExplicitUnit = /\d+(?:\.\d+)?\s*(?:litres?|ltrs?|grams?|gms?|kgs?|mls?|mg|kg|ml|g|l|nos|pieces|pcs|n|u)\b/i.test(
    cleaned
  );
  if (!hasExplicitUnit) {
    const glareGMatch = cleaned.match(
      /^((?:net\s*(?:wt\.?|weight|qty\.?|quantity|content|contents)|wt\.?)[:\s\-]*)(\d{2,3})9\b(.*)$/i
    );
    if (glareGMatch) {
      const prefix = glareGMatch[1];
      const digits = glareGMatch[2];
      const suffix = glareGMatch[3] || '';
      // Guard against years like 2029 or 1999 or 6-digit PINs
      const fullNum = Number(`${digits}9`);
      if (fullNum < 1900 && !/^\d{6}$/.test(`${digits}9`)) {
        normalizations.push(`Context OCR repair: "${digits}9" after Net Wt/Qty interpreted as "${digits} g"`);
        cleaned = `${prefix}${digits} g${suffix}`.replace(/\s+/g, ' ').trim();
      }
    }
  }

  // Normalize spacing between number and SI unit while preserving case and trailing dots so Rule 12 violations are never masked
  cleaned = cleaned.replace(
    /\b(\d+(?:\.\d+)?)\s*(litres?|ltrs?|grams?|gms?|kgs?|mls?|mg|kg|ml|g|l)\b(\.?)/gi,
    (_, num, unit, dot) => {
      return `${num} ${unit}${dot || ''}`;
    }
  );

  return cleaned;
}

/**
 * Extracts and normalizes Legal Metrology declarations from noisy multi-line OCR text
 * (e.g., glossy/curved Indian food wrappers such as Maggi packets).
 */
export function parseLegalMetrologyText(
  rawText: string,
  hints?: { productNameHint?: string; categoryHint?: string }
): ParsedOcrMetrologyResult {
  const safeRaw = typeof rawText === 'string' ? rawText.replace(/\r\n?/g, '\n').trim() : '';
  const normalizations: string[] = [];

  const resolvedCategory = ALLOWED_CATEGORIES.includes(hints?.categoryHint as any)
    ? (hints?.categoryHint as (typeof ALLOWED_CATEGORIES)[number])
    : inferCategoryFromOcrText(safeRaw, hints?.productNameHint);

  if (!safeRaw) {
    const emptyDecls = buildCanonicalDeclarations({
      manufacturer: null,
      productName: null,
      netQuantity: null,
      dates: null,
      mrp: null,
      consumerCare: null,
      usp: null,
      origin: null,
    });
    return {
      rawText: '',
      productName: hints?.productNameHint?.trim() || 'Unidentified Item',
      brandName: 'Unidentified Brand',
      category: resolvedCategory,
      batchNumber: null,
      barcode: null,
      declaredIngredients: [],
      declarations: emptyDecls,
      parsedFields: {
        mrp: null,
        mrpAmount: null,
        netQuantity: null,
        netQuantityEquivalent: null,
        dates: null,
        batchNumber: null,
        manufacturer: null,
        fssaiLicense: null,
        fssaiValid: false,
        gstin: null,
        detectedAllergens: [],
        nutritionHighlights: [],
        consumerCare: null,
        consumerCareEmail: null,
        consumerCarePhone: null,
        productName: hints?.productNameHint?.trim() || null,
        unitSalePrice: null,
        countryOfOrigin: null,
        ocrNormalizations: [],
      },
      detectedCount: 0,
    };
  }

  const lines = safeRaw
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const singleLineText = lines.join(' ');

  // 1. Rule 6(1)(e): MRP (multi-line tolerant, ₹ / Rs / Rs. / INR / 1NR + Incl. of all taxes)
  let mrpText: string | null = null;
  let mrpAmount: number | null = null;

  const mrpMultiLineRegex =
    /(?:m\.?\s*r\.?\s*p\.?|max(?:imum)?\.?\s*retail\s*price)(?=[\s:\-\n₹]|rs|inr|1nr|$)(?:[^\n\d]{0,30}?(?:\n\s*)?){0,2}?(?:(?:₹|rs\.?|r\.s\.?|inr|1nr|i\.n\.r\.?)\s*[:\/-]?\s*(\d{1,5}(?:[.,]\d{1,2})?)|[:\-\s]+\s*(\d{1,5}(?:[.,]\d{1,2})?)(?!\s*nr\b))\s*(?:\/-)?(?:\s*\(?\s*incl(?:usive)?\.?\s*(?:of)?\s*all\s*tax(?:es)?\.?\s*\)?)?/i;
  const mrpMatch = safeRaw.match(mrpMultiLineRegex);
  if (mrpMatch) {
    let snippet = mrpMatch[0].replace(/\s+/g, ' ').trim();
    const rawNumStr = mrpMatch[1] || mrpMatch[2] || '';
    const numericCandidate = Number(rawNumStr.replace(',', '.'));
    if (Number.isFinite(numericCandidate) && numericCandidate > 0) {
      mrpAmount = numericCandidate;
    }
    if (/\b1nr\b/i.test(snippet)) {
      normalizations.push('Normalized OCR currency misread "1NR" -> "INR" in MRP');
      snippet = snippet.replace(/\b1nr\b/gi, 'INR');
    }
    // Check if "(Incl. of all taxes)" appears on the line immediately after MRP match
    const afterIdx = (mrpMatch.index || 0) + mrpMatch[0].length;
    const trailing = safeRaw.slice(afterIdx, afterIdx + 65).replace(/\s+/g, ' ');
    if (
      !/incl(?:usive)?\.?\s*(?:of)?\s*all\s*tax/i.test(snippet) &&
      /incl(?:usive)?\.?\s*(?:of)?\s*all\s*tax(?:es)?\.?\)?/i.test(trailing)
    ) {
      const taxMatch = trailing.match(/\(?\s*incl(?:usive)?\.?\s*(?:of)?\s*all\s*tax(?:es)?\.?\s*\)?/i);
      if (taxMatch) snippet = `${snippet} ${taxMatch[0].trim()}`;
    }
    mrpText = snippet;
  } else {
    // Fallback currency-only match if MRP keyword was clipped by curve/glare
    const currencyOnlyMatch = singleLineText.match(
      /(?:₹|rs\.?|inr|1nr)\s*[:\/-]?\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:\/-)?(?:\s*\(?\s*incl(?:usive)?\.?\s*(?:of)?\s*all\s*tax(?:es)?\.?\s*\)?)?/i
    );
    if (currencyOnlyMatch) {
      let snippet = currencyOnlyMatch[0].trim();
      const numericCandidate = Number(currencyOnlyMatch[1].replace(',', '.'));
      if (Number.isFinite(numericCandidate) && numericCandidate > 0) {
        mrpAmount = numericCandidate;
      }
      if (/\b1nr\b/i.test(snippet)) {
        normalizations.push('Normalized OCR currency misread "1NR" -> "INR"');
        snippet = snippet.replace(/\b1nr\b/gi, 'INR');
      }
      mrpText = snippet;
    }
  }

  // 2. Rule 6(1)(c) & Rule 12: Net Quantity
  let netQtyText: string | null = null;
  const netQtyLabeledRegex =
    /(?:net\s*(?:wt\.?|weight|qty\.?|quantity|content|contents|vol(?:ume)?)|wt\.?)\s*[:\-\n]?\s*(?:approx\.?\s*)?(\d+(?:[.,Oo]\d+)?\s*(?:litres?|ltrs?|grams?|gms?|kgs?|mls?|mg|kg|ml|g|l|nos|pieces|pcs|n|u)\b\.?|\d{2,3}9\b)/i;
  const netQtyLabeledMatch = safeRaw.match(netQtyLabeledRegex);
  if (netQtyLabeledMatch) {
    netQtyText = normalizeNetQuantityOcrNoise(netQtyLabeledMatch[0], normalizations);
  } else {
    const standaloneQtyMatch = singleLineText.match(
      /\b(\d+(?:\.\d+)?)\s*(litres?|ltrs?|grams?|gms?|kgs?|mls?|mg|kg|ml|g|l)\b\.?/i
    );
    if (standaloneQtyMatch) {
      netQtyText = normalizeNetQuantityOcrNoise(standaloneQtyMatch[0], normalizations);
    }
  }

  const netQtyEquivalentMatch = netQtyText?.match(/\b(\d+(?:\.\d+)?)\s*(g|ml)\b/i);
  let netQuantityEquivalent: string | null = null;
  if (netQtyEquivalentMatch) {
    const numVal = parseFloat(netQtyEquivalentMatch[1]);
    const unitLower = netQtyEquivalentMatch[2].toLowerCase();
    if (Number.isFinite(numVal) && numVal > 0) {
      if (unitLower === 'g') {
        netQuantityEquivalent = `${Number((numVal / 1000).toFixed(3))} kg`;
      } else if (unitLower === 'ml') {
        netQuantityEquivalent = `${Number((numVal / 1000).toFixed(3))} L`;
      }
    }
  }

  // 3. Rule 6(1)(d): Dates & Batch / Lot
  const dateSnippets: string[] = [];
  const dateLineRegex = new RegExp(
    `(?:mfg\\.?|mfd\\.?|manufactured|pkd\\.?|packed(?:\\s*on)?|pkg\\.?\\s*date|best\\s*before|use\\s*by|exp\\.?|expiry)\\s*(?:date|on)?[:\\-\\s]*[^\\n]{0,55}`,
    'gi'
  );
  let dMatch: RegExpExecArray | null;
  while ((dMatch = dateLineRegex.exec(safeRaw)) !== null) {
    const snippet = dMatch[0].replace(/\s+/g, ' ').trim();
    if (snippet.length >= 6) dateSnippets.push(snippet);
  }
  if (dateSnippets.length === 0) {
    const bareDateMatch = singleLineText.match(new RegExp(DATE_VALUE_PATTERN, 'i'));
    if (bareDateMatch) {
      dateSnippets.push(bareDateMatch[0].trim());
    }
  }
  const datesText = dateSnippets.length > 0 ? Array.from(new Set(dateSnippets)).slice(0, 2).join(' | ') : null;

  let batchNumber: string | null = null;
  const batchMatch = safeRaw.match(
    /(?:batch\s*(?:no\.?|#)?|b\.?\s*no\.?|lot\s*(?:no\.?|#)?|l\.?\s*no\.?)[:\s\-]*([A-Z0-9][A-Z0-9\-\/]{2,20})/i
  );
  if (batchMatch) {
    batchNumber = batchMatch[1].trim();
  }

  // 4. Rule 6(1)(a): Manufacturer / Packer / Importer & FSSAI across multi-line blocks
  let manufacturerText: string | null = null;
  const fssaiExtracted = extractFssaiLicenseFromText(singleLineText);
  const fssaiLicense = fssaiExtracted.fssaiNumber;
  const fssaiValid = fssaiExtracted.fssaiFormatValid;

  const mfgStartIdx = lines.findIndex((l) =>
    /^(?:mfg\.?\s*by|mfd\.?\s*by|manufactured\s*by|marketed\s*by|mktd\.?\s*by|packed\s*by|pkd\.?\s*by|imported\s*by|importer)\b/i.test(
      l
    ) ||
    /\b(?:mfg\.?\s*by|mfd\.?\s*by|manufactured\s*by|marketed\s*by|packed\s*by|imported\s*by)\s*[:\-]/i.test(
      l
    )
  );
  if (mfgStartIdx !== -1) {
    const collected: string[] = [];
    for (let i = mfgStartIdx; i < Math.min(lines.length, mfgStartIdx + 4); i++) {
      const line = lines[i];
      if (
        i > mfgStartIdx &&
        /^(?:customer\s*care|consumer\s*care|mrp|m\.?r\.?p|net\s*(?:wt|qty|weight)|ingredients|best\s*before|use\s*by|batch|lot|nutrition)/i.test(
          line
        )
      ) {
        break;
      }
      collected.push(line);
      if (/\b\d{3}\s?\d{3}\b/.test(line) && collected.length >= 2) {
        break;
      }
    }
    manufacturerText = collected.join(', ').replace(/\s+/g, ' ').trim();
  } else {
    // Look for corporate entity lines (e.g., BRITANNIA INDUSTRIES LTD.) or lines with 6-digit Indian PIN code
    const corpStartIdx = lines.findIndex(
      (l) =>
        /\b(?:industries\s+ltd\.?|pvt\.?\s*ltd\.?|private\s+limited|limited|ltd\.|foods\s+india|enterprises)\b/i.test(
          l
        ) && !/^ingredients/i.test(l)
    );
    const pinAddrLine = lines.find(
      (l) =>
        /\b\d{3}\s?\d{3}\b/.test(l) &&
        /(?:ltd|limited|foods|india|plot|road|rd|nagar|marg|sector|industrial|district|state|bengaluru|bangalore|mumbai|delhi|chennai|kolkata|pune)/i.test(
          l
        )
    );
    if (corpStartIdx !== -1) {
      const corpLines = [lines[corpStartIdx]];
      const nextLine = lines[corpStartIdx + 1];
      if (
        nextLine &&
        (/\b\d{3}\s?\d{3}\b/.test(nextLine) ||
          /(?:road|rd|avenue|nagar|marg|bengaluru|bangalore|mumbai|delhi|chennai|pin|india)/i.test(
            nextLine
          ))
      ) {
        corpLines.push(nextLine);
      } else if (pinAddrLine && pinAddrLine !== lines[corpStartIdx]) {
        corpLines.push(pinAddrLine);
      }
      manufacturerText = corpLines.join(', ');
    } else if (pinAddrLine) {
      manufacturerText = pinAddrLine;
    } else if (fssaiLicense) {
      manufacturerText = `FSSAI Lic. No. ${fssaiLicense}`;
    }
  }

  // 5. Rule 6(1)(f): Consumer Care (email + phone across multi-line block)
  const emailMatch = singleLineText.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  const phoneMatch = singleLineText.match(
    /(?:(?:\+91[-\s]?)(?:1800[-\s]?\d{2,4}[-\s]?\d{3,5}|0?\d{2,4}[-\s]?\d{5,8}|[6-9]\d{4}[-\s]?\d{5})|\b(?:1800[-\s]?\d{2,4}[-\s]?\d{3,5}|0\d{2,4}[-\s]?\d{5,8}|[6-9]\d{4}[-\s]?\d{5}))\b/
  );
  const careHeaderIdx = lines.findIndex((l) =>
    /(?:customer\s*care|consumer\s*care|consumer\s*cell|grievance|toll\s*free|helpline|feedback)/i.test(l)
  );
  let consumerCareText: string | null = null;
  if (careHeaderIdx !== -1) {
    const careBlock: string[] = [];
    for (let i = careHeaderIdx; i < Math.min(lines.length, careHeaderIdx + 3); i++) {
      const line = lines[i];
      if (
        i > careHeaderIdx &&
        /^(?:mrp|m\.?r\.?p|net\s*(?:wt|qty|weight)|ingredients|mfg|mfd|best\s*before|nutrition)/i.test(
          line
        )
      ) {
        break;
      }
      careBlock.push(line);
    }
    consumerCareText = careBlock.join(' | ');
  } else if (emailMatch || phoneMatch) {
    consumerCareText = [phoneMatch?.[0], emailMatch?.[0]].filter(Boolean).join(' | ');
  }

  // 6. Rule 6(1)(da): Unit Sale Price
  let uspText: string | null = null;
  const uspMatch = singleLineText.match(
    /(?:u\.?s\.?p\.?|unit\s*sale\s*price)?[:\s]*\(?\s*(?:₹|rs\.?|inr|1nr)\s*[\d,]+(?:\.\d+)?\s*(?:\/|\bper\s+)\s*(?:kg|g|mg|ml|l|ltr|ltrs|kgs|gms|mls|piece|unit|n)\b\.?\s*\)?/i
  );
  if (uspMatch) {
    uspText = uspMatch[0].replace(/\b1nr\b/gi, 'INR').trim();
  }

  // 7. Rule 6(1)(g): Country of Origin
  let originText: string | null = null;
  const originMatch = singleLineText.match(
    /(?:country\s*of\s*origin|made\s*in|produce\s*of|origin)[:\s\-]*([A-Za-z\s]{3,25})/i
  );
  if (originMatch) {
    originText = originMatch[0].trim();
  }

  // 8. Rule 6(1)(b): Product / Generic Name
  let productName = hints?.productNameHint?.trim() || '';
  if (!productName) {
    const genericMatch = safeRaw.match(/(?:generic\s*name|common\s*name|product)[:\s\-]+([^\n]{3,60})/i);
    if (genericMatch) {
      productName = genericMatch[1].trim();
    } else {
      const firstDescriptive = lines.find(
        (l) =>
          l.length >= 4 &&
          !/^(?:mrp|m\.?r\.?p|net\s*wt|mfg|pkd|batch|lot|best\s*before|customer|consumer|fssai|lic\.?\s*no|ingredients|nutrition)/i.test(
            l
          )
      );
      productName = firstDescriptive ? firstDescriptive.slice(0, 64) : 'Scanned Packaged Commodity';
    }
  }

  // 9. Ingredients block & Allergens / Nutrition (only for consumable food/cosmetic/pharma categories)
  let declaredIngredients: string[] = [];
  if (isConsumableIngredientCategory(resolvedCategory)) {
    const ingMatch = safeRaw.match(
      /ingredients\s*[:\-]\s*([^\n]+(?:\n(?!(?:mrp|net\s*(?:wt|qty|weight)|mfg|customer|consumer|best\s*before|nutritional|nutrition\s*(?:info|facts)|allergen|contains\s*[:\-]))[^\n]+)*)/i
    );
    if (ingMatch) {
      declaredIngredients = ingMatch[1]
        .replace(/\s+/g, ' ')
        .split(/[,;]+/)
        .map((s) => s.trim().replace(/\.$/, ''))
        .filter((s) => s.length >= 2)
        .slice(0, 30);
    }
  }

  const detectedAllergens = isConsumableIngredientCategory(resolvedCategory)
    ? extractAllergensFromIngredientsAndText(declaredIngredients, safeRaw)
    : [];
  const nutritionHighlights = isConsumableIngredientCategory(resolvedCategory)
    ? extractNutritionHighlights(safeRaw)
    : [];
  const gstin = extractGstinFromText(safeRaw);

  // 10. Barcode (EAN-13 / UPC-A) if printed in OCR text
  const barcodeMatch = singleLineText.match(/\b(890\d{10}|\d{13})\b/);
  const barcode = barcodeMatch ? barcodeMatch[1] : null;

  const declarations = buildCanonicalDeclarations({
    manufacturer: manufacturerText,
    productName: productName !== 'Scanned Packaged Commodity' ? productName : null,
    netQuantity: netQtyText,
    dates: datesText,
    mrp: mrpText,
    consumerCare: consumerCareText,
    usp: uspText,
    origin: originText,
  });

  const detectedCount = declarations.filter((d) => d.isDetected).length;
  const corporateEntityMatch = manufacturerText?.match(
    /^([A-Z0-9][A-Za-z0-9\s.&'-]{2,48}?(?:\b(?:Industries|Foods|Products|Stationery|Limited|Ltd\.?|Pvt\.?\s*Ltd\.?)))/i
  );
  const brandName =
    manufacturerText?.match(/(?:by[:\s]+)([^,\n]{2,36})/i)?.[1]?.trim() ||
    corporateEntityMatch?.[1]?.trim() ||
    (productName.split(' ')[0] || 'Unidentified Brand');

  return {
    rawText: safeRaw,
    productName,
    brandName,
    category: resolvedCategory,
    batchNumber,
    barcode,
    declaredIngredients,
    declarations,
    parsedFields: {
      mrp: mrpText,
      mrpAmount,
      netQuantity: netQtyText,
      netQuantityEquivalent,
      dates: datesText,
      batchNumber,
      manufacturer: manufacturerText,
      fssaiLicense,
      fssaiValid,
      gstin,
      detectedAllergens,
      nutritionHighlights,
      consumerCare: consumerCareText,
      consumerCareEmail: emailMatch?.[0] || null,
      consumerCarePhone: phoneMatch?.[0] || null,
      productName: productName !== 'Scanned Packaged Commodity' ? productName : null,
      unitSalePrice: uspText,
      countryOfOrigin: originText,
      ocrNormalizations: normalizations,
    },
    detectedCount,
  };
}

function buildCanonicalDeclarations(fields: {
  manufacturer: string | null;
  productName: string | null;
  netQuantity: string | null;
  dates: string | null;
  mrp: string | null;
  consumerCare: string | null;
  usp: string | null;
  origin: string | null;
}): RawDeclarationCandidate[] {
  const schedule2MinMm = getScheduleIIMinFontHeightMm(fields.netQuantity);
  const standardFieldMinMm = schedule2MinMm ?? 2.0;
  const prominentFieldMinMm = schedule2MinMm ?? 4.0;

  const list: RawDeclarationCandidate[] = [
    {
      id: 'dec-1',
      ruleCode: 'Rule 6(1)(a)',
      ruleTitle: 'Manufacturer / Packer / Importer Details',
      requiredByLaw: 'Name and complete address of manufacturer/packer/importer',
      extractedText: fields.manufacturer,
      isDetected: Boolean(fields.manufacturer),
      fontSizeMmEstimated: null,
      minFontSizeRequiredMm: standardFieldMinMm,
      legibilityScore: fields.manufacturer ? 78 : 0,
      boundingBox: null,
    },
    {
      id: 'dec-2',
      ruleCode: 'Rule 6(1)(b)',
      ruleTitle: 'Common / Generic Commodity Name',
      requiredByLaw: 'Generic commodity description',
      extractedText: fields.productName,
      isDetected: Boolean(fields.productName),
      fontSizeMmEstimated: null,
      minFontSizeRequiredMm: standardFieldMinMm,
      legibilityScore: fields.productName ? 80 : 0,
      boundingBox: null,
    },
    {
      id: 'dec-3',
      ruleCode: 'Rule 6(1)(c)',
      ruleTitle: 'Net Quantity (Standard SI Units)',
      requiredByLaw: 'Standard metric unit (g, kg, ml, l, N)',
      extractedText: fields.netQuantity,
      isDetected: Boolean(fields.netQuantity),
      fontSizeMmEstimated: null,
      minFontSizeRequiredMm: prominentFieldMinMm,
      legibilityScore: fields.netQuantity ? 82 : 0,
      boundingBox: null,
    },
    {
      id: 'dec-4',
      ruleCode: 'Rule 6(1)(d)',
      ruleTitle: 'Date of Manufacture / Packing / Import',
      requiredByLaw: 'Month and year (MM/YYYY) or Best Before / Use By',
      extractedText: fields.dates,
      isDetected: Boolean(fields.dates),
      fontSizeMmEstimated: null,
      minFontSizeRequiredMm: standardFieldMinMm,
      legibilityScore: fields.dates ? 80 : 0,
      boundingBox: null,
    },
    {
      id: 'dec-5',
      ruleCode: 'Rule 6(1)(e)',
      ruleTitle: 'Maximum Retail Price (MRP)',
      requiredByLaw: 'MRP inclusive of all taxes (₹)',
      extractedText: fields.mrp,
      isDetected: Boolean(fields.mrp),
      fontSizeMmEstimated: null,
      minFontSizeRequiredMm: prominentFieldMinMm,
      legibilityScore: fields.mrp ? 84 : 0,
      boundingBox: null,
    },
    {
      id: 'dec-6',
      ruleCode: 'Rule 6(1)(f)',
      ruleTitle: 'Consumer Care Redressal Details',
      requiredByLaw: 'Consumer care contact email and phone',
      extractedText: fields.consumerCare,
      isDetected: Boolean(fields.consumerCare),
      fontSizeMmEstimated: null,
      minFontSizeRequiredMm: standardFieldMinMm,
      legibilityScore: fields.consumerCare ? 78 : 0,
      boundingBox: null,
    },
  ];

  if (fields.usp) {
    list.push({
      id: 'dec-7',
      ruleCode: 'Rule 6(1)(da)',
      ruleTitle: 'Unit Sale Price (USP)',
      requiredByLaw: 'Unit Sale Price per g / kg / ml / L',
      extractedText: fields.usp,
      isDetected: true,
      fontSizeMmEstimated: null,
      minFontSizeRequiredMm: standardFieldMinMm,
      legibilityScore: 80,
      boundingBox: null,
    });
  }

  if (fields.origin) {
    list.push({
      id: 'dec-8',
      ruleCode: 'Rule 6(1)(g)',
      ruleTitle: 'Country of Origin',
      requiredByLaw: 'Prominent Country of Origin declaration',
      extractedText: fields.origin,
      isDetected: true,
      fontSizeMmEstimated: null,
      minFontSizeRequiredMm: standardFieldMinMm,
      legibilityScore: 82,
      boundingBox: null,
    });
  }

  return list;
}

/**
 * Deterministic live re-evaluator for edited declaration text under LMPCR 2011 rules.
 */
export function revalidateSingleDeclaration(
  dec: DeclarationItem,
  updatedText: string
): DeclarationItem {
  if (!isExtractedTextPresent(updatedText)) {
    return {
      ...dec,
      extractedText: updatedText.trim() ? updatedText : null,
      isDetected: false,
      status: 'NOT_VERIFIABLE',
      fontCompliant: false,
      legibilityScore: 0,
      violationReason: `${dec.ruleTitle} is missing or unreadable on the package label.`,
    };
  }

  return evaluateDeclarationDeterministically(
    {
      ...dec,
      extractedText: updatedText,
      isDetected: true,
    },
    0
  );
}

export function recalculateInspectionFromDeclarations(
  inspection: InspectionRecord,
  updatedDeclarations: DeclarationItem[],
  rulesDataset: DynamicRulesDataset = INITIAL_RULES_DATASET
): InspectionRecord {
  const crossEvaluatedDeclarations = applyCrossDeclarationRules(updatedDeclarations);
  const missingRequiredRules = findMissingRequiredDeclarations(crossEvaluatedDeclarations);
  const isIncomplete =
    crossEvaluatedDeclarations.length === 0 || missingRequiredRules.length > 0;

  const compliantCount = crossEvaluatedDeclarations.filter((d) => d.status === 'COMPLIANT').length;
  const warningsCount = crossEvaluatedDeclarations.filter((d) => d.status === 'WARNING').length;
  const declViolations = crossEvaluatedDeclarations.filter(
    (d) => d.status === 'NON_COMPLIANT'
  ).length;

  const recomputedIngredientAnalysis =
    inspection.ingredientAnalysis && inspection.ingredientAnalysis.declaredIngredients.length > 0
      ? evaluateIngredientsDeterministically(
          inspection.ingredientAnalysis.declaredIngredients,
          inspection.productName,
          inspection.category,
          rulesDataset,
          {
            rawText: inspection.rawText || null,
            fssaiLicense: inspection.fssaiLicense || null,
          }
        )
      : inspection.ingredientAnalysis;

  const ingredientViolations = recomputedIngredientAnalysis?.flaggedIngredients?.length || 0;
  const ingredientFine = recomputedIngredientAnalysis?.totalIngredientFineInr || 0;
  const finalViolations = declViolations + ingredientViolations;

  const hasMrpViolation = crossEvaluatedDeclarations.some(
    (d) => d.status === 'NON_COMPLIANT' && d.ruleCode.toLowerCase().includes('6(1)(e)')
  );
  const sec36FirstFine = getActivePenaltyFine(rulesDataset, 'SEC-36-1', 25000);
  const sec18MrpFine = getActivePenaltyFine(rulesDataset, 'SEC-18-MRP', sec36FirstFine);
  const baseFine =
    declViolations > 0
      ? hasMrpViolation
        ? Math.max(sec36FirstFine, sec18MrpFine)
        : sec36FirstFine
      : 0;
  const potentialFineInr = baseFine + ingredientFine;

  if (isIncomplete) {
    return {
      ...inspection,
      declarations: crossEvaluatedDeclarations,
      ingredientAnalysis: recomputedIngredientAnalysis,
      missingRequiredRules,
      packagingScore: null,
      complianceScore: null,
      violationsCount: finalViolations,
      warningsCount,
      verdict: 'INCOMPLETE',
      potentialFineInr,
      rulesVersionApplied: rulesDataset.version,
      rulesSyncedAtApplied: rulesDataset.lastSyncedAt,
      source: 'MANUAL',
      analysedAt: new Date().toISOString(),
    };
  }

  const total = crossEvaluatedDeclarations.length;
  const packagingScore = Math.round(((compliantCount + warningsCount * 0.5) / total) * 100);
  let compositeScore = packagingScore;
  if (recomputedIngredientAnalysis?.hasIllegalOrBannedIngredient) {
    compositeScore = Math.min(
      packagingScore,
      recomputedIngredientAnalysis.ingredientLegalityScore
    );
  }

  const verdict: InspectionRecord['verdict'] =
    finalViolations > 0 || recomputedIngredientAnalysis?.hasIllegalOrBannedIngredient
      ? 'SERIOUS_VIOLATION'
      : warningsCount > 0
      ? 'MINOR_NON_COMPLIANCE'
      : 'COMPLIANT';

  return {
    ...inspection,
    declarations: crossEvaluatedDeclarations,
    ingredientAnalysis: recomputedIngredientAnalysis,
    missingRequiredRules: [],
    packagingScore,
    complianceScore: compositeScore,
    violationsCount: finalViolations,
    warningsCount,
    verdict,
    potentialFineInr,
    rulesVersionApplied: rulesDataset.version,
    rulesSyncedAtApplied: rulesDataset.lastSyncedAt,
    source: 'MANUAL',
    analysedAt: new Date().toISOString(),
  };
}
