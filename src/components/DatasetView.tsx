import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Play,
  RotateCcw,
  Search,
  Upload,
  XCircle,
} from 'lucide-react';
import { DATASET_METADATA, PRELOADED_LEGAL_METROLOGY_DATASET } from '../data/legalMetrologyDataset';
import { SyntheticDatasetRecord } from '../types/metrology';
import { exportDatasetToCsv, parseDatasetCsvOrTsv } from '../utils/datasetCsv';
import { useToast } from './ToastProvider';

interface DatasetViewProps {
  dataset: SyntheticDatasetRecord[];
  onReplaceDataset: (records: SyntheticDatasetRecord[], sourceLabel: string) => void;
  onAppendDataset: (records: SyntheticDatasetRecord[], sourceLabel: string) => void;
  onResetDataset: () => void;
  datasetSourceLabel: string;
  onSimulateInWebcam?: (record: SyntheticDatasetRecord) => void;
}

const PAGE_SIZE = 10;

export const DatasetView: React.FC<DatasetViewProps> = ({
  dataset,
  onReplaceDataset,
  onAppendDataset,
  onResetDataset,
  datasetSourceLabel,
  onSimulateInWebcam,
}) => {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadMode, setUploadMode] = useState<'replace' | 'append'>('replace');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMPLIANT' | 'NON-COMPLIANT'>('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isLoadingBundled, setIsLoadingBundled] = useState(false);
  const [isParsingCsv, setIsParsingCsv] = useState(false);

  const stats = useMemo(() => {
    const total = dataset.length;
    const compliant = dataset.filter((r) => r.ground_truth_status === 'COMPLIANT').length;
    const nonCompliant = total - compliant;
    const categories = Array.from(new Set(dataset.map((r) => r.category).filter(Boolean))).sort();
    const compliantPct = total > 0 ? Math.round((compliant / total) * 100) : 0;
    return { total, compliant, nonCompliant, categories, compliantPct };
  }, [dataset]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dataset.filter((rec) => {
      if (categoryFilter !== 'ALL' && rec.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && rec.ground_truth_status !== statusFilter) return false;
      if (!q) return true;
      return (
        rec.product_id.toLowerCase().includes(q) ||
        rec.sku_gtin.toLowerCase().includes(q) ||
        rec.product_name.toLowerCase().includes(q) ||
        rec.category.toLowerCase().includes(q) ||
        rec.manufacturer_details.toLowerCase().includes(q) ||
        rec.violation_reason.toLowerCase().includes(q)
      );
    });
  }, [dataset, categoryFilter, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRecords.slice(start, start + PAGE_SIZE);
  }, [filteredRecords, safePage]);

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    setCurrentPage(1);
  };

  const handleCategoryChange = (val: string) => {
    setCategoryFilter(val);
    setCurrentPage(1);
  };

  const handleStatusChange = (val: 'ALL' | 'COMPLIANT' | 'NON-COMPLIANT') => {
    setStatusFilter(val);
    setCurrentPage(1);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsParsingCsv(true);
    try {
      const text = await file.text();
      const parsed = parseDatasetCsvOrTsv(text);
      if (parsed.records.length === 0) {
        setNotice({
          type: 'error',
          text: `No valid product records found in "${file.name}". Ensure CSV headers include product_name / sku_gtin or PackCheck dataset columns.`,
        });
        showToast('CSV Import Failed', {
          description: `No valid records detected in ${file.name}`,
          variant: 'error',
        });
        return;
      }

      if (uploadMode === 'replace') {
        onReplaceDataset(parsed.records, `Custom CSV: ${file.name}`);
      } else {
        onAppendDataset(parsed.records, `Appended CSV: ${file.name}`);
      }
      setCurrentPage(1);
      setNotice({
        type: 'success',
        text: `${uploadMode === 'replace' ? 'Loaded' : 'Appended'} ${parsed.records.length} synthetic records from "${file.name}" (${parsed.detectedFormat === 'PACKCHECK_DATASET' ? 'PackCheck TSV/CSV schema' : 'Standard CSV schema'}).`,
      });
      showToast(`Synthetic CSV Dataset Loaded (${parsed.records.length} Records)`, {
        description: file.name,
        variant: 'success',
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || `Failed to read CSV file "${file.name}".`,
      });
      showToast('Failed to Read CSV File', {
        description: err?.message || file.name,
        variant: 'error',
      });
    } finally {
      setIsParsingCsv(false);
    }
  };

  const handleLoadBundledPackCheck = async () => {
    setIsLoadingBundled(true);
    setNotice(null);
    try {
      const res = await fetch(DATASET_METADATA.bundledPackCheckCsvPath);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading bundled 1,000-record dataset.`);
      }
      const text = await res.text();
      const parsed = parseDatasetCsvOrTsv(text);
      if (parsed.records.length === 0) {
        throw new Error('Bundled PackCheck CSV contained zero valid rows.');
      }
      if (uploadMode === 'replace') {
        onReplaceDataset(parsed.records, 'PackCheck Synthetic Dataset (1,000 Records)');
      } else {
        onAppendDataset(parsed.records, 'Built-in + PackCheck (1,000 Records)');
      }
      setCurrentPage(1);
      setNotice({
        type: 'success',
        text: `${uploadMode === 'replace' ? 'Loaded' : 'Appended'} ${parsed.records.length} records from PackCheck Legal Metrology Synthetic Dataset.`,
      });
      showToast(`Synthetic CSV Dataset Loaded (${parsed.records.length} Records)`, {
        description: 'PackCheck Synthetic Dataset',
        variant: 'success',
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'Unable to load bundled PackCheck dataset.',
      });
      showToast('Failed to Load Bundled Dataset', {
        description: err?.message || 'Unavailable',
        variant: 'error',
      });
    } finally {
      setIsLoadingBundled(false);
    }
  };

  const handleExportCsv = () => {
    const csvContent = exportDatasetToCsv(dataset);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `legal_metrology_synthetic_dataset_${dataset.length}_records.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setNotice({
      type: 'success',
      text: `Exported ${dataset.length} records to legal_metrology_synthetic_dataset_${dataset.length}_records.csv.`,
    });
    showToast(`Dataset Exported (.CSV)`, {
      description: `${dataset.length} synthetic SKU records downloaded`,
      variant: 'success',
    });
  };

  const isCustomOrExpanded =
    dataset.length !== PRELOADED_LEGAL_METROLOGY_DATASET.length ||
    datasetSourceLabel !== 'Built-in Preloaded (v1.0)';

  return (
    <div className="space-y-5">
      {/* Header Bar with Upload & Export Action Buttons */}
      <div className="bg-[#FFFFFF] border border-[#E2DFD7] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#5A606A]">
            <span className="font-semibold text-[#1B3B6F]">COMPLIANCE DATASET BENCHMARK</span>
            <span aria-hidden="true">·</span>
            <span>{datasetSourceLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{stats.total} active SKUs</span>
          </div>
          <h2 className="text-lg font-bold text-[#16181D] tracking-tight">
            {DATASET_METADATA.name}
          </h2>
          <p className="text-xs text-[#5A606A]">
            Preloaded Indian packaged commodity test cases wired to the Live Webcam &amp; QR Code Analyzer for instant ground-truth validation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center rounded-md border border-[#E2DFD7] bg-[#F7F6F2] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setUploadMode('replace')}
              className={`px-2.5 py-1 rounded font-semibold cursor-pointer whitespace-nowrap ${
                uploadMode === 'replace'
                  ? 'bg-[#FFFFFF] text-[#16181D] border border-[#E2DFD7]'
                  : 'text-[#5A606A] hover:text-[#16181D]'
              }`}
            >
              Replace Mode
            </button>
            <button
              type="button"
              onClick={() => setUploadMode('append')}
              className={`px-2.5 py-1 rounded font-semibold cursor-pointer whitespace-nowrap ${
                uploadMode === 'append'
                  ? 'bg-[#FFFFFF] text-[#16181D] border border-[#E2DFD7]'
                  : 'text-[#5A606A] hover:text-[#16181D]'
              }`}
            >
              Append Mode
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,text/csv,text/tab-separated-values"
            onChange={handleFileUpload}
            className="hidden"
            aria-label="Upload Custom CSV Dataset File"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 rounded-md border border-[#1B3B6F] bg-[#FFFFFF] hover:bg-[#F7F6F2] text-[#1B3B6F] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Custom CSV Dataset
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-md bg-[#1B3B6F] hover:bg-[#152E58] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Dataset (.CSV)
          </button>
        </div>
      </div>

      {/* Bundled PackCheck 1,000-Row Quick Loader & Status Notice */}
      <div className="bg-[#FFFFFF] border border-[#E2DFD7] rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-[#5A606A]">
          <FileSpreadsheet className="w-4 h-4 text-[#1B3B6F] shrink-0" />
          <span>
            Want extended scale evaluation? Load the bundled <strong>1,000-record PackCheck Synthetic Dataset</strong> CSV or inspect the built-in 20-SKU curated set.
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isLoadingBundled}
            onClick={handleLoadBundledPackCheck}
            className="px-3 py-1.5 rounded-md border border-[#E2DFD7] bg-[#F7F6F2] hover:bg-[#ECEAE3] text-[#16181D] text-[11px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            {isLoadingBundled ? 'Loading 1,000 Records...' : 'Load 1,000-Record PackCheck CSV'}
          </button>
          {isCustomOrExpanded && (
            <button
              type="button"
              onClick={() => {
                onResetDataset();
                setCurrentPage(1);
                setNotice({
                  type: 'success',
                  text: 'Reset active dataset back to the 20 built-in curated SKUs.',
                });
              }}
              className="px-2.5 py-1.5 rounded-md border border-[#E2DFD7] bg-[#FFFFFF] hover:bg-[#F7F6F2] text-[#5A606A] hover:text-[#16181D] text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Built-in (20)
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            notice.type === 'error'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
          }`}
        >
          <span className="font-medium">{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="underline text-[11px] font-semibold cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Dataset Metadata Cards for Project Evaluation */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#FFFFFF] border border-[#E2DFD7] rounded-lg p-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
            Dataset Name
          </div>
          <div className="text-sm font-bold text-[#16181D]">
            {DATASET_METADATA.name}
          </div>
          <div className="text-xs text-[#5A606A]">
            Active Source: <span className="font-medium text-[#16181D]">{datasetSourceLabel}</span>
          </div>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E2DFD7] rounded-lg p-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
            Total Records &amp; Split
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-bold font-mono tabular-nums text-[#16181D]">
              {stats.total}
            </span>
            <span className="text-xs text-[#5A606A] font-mono tabular-nums">
              SKUs across {stats.categories.length} categories
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            <span className="text-[#15803D] font-semibold">
              {stats.compliant} Compliant ({stats.compliantPct}%)
            </span>
            <span className="text-[#E2DFD7]">|</span>
            <span className="text-[#B91C1C] font-semibold">
              {stats.nonCompliant} Non-Compliant ({100 - stats.compliantPct}%)
            </span>
          </div>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E2DFD7] rounded-lg p-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
            Compliance Standard
          </div>
          <div className="text-sm font-bold text-[#16181D]">
            {DATASET_METADATA.complianceStandard}
          </div>
          <div className="text-xs text-[#5A606A]">
            Covers Rule 6(1)(a)–(g) Declarations, Rule 7 PDP Font Height, Rule 12 SI Units &amp; GS1 QR Alignment
          </div>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-[#FFFFFF] border border-[#E2DFD7] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#5A606A] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search by SKU / GTIN, product ID, commodity name, manufacturer, or violation..."
            aria-label="Search compliance dataset"
            className="w-full pl-9 pr-3 py-2 rounded-md border border-[#E2DFD7] bg-[#F7F6F2] text-xs text-[#16181D] focus:bg-[#FFFFFF] focus:border-[#1B3B6F] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={categoryFilter}
            onChange={(e) => handleCategoryChange(e.target.value)}
            aria-label="Filter dataset by category"
            className="px-3 py-2 rounded-md border border-[#E2DFD7] bg-[#FFFFFF] text-xs font-medium text-[#16181D] cursor-pointer"
          >
            <option value="ALL">All Categories ({stats.categories.length})</option>
            {stats.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div className="flex items-center rounded-md border border-[#E2DFD7] bg-[#F7F6F2] p-0.5 text-xs">
            {(['ALL', 'COMPLIANT', 'NON-COMPLIANT'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => handleStatusChange(status)}
                className={`px-2.5 py-1.5 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                  statusFilter === status
                    ? 'bg-[#1B3B6F] text-white'
                    : 'text-[#5A606A] hover:text-[#16181D]'
                }`}
              >
                {status === 'ALL'
                  ? 'All Statuses'
                  : status === 'COMPLIANT'
                  ? 'Compliant'
                  : 'Non-Compliant'}
              </button>
            ))}
          </div>

          <span className="text-xs font-mono tabular-nums text-[#5A606A] pl-1">
            {filteredRecords.length} match{filteredRecords.length === 1 ? '' : 'es'}
          </span>
        </div>
      </div>

      {/* Paginated Dataset Table */}
      <div className="bg-[#FFFFFF] border border-[#E2DFD7] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F7F6F2] border-b border-[#E2DFD7] text-[11px] font-semibold uppercase tracking-wider text-[#5A606A]">
                <th className="py-3 px-3 whitespace-nowrap">ID / SKU GTIN</th>
                <th className="py-3 px-3 whitespace-nowrap">Product &amp; Category</th>
                <th className="py-3 px-3 whitespace-nowrap">MRP Declared</th>
                <th className="py-3 px-3 whitespace-nowrap">Net Qty</th>
                <th className="py-3 px-3 whitespace-nowrap">Mfg / Expiry</th>
                <th className="py-3 px-3 whitespace-nowrap">Manufacturer &amp; Origin</th>
                <th className="py-3 px-3 whitespace-nowrap">Consumer Care</th>
                <th className="py-3 px-3 whitespace-nowrap">Expected QR Payload</th>
                <th className="py-3 px-3 whitespace-nowrap">Ground Truth &amp; Violation</th>
                {onSimulateInWebcam && (
                  <th className="py-3 px-3 text-right whitespace-nowrap">Demo</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2DFD7]">
              {isParsingCsv || isLoadingBundled ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={`skeleton-${idx}`} aria-label="Loading dataset rows">
                    <td
                      colSpan={onSimulateInWebcam ? 10 : 9}
                      className="py-3 px-3"
                    >
                      <div className="h-5 rounded bg-[#F1EFEA] overflow-hidden relative">
                        <div className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent animate-hud-shimmer" />
                      </div>
                    </td>
                  </tr>
                ))
              ) : paginatedRecords.length === 0 ? (
                <tr>
                  <td
                    colSpan={onSimulateInWebcam ? 10 : 9}
                    className="py-12 px-4 text-center text-[#5A606A]"
                  >
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-[#16181D]">
                        No synthetic records match your current search or filter criteria.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCategoryFilter('ALL');
                          setStatusFilter('ALL');
                          setCurrentPage(1);
                        }}
                        className="px-3 py-1.5 rounded-md border border-[#E2DFD7] bg-[#F7F6F2] text-xs font-semibold text-[#16181D] cursor-pointer"
                      >
                        Clear All Filters
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedRecords.map((rec) => {
                  const isCompliant = rec.ground_truth_status === 'COMPLIANT';
                  return (
                    <tr
                      key={`${rec.product_id}-${rec.sku_gtin}`}
                      className="hover:bg-[#F7F6F2]/70 align-top transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                        <div className="font-bold text-[#16181D]">{rec.product_id}</div>
                        <div className="text-[11px] text-[#5A606A]">{rec.sku_gtin}</div>
                      </td>
                      <td className="py-2.5 px-3 min-w-[180px]">
                        <div className="font-semibold text-[#16181D]">{rec.product_name}</div>
                        <div className="text-[11px] text-[#5A606A] mt-0.5">{rec.category}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums min-w-[140px] text-[#16181D]">
                        {rec.mrp_declared}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap text-[#16181D]">
                        {rec.net_quantity}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap text-[11px] text-[#5A606A]">
                        <div>Mfg: {rec.mfg_date || '—'}</div>
                        <div>Exp: {rec.expiry_date || '—'}</div>
                      </td>
                      <td className="py-2.5 px-3 min-w-[200px] text-[11px] text-[#16181D]">
                        <div>{rec.manufacturer_details}</div>
                        <div className="text-[#5A606A] mt-0.5">
                          Origin: {rec.country_of_origin || '[MISSING]'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 min-w-[170px] text-[11px] text-[#5A606A]">
                        {rec.consumer_care}
                      </td>
                      <td className="py-2.5 px-3 max-w-[200px]">
                        <div
                          className="font-mono text-[10px] text-[#1B3B6F] break-all line-clamp-2"
                          title={rec.expected_qr_payload}
                        >
                          {rec.expected_qr_payload}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 min-w-[220px]">
                        <div
                          className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold ${
                            isCompliant ? 'text-[#15803D]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {isCompliant ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{rec.ground_truth_status}</span>
                        </div>
                        {rec.violation_reason ? (
                          <p className="text-[11px] text-[#B91C1C] mt-0.5 leading-snug">
                            {rec.violation_reason}
                          </p>
                        ) : (
                          <p className="text-[11px] text-[#5A606A] mt-0.5">
                            All mandatory LM-PCR 2011 fields verified
                          </p>
                        )}
                      </td>
                      {onSimulateInWebcam && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSimulateInWebcam(rec)}
                            title={`Test ${rec.product_name} in Live Webcam & QR Inspector`}
                            className="px-2.5 py-1.5 rounded border border-[#E2DFD7] bg-[#F7F6F2] hover:bg-[#1B3B6F] hover:text-white hover:border-[#1B3B6F] text-[#16181D] text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            Simulate
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-[#E2DFD7] bg-[#F7F6F2] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#5A606A]">
          <div className="font-mono tabular-nums">
            Showing{' '}
            {filteredRecords.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filteredRecords.length)} of {filteredRecords.length}{' '}
            records (Page {safePage} of {totalPages})
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-[#E2DFD7] bg-[#FFFFFF] hover:bg-[#F7F6F2] disabled:opacity-40 text-[#16181D] font-semibold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <span className="px-2 font-mono tabular-nums font-semibold text-[#16181D]">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-[#E2DFD7] bg-[#FFFFFF] hover:bg-[#F7F6F2] disabled:opacity-40 text-[#16181D] font-semibold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
