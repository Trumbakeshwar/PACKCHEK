// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GlobalHudNavbar } from '../../src/components/Navbar';
import { LandingPage } from '../../src/components/LandingPage';
import { LoginPage } from '../../src/components/LoginPage';
import { AboutPage } from '../../src/components/AboutPage';
import App from '../../src/App';
import {
  ASSEMBLY_LINE_STATIONS,
  clearQcStationSession,
  loadQcStationSession,
  saveQcStationSession,
} from '../../src/utils/qcSession';

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('GlobalHudNavbar & Smart Metrology HUD Flow', () => {
  it('renders HUD navigation links, QC Login state, and active QC Station Online + Logout state', () => {
    const onNavigate = vi.fn();
    const onLogout = vi.fn();

    const { rerender } = render(
      <GlobalHudNavbar
        activeTab="landing"
        onNavigate={onNavigate}
        qcSession={null}
        onLogout={onLogout}
      />
    );

    expect(screen.getByRole('button', { name: 'Overview' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Live Inspector' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Synthetic Dataset' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Audit Portal' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'About Project' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /QC Login/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Live Inspector' }));
    expect(onNavigate).toHaveBeenCalledWith('conveyor');

    fireEvent.click(screen.getByRole('button', { name: 'About Project' }));
    expect(onNavigate).toHaveBeenCalledWith('about');

    rerender(
      <GlobalHudNavbar
        activeTab="dashboard"
        onNavigate={onNavigate}
        qcSession={{
          inspectorId: 'QC-DEMO-01',
          inspectorName: 'Demo Metrology Inspector',
          email: 'demo.inspector@lmpcr.local',
          station: ASSEMBLY_LINE_STATIONS[0],
          role: 'inspector',
          mode: 'DEMO',
          signedInAt: new Date().toISOString(),
        }}
        onLogout={onLogout}
      />
    );

    expect(screen.getByText('QC Station Online')).toBeTruthy();
    const logoutBtn = screen.getByRole('button', { name: /Logout/i });
    fireEvent.click(logoutBtn);
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it('renders LandingPage simulator, telemetry readouts, pipeline stages, and interactive gauges', () => {
    const onStartLiveInspection = vi.fn();
    const onInspectDataset = vi.fn();
    const onOpenAbout = vi.fn();

    render(
      <LandingPage
        onStartLiveInspection={onStartLiveInspection}
        onInspectDataset={onInspectDataset}
        onOpenAbout={onOpenAbout}
        totalDatasetSkus={20}
      />
    );

    expect(
      screen.getByText(/Precision Legal Metrology & QR Inspection at Assembly Line Speed/i)
    ).toBeTruthy();
    expect(screen.getByText(/MRP: ₹249\.00 \(Incl\. Taxes\) \[VERIFIED\]/)).toBeTruthy();
    expect(screen.getByText(/Net Qty: 500 g \[STANDARD UNIT OK\]/)).toBeTruthy();
    expect(screen.getByText(/QR Payload: GS1-890123\.\.\. \[MATCHED\]/)).toBeTruthy();
    expect(screen.getByText(/QR Decode Latency/)).toBeTruthy();
    expect(screen.getByText(/Mandatory Packaged Commodity Checks/)).toBeTruthy();
    expect(screen.getByText(/Optical Frame & ROI Lock/)).toBeTruthy();
    expect(screen.getByText(/Dual QR Matrix & Label OCR/)).toBeTruthy();
    expect(screen.getByText(/Statutory Rule & Dataset Audit/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Preview Defect Flagging/i }));
    expect(screen.getByText(/NON-COMPLIANT ✕/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Start Live Camera Inspection/i }));
    expect(onStartLiveInspection).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Inspect Synthetic Dataset/i }));
    expect(onInspectDataset).toHaveBeenCalledTimes(1);
  });

  it('renders LoginPage terminal form, triggers Demo Quick-Login, and persists qcSession in localStorage', () => {
    const onLoginSuccess = vi.fn();
    const onLogout = vi.fn();

    render(
      <LoginPage
        activeSession={null}
        onLoginSuccess={onLoginSuccess}
        onLogout={onLogout}
        onGoToDashboard={vi.fn()}
        onGoToLiveInspector={vi.fn()}
      />
    );

    expect(screen.getByLabelText(/Inspector ID \/ Email/i)).toBeTruthy();
    expect(screen.getByLabelText(/Security Passcode/i)).toBeTruthy();
    const stationSelect = screen.getByLabelText(/Assembly Line Station Selector/i) as HTMLSelectElement;
    fireEvent.change(stationSelect, { target: { value: ASSEMBLY_LINE_STATIONS[1] } });

    fireEvent.click(screen.getByRole('button', { name: /Quick Access: Demo Metrology Inspector/i }));
    expect(onLoginSuccess).toHaveBeenCalledTimes(1);
    const [sessionArg] = onLoginSuccess.mock.calls[0];
    expect(sessionArg.station).toBe(ASSEMBLY_LINE_STATIONS[1]);
    expect(sessionArg.mode).toBe('DEMO');

    saveQcStationSession(sessionArg);
    expect(loadQcStationSession()?.station).toBe(ASSEMBLY_LINE_STATIONS[1]);
    clearQcStationSession();
    expect(loadQcStationSession()).toBeNull();
  });

  it('renders AboutPage problem statement, interactive 5-stage signal-flow diagram, and team credits', () => {
    render(<AboutPage onOpenLiveInspector={vi.fn()} onOpenDataset={vi.fn()} />);

    expect(
      screen.getByText(/Preventing Packaging Non-Compliance Before Goods Leave the Line/i)
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Live Webcam/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /OpenCV \/ Canvas Frame Loop/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /QR Decoder & Vision OCR/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Synthetic Dataset Verification/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Audit Dashboard/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Synthetic Dataset Verification/i }));
    expect(
      screen.getByText(/Synthetic Dataset Verification · Ground-Truth Check/)
    ).toBeTruthy();

    expect(screen.getByText('Computer Vision & OCR')).toBeTruthy();
    expect(screen.getByText('Full-Stack & UI/UX')).toBeTruthy();
    expect(screen.getByText('Legal Metrology Dataset & Validation')).toBeTruthy();
  });

  it('navigates end-to-end across Landing, Demo Login -> Dashboard, Online indicator, and Logout inside App', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({}),
    } as any);

    render(<App />);

    expect(
      screen.getByText(/Precision Legal Metrology & QR Inspection at Assembly Line Speed/i)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /QC Login/i }));
    expect(screen.getByText(/QC Terminal Sign-In/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Quick Access: Demo Metrology Inspector/i }));

    await waitFor(() => {
      expect(screen.getByText('QC Station Online')).toBeTruthy();
    });
    expect(loadQcStationSession()?.inspectorId).toBe('QC-DEMO-01');
    expect(screen.getByText('Enforcement & Compliance Overview')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Logout$/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /QC Login/i })).toBeTruthy();
    });
    expect(loadQcStationSession()).toBeNull();
  });
});
