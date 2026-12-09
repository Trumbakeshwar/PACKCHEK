// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import App from '../../src/App';
import { ToastProvider } from '../../src/components/ToastProvider';
import { SAMPLE_PACKAGES } from '../../src/data/samplePackages';
import { INITIAL_RULES_DATASET } from '../../src/data/rulesData';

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

describe('All-Route Console Error & Warning Audit', () => {
  const seededInspections = SAMPLE_PACKAGES.map((s) => s.mockInspection);
  const seededActivities = seededInspections.map((insp) => ({
    id: `ACT-SCAN-${insp.id}`,
    type: 'SCAN',
    timestamp: insp.inspectionDate,
    inspectionId: insp.id,
    productName: insp.productName,
    brandName: insp.brandName,
    actor: insp.inspectorName,
    title: 'Commodity Label Scanned',
    description: `${insp.violationsCount} violations`,
    verdict: insp.verdict,
    complianceScore: insp.complianceScore,
    fineInr: insp.potentialFineInr,
  }));

  beforeEach(() => {
    window.localStorage.clear();
    stubCanvas2d();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/rules')) {
          return new Response(JSON.stringify({ rulesDataset: INITIAL_RULES_DATASET }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/auth/me')) {
          return new Response(JSON.stringify({ authenticated: false, user: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/inspections')) {
          return new Response(JSON.stringify({ inspections: seededInspections }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/api/activities')) {
          return new Response(JSON.stringify({ activities: seededActivities }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  const routes = [
    '/',
    '/login',
    '/about',
    '/rulebook',
    '/scan',
    '/inspector',
    '/conveyor',
    '/dataset',
    '/dashboard',
    '/repository',
    '/alerts',
  ];

  for (const route of routes) {
    it(`renders route "${route}" with zero console errors or warnings`, async () => {
      const errorSpy = vi.spyOn(console, 'error');
      const warnSpy = vi.spyOn(console, 'warn');

      window.history.replaceState({}, '', route);
      render(
        <ToastProvider>
          <App />
        </ToastProvider>
      );

      await waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalled();
      });
      await new Promise((r) => setTimeout(r, 25));

      const errors = errorSpy.mock.calls.map((c) => c.map(String).join(' '));
      const warns = warnSpy.mock.calls.map((c) => c.map(String).join(' '));

      expect(errors).toEqual([]);
      expect(warns).toEqual([]);
    });
  }

  it('handles interactive /rulebook mutations in Demo Sandbox without 401/403 console errors', async () => {
    const errorSpy = vi.spyOn(console, 'error');
    const warnSpy = vi.spyOn(console, 'warn');

    window.history.replaceState({}, '', '/rulebook');
    const utils = render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );

    await waitFor(() => {
      expect(utils.getByText(/Live Indian Legal Metrology/i)).toBeTruthy();
    });

    // Amend penalty slab locally
    const amendButtons = utils.getAllByRole('button', { name: /^Amend$/i });
    fireEvent.click(amendButtons[0]);
    const savePenaltyBtn = utils.getByRole('button', { name: /^Save$/i });
    fireEvent.click(savePenaltyBtn);

    await waitFor(() => {
      expect(utils.getByText(/Updated statutory penalty slab/i)).toBeTruthy();
    });

    // Enact new prohibited ingredient locally
    fireEvent.click(utils.getByRole('button', { name: /Enact New Banned Substance Rule/i }));
    fireEvent.change(utils.getByPlaceholderText(/Coumarin/i), {
      target: { value: 'Sudan Red IV' },
    });
    fireEvent.change(utils.getByPlaceholderText(/ins 171/i), {
      target: { value: 'sudan red, sudan iv' },
    });
    const submitBtn = utils.getByRole('button', { name: /Publish Rule in Real Time/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(utils.getAllByText(/Sudan Red IV/i).length).toBeGreaterThanOrEqual(1);
    });

    // Restore baseline
    fireEvent.click(utils.getByRole('button', { name: /Restore Baseline/i }));
    await waitFor(() => {
      expect(utils.getByText(/restored to verified 2026 Indian statutory baseline/i)).toBeTruthy();
    });

    const errors = errorSpy.mock.calls.map((c) => c.map(String).join(' '));
    const warns = warnSpy.mock.calls.map((c) => c.map(String).join(' '));
    expect(errors).toEqual([]);
    expect(warns).toEqual([]);
  });
});
