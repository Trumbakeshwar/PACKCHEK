import React, { useState } from 'react';
import {
  Search,
  Download,
  FileText,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Send,
} from 'lucide-react';
import { InspectionRecord } from '../types/metrology';

interface RepositoryViewProps {
  inspections: InspectionRecord[];
  onSelectInspection: (inspection: InspectionRecord) => void;
  onOpenReportModal: (inspection: InspectionRecord) => void;
  onOpenNoticeModal: (inspection: InspectionRecord) => void;
  userRole: 'inspector' | 'brand' | 'controller';
}

function getDeclarationValue(insp: InspectionRecord, keyword: string): string {
  const match = insp.declarations.find(
    (d) =>
      d.ruleTitle.toLowerCase().includes(keyword) ||
      d.ruleCode.toLowerCase().includes(keyword)
  );
  if (!match || !match.extractedText) return '—';
  return match.extractedText.length > 24
    ? `${match.extractedText.slice(0, 24)}…`
    : match.extractedText;
}

export const RepositoryView: React.FC<RepositoryViewProps> = ({
  inspections,
  onSelectInspection,
  onOpenReportModal,
  onOpenNoticeModal,
  userRole,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [verdictFilter, setVerdictFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filtered = inspections.filter((item) => {
    const matchesSearch =
      item.productName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.brandName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (item.batchNumber && item.batchNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (item.barcode && item.barcode.includes(searchTerm)) ||
      item.id.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesCategory = categoryFilter === 'all' || item.category === categoryFilter;
    const matchesVerdict = verdictFilter === 'all' || item.verdict === verdictFilter;
    const matchesStatus = statusFilter === 'all' || item.enforcementStatus === statusFilter;

    return matchesSearch && matchesCategory && matchesVerdict && matchesStatus;
  });

  const handleExportCsv = () => {
    const headers = [
      'Inspection ID',
      'Date',
      'Product Name',
      'Brand',
      'Category',
      'Score',
      'Verdict',
      'Violations Count',
      'Enforcement Status',
      'Compounding Fine (INR)',
      'Notice Number',
    ];

    const rows = filtered.map((i) => [
      i.id,
      new Date(i.inspectionDate).toLocaleDateString(),
      `"${i.productName.replace(/"/g, '""')}"`,
      `"${i.brandName.replace(/"/g, '""')}"`,
      i.category,
      i.complianceScore !== null ? i.complianceScore : 'NOT_VERIFIABLE',
      i.verdict,
      i.violationsCount,
      i.enforcementStatus,
      i.potentialFineInr,
      i.noticeDetails?.noticeNumber || 'None',
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `legal_metrology_inspections_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-5">
      {/* Header and Controls */}
      <div className="bg-white rounded-lg border border-[#E2DFD7] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#16181D]">
              Inspection Registry &amp; Evidence Repository
            </h2>
            <p className="text-xs text-[#5A606A] mt-0.5">
              Searchable statutory archive of audited commodities, extracted declarations, and enforcement proceedings.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3.5 py-2 bg-[#1B3B6F] hover:bg-[#152E58] text-white rounded-md text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV Audit Log
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="relative">
            <Search className="w-4 h-4 text-[#5A606A] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search product, brand, batch, barcode..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-[#E2DFD7] focus:outline-none focus:border-[#1B3B6F] bg-white text-[#16181D]"
            />
          </div>

          <div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-[#E2DFD7] focus:outline-none focus:border-[#1B3B6F] bg-white text-[#16181D]"
            >
              <option value="all">All Commodity Categories</option>
              <option value="Food & Beverage">Food &amp; Beverage</option>
              <option value="Cosmetics & Personal Care">Cosmetics &amp; Personal Care</option>
              <option value="Electronics">Electronics &amp; Hardware</option>
              <option value="Household Goods">Household Goods</option>
              <option value="Pharmaceuticals & Health">Pharmaceuticals &amp; Health</option>
              <option value="Stationery & Books">Stationery &amp; Books</option>
              <option value="General Merchandise">General Merchandise</option>
              <option value="Unidentified">Unidentified</option>
            </select>
          </div>

          <div>
            <select
              value={verdictFilter}
              onChange={(e) => setVerdictFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-[#E2DFD7] focus:outline-none focus:border-[#1B3B6F] bg-white text-[#16181D]"
            >
              <option value="all">All Compliance Verdicts</option>
              <option value="COMPLIANT">Compliant Only</option>
              <option value="MINOR_NON_COMPLIANCE">Minor Non-Compliance / Warning</option>
              <option value="SERIOUS_VIOLATION">Serious Statutory Violation</option>
              <option value="INCOMPLETE">Incomplete / Not Verifiable</option>
            </select>
          </div>

          <div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-[#E2DFD7] focus:outline-none focus:border-[#1B3B6F] bg-white text-[#16181D]"
            >
              <option value="all">All Enforcement Statuses</option>
              <option value="PENDING_REVIEW">Pending Review</option>
              <option value="NOTICE_ISSUED">Notice Issued</option>
              <option value="COMPOUNDED">Compounded / Fine Paid</option>
              <option value="CLOSED">Case Closed / Compliant</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table of Records */}
      <div className="bg-white rounded-lg border border-[#E2DFD7] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F7F6F2] border-b border-[#E2DFD7] text-[#5A606A] font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">Commodity / Scan ID</th>
                <th className="py-3 px-4">Brand / Importer</th>
                <th className="py-3 px-4">MRP &amp; Net Qty</th>
                <th className="py-3 px-4">Inspection Date</th>
                <th className="py-3 px-4">Score</th>
                <th className="py-3 px-4">Rule Status</th>
                <th className="py-3 px-4">Enforcement</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2DFD7]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#5A606A]">
                    No inspection records found matching your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const mrp = getDeclarationValue(item, 'retail sale price');
                  const qty = getDeclarationValue(item, 'net quantity');
                  const triggered = item.declarations
                    .filter((d) => d.status === 'NON_COMPLIANT' || d.status === 'WARNING')
                    .slice(0, 2);

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#F7F6F2]/70 transition-colors cursor-pointer group"
                    >
                      <td className="py-3 px-4" onClick={() => onSelectInspection(item)}>
                        <div className="flex items-center gap-3">
                          {item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt={item.productName}
                              className="w-10 h-10 rounded object-cover border border-[#E2DFD7] shrink-0 bg-[#F7F6F2]"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded border border-[#E2DFD7] bg-[#F7F6F2] shrink-0" />
                          )}
                          <div>
                            <p className="font-bold text-[#16181D] group-hover:text-[#1B3B6F] transition-colors">
                              {item.productName}
                            </p>
                            <div className="flex items-center gap-2 text-[11px] text-[#5A606A] font-mono tabular-nums mt-0.5">
                              <span>{item.id}</span>
                              <span>·</span>
                              <span className="font-sans">{item.category}</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4" onClick={() => onSelectInspection(item)}>
                        <span className="font-medium text-[#16181D]">{item.brandName}</span>
                      </td>

                      <td className="py-3 px-4 font-mono tabular-nums text-[11px]" onClick={() => onSelectInspection(item)}>
                        <div className="text-[#16181D] font-semibold">{mrp}</div>
                        <div className="text-[#5A606A]">{qty}</div>
                      </td>

                      <td
                        className="py-3 px-4 text-[#5A606A] font-mono tabular-nums whitespace-nowrap"
                        onClick={() => onSelectInspection(item)}
                      >
                        {new Date(item.inspectionDate).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>

                      <td
                        className="py-3 px-4 font-mono tabular-nums font-bold text-[#16181D]"
                        onClick={() => onSelectInspection(item)}
                      >
                        {item.complianceScore !== null ? `${item.complianceScore}%` : 'N/A'}
                      </td>

                      <td className="py-3 px-4" onClick={() => onSelectInspection(item)}>
                        <div className="space-y-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${
                              item.verdict === 'COMPLIANT'
                                ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                                : item.verdict === 'MINOR_NON_COMPLIANCE' ||
                                  item.verdict === 'INCOMPLETE'
                                ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                                : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                            }`}
                          >
                            {item.verdict === 'COMPLIANT' ? (
                              <CheckCircle2 className="w-3 h-3 text-[#15803D]" />
                            ) : item.verdict === 'MINOR_NON_COMPLIANCE' ||
                              item.verdict === 'INCOMPLETE' ? (
                              <AlertTriangle className="w-3 h-3 text-[#B45309]" />
                            ) : (
                              <XCircle className="w-3 h-3 text-[#B91C1C]" />
                            )}
                            {item.verdict === 'COMPLIANT'
                              ? 'Compliant'
                              : item.verdict === 'MINOR_NON_COMPLIANCE'
                              ? 'Partial'
                              : item.verdict === 'INCOMPLETE'
                              ? 'Incomplete'
                              : 'Violation'}
                          </span>
                          {item.source === 'SAMPLE_DEMO' && (
                            <span className="block text-[9px] font-mono font-bold text-[#B45309]">
                              DEMO DATA
                            </span>
                          )}
                          {triggered.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {triggered.map((t) => (
                                <span
                                  key={t.id}
                                  className="text-[10px] font-mono text-[#5A606A] bg-[#F7F6F2] px-1 rounded border border-[#E2DFD7]"
                                >
                                  {t.ruleCode}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4" onClick={() => onSelectInspection(item)}>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded border uppercase font-semibold whitespace-nowrap ${
                            item.enforcementStatus === 'NOTICE_ISSUED'
                              ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                              : item.enforcementStatus === 'COMPOUNDED'
                              ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                              : item.enforcementStatus === 'CLOSED'
                              ? 'bg-[#F7F6F2] text-[#5A606A] border-[#E2DFD7]'
                              : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                          }`}
                        >
                          {item.enforcementStatus.replace(/_/g, ' ')}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenReportModal(item);
                            }}
                            title="Export Compliance Report"
                            className="p-1.5 text-[#5A606A] hover:text-[#1B3B6F] hover:bg-[#F7F6F2] rounded transition-colors cursor-pointer"
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                          {item.violationsCount > 0 && userRole !== 'brand' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenNoticeModal(item);
                              }}
                              title="Alert Authority / Issue Notice"
                              className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded transition-colors cursor-pointer"
                            >
                              <Send className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
