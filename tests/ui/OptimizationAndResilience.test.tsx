// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import { ToastProvider, useToast } from '../../src/components/ToastProvider';
import { AssemblyLineView } from '../../src/components/AssemblyLineView';
import App from '../../src/App';
import { INITIAL_RULES_DATASET } from '../../src/data/rulesData';
import { PRELOADED_LEGAL_METROLOGY_DATASET } from '../../src/data/legalMetrologyDataset';
import { SAMPLE_PACKAGES } from '../../src/data/samplePackages';
import {
  clearAllDemoStorage,
  loadPersistedDataset,
  loadPersistedInspections,
  loadPersistedUserRole,
  savePersistedDataset,
  savePersistedInspections,
  savePersistedUserRole,
} from '../../src/utils/appPersistence';
import { extractApiErrorMessage, safeParseJson } from '../../src/utils/safeFetchJson';
import { ScanView } from '../../src/components/ScanView';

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
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    })),
    putImageData: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx as any);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,TEST');
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('Pre-Publish Optimization, Resilience & UX Polish', () => {
  it('ErrorBoundary catches runtime errors, clears persisted demo storage, and recovers via Reset Inspection Terminal', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    savePersistedUserRole('controller');

    let shouldCrash = true;
    const CrashingChild: React.FC = () => {
      if (shouldCrash) {
        throw new Error('Simulated optical engine fault');
      }
      return <div>Terminal Healthy</div>;
    };

    render(
      <ErrorBoundary onResetTerminal={() => { shouldCrash = false; }}>
        <CrashingChild />
      </ErrorBoundary>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Simulated optical engine fault/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reset Inspection Terminal/i }));
    expect(loadPersistedUserRole()).toBeNull();
    expect(screen.getByText('Terminal Healthy')).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it('ToastProvider renders accessible notifications and allows dismissal', async () => {
    const TriggerButton: React.FC = () => {
      const { showToast } = useToast();
      return (
        <button
          type="button"
          onClick={() =>
            showToast('Synthetic CSV Dataset Loaded (20 Records)', {
              description: 'Ground-truth SKU matching enabled.',
              variant: 'success',
            })
          }
        >
          Trigger Toast
        </button>
      );
    };

    render(
      <ToastProvider>
        <TriggerButton />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Toast' }));
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent(/Synthetic CSV Dataset Loaded \(20 Records\)/i);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    await waitFor(() => {
      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  it('appPersistence safely persists datasets, strips oversized data URLs from inspections, and clears storage cleanly', () => {
    savePersistedDataset(PRELOADED_LEGAL_METROLOGY_DATASET, 'Custom Test CSV');
    const loadedDs = loadPersistedDataset();
    expect(loadedDs?.records.length).toBe(PRELOADED_LEGAL_METROLOGY_DATASET.length);
    expect(loadedDs?.sourceLabel).toBe('Custom Test CSV');

    const oversizedDataUrl = `data:image/jpeg;base64,${'A'.repeat(55_000)}`;
    const sampleInsp = {
      ...SAMPLE_PACKAGES[0].mockInspection,
      imageUrl: oversizedDataUrl,
    };
    savePersistedInspections([sampleInsp]);
    const loadedInsp = loadPersistedInspections();
    expect(loadedInsp?.[0].id).toBe(sampleInsp.id);
    expect(loadedInsp?.[0].imageUrl).toBe('');

    savePersistedUserRole('brand');
    expect(loadPersistedUserRole()).toBe('brand');

    clearAllDemoStorage();
    expect(loadPersistedDataset()).toBeNull();
    expect(loadPersistedInspections()).toBeNull();
    expect(loadPersistedUserRole()).toBeNull();
  });

  it('AssemblyLineView shows Switch to Dataset Demo Mode on camera denial and stops all MediaStreamTracks on unmount', async () => {
    stubCanvas2d();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({}),
      })
    );

    const trackStop = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: trackStop, getSettings: () => ({ width: 1280, height: 720 }) }],
      getVideoTracks: () => [{ stop: trackStop, getSettings: () => ({ width: 1280, height: 720 }) }],
    } as unknown as MediaStream;

    const getUserMediaMock = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }))
      .mockResolvedValueOnce(fakeStream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    const { unmount } = render(
      <ToastProvider>
        <AssemblyLineView
          addonEnabled={true}
          setAddonEnabled={vi.fn()}
          rulesDataset={INITIAL_RULES_DATASET}
          onSyncInspectionToApp={vi.fn()}
          onOpenReportModal={vi.fn()}
          userRole="inspector"
          complianceDataset={PRELOADED_LEGAL_METROLOGY_DATASET}
        />
      </ToastProvider>
    );

    // Select Browser Webcam / USB Camera and click Connect Camera (first call denies permission)
    const sourceSelect = screen.getByDisplayValue(/Cam-01 Top-Down Label \(Sim\)/i);
    fireEvent.change(sourceSelect, { target: { value: 'WEBCAM' } });
    fireEvent.click(screen.getByRole('button', { name: /Connect Camera/i }));

    // Wait for denied camera card + fallback button
    const demoFallbackBtn = await screen.findByRole('button', {
      name: /Switch to Dataset Demo Mode/i,
    });
    fireEvent.click(demoFallbackBtn);

    await waitFor(() => {
      expect(screen.getAllByText(/Dataset Ground-Truth Match/i).length).toBeGreaterThan(0);
    });

    // Switch back to Browser Webcam / USB Camera and click Connect Camera (second call succeeds with fakeStream)
    fireEvent.change(screen.getByDisplayValue(/Cam-01 Top-Down Label \(Sim\)/i), {
      target: { value: 'WEBCAM' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Connect Camera/i }));

    await waitFor(() => {
      expect(getUserMediaMock).toHaveBeenCalledTimes(2);
    });

    unmount();
    expect(trackStop).toHaveBeenCalled();
  });

  it('App Reset Demo Data restores default dataset/session and fires confirmation toast', async () => {
    savePersistedUserRole('controller');
    savePersistedDataset(PRELOADED_LEGAL_METROLOGY_DATASET.slice(0, 2), 'Custom Sliced');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({}),
      })
    );

    render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );

    const resetBtn = screen.getByRole('button', { name: /Reset Demo Data/i });
    fireEvent.click(resetBtn);

    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent(/Demo Data Restored/i);
    expect(loadPersistedDataset()).toBeNull();
    expect(loadPersistedUserRole()).toBe('inspector');
  });

  it('safeParseJson & ScanView handle non-JSON 404 ("The page could not be found") and 413 responses without SyntaxError', async () => {
    const html404Resp = new Response('The page could not be found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain' },
    });
    const parsed404 = await safeParseJson(html404Resp);
    expect(parsed404).toBeNull();
    expect(extractApiErrorMessage(html404Resp, parsed404)).toBe('Server responded with HTTP 404.');

    const payload413Resp = new Response('Request Entity Too Large', { status: 413 });
    const parsed413 = await safeParseJson(payload413Resp);
    expect(extractApiErrorMessage(payload413Resp, parsed413)).toMatch(/4\.5 MB/i);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('The page could not be found', {
          status: 404,
          headers: { 'Content-Type': 'text/plain' },
        })
      )
    );

    const { container } = render(
      <ScanView
        onScanComplete={vi.fn()}
        onOpenNoticeModal={vi.fn()}
        onOpenReportModal={vi.fn()}
        currentInspection={null}
        setCurrentInspection={vi.fn()}
        userRole="inspector"
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const fakeReadAsDataURL = vi.fn(function (this: FileReader) {
      Object.defineProperty(this, 'result', { value: 'data:image/jpeg;base64,AAAA' });
      this.onload?.({ target: this } as ProgressEvent<FileReader>);
    });
    vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(fakeReadAsDataURL);

    fireEvent.change(fileInput, {
      target: { files: [new File(['img'], 'sample.jpg', { type: 'image/jpeg' })] },
    });

    await waitFor(() => {
      expect(screen.getByText(/Analysis failed/i)).toBeInTheDocument();
      expect(screen.getByText(/Server responded with HTTP 404\./i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Unexpected token/i)).toBeNull();
  });
});
