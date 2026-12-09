import { z } from 'zod';
import { isSafeExternalHttpUrl } from '../utils/scanEngine.ts';

export const ALLOWED_ACTUATOR_COMMANDS = [
  'PASS_CONTINUE',
  'TRIGGER_REJECT_DIVERTER',
  'HOLD_GATE_RESCAN',
  'ANDON_FAULT_RED',
] as const;

export const ALLOWED_HARNESS_CHANNELS = ['CH1', 'CH2', 'CH3', 'CH4', 'CH1+CH4'] as const;

export type ActuatorCommand = (typeof ALLOWED_ACTUATOR_COMMANDS)[number];

export const ActuatorDispatchRequestSchema = z.object({
  command: z.enum(ALLOWED_ACTUATOR_COMMANDS),
  channel: z.enum(ALLOWED_HARNESS_CHANNELS),
  dryRun: z.boolean().optional().default(true),
  confirmLiveActuation: z.boolean().optional().default(false),
  payload: z.record(z.string(), z.unknown()).optional().default({}),
});

export type PlcBridgeDispatchResult =
  | {
      deliveryMode: 'DRY_RUN';
      command: ActuatorCommand;
      channel: string;
      note: string;
    }
  | {
      deliveryMode: 'NOT_CONFIGURED';
      command: ActuatorCommand;
      channel: string;
      reason: string;
    }
  | {
      deliveryMode: 'DISPATCHED';
      command: ActuatorCommand;
      channel: string;
      statusCode: number;
      note: string;
    }
  | {
      deliveryMode: 'FAILED';
      command: ActuatorCommand;
      channel: string;
      reason: string;
    };

export interface PlcBridgeConfigSummary {
  configured: boolean;
  dryRunDefault: true;
  protocol: 'HTTP_WEBHOOK';
  endpointOrigin: string | null;
  ssrfAllowed: boolean;
  safetyNote: string;
}

export interface PlcBridgeService {
  getConfigSummary(): PlcBridgeConfigSummary;
  dispatchCommand(input: {
    command: ActuatorCommand;
    channel: string;
    dryRun: boolean;
    confirmLiveActuation: boolean;
    payload: Record<string, unknown>;
    actor: string;
  }): Promise<PlcBridgeDispatchResult>;
}

export class HttpPlcBridgeService implements PlcBridgeService {
  private bridgeUrl: string | null;

  constructor(bridgeUrl?: string | null) {
    this.bridgeUrl = (bridgeUrl ?? process.env.PLC_BRIDGE_URL ?? '').trim() || null;
  }

  getConfigSummary(): PlcBridgeConfigSummary {
    if (!this.bridgeUrl) {
      return {
        configured: false,
        dryRunDefault: true,
        protocol: 'HTTP_WEBHOOK',
        endpointOrigin: null,
        ssrfAllowed: false,
        safetyNote: 'PLC_BRIDGE_URL is not configured on the server; Dry-Run Safe Mode is enforced.',
      };
    }

    const safety = isSafeExternalHttpUrl(this.bridgeUrl);
    let origin: string | null = null;
    try {
      const parsed = new URL(this.bridgeUrl);
      origin = parsed.origin;
    } catch {
      origin = null;
    }

    return {
      configured: true,
      dryRunDefault: true,
      protocol: 'HTTP_WEBHOOK',
      endpointOrigin: origin,
      ssrfAllowed: safety.safe,
      safetyNote: safety.safe
        ? `Server PLC bridge configured (${origin}). Dry-Run Safe Mode remains active by default.`
        : `Configured PLC_BRIDGE_URL rejected by SSRF policy: ${safety.reason}`,
    };
  }

  async dispatchCommand(input: {
    command: ActuatorCommand;
    channel: string;
    dryRun: boolean;
    confirmLiveActuation: boolean;
    payload: Record<string, unknown>;
    actor: string;
  }): Promise<PlcBridgeDispatchResult> {
    if (input.dryRun) {
      return {
        deliveryMode: 'DRY_RUN',
        command: input.command,
        channel: input.channel,
        note: 'Dry-Run Safe Mode active — hardware command simulated without external transmission.',
      };
    }

    if (!input.confirmLiveActuation) {
      return {
        deliveryMode: 'FAILED',
        command: input.command,
        channel: input.channel,
        reason:
          'Live hardware actuation requires explicit operator confirmation (confirmLiveActuation: true).',
      };
    }

    if (!this.bridgeUrl) {
      return {
        deliveryMode: 'NOT_CONFIGURED',
        command: input.command,
        channel: input.channel,
        reason: 'PLC_BRIDGE_URL is not configured on the server.',
      };
    }

    const safety = isSafeExternalHttpUrl(this.bridgeUrl);
    if (!safety.safe) {
      return {
        deliveryMode: 'FAILED',
        command: input.command,
        channel: input.channel,
        reason: `Configured PLC_BRIDGE_URL rejected by SSRF guard: ${safety.reason}`,
      };
    }

    const endpoint = `${this.bridgeUrl.replace(/\/+$/, '')}/api/plc/actuate`;
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          command: input.command,
          channel: input.channel,
          timestamp: new Date().toISOString(),
          actor: input.actor,
          payload: input.payload,
        }),
        signal: AbortSignal.timeout(4000),
      });

      if (!resp.ok) {
        return {
          deliveryMode: 'FAILED',
          command: input.command,
          channel: input.channel,
          reason: `PLC bridge returned HTTP ${resp.status}.`,
        };
      }

      return {
        deliveryMode: 'DISPATCHED',
        command: input.command,
        channel: input.channel,
        statusCode: resp.status,
        note: `Dispatched ${input.command} to ${new URL(this.bridgeUrl).origin}.`,
      };
    } catch (err: any) {
      return {
        deliveryMode: 'FAILED',
        command: input.command,
        channel: input.channel,
        reason: err?.message || 'PLC hardware bridge unreachable.',
      };
    }
  }
}
