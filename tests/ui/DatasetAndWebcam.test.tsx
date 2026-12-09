// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DatasetView } from '../../src/components/DatasetView';
import { AssemblyLineView } from '../../src/components/AssemblyLineView';
import { PRELOADED_LEGAL_METROLOGY_DATASET } from '../../src/data/legalMetrologyDataset';
import { INITIAL_RULES_DATASET } from '../../src/data/rulesData';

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
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,TEST');
}

describe('Compliance Dataset Tab & Live Webcam Ground-Truth Integration', () => {
  it('renders dataset metadata cards, filters/searches, exports CSV, and uploads custom CSV', async () => {
    const onReplace = vi.fn();
    const onAppend = vi.fn();
    const onSimulate = vi.fn();

    const createObjectURL = vi.fn(() => 'blob:dataset-export');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    const { container } = render(
      <DatasetView
        dataset={PRELOADED_LEGAL_METROLOGY_DATASET}
        datasetSourceLabel="Built-in Preloaded (v1.0)"
        onReplaceDataset={onReplace}
        onAppendDataset={onAppend}
        onResetDataset={vi.fn()}
        onSimulateInWebcam={onSimulate}
      />
    );

    expect(
      screen.getAllByText(/Synthetic Legal Metrology Packaged Commodities Dataset \(v1\.0\)/i).length
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(/Legal Metrology \(Packaged Commodities\) Rules, 2011 \(India\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/20 matches/i)).toBeInTheDocument();

    // Filter by Electronics category
    const categorySelect = screen.getByLabelText('Filter dataset by category');
    fireEvent.change(categorySelect, { target: { value: 'Electronics' } });
    expect(screen.getByText(/4 matches/i)).toBeInTheDocument();
    expect(screen.getByText(/SoundCore ANC Wireless Earbuds/i)).toBeInTheDocument();

    // Export CSV triggers download blob
    fireEvent.click(screen.getByRole('button', { name: /Export Dataset \(\.CSV\)/i }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    // Upload custom CSV file in Replace mode
    const customCsv = [
      'product_id,sku_gtin,product_name,category,mrp_declared,net_quantity,mfg_date,expiry_date,manufacturer_details,consumer_care,country_of_origin,expected_qr_payload,ground_truth_status,violation_reason',
      'CUST-01,8901112223334,Test Demo Pack (100 g),FMCG,₹99.00 (Incl. of all taxes),100 g,11/2026,10/2027,"Demo Works, Pune - 411001",+91-1800-000-000 | hi@demo.in,India,https://id.gs1.org/01/08901112223334/10/D1,COMPLIANT,',
    ].join('\n');

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const mockFile = {
      name: 'custom_demo.csv',
      text: async () => customCsv,
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [mockFile] } });

    await waitFor(() => {
      expect(onReplace).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ product_id: 'CUST-01', product_name: 'Test Demo Pack (100 g)' }),
        ]),
        'Custom CSV: custom_demo.csv'
      );
    });
  });

  it('simulates compliant & defective synthetic records from webcam quick-select and shows Dataset Ground-Truth Match badge', async () => {
    stubCanvas2d();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          configured: false,
          dryRunDefault: true,
          endpointOrigin: null,
          ssrfAllowed: false,
          safetyNote: 'Dry-run active.',
        }),
      })) as any
    );

    const onSync = vi.fn();
    render(
      <AssemblyLineView
        addonEnabled={true}
        setAddonEnabled={vi.fn()}
        rulesDataset={INITIAL_RULES_DATASET}
        onSyncInspectionToApp={onSync}
        onOpenReportModal={vi.fn()}
        userRole="inspector"
        complianceDataset={PRELOADED_LEGAL_METROLOGY_DATASET}
      />
    );

    const simSelect = screen.getByLabelText('Simulate / Test from Dataset');

    // Simulate a COMPLIANT record
    fireEvent.change(simSelect, { target: { value: 'LM-FD-001' } });
    await waitFor(() => {
      expect(screen.getByText(/Dataset Ground-Truth Match/i)).toBeInTheDocument();
      expect(screen.getByText(/MATCHES COMPLIANT SPEC/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Herbal Green Tea \(100 g\)/i).length).toBeGreaterThan(0);
    });

    // Simulate a NON-COMPLIANT record
    fireEvent.change(simSelect, { target: { value: 'LM-FD-003' } });
    await waitFor(() => {
      expect(screen.getByText(/KNOWN NON-COMPLIANT SPEC/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Royal Garam Masala Pouch/i).length).toBeGreaterThan(0);
    });
  });
});
