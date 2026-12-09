// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AssemblyLineView } from '../../src/components/AssemblyLineView';
import { INITIAL_RULES_DATASET } from '../../src/data/rulesData';
import * as barcodeScanner from '../../src/utils/barcodeScanner';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function stubCanvas2d() {
  const fakeCtx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '12px sans-serif',
    filter: 'none',
    imageSmoothingEnabled: true,
    save: vi.fn(),
    restore: vi.fn(),
    setLineDash: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < data.length; i += 4) {
        const v = (i / 4) % 2 === 0 ? 80 : 220;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }
      return { data, width: w, height: h };
    }),
    putImageData: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx as any);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    'data:image/jpeg;base64,AAAA'
  );
}

describe('AssemblyLineView — Real Camera & QR Capture Regression Tests', () => {
  it('decodes QR code from uploaded camera photo, calls /api/gs1/verify, and never fabricates simulated tea template', async () => {
    stubCanvas2d();

    const qrPayload = 'https://id.gs1.org/01/08909876543210/10/VL-2026-09';
    vi.spyOn(barcodeScanner, 'decodeBarcodeOrQrFromCanvas').mockResolvedValue({
      rawText: qrPayload,
      formatName: 'QR_CODE',
      payloadMetadata: {
        payloadType: 'GS1_DIGITAL_LINK',
        gtin: '8909876543210',
        batch: 'VL-2026-09',
        urlValid: true,
      },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/conveyor/bridge-config')) {
        return {
          ok: true,
          json: async () => ({
            configured: false,
            dryRunDefault: true,
            endpointOrigin: null,
            ssrfAllowed: false,
            safetyNote: 'Dry-run active.',
          }),
        } as Response;
      }
      if (url.includes('/api/gs1/verify')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            validation: {
              rawInput: qrPayload,
              extractedGtin: '8909876543210',
              symbology: 'QR_GS1_DIGITAL_LINK',
              parsedQrMetadata: { gtin: '8909876543210', batch: 'VL-2026-09' },
              checksumValid: true,
              expectedCheckDigit: 0,
              actualCheckDigit: 0,
              gs1Country: 'India (GS1 India 890)',
              isGs1India: true,
              registrationFound: true,
              registeredSpec: {
                gtin: '8909876543210',
                gs1CompanyPrefix: '8909876',
                gs1LicenseeName: 'Valley Leaf Tea Pvt Ltd',
                gs1Country: 'India (GS1 India 890)',
                isGs1India: true,
                gs1Status: 'ACTIVE_VERIFIED',
                gs1DigitalLinkUrl: qrPayload,
                registeredProductName: 'Herbal Green Tea (100 g)',
                registeredBrand: 'Valley Leaf',
                registeredCategory: 'Food & Beverage',
                registeredNetQuantity: '100 g',
                registeredMrpInr: 180,
                registeredCountryOfOrigin: 'India',
                registeredManufacturerAddress: 'Dehradun',
                lastVerifiedAt: '2026-03-01T00:00:00Z',
              },
              matchedInspectionIds: [],
              alignmentStatus: 'ALIGNED',
              alignmentScore: 100,
              comparisons: [],
              summary: 'QR verified.',
              verifiedAt: '2026-03-01T00:00:00Z',
            },
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-photo'),
      revokeObjectURL: vi.fn(),
    });

    const { container } = render(
      <AssemblyLineView
        addonEnabled={true}
        setAddonEnabled={vi.fn()}
        rulesDataset={INITIAL_RULES_DATASET}
        onSyncInspectionToApp={vi.fn()}
        onOpenReportModal={vi.fn()}
        userRole="inspector"
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).not.toBeNull();
    fireEvent.change(fileInput, {
      target: { files: [new File(['img'], 'package-qr.png', { type: 'image/png' })] },
    });

    await waitFor(() => {
      const img = container.querySelector('img[alt="Local Package Feed"]') as HTMLImageElement;
      expect(img).not.toBeNull();
      Object.defineProperty(img, 'complete', { value: true, configurable: true });
      Object.defineProperty(img, 'naturalWidth', { value: 1000, configurable: true });
      Object.defineProperty(img, 'naturalHeight', { value: 750, configurable: true });
    });

    fireEvent.click(screen.getByRole('button', { name: /Manual Test Pulse/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/Herbal Green Tea \(100 g\)/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/\[QR_CODE\]/i).length).toBeGreaterThan(0);
    });

    expect(screen.queryByText(/Assam Gold Leaf Tea/i)).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/gs1/verify',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('displays 8 mandatory LM-PCR declarations and flags Label-to-QR mismatch in the live audit panel', async () => {
    stubCanvas2d();

    const qrPayload = '{"gtin":"8909876543210","batch":"VL-2026-09","mrp":"180.00"}';
    vi.spyOn(barcodeScanner, 'decodeBarcodeOrQrFromCanvas').mockResolvedValue({
      rawText: qrPayload,
      formatName: 'QR_CODE',
      boundingBox: { x: 0.6, y: 0.2, width: 0.2, height: 0.2 },
      payloadMetadata: {
        payloadType: 'QR_JSON_METADATA',
        gtin: '8909876543210',
        batch: 'VL-2026-09',
        mrp: '180.00',
      },
      contrastPass: 'JSQR_CLAHE',
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/conveyor/bridge-config')) {
        return {
          ok: true,
          json: async () => ({
            configured: false,
            dryRunDefault: true,
            endpointOrigin: null,
            ssrfAllowed: false,
            safetyNote: 'Dry-run active.',
          }),
        } as Response;
      }
      if (url.includes('/api/gs1/verify')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            validation: {
              rawInput: qrPayload,
              extractedGtin: '8909876543210',
              symbology: 'QR_JSON_METADATA',
              parsedQrMetadata: { gtin: '8909876543210', batch: 'VL-2026-09', mrp: '180.00' },
              checksumValid: true,
              expectedCheckDigit: 0,
              actualCheckDigit: 0,
              gs1Country: 'India (GS1 India 890)',
              isGs1India: true,
              registrationFound: true,
              matchedInspectionIds: [],
              alignmentStatus: 'ALIGNED',
              alignmentScore: 100,
              comparisons: [],
              summary: 'QR GTIN valid.',
              verifiedAt: '2026-03-01T00:00:00Z',
            },
          }),
        } as Response;
      }
      if (url.includes('/api/scan')) {
        return {
          ok: true,
          json: async () => ({
            inspection: {
              id: 'INSP-ROI-1',
              inspectionDate: '2026-03-01T00:00:00Z',
              inspectorId: 'SCAN-AI',
              inspectorName: 'Gemini Vision',
              jurisdiction: 'Assembly Line #1',
              productName: 'Herbal Green Tea (100 g)',
              brandName: 'Valley Leaf',
              category: 'Food & Beverage',
              batchNumber: 'VL-TAMPERED-00',
              barcode: '8909876543210',
              imageUrl: 'data:image/jpeg;base64,AAAA',
              declarations: [
                {
                  id: 'd1',
                  ruleCode: 'Rule 6(1)(b)',
                  ruleTitle: 'Generic Name',
                  requiredByLaw: 'Common name',
                  extractedText: 'Herbal Green Tea',
                  isDetected: true,
                  status: 'COMPLIANT',
                },
                {
                  id: 'd2',
                  ruleCode: 'Rule 6(1)(c)',
                  ruleTitle: 'Net Quantity',
                  requiredByLaw: '100 g',
                  extractedText: 'Net Qty: 100 g',
                  isDetected: true,
                  status: 'COMPLIANT',
                },
                {
                  id: 'd3',
                  ruleCode: 'Rule 6(1)(e)',
                  ruleTitle: 'Maximum Retail Price',
                  requiredByLaw: 'MRP ₹',
                  extractedText: 'MRP ₹ 250.00 (incl. of all taxes)',
                  isDetected: true,
                  status: 'COMPLIANT',
                },
              ],
              complianceScore: 100,
              packagingScore: 100,
              verdict: 'COMPLIANT',
              enforcementStatus: 'CLOSED',
              violationsCount: 0,
              warningsCount: 0,
              potentialFineInr: 0,
              applicableSections: [],
              source: 'GEMINI',
              modelName: 'gemini-4-hydrogen',
              analysedAt: '2026-03-01T00:00:00Z',
            },
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-photo-2'),
      revokeObjectURL: vi.fn(),
    });

    const { container } = render(
      <AssemblyLineView
        addonEnabled={true}
        setAddonEnabled={vi.fn()}
        rulesDataset={INITIAL_RULES_DATASET}
        onSyncInspectionToApp={vi.fn()}
        onOpenReportModal={vi.fn()}
        userRole="inspector"
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(['img'], 'label-mismatch.png', { type: 'image/png' })] },
    });

    await waitFor(() => {
      const img = container.querySelector('img[alt="Local Package Feed"]') as HTMLImageElement;
      expect(img).not.toBeNull();
      Object.defineProperty(img, 'complete', { value: true, configurable: true });
      Object.defineProperty(img, 'naturalWidth', { value: 1000, configurable: true });
      Object.defineProperty(img, 'naturalHeight', { value: 750, configurable: true });
    });

    fireEvent.click(screen.getByRole('button', { name: /Inspect ROI Now/i }));

    await waitFor(() => {
      expect(screen.getByText(/FAIL · NON-COMPLIANT/i)).toBeTruthy();
      expect(screen.getAllByText(/MISMATCH/i).length).toBeGreaterThanOrEqual(2);
      expect(screen.getByText(/Unit Sale Price \(USP\)/i)).toBeTruthy();
      expect(screen.getByText(/Consumer Care Details/i)).toBeTruthy();
      expect(screen.getAllByText(/MRP ₹ 250\.00/i).length).toBeGreaterThan(0);
    });
  });

  it('auto-starts hands-free webcam inspection, classifies a notebook without food/Maggi bleed-through, adjusts FPS live, re-scans on frame change, and auto-generates reports', async () => {
    let currentScene: 'notebook' | 'headphones' = 'notebook';

    const fakeCtx = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      font: '12px sans-serif',
      filter: 'none',
      imageSmoothingEnabled: true,
      save: vi.fn(),
      restore: vi.fn(),
      setLineDash: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const checker = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0;
            const v =
              currentScene === 'notebook'
                ? x < w / 2
                  ? checker
                    ? 160
                    : 230
                  : checker
                  ? 45
                  : 120
                : y < h / 2
                ? checker
                  ? 40
                  : 120
                : checker
                ? 160
                : 230;
            data[idx] = v;
            data[idx + 1] = v;
            data[idx + 2] = v;
            data[idx + 3] = 255;
          }
        }
        return { data, width: w, height: h };
      }),
      putImageData: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx as any);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/jpeg;base64,LIVEFRAME'
    );

    vi.spyOn(barcodeScanner, 'decodeBarcodeOrQrFromCanvas').mockResolvedValue(null);

    const mockTrack = {
      stop: vi.fn(),
      getCapabilities: () => ({}),
      getSettings: () => ({ width: 1280, height: 720 }),
      applyConstraints: vi.fn().mockResolvedValue(undefined),
    };
    const mockStream = {
      getTracks: () => [mockTrack],
      getVideoTracks: () => [mockTrack],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([]),
        getUserMedia: vi.fn().mockResolvedValue(mockStream),
      },
    });

    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined as any);

    let scanCallCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/conveyor/bridge-config')) {
        return {
          ok: true,
          json: async () => ({
            configured: false,
            dryRunDefault: true,
            endpointOrigin: null,
            ssrfAllowed: false,
            safetyNote: 'Dry-run active.',
          }),
        } as Response;
      }
      if (url.includes('/api/scan')) {
        scanCallCount++;
        const isNotebook = scanCallCount === 1;
        return {
          ok: true,
          json: async () => ({
            sourceMode: 'vision',
            qualityStatus: 'ok',
            qualityHints: [],
            rawText: isNotebook
              ? 'Classmate Spiral Notebook 180 Pages\nM.R.P. ₹ 120.00 (Incl. of all taxes)'
              : 'Sonic Wireless Headphones\nM.R.P. ₹ 1499.00',
            inspection: {
              id: isNotebook ? 'INSP-NB-1' : 'INSP-HP-2',
              inspectionDate: '2026-03-01T00:00:00Z',
              inspectorId: 'SCAN-AI',
              inspectorName: 'Gemini Vision',
              jurisdiction: 'Assembly Line #1',
              productName: isNotebook
                ? 'Classmate Spiral Notebook 180 Pages'
                : 'Sonic Wireless Headphones',
              brandName: isNotebook ? 'Classmate' : 'Sonic',
              category: isNotebook ? 'Stationery & Books' : 'Electronics',
              imageUrl: 'data:image/jpeg;base64,LIVEFRAME',
              declarations: [
                {
                  id: 'd-mrp',
                  ruleCode: 'Rule 6(1)(e)',
                  ruleTitle: 'Maximum Retail Price (MRP)',
                  requiredByLaw: 'MRP inclusive of taxes',
                  extractedText: isNotebook
                    ? 'MRP ₹ 120.00 (Incl. of all taxes)'
                    : 'MRP ₹ 1499.00 (Incl. of all taxes)',
                  isDetected: true,
                  status: 'COMPLIANT',
                },
              ],
              ingredientAnalysis: {
                declaredIngredients: [],
                prohibitedMatches: [],
                hasIllegalOrBannedIngredient: false,
                ingredientOnlyVerdict: 'NOT_APPLICABLE',
                ingredientLegalityScore: 100,
                totalIngredientFineInr: 0,
                actionableSuggestions: [],
              },
              complianceScore: 100,
              packagingScore: 100,
              verdict: 'COMPLIANT',
              enforcementStatus: 'CLOSED',
              violationsCount: 0,
              warningsCount: 0,
              potentialFineInr: 0,
              applicableSections: [],
              source: 'GEMINI',
              sourceMode: 'vision',
              qualityStatus: 'ok',
              modelName: 'gemini-test',
              analysedAt: '2026-03-01T00:00:00Z',
              confidence: 94,
            },
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const onSyncInspectionToApp = vi.fn();
    const onOpenReportModal = vi.fn();

    const { container } = render(
      <AssemblyLineView
        addonEnabled={true}
        setAddonEnabled={vi.fn()}
        rulesDataset={INITIAL_RULES_DATASET}
        onSyncInspectionToApp={onSyncInspectionToApp}
        onOpenReportModal={onOpenReportModal}
        userRole="inspector"
      />
    );

    // Switch to Browser Webcam and click Connect Camera (no manual capture/analyze clicked)
    const selects = container.querySelectorAll('select');
    const cameraSelect = Array.from(selects).find((s) =>
      Array.from(s.options).some((o) => o.value === 'WEBCAM')
    ) as HTMLSelectElement;
    expect(cameraSelect).toBeTruthy();
    fireEvent.change(cameraSelect, { target: { value: 'WEBCAM' } });

    const videoEl = container.querySelector('video') as HTMLVideoElement;
    expect(videoEl).toBeTruthy();
    Object.defineProperty(videoEl, 'readyState', { value: 4, configurable: true });
    Object.defineProperty(videoEl, 'videoWidth', { value: 1280, configurable: true });
    Object.defineProperty(videoEl, 'videoHeight', { value: 720, configurable: true });

    fireEvent.click(screen.getByRole('button', { name: /Connect Camera/i }));

    // Hands-free inspection completes automatically and generates a report
    await waitFor(
      () => {
        expect(screen.getAllByText(/Classmate Spiral Notebook 180 Pages/i).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Stationery & Books/i).length).toBeGreaterThan(0);
        expect(screen.getByText(/1 Report\b/i)).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    // Must not bleed Maggi or food ingredients into the notebook inspection
    expect(screen.queryByText(/Maggi/i)).toBeNull();
    expect(screen.getByText(/N\/A \(Non-food category: Stationery & Books\)/i)).toBeInTheDocument();
    expect(onSyncInspectionToApp).toHaveBeenCalledTimes(1);

    // Live FPS adjustment via preset button (5 FPS) and verify View Report opens modal
    fireEvent.click(screen.getByRole('button', { name: '5 FPS' }));
    const fpsSlider = screen.getByLabelText('Analysis Frame Rate (FPS)') as HTMLInputElement;
    expect(fpsSlider.value).toBe('5');

    // Swap scene in webcam view -> triggers fresh /api/scan + second automatic report
    currentScene = 'headphones';
    await waitFor(
      () => {
        expect(screen.getAllByText(/Sonic Wireless Headphones/i).length).toBeGreaterThan(0);
        expect(screen.getByText(/2 Reports/i)).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    const viewReportButtons = screen.getAllByRole('button', { name: /View Report/i });
    fireEvent.click(viewReportButtons[0]);
    expect(onOpenReportModal).toHaveBeenCalled();
  });
});
