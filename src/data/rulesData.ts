import {
  DynamicRulesDataset,
  FontSizeScheduleRow,
  GazetteNotification,
  PenaltyScheduleItem,
  ProhibitedIngredientRule,
  RuleReference,
} from '../types/metrology';

export const LMPCR_RULES: RuleReference[] = [
  {
    code: 'Rule 6(1)(a)',
    title: 'Manufacturer, Packer, Importer & Brand Owner Identity / Address',
    description:
      'Every pre-packaged commodity shall bear the name and complete postal address of the manufacturer, or where manufacturer is not the packer, both manufacturer and packer. For imported packages, the name and complete Indian address of the importer must appear alongside Country of Origin. Under 2023–2024 electronic item amendments, secondary servicing/non-essential info may link via QR code only when mandatory address & statutory declarations remain physically printed.',
    mandatoryRequirements: [
      'Complete postal address including premises/street, city, state, and 6-digit PIN code',
      'Explicit statutory prefix: "Manufactured by", "Packed by", or "Imported & Marketed by"',
      'For e-commerce marketplaces (Rule 6(10)): full entity name, country of origin & address shown upfront prior to checkout',
      'Electronic products QR option (2023 amendment): QR code allowed for detailed technical specs/supplementary address only if primary manufacturer/importer name & PIN remain legible on pack',
    ],
    commonViolations: [
      'Omitting postal PIN code, street number, or complete registered premises address',
      'Listing only a website URL, QR code, or P.O. Box without physical Indian address',
      'Failing to declare Indian Importer credentials on cross-border retail packs',
    ],
    penaltyProvision:
      'Section 36(1) Legal Metrology Act, 2009 (amended by Jan Vishwas Act, 2023): Fine up to ₹25,000 (1st offence); up to ₹50,000 (2nd offence); ₹50,000–₹1,00,000 and/or imprisonment up to 1 year (subsequent).',
    amendmentReference: 'LMPCR (Amendment) Rules, 2022 & G.S.R. 471(E) / Electronics QR Guidelines',
    effectiveDate: '2024-01-01',
    lastUpdated: '2026-01-15T00:00:00Z',
    statutorySection: 'Section 18 & Section 36(1), Legal Metrology Act 2009',
    eCommerceApplicable: true,
    isAmendedRecently: true,
  },
  {
    code: 'Rule 6(1)(b)',
    title: 'Generic or Common Name (Including Multi-Commodity Combos)',
    description:
      'The common or generic name of the commodity contained in the package must be prominently stated on the Principal Display Panel (PDP). Under the amended Rule 6(1)(b), where a package contains more than one commodity, the generic name and net quantity/number of EACH individual commodity must be declared.',
    mandatoryRequirements: [
      'True common or generic commodity descriptor (e.g., "Roasted Ground Coffee", "Packaged Drinking Water")',
      'Multi-item / combo packages: declare generic name AND net weight/count of each constituent item separately',
      'Prohibition against deceptive purity claims contradicting ingredient composition (Section 18 / FSSAI 2020)',
    ],
    commonViolations: [
      'Displaying fantasy brand name without generic commodity classification on PDP',
      'Combo/assortment gift packs omitting individual commodity names and quantities',
      'Labelling blended/adulterated items as "100% Pure" when diluted with fillers or synthetic syrups',
    ],
    penaltyProvision:
      'Section 18 & Section 36(1): Compounding penalty up to ₹25,000 (1st offence) to ₹1,00,000 (repeat offence).',
    amendmentReference: 'LMPCR (Amendment) Rules, 2022–2023 (Multi-Commodity Rule 6(1)(b))',
    effectiveDate: '2022-10-01',
    lastUpdated: '2026-01-15T00:00:00Z',
    statutorySection: 'Section 18 & Section 36(1)',
    eCommerceApplicable: true,
    isAmendedRecently: true,
  },
  {
    code: 'Rule 6(1)(c) & Rule 12',
    title: 'Net Quantity Declaration & Standard SI Metric Units (Rule 5 Omitted)',
    description:
      'Net quantity must be declared in standard SI metric units using prescribed symbols without full stops or plural "s". Crucially, Rule 5 (Second Schedule mandatory fixed pack sizes like 50g/100g/200g/500g) has been OMITTED via the 2021/2022 Amendment, permitting flexible pack weights provided Unit Sale Price under Rule 6(1)(da) is disclosed.',
    mandatoryRequirements: [
      'Permitted units only: kg, g, mg (mass); L or l, mL or ml (volume); m, cm, mm (length); N or U (number)',
      'Zero pluralization or trailing dots: "gms", "Gms", "Kgs", "Kg.", "ltrs", "ml." are strictly illegal under Rule 12',
      'Rule 5 freedom: Manufacturers may sell non-standard sizes (e.g., 175 g, 350 ml) when compliant with USP Rule 6(1)(da)',
      'Net weight exclusion: Wrapper/tare weight must never be included in declared Net Quantity (Rule 11 / Section 36(2))',
    ],
    commonViolations: [
      'Non-standard unit symbols such as "250 gms", "1 Kg.", "500 ml.", "100 GM"',
      'Short-weight errors exceeding Maximum Permissible Error (MPE) under First Schedule',
      'Dual imperial declarations (oz/lbs) overshadowing metric quantity',
    ],
    penaltyProvision:
      'Section 36(1) for non-standard symbol/label (₹25,000–₹1,00,000); Section 36(2) for short-weight beyond MPE (₹50,000–₹1,00,000 & prosecution).',
    amendmentReference: 'G.S.R. 779(E) — Omission of Rule 5 & Schedule II Fixed Pack Mandates',
    effectiveDate: '2022-10-01',
    lastUpdated: '2026-01-15T00:00:00Z',
    statutorySection: 'Section 36(1), Section 36(2) & Rule 12',
    eCommerceApplicable: true,
    isAmendedRecently: true,
  },
  {
    code: 'Rule 6(1)(d)',
    title: 'Month & Year of Manufacture, Pre-Packing, Import & Expiry Harmonization',
    description:
      'Package must clearly indicate the month and year in which the commodity is manufactured, pre-packed, or imported. Following harmonization with FSSAI (Labelling and Display) Regulations, 2020, food items may state "Date of Manufacture" and "Use By / Expiry" in DD/MM/YYYY format; only Month & Year suffices for non-food commodities.',
    mandatoryRequirements: [
      'Format: "Month & Year of Manufacture / Packing / Import: MM/YYYY" or "MMM YYYY"',
      'For food/perishables/cosmetics: Clear "Best Before" or "Use By / Expiry Date" per FSSAI 2020 / Drugs & Cosmetics Rules',
      'Only Month & Year of manufacture/packing required on pre-packed commodities (dual packing vs manufacture date eliminated)',
    ],
    commonViolations: [
      'Stating cryptic batch codes in place of readable month/year',
      'Illegible, rubbed-off, or low-contrast dot-matrix ink stamping',
      'Missing import date on imported electronics, cosmetics, and confectionery',
    ],
    penaltyProvision:
      'Section 36(1) compounding fine up to ₹25,000 (1st offence); ₹50,000 (2nd offence).',
    amendmentReference: 'LMPCR Harmonized Date Declaration & FSSAI (Labelling & Display) 2020',
    effectiveDate: '2022-10-01',
    lastUpdated: '2026-01-15T00:00:00Z',
    statutorySection: 'Section 36(1) & FSSAI Labelling Reg. 5(10)',
    eCommerceApplicable: true,
    isAmendedRecently: false,
  },
  {
    code: 'Rule 6(1)(da)',
    title: 'Unit Sale Price (USP) [Amended Rule 6(1)(da) Formula & Exemptions]',
    description:
      'Mandatory Unit Sale Price (USP) declaration enabling transparent price-per-unit comparison across variable pack sizes after omission of Rule 5. For packages < 1 kg or < 1 L, USP must be declared per gram (₹/g) or per millilitre (₹/mL). For packages ≥ 1 kg or ≥ 1 L, USP must be declared per kilogram (₹/kg) or per litre (₹/L); for sold-by-length/number, per metre (₹/m) or per piece (₹/N).',
    mandatoryRequirements: [
      'Net Quantity < 1 kg / < 1 L: state "Unit Sale Price: ₹ xx.xx per g" or "per ml" (rounded off to nearest 2 decimal places)',
      'Net Quantity ≥ 1 kg / ≥ 1 L: state "Unit Sale Price: ₹ xx.xx per kg" or "per L" (rounded off to 2 decimal places)',
      'Statutory exemptions only where: (a) Retail Sale Price equals USP (exact 1 g, 1 kg, 1 mL, 1 L, 1 m, 1 N packs), or (b) exempt wholesale/industrial/Rule 26 packages (e.g., ≤10g/10ml except tobacco)',
      'Must appear conspicuously adjacent to MRP; multi-unit packs sold by number require per-unit USP',
    ],
    commonViolations: [
      'Complete omission of Unit Sale Price on retail pouches, bottles, or cartons',
      'Using wrong denominator (e.g., declaring ₹/kg on a 200g pack instead of mandatory ₹/g, or vice versa)',
      'Mathematical mismatch between printed MRP divided by Net Quantity vs. printed USP',
    ],
    penaltyProvision:
      'Section 36(1) Legal Metrology Act (amended Jan Vishwas Act, 2023): Fine up to ₹25,000 (1st offence); ₹50,000 (2nd); ₹1,00,000 (3rd).',
    amendmentReference: 'G.S.R. 779(E) & Legal Metrology (Packaged Commodities) Amendment Rules 2022–2024',
    effectiveDate: '2022-10-01',
    lastUpdated: '2026-01-15T00:00:00Z',
    statutorySection: 'Rule 6(1)(da) & Section 36(1)',
    eCommerceApplicable: true,
    isAmendedRecently: true,
  },
  {
    code: 'Rule 6(1)(e)',
    title: 'Maximum Retail Price (MRP), Tax Qualification & Anti-Overstickering',
    description:
      'Retail sale price must be printed strictly as "MRP ₹ xx.xx (inclusive of all taxes)". Selling or charging above declared MRP violates Section 18. Affixing revised MRP stickers over original printed MRP is illegal under Rule 18(2), except during specific Central Government GST/tax rate revision notification windows where original MRP stays visible.',
    mandatoryRequirements: [
      'Prescribed format: "MRP ₹ xx.xx (inclusive of all taxes)" or "Maximum Retail Price ₹ xx.xx (incl. of all taxes)"',
      'No dual pricing or secondary price stickers obliterating manufacturer-printed MRP',
      'During temporary GST rate-cut/revision circulars: revised sticker allowed only alongside unmasked original MRP and public notification',
    ],
    commonViolations: [
      'Pasting higher-priced retail stickers over factory MRP (common at airports, cinemas, bus stands)',
      'Omitting "(inclusive of all taxes)" qualifier or currency symbol ₹',
      'Smudged, scratched, or pre-crossed MRP lines',
    ],
    penaltyProvision:
      'Section 18 & Section 36(1): Up to ₹25,000 (1st offence), ₹50,000 (2nd), up to ₹1,00,000 and prosecution (subsequent).',
    amendmentReference: 'Rule 6(1)(e), Rule 18(2) & Dept. of Consumer Affairs GST/MRP Circulars (2024–2025)',
    effectiveDate: '2024-07-01',
    lastUpdated: '2026-01-15T00:00:00Z',
    statutorySection: 'Section 18 & Section 36(1)',
    eCommerceApplicable: true,
    isAmendedRecently: true,
  },
  {
    code: 'Rule 6(1)(f)',
    title: 'Consumer Care / Grievance Redressal Credentials (All 4 Mandatory Elements)',
    description:
      'Every package must print the complete Consumer Care contact block enabling grievance escalation under Consumer Protection & Legal Metrology norms.',
    mandatoryRequirements: [
      'Must contain ALL FOUR elements: (1) Name/Designation of Officer or Consumer Care Cell, (2) Complete Physical Address, (3) Active Telephone / Toll-Free Number, (4) Valid Email Address',
      'Clear heading such as "For Consumer Complaints / Feedback Contact:"',
    ],
    commonViolations: [
      'Omitting email address (most frequent corporate default)',
      'Providing only a WhatsApp or IVR number without physical postal address or officer designation',
    ],
    penaltyProvision:
      'Section 36(1) penalty: ₹25,000 (1st offence) to ₹1,00,000 (subsequent).',
    amendmentReference: 'LMPCR Rule 6(1)(f) & Consumer Protection (E-Commerce) Alignment',
    effectiveDate: '2018-01-01',
    lastUpdated: '2026-01-15T00:00:00Z',
    statutorySection: 'Rule 6(1)(f) & Section 36(1)',
    eCommerceApplicable: true,
    isAmendedRecently: false,
  },
  {
    code: 'Rule 6(1)(g) & Rule 6(10)',
    title: 'Country of Origin & Mandatory E-Commerce Pre-Purchase Display',
    description:
      'Every packaged commodity imported into India, or containing foreign-sourced components assembled in India, must prominently declare Country of Origin. Under Rule 6(10), e-commerce entities and online marketplaces must ensure Country of Origin and all Rule 6 declarations are clearly searchable/visible to buyers prior to purchase.',
    mandatoryRequirements: [
      'Explicit format: "Country of Origin: [Full Country Name]" (avoid ambiguous 2-letter ISO codes alone)',
      'Digital Marketplace Rule 6(10): Product listing page must display Origin, Importer/Manufacturer, Net Qty, MRP, USP, and Expiry before add-to-cart/checkout',
    ],
    commonViolations: [
      'Omitting Country of Origin on imported electronics, apparel, cosmetics, and toys',
      'Missing Origin or Importer disclosures on quick-commerce / e-commerce product detail pages',
    ],
    penaltyProvision:
      'Section 36(1) Legal Metrology Act & Consumer Protection (E-Commerce) Rules, 2020 sanctions.',
    amendmentReference: 'G.S.R. 402(E) Country of Origin Mandate & Rule 6(10) E-Commerce Rules',
    effectiveDate: '2022-01-01',
    lastUpdated: '2026-01-15T00:00:00Z',
    statutorySection: 'Rule 6(1)(g), Rule 6(10) & Section 36(1)',
    eCommerceApplicable: true,
    isAmendedRecently: true,
  },
  {
    code: 'Rule 7 & Schedule II',
    title: 'Minimum Font Height, Numeral Proportions & Principal Display Panel (PDP) Contrast',
    description:
      'Under Rule 7 & Schedule II (Tables I & II), numeral and letter heights for mandatory declarations must satisfy prescribed millimeter minimums tied to both Net Quantity and Principal Display Panel (PDP) area, with high visual contrast.',
    mandatoryRequirements: [
      'PDP Area ≤ 50 cm² or Net Qty ≤ 50 g/mL: min 1.0 mm printed (2.0 mm blown/moulded)',
      'PDP Area 50–100 cm² or Net Qty 50–200 g/mL: min 2.0 mm printed (4.0 mm blown/moulded)',
      'PDP Area 100–500 cm² or Net Qty 200 g/mL – 1 kg/L: min 4.0 mm printed (6.0 mm blown/moulded)',
      'PDP Area > 500 cm² or Net Qty > 1 kg/L: min 6.0 mm printed & blown/moulded',
      'Numeral/letter width cannot be distorted below 1/3rd height; contrast must ensure clear readability without magnification',
    ],
    commonViolations: [
      'Micro-print text (< 1.0 mm) on pouches > 200g hiding USP or Consumer Care email',
      'Low foreground/background contrast (metallic ink on glossy dark foil)',
      'Declarations hidden under heat-sealed crimps, flaps, or tear strips',
    ],
    penaltyProvision:
      'Section 36(1) fine of ₹25,000–₹1,00,000 for defective/non-standard Principal Display Panel.',
    amendmentReference: 'LMPCR Rule 7 & Schedule II (Tables I & II) Contrast Amendment',
    effectiveDate: '2018-01-01',
    lastUpdated: '2026-01-15T00:00:00Z',
    statutorySection: 'Rule 7, Rule 8, Rule 9 & Section 36(1)',
    eCommerceApplicable: false,
    isAmendedRecently: false,
  },
];

export const FONT_SIZE_TABLE: FontSizeScheduleRow[] = [
  {
    netQuantityRange: 'Up to 50 g / mL',
    pdpAreaRange: 'Up to 50 cm²',
    minPrintedHeightMm: 1.0,
    minMouldedHeightMm: 2.0,
  },
  {
    netQuantityRange: 'Above 50 g / mL up to 200 g / mL',
    pdpAreaRange: 'Above 50 cm² up to 100 cm²',
    minPrintedHeightMm: 2.0,
    minMouldedHeightMm: 4.0,
  },
  {
    netQuantityRange: 'Above 200 g / mL up to 1 kg / 1 L',
    pdpAreaRange: 'Above 100 cm² up to 500 cm²',
    minPrintedHeightMm: 4.0,
    minMouldedHeightMm: 6.0,
  },
  {
    netQuantityRange: 'More than 1 kg / 1 L',
    pdpAreaRange: 'Above 500 cm²',
    minPrintedHeightMm: 6.0,
    minMouldedHeightMm: 6.0,
  },
];

export const PENALTY_SCHEDULE: PenaltyScheduleItem[] = [
  {
    offenceCode: 'SEC-36-1',
    provision: 'Section 36(1) · Non-Standard / Missing Declarations (LMPCR Rule 6 & 12)',
    description:
      'Manufacturing, packing, importing, or selling any pre-packaged commodity that omits or misstates Rule 6 declarations (MRP, USP, Address, Net Qty unit, Consumer Care, Origin).',
    firstOffenceFineInr: 25000,
    secondOffenceFineInr: 50000,
    subsequentPenalty: '₹50,000 to ₹1,00,000 fine and/or imprisonment up to 1 year',
    compoundingEligible: true,
    janVishwasUpdate: 'Jan Vishwas Act, 2023: Imprisonment omitted for 1st/2nd offence; enhanced compounding slabs enforced.',
  },
  {
    offenceCode: 'SEC-36-2',
    provision: 'Section 36(2) · Short Weight Beyond MPE / Adulterated & Hazardous Contents',
    description:
      'Delivering net quantity less than declared beyond Maximum Permissible Error (MPE) or offering contaminated/banned formulations with deceptive weight/purity.',
    firstOffenceFineInr: 50000,
    secondOffenceFineInr: 100000,
    subsequentPenalty: '₹1,00,000+ statutory fine, mandatory batch seizure (Sec. 15) & court prosecution',
    compoundingEligible: false,
    janVishwasUpdate: 'Strict liability retained for short-weight fraud and toxic adulteration; triggers FSSAI / Drugs Act dual trial.',
  },
  {
    offenceCode: 'SEC-18-MRP',
    provision: 'Section 18 & Rule 18(2) · Overcharging Above MRP / Sticker Tampering',
    description:
      'Charging higher than declared MRP, altering/obliterating original printed MRP, or affixing unauthorized dual price stickers outside statutory GST transition notifications.',
    firstOffenceFineInr: 25000,
    secondOffenceFineInr: 50000,
    subsequentPenalty: 'Up to ₹1,00,000 fine & confiscation of entire retail stock',
    compoundingEligible: true,
    janVishwasUpdate: 'Applies equally to offline retail, quick-commerce, and digital marketplaces (Rule 6(10)).',
  },
  {
    offenceCode: 'SEC-25-27',
    provision: 'Sections 25 & 27 · Unverified Weighing Instruments & False Declarations',
    description:
      'Use of non-verified weights/measures in packing lines or deceptive quantity misrepresentation.',
    firstOffenceFineInr: 25000,
    secondOffenceFineInr: 50000,
    subsequentPenalty: 'Fine up to ₹1,00,000 (decriminalized for initial offences under Jan Vishwas Act 2023)',
    compoundingEligible: true,
    janVishwasUpdate: 'Jan Vishwas Act, 2023 replaced Section 25 1st-offence imprisonment with scaled civil monetary fine.',
  },
];

export const INITIAL_PROHIBITED_INGREDIENTS: ProhibitedIngredientRule[] = [
  {
    id: 'ING-DYE-01',
    name: 'Non-Permitted Industrial Dye / Chemical Colorant (Rhodamine B / Metanil Yellow / Sudan Dye)',
    keywords: ['rhodamine', 'metanil yellow', 'sudan dye', 'non-permitted color', 'industrial dye', 'auramine'],
    category: 'BANNED_SUBSTANCE',
    whyIllegal:
      'Use of non-food-grade industrial textile/leather dyes (Rhodamine B, Metanil Yellow, Sudan I–IV) is strictly prohibited across all food commodities. Proven carcinogen causing hepatocellular toxicity, mutagenic damage, and acute organ necrosis.',
    statutoryViolation:
      'Section 36(2) Legal Metrology Act, 2009 & FSSAI (Prohibition and Restrictions on Sales) Regulations, 2011 (2024 Enforcement Directive)',
    fineInr: 50000,
    severity: 'CRITICAL',
    remediationSuggestion:
      'Immediately cease batch dispatch and recall stock. Substitute synthetic industrial dye with FSSAI-permitted natural extracts such as Paprika Oleoresin (INS 160c) or Beetroot Red (INS 162).',
    amendmentReference: 'FSSAI Zero-Tolerance Dye Directive 2024 & Sec. 36(2)',
    active: true,
  },
  {
    id: 'ING-BAK-02',
    name: 'Potassium Bromate / Potassium Iodate (Banned Flour Improver)',
    keywords: ['potassium bromate', 'potassium iodate', 'bromate'],
    category: 'BANNED_SUBSTANCE',
    whyIllegal:
      'Potassium bromate is a Category 2B carcinogen banned across India since June 2016 in all bread, bakery, and maida flour treatments; Potassium Iodate is likewise prohibited in bread production.',
    statutoryViolation:
      'Section 36(1) Legal Metrology Act & Food Safety and Standards (Food Products Standards & Food Additives) Amendment Regulations',
    fineInr: 50000,
    severity: 'CRITICAL',
    remediationSuggestion:
      'Replace potassium bromate/iodate with legal enzymatic flour improvers such as Ascorbic Acid (Vitamin C, INS 300) or Fungal Alpha-Amylase (INS 1100).',
    amendmentReference: 'FSSAI Food Additives Ban Notification',
    active: true,
  },
  {
    id: 'ING-HNY-03',
    name: 'Inverted Sugar Syrup / High Fructose Corn Syrup (HFCS) in Pure Honey',
    keywords: ['invert sugar', 'inverted sugar', 'high fructose', 'hfcs', 'corn syrup', 'sugar syrup', 'maltose syrup', 'rice syrup'],
    requiredContextKeywords: ['honey'],
    category: 'DECEPTIVE_ADULTERANT',
    whyIllegal:
      'Commodity marketed as "Pure Natural Honey" while containing industrially synthesized C3/C4 sugar syrups violates FSSAI Honey Identity Standards (C13/C12 NMR/SMR limits) and constitutes misleading declaration under Section 18.',
    statutoryViolation:
      'Section 18 & Section 36(1) Legal Metrology Act, 2009 (Amended by Jan Vishwas Act 2023) & FSSAI Honey NMR Standards',
    fineInr: 25000,
    severity: 'HIGH',
    remediationSuggestion:
      'Remove "Pure Natural Honey" claim from PDP, reclassify commodity accurately as "Honey-Flavoured Blended Syrup", or reformulate with 100% NMR-verified natural floral bee honey.',
    amendmentReference: 'FSSAI Honey Adulteration NMR/SMR Mandate & Rule 6(1)(b)',
    active: true,
  },
  {
    id: 'ING-OIL-04',
    name: 'Mineral Oil / Liquid Paraffin / Argemone in Edible Fats & Ghee',
    keywords: ['mineral oil', 'liquid paraffin', 'argemone'],
    requiredContextKeywords: ['oil', 'ghee', 'butter', 'fat'],
    category: 'BANNED_SUBSTANCE',
    whyIllegal:
      'Petroleum-derived mineral hydrocarbons and argemone alkaloids are strictly barred in edible oils and ghee. They impair fat-soluble vitamin absorption and trigger toxic dropsy/organ failure.',
    statutoryViolation:
      'Section 36(2) Legal Metrology Act & FSSAI (Prohibition and Restrictions on Sales) Reg. 2.1.1',
    fineInr: 50000,
    severity: 'CRITICAL',
    remediationSuggestion:
      'Purge formulation of mineral hydrocarbons and formulate exclusively with refined/cold-pressed edible vegetable oils or dairy milk fat conforming to AGMARK & FSSAI standards.',
    amendmentReference: 'FSSAI Edible Oil Purity Standards',
    active: true,
  },
  {
    id: 'ING-MSG-05',
    name: 'Monosodium Glutamate (MSG / INS 621) in Infant / Child Nutrition',
    keywords: ['msg', 'monosodium glutamate', 'e621', 'ins 621'],
    requiredContextKeywords: ['baby', 'infant', 'child', 'toddler'],
    category: 'RESTRICTED_ADDITIVE',
    whyIllegal:
      'MSG addition is strictly prohibited in foods formulated for infants under 12 months, and mandatory bold front-panel advisory "NOT RECOMMENDED FOR INFANTS BELOW 12 MONTHS" is required wherever permitted in adult foods.',
    statutoryViolation:
      'Section 36(1) Legal Metrology Act & FSSAI (Labelling and Display) Regulations 2020 Schedule II',
    fineInr: 25000,
    severity: 'HIGH',
    remediationSuggestion:
      'Eliminate MSG (INS 621) from infant/child formulations completely; for adult savoury products, use natural yeast extract or display the mandatory FSSAI bold warning box.',
    amendmentReference: 'FSSAI (Labelling & Display) Regulations 2020 (Amended 2023)',
    active: true,
  },
  {
    id: 'ING-COS-06',
    name: 'Hydroquinone / Clobetasol Propionate / Mercury in OTC Cosmetics',
    keywords: ['hydroquinone', 'clobetasol', 'betamethasone', 'mercury', 'steroid'],
    requiredCategoryMatch: 'Cosmetics',
    category: 'BANNED_SUBSTANCE',
    whyIllegal:
      'Prescription-only corticosteroids and hydroquinone/mercury salts illegally blended into OTC skin creams cause irreversible dermal atrophy, exogenous ochronosis, and renal mercury toxicity.',
    statutoryViolation:
      'Section 36(1) Legal Metrology Act & Cosmetics Rules, 2020 / Drugs and Cosmetics Act Schedule S',
    fineInr: 50000,
    severity: 'CRITICAL',
    remediationSuggestion:
      'Eliminate unscheduled steroids, hydroquinone, and heavy metals. Reformulate using safe Schedule S compliant brightening actives such as Niacinamide (Vitamin B3) or Alpha Arbutin.',
    amendmentReference: 'Cosmetics Rules, 2020 (CDSCO Schedule S Enforcement)',
    active: true,
  },
  {
    id: 'ING-SPC-07',
    name: 'Lead Chromate / Chalk / Metanil Yellow in Turmeric & Spices',
    keywords: ['lead chromate', 'metanil yellow', 'chalk', 'lead salt', 'brick powder'],
    requiredContextKeywords: ['turmeric', 'haldi', 'spice', 'masala', 'chilli'],
    category: 'BANNED_SUBSTANCE',
    whyIllegal:
      'Lead chromate is an acute neurotoxic heavy-metal pigment applied to polish/brighten turmeric rhizomes and powder. Causes permanent cognitive impairment, anemia, and renal failure.',
    statutoryViolation:
      'Section 36(2) Legal Metrology Act, 2009 & FSSAI (Contaminants, Toxins and Residues) Regulations',
    fineInr: 50000,
    severity: 'CRITICAL',
    remediationSuggestion:
      'Prohibit all external polishing pigments and mineral fillers. Supply pure unpolished Curcuma longa powder meeting minimum 2.0–3.0% natural curcuminoid content.',
    amendmentReference: 'FSSAI Heavy Metals & Spice Adulteration Order',
    active: true,
  },
  {
    id: 'ING-PHM-08',
    name: 'Diethylene Glycol (DEG) / Ethylene Glycol Industrial Solvent Contaminant',
    keywords: ['diethylene glycol', 'ethylene glycol', 'deg contaminant'],
    category: 'BANNED_SUBSTANCE',
    whyIllegal:
      'Toxic industrial coolant substituting for pharmaceutical-grade Propylene Glycol or Glycerine in oral syrups/liquids. Lethal nephrotoxin causing acute kidney failure and fatality.',
    statutoryViolation:
      'Section 36(2) Legal Metrology Act & Drugs and Cosmetics Act Section 17B (Adulterated & Spurious Drugs) + CDSCO 2023 Export/Domestic Testing Order',
    fineInr: 100000,
    severity: 'CRITICAL',
    remediationSuggestion:
      'Immediate recall and destruction of batch. Procure exclusively 99.8% IP/USP grade Glycerol/Propylene Glycol tested via GC-FID for zero DEG/EG (< 0.1% limit).',
    amendmentReference: 'CDSCO & MoHFW Mandatory DEG/EG Syrup Assay Mandate (2023–2025)',
    active: true,
  },
  {
    id: 'ING-JCE-09',
    name: 'Undeclared Artificial Intense Sweetener in 100% Pure Fruit Juice',
    keywords: ['aspartame', 'acesulfame', 'saccharin', 'sucralose', 'neotame'],
    requiredContextKeywords: ['100%', 'pure', 'natural', 'fresh juice'],
    category: 'DECEPTIVE_ADULTERANT',
    whyIllegal:
      'Beverage claimed as "100% Pure Fruit Juice" while containing synthetic non-nutritive sweeteners breaches FSSAI 2024 "100% Fruit Juice" misleading claim prohibition and Section 18 deceptive packaging rules.',
    statutoryViolation:
      'Section 18 & Section 36(1) Legal Metrology Act, 2009 & FSSAI June 2024 Directive Banning "100% Fruit Juice" Claims on Reconstituted/Sweetened Drinks',
    fineInr: 25000,
    severity: 'HIGH',
    remediationSuggestion:
      'Eliminate all synthetic sweeteners and formulate solely with 100% direct-pressed fruit juice, or remove "100% / Pure" branding and add mandatory FSSAI Artificial Sweetener Front-Panel Declaration.',
    amendmentReference: 'FSSAI Directive on "100% Fruit Juice" Claims (June 2024)',
    active: true,
  },
  {
    id: 'ING-PFA-10',
    name: 'Undeclared Foreign Starch / Rice Bran Adulterant in Spices',
    keywords: ['undeclared starch', 'foreign starch', 'sawdust', 'exhausted spice'],
    category: 'DECEPTIVE_ADULTERANT',
    whyIllegal:
      'Bulking ground spices with undeclared cheap starch fillers deceives consumers on active spice quantity and violates purity & generic name declaration rules.',
    statutoryViolation:
      'Section 18 & Section 36(1) Legal Metrology Act, 2009 & Rule 6(1)(b)',
    fineInr: 25000,
    severity: 'HIGH',
    remediationSuggestion:
      'Eliminate starch filler completely to restore 100% authentic spice purity, or re-label truthfully as "Blended Seasoning Powder with Cereal Starch".',
    amendmentReference: 'LMPCR Rule 6(1)(b) & FSSAI Spice Purity Standards',
    active: true,
  },
];

export const INITIAL_GAZETTE_NOTIFICATIONS: GazetteNotification[] = [
  {
    id: 'GAZ-2022-779E',
    gazetteNumber: 'G.S.R. 779(E) · LMPCR (Amendment) Rules',
    title: 'Mandatory Unit Sale Price (USP) & Omission of Rule 5 Fixed Pack Sizes',
    authority: 'Department of Consumer Affairs, Ministry of Consumer Affairs, Food & Public Distribution',
    publishedDate: '2021-11-02',
    effectiveDate: '2022-10-01',
    summary:
      'Omitted Rule 5 (Second Schedule fixed standard pack quantities) and introduced mandatory Unit Sale Price (Rule 6(1)(da)) per g/mL (<1 kg/L) or per kg/L (>=1 kg/L), rounded to 2 decimal places.',
    affectedRules: ['Rule 6(1)(c) & Rule 12', 'Rule 6(1)(da)'],
  },
  {
    id: 'GAZ-2023-JANV',
    gazetteNumber: 'Act No. 18 of 2023 · Jan Vishwas (Amendment of Provisions) Act',
    title: 'Decriminalization & Revised Monetary Compounding Fines under Legal Metrology Act, 2009',
    authority: 'Ministry of Law & Justice / Department of Consumer Affairs',
    publishedDate: '2023-08-11',
    effectiveDate: '2023-10-01',
    summary:
      'Substituted initial-offence imprisonment terms under Sections 25, 27–31, 34, 35 & 36(1) with enhanced graded monetary fines (₹25,000 1st offence; ₹50,000 2nd offence; ₹1,00,000+ subsequent).',
    affectedRules: ['Rule 6(1)(a)', 'Rule 6(1)(e)', 'Rule 6(1)(da)'],
  },
  {
    id: 'GAZ-2023-QR',
    gazetteNumber: 'G.S.R. 471(E) / Electronics Packaging QR & Spare-Part Exemption',
    title: 'Electronic Products QR Code Disclosure & Combination Package Generic Rules',
    authority: 'Legal Metrology Division, Dept. of Consumer Affairs',
    publishedDate: '2023-06-28',
    effectiveDate: '2024-01-01',
    summary:
      'Permitted electronic items to convey detailed secondary/servicing info via QR code while keeping mandatory manufacturer/importer, net quantity, MRP, USP, and consumer care printed on PDP.',
    affectedRules: ['Rule 6(1)(a)', 'Rule 6(1)(b)'],
  },
  {
    id: 'GAZ-2024-FSSAI',
    gazetteNumber: 'FSSAI Notification June 2024 · Prohibit "100% Fruit Juice" & High-Risk Dyes',
    title: 'Ban on "100% Fruit Juice" Claims & Zero-Tolerance Industrial Dye Crackdown (Rhodamine B)',
    authority: 'Food Safety and Standards Authority of India (FSSAI)',
    publishedDate: '2024-06-03',
    effectiveDate: '2024-09-01',
    summary:
      'Directed all FBOs to remove misleading "100% Fruit Juice" claims on reconstituted/sweetened juices and intensified national enforcement banning Rhodamine B & non-permitted food colours.',
    affectedRules: ['Rule 6(1)(b)'],
  },
  {
    id: 'GAZ-2025-GST-MRP',
    gazetteNumber: 'DoCA Circular 2024–2025 · Revised MRP Stickering & E-Commerce Rule 6(10)',
    title: 'Strict Prohibition on Unauthorized MRP Over-Stickering & Mandatory Marketplace Disclosures',
    authority: 'Department of Consumer Affairs, Government of India',
    publishedDate: '2025-02-14',
    effectiveDate: '2025-03-01',
    summary:
      'Reiterated strict Section 18 & Rule 18(2) enforcement barring retail price over-stickering and mandating upfront pre-checkout display of Country of Origin, USP, MRP, and Importer on e-commerce platforms.',
    affectedRules: ['Rule 6(1)(e)', 'Rule 6(1)(g) & Rule 6(10)'],
  },
];

export const INITIAL_RULES_DATASET: DynamicRulesDataset = {
  version: 'LMPCR-2011.2026.1',
  lastSyncedAt: '2026-03-01T09:00:00Z',
  syncStatus: 'BASELINE',
  syncAuthorityNote:
    'Verified Statutory Baseline incorporating LMPCR 2011 (2022–2025 Amendments), Jan Vishwas Act 2023 Penalty Reforms, E-Commerce Rule 6(10), and FSSAI Labelling & Additive Bans.',
  rules: LMPCR_RULES,
  fontSizeTable: FONT_SIZE_TABLE,
  penaltySchedule: PENALTY_SCHEDULE,
  prohibitedIngredients: INITIAL_PROHIBITED_INGREDIENTS,
  gazetteNotifications: INITIAL_GAZETTE_NOTIFICATIONS,
  groundingSources: [
    {
      title: 'Department of Consumer Affairs — Legal Metrology Division',
      uri: 'https://consumeraffairs.nic.in/organisation-and-units/division/legal-metrology/legal-metrology-packaged-commodities-rules',
    },
    {
      title: 'The Jan Vishwas (Amendment of Provisions) Act, 2023 — Gazette of India',
      uri: 'https://egazette.gov.in/',
    },
    {
      title: 'FSSAI Food Safety & Standards (Labelling and Display) Regulations',
      uri: 'https://www.fssai.gov.in/cms/food-safety-and-standards-regulations.php',
    },
  ],
};
