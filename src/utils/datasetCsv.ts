import { makeGs1Gtin13 } from '../data/legalMetrologyDataset';
import { SyntheticDatasetRecord, SyntheticGroundTruthStatus } from '../types/metrology';

/**
 * Parses a delimited string (auto-detecting comma vs tab delimiter) into rows of fields,
 * adhering to RFC-4180 quote escaping rules.
 */
export function parseDelimitedRows(rawText: string): {
  delimiter: ',' | '\t';
  rows: string[][];
} {
  const clean = rawText.replace(/^\uFEFF/, '').trim();
  if (!clean) return { delimiter: ',', rows: [] };

  const firstNewline = clean.search(/\r?\n/);
  const headerSample = firstNewline >= 0 ? clean.slice(0, firstNewline) : clean;
  const tabCount = (headerSample.match(/\t/g) || []).length;
  const commaCount = (headerSample.match(/,/g) || []).length;
  const delimiter: ',' | '\t' = tabCount > commaCount ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);

  return { delimiter, rows };
}

function deterministicGtinFromId(id: string, rowIdx: number): string {
  let hash = 100000 + rowIdx * 97;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) % 900000000;
  }
  const base9 = String(Math.abs(hash)).padStart(9, '0').slice(0, 9);
  return makeGs1Gtin13(`890${base9}`);
}

function normalizeGroundTruthStatus(raw: string): SyntheticGroundTruthStatus {
  const val = raw.trim().toLowerCase();
  if (
    val === 'non-compliant' ||
    val === 'non_compliant' ||
    val === 'noncompliant' ||
    val.includes('non-compliance') ||
    val.includes('non compliance') ||
    val.includes('review') ||
    val.includes('fail') ||
    val.includes('defect')
  ) {
    return 'NON-COMPLIANT';
  }
  return 'COMPLIANT';
}

function mapPackCheckCategory(rawCategory: string): string {
  const c = rawCategory.trim().toLowerCase();
  if (
    c.includes('rice') ||
    c.includes('coffee') ||
    c.includes('biscuit') ||
    c.includes('flour') ||
    c.includes('oil') ||
    c.includes('water') ||
    c.includes('tea') ||
    c.includes('spice')
  ) {
    return 'Packaged Food';
  }
  if (c.includes('shampoo') || c.includes('cream') || c.includes('lotion') || c.includes('cosmetic')) {
    return 'Cosmetics';
  }
  if (c.includes('soap') || c.includes('detergent') || c.includes('cleaner')) {
    return 'FMCG';
  }
  if (c.includes('electronic') || c.includes('charger') || c.includes('cable') || c.includes('bulb')) {
    return 'Electronics';
  }
  if (c.includes('pharma') || c.includes('tablet') || c.includes('medicine') || c.includes('drops')) {
    return 'Pharmaceuticals';
  }
  return rawCategory.trim() || 'FMCG';
}

/**
 * Parses either standard Compliance Dataset CSV/TSV files or the bundled
 * PackCheck 1,000-record synthetic TSV/CSV format into SyntheticDatasetRecord[].
 */
export function parseDatasetCsvOrTsv(rawText: string): {
  records: SyntheticDatasetRecord[];
  detectedFormat: 'STANDARD_CSV' | 'PACKCHECK_DATASET';
  skippedRows: number;
} {
  const { rows } = parseDelimitedRows(rawText);
  if (rows.length < 2) {
    return { records: [], detectedFormat: 'STANDARD_CSV', skippedRows: 0 };
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const isPackCheck =
    headers.includes('record_id') &&
    headers.includes('product_category') &&
    headers.includes('ground_truth_label');

  const colIndex = (aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headers.indexOf(alias);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const getVal = (cells: string[], aliases: string[]): string => {
    const idx = colIndex(aliases);
    return idx >= 0 && idx < cells.length ? (cells[idx] || '').trim() : '';
  };

  const records: SyntheticDatasetRecord[] = [];
  let skippedRows = 0;

  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    if (isPackCheck) {
      const productId = getVal(cells, ['record_id']) || `PC-${String(i).padStart(4, '0')}`;
      const productName = getVal(cells, ['product_name']);
      const rawCat = getVal(cells, ['product_category']);
      if (!productName && !rawCat) {
        skippedRows++;
        continue;
      }

      const skuGtin = deterministicGtinFromId(productId, i);
      const mrpNum = getVal(cells, ['mrp_value_inr']);
      const inclusiveRaw = getVal(cells, ['mrp_inclusive_of_all_taxes_text_present']).toUpperCase();
      const mrpDeclared = mrpNum
        ? inclusiveRaw === 'FALSE'
          ? `₹${Number(mrpNum).toFixed(2)}`
          : `₹${Number(mrpNum).toFixed(2)} (Incl. of all taxes)`
        : '[MISSING MRP]';

      const netQty =
        getVal(cells, ['net_quantity_value']) || getVal(cells, ['net_quantity_unit']) || '[MISSING]';

      const mfgName = getVal(cells, ['manufacturer_or_packer_name']);
      const mfgAddr = getVal(cells, ['manufacturer_or_packer_address']);
      const mfgPin = getVal(cells, ['manufacturer_or_packer_pin']);
      const manufacturerDetails = [mfgName, mfgAddr, mfgPin ? `PIN: ${mfgPin}` : '']
        .filter(Boolean)
        .join(', ');

      const ccPhone = getVal(cells, ['consumer_care_phone']);
      const ccEmail = getVal(cells, ['consumer_care_email']);
      const ccName = getVal(cells, ['consumer_care_name']);
      const consumerCare =
        [ccPhone, ccEmail].filter(Boolean).join(' | ') ||
        (ccName ? `${ccName} [Contact Missing]` : '[Consumer Care Missing]');

      const groundTruthRaw = getVal(cells, ['ground_truth_label']);
      const status = normalizeGroundTruthStatus(groundTruthRaw);
      const issuesFound = getVal(cells, ['issues_found']);
      const violationReason =
        status === 'NON-COMPLIANT'
          ? issuesFound && !issuesFound.toLowerCase().startsWith('none detected')
            ? issuesFound
            : 'Dataset flagged potential LM-PCR 2011 non-compliance'
          : '';

      records.push({
        product_id: productId,
        sku_gtin: skuGtin,
        product_name: productName || rawCat,
        category: mapPackCheckCategory(rawCat),
        mrp_declared: mrpDeclared,
        net_quantity: netQty,
        mfg_date: getVal(cells, ['packing_or_import_month_year']) || '[MISSING]',
        expiry_date: 'Per Pack',
        manufacturer_details: manufacturerDetails || '[Manufacturer Missing]',
        consumer_care: consumerCare,
        country_of_origin: getVal(cells, ['country_of_origin']) || '[MISSING]',
        expected_qr_payload: `https://id.gs1.org/01/0${skuGtin}/10/${encodeURIComponent(productId)}?mrp=${mrpNum || '0'}`,
        ground_truth_status: status,
        violation_reason: violationReason,
      });
      continue;
    }

    // Standard schema parsing
    const productName = getVal(cells, ['product_name', 'productname', 'name']);
    const productId = getVal(cells, ['product_id', 'productid', 'id']) || `CSV-${String(i).padStart(3, '0')}`;
    const rawGtin = getVal(cells, ['sku_gtin', 'gtin', 'sku', 'barcode']);
    if (!productName && !rawGtin) {
      skippedRows++;
      continue;
    }

    const skuGtin = rawGtin || deterministicGtinFromId(productId, i);
    const status = normalizeGroundTruthStatus(
      getVal(cells, ['ground_truth_status', 'groundtruthstatus', 'status', 'verdict']) || 'COMPLIANT'
    );
    const violationReason = getVal(cells, ['violation_reason', 'violationreason', 'issues_found', 'reason']);

    records.push({
      product_id: productId,
      sku_gtin: skuGtin,
      product_name: productName || `Commodity ${skuGtin}`,
      category: getVal(cells, ['category', 'product_category']) || 'FMCG',
      mrp_declared: getVal(cells, ['mrp_declared', 'mrp']) || '₹0.00',
      net_quantity: getVal(cells, ['net_quantity', 'netqty', 'quantity']) || '—',
      mfg_date: getVal(cells, ['mfg_date', 'mfgdate', 'packing_date']) || '—',
      expiry_date: getVal(cells, ['expiry_date', 'expirydate', 'exp_date']) || '—',
      manufacturer_details: getVal(cells, ['manufacturer_details', 'manufacturer']) || '—',
      consumer_care: getVal(cells, ['consumer_care', 'consumercare']) || '—',
      country_of_origin: getVal(cells, ['country_of_origin', 'origin']) || 'India',
      expected_qr_payload:
        getVal(cells, ['expected_qr_payload', 'qr_payload']) ||
        `https://id.gs1.org/01/0${skuGtin.replace(/\D/g, '')}/10/${encodeURIComponent(productId)}`,
      ground_truth_status: status,
      violation_reason: status === 'NON-COMPLIANT' ? violationReason : '',
    });
  }

  return {
    records,
    detectedFormat: isPackCheck ? 'PACKCHECK_DATASET' : 'STANDARD_CSV',
    skippedRows,
  };
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const DATASET_CSV_HEADERS = [
  'product_id',
  'sku_gtin',
  'product_name',
  'category',
  'mrp_declared',
  'net_quantity',
  'mfg_date',
  'expiry_date',
  'manufacturer_details',
  'consumer_care',
  'country_of_origin',
  'expected_qr_payload',
  'ground_truth_status',
  'violation_reason',
] as const;

export function exportDatasetToCsv(records: SyntheticDatasetRecord[]): string {
  const headerLine = DATASET_CSV_HEADERS.join(',');
  const dataLines = records.map((rec) =>
    [
      rec.product_id,
      rec.sku_gtin,
      rec.product_name,
      rec.category,
      rec.mrp_declared,
      rec.net_quantity,
      rec.mfg_date,
      rec.expiry_date,
      rec.manufacturer_details,
      rec.consumer_care,
      rec.country_of_origin,
      rec.expected_qr_payload,
      rec.ground_truth_status,
      rec.violation_reason,
    ]
      .map((cell) => escapeCsvCell(cell ?? ''))
      .join(',')
  );
  return [headerLine, ...dataLines].join('\n');
}
