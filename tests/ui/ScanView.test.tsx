// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ScanView } from '../../src/components/ScanView';
import { SAMPLE_PACKAGES } from '../../src/data/samplePackages';
import { InspectionRecord } from '../../src/types/metrology';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function buildIncompleteInspection(): InspectionRecord {
  return {
    id: 'INSP-2026-9001',
    inspectionDate: '2026-03-01T10:00:00.000Z',
    inspectorId: 'LMO-DL-ND-03',
    inspectorName: 'Anand Verma, Inspector Legal Metrology',
    jurisdiction: 'Field Enforcement Verification',
    productName: 'Unlabeled Tin Container',
    brandName: 'Unidentified Brand',
    category: 'Food & Beverage',
    imageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    declarations: [],
    complianceScore: null,
    packagingScore: null,
    verdict: 'INCOMPLETE',
    enforcementStatus: 'PENDING_REVIEW',
    violationsCount: 0,
    warningsCount: 0,
    potentialFineInr: 0,
    applicableSections: [],
    missingRequiredRules: ['Rule 6(1)(c): Net Quantity', 'Rule 6(1)(e): MRP'],
    inspectorNotes: 'Mandatory declarations could not be verified from the label image.',
    source: 'GEMINI',
    modelName: 'gemini-test-model',
    analysedAt: '2026-03-01T10:00:00.000Z',
    confidence: 35,
    imageRef: 'upload://inline-image (image/png)',
  };
}

describe('ScanView — Phase 1 Provenance & Failure State Regression Tests', () => {
  it('displays DEMO DATA – not a real inspection badge for SAMPLE_DEMO presets', () => {
    const sampleInspection = SAMPLE_PACKAGES[0].mockInspection;
    render(
      <ScanView
        onScanComplete={vi.fn()}
        onOpenNoticeModal={vi.fn()}
        onOpenReportModal={vi.fn()}
        currentInspection={sampleInspection}
        setCurrentInspection={vi.fn()}
        userRole="inspector"
      />
    );

    expect(screen.getAllByText(/DEMO DATA – not a real inspection/i).length).toBeGreaterThan(0);
  });

  it('displays AI analysed provenance and INCOMPLETE / NOT VERIFIABLE state when declarations are missing', () => {
    const incompleteInspection = buildIncompleteInspection();
    render(
      <ScanView
        onScanComplete={vi.fn()}
        onOpenNoticeModal={vi.fn()}
        onOpenReportModal={vi.fn()}
        currentInspection={incompleteInspection}
        setCurrentInspection={vi.fn()}
        userRole="inspector"
      />
    );

    expect(screen.getAllByText(/AI analysed \(gemini-test-model/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/INCOMPLETE \/ NOT VERIFIABLE/i)).toBeInTheDocument();
    expect(screen.getByText(/Rule 6\(1\)\(c\): Net Quantity/i)).toBeInTheDocument();
    expect(screen.getByText(/Rule 6\(1\)\(e\): MRP/i)).toBeInTheDocument();
  });

  it('shows Analysis failed alert with Retry button when /api/scan returns 502 ANALYSIS_FAILED, and never fabricates a report', async () => {
    const setCurrentInspection = vi.fn();
    const onScanComplete = vi.fn();

    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => ({
        status: 'ANALYSIS_FAILED',
        reason: 'GEMINI_API_KEY is not configured on the server.',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    // Mock FileReader synchronously so upload immediately triggers runScan
    class MockFileReader {
      result: string | null = null;
      onload: ((e: { target: { result: string } }) => void) | null = null;
      readAsDataURL() {
        this.result = 'data:image/png;base64,AAAA';
        this.onload?.({ target: { result: this.result } });
      }
    }
    vi.stubGlobal('FileReader', MockFileReader);

    const { container } = render(
      <ScanView
        onScanComplete={onScanComplete}
        onOpenNoticeModal={vi.fn()}
        onOpenReportModal={vi.fn()}
        currentInspection={null}
        setCurrentInspection={setCurrentInspection}
        userRole="inspector"
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).not.toBeNull();

    const file = new File(['fake-png'], 'label.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(/Analysis failed/i);
      expect(alert).toHaveTextContent(/GEMINI_API_KEY is not configured on the server\./i);
    });

    expect(onScanComplete).not.toHaveBeenCalled();
    expect(setCurrentInspection).toHaveBeenCalledWith(null);

    const retryButton = screen.getByRole('button', { name: /Retry Analysis/i });
    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it('surfaces qualityStatus, sourceMode, qualityHints, and toggles Raw OCR Text & Parsed Fields', () => {
    const degradedInspection: InspectionRecord = {
      ...buildIncompleteInspection(),
      source: 'FALLBACK_HEURISTIC',
      sourceMode: 'ocr-fallback',
      qualityStatus: 'blur-or-glare',
      fallbackReason: 'Gemini Vision timed out',
      qualityHints: ['Tilt the glossy/foil pack slightly away from overhead LEDs.'],
      rawText: 'M.R.P. 1NR 14.00\nNet Wt: 70 g',
    };

    render(
      <ScanView
        onScanComplete={vi.fn()}
        onOpenNoticeModal={vi.fn()}
        onOpenReportModal={vi.fn()}
        currentInspection={degradedInspection}
        setCurrentInspection={vi.fn()}
        userRole="inspector"
      />
    );

    expect(screen.getByText(/mode: ocr-fallback/i)).toBeInTheDocument();
    expect(screen.getByText(/quality: blur-or-glare/i)).toBeInTheDocument();
    expect(screen.getByText(/Tilt the glossy\/foil pack/i)).toBeInTheDocument();

    const rawToggle = screen.getByRole('button', { name: /Raw OCR Text & Parsed Fields/i });
    fireEvent.click(rawToggle);

    expect(screen.getByText(/M\.R\.P\. 1NR 14\.00/i)).toBeInTheDocument();
  });

  it('allows entering a 15-character GSTIN and clicking Verify GSTIN to call /api/gst/verify and update the card', async () => {
    const inspection = buildIncompleteInspection();
    const setCurrentInspection = vi.fn();
    const onInspectionInlineUpdate = vi.fn();

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        verification: {
          detectedOnLabel: true,
          gstin: '27AAACA5603Q1ZI',
          checksumValid: true,
          stateCode: '27',
          stateName: 'Maharashtra',
          pan: 'AAACA5603Q',
          entityType: 'Company',
          verificationStatus: 'VERIFIED',
          providerStatus: 'VERIFIED',
          legalName: 'Verified Foods India Pvt Ltd',
          tradeName: 'Verified Foods',
          registrationStatus: 'Active',
          legalNameMatchesBrand: true,
          summary: 'GSTIN 27AAACA5603Q1ZI verified (Active): Verified Foods India Pvt Ltd (Maharashtra).',
          verifiedAt: '2026-03-01T10:05:00.000Z',
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ScanView
        onScanComplete={vi.fn()}
        onInspectionInlineUpdate={onInspectionInlineUpdate}
        onOpenNoticeModal={vi.fn()}
        onOpenReportModal={vi.fn()}
        currentInspection={inspection}
        setCurrentInspection={setCurrentInspection}
        userRole="inspector"
      />
    );

    const gstInput = screen.getByLabelText(/15-character GSTIN/i);
    fireEvent.change(gstInput, { target: { value: '27aaaca5603q1zi' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify GSTIN/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/gst/verify',
        expect.objectContaining({
          method: 'POST',
        })
      );
      expect(setCurrentInspection).toHaveBeenCalledWith(
        expect.objectContaining({
          gstAnalysis: expect.objectContaining({
            gstin: '27AAACA5603Q1ZI',
            verificationStatus: 'VERIFIED',
            legalName: 'Verified Foods India Pvt Ltd',
          }),
        })
      );
      expect(onInspectionInlineUpdate).toHaveBeenCalledTimes(1);
    });
  });
});
