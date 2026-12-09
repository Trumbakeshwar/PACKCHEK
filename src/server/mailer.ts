import nodemailer from 'nodemailer';

export interface NoticeEmailPayload {
  to: string;
  noticeNumber: string;
  productName: string;
  brandName: string;
  recipientName: string;
  recipientAddress: string;
  compoundingAmountInr: number;
  replyDeadlineDate: string;
  violations: Array<{ ruleCode: string; ruleTitle: string; violationReason?: string }>;
  appUrl?: string;
}

export type NoticeEmailResult =
  | { status: 'SENT'; messageId: string }
  | { status: 'NOT_CONFIGURED'; reason: string }
  | { status: 'FAILED'; reason: string };

export interface MailerService {
  isConfigured(): boolean;
  sendNoticeEmail(payload: NoticeEmailPayload): Promise<NoticeEmailResult>;
}

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

export function readSmtpConfigFromEnv(): SmtpConfig | null {
  const host = (process.env.SMTP_HOST || '').trim();
  const portRaw = (process.env.SMTP_PORT || '587').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const from = (process.env.SMTP_FROM || '').trim();
  const port = Number.parseInt(portRaw, 10) || 587;

  if (!host || !user || !pass || !from) {
    return null;
  }
  return { host, port, user, pass, from };
}

export class NodemailerService implements MailerService {
  private config: SmtpConfig | null;

  constructor(config?: SmtpConfig | null) {
    this.config = config === undefined ? readSmtpConfigFromEnv() : config;
  }

  isConfigured(): boolean {
    return Boolean(this.config);
  }

  async sendNoticeEmail(payload: NoticeEmailPayload): Promise<NoticeEmailResult> {
    if (!this.config) {
      return {
        status: 'NOT_CONFIGURED',
        reason: 'SMTP credentials (SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM) are not configured on the server.',
      };
    }

    try {
      const transporter = nodemailer.createTransport({
        host: this.config.host,
        port: this.config.port,
        secure: this.config.port === 465,
        auth: {
          user: this.config.user,
          pass: this.config.pass,
        },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
      });

      const violationsLines = payload.violations
        .map(
          (v) =>
            `- ${v.ruleCode} (${v.ruleTitle}): ${v.violationReason || 'LMPCR declaration non-compliance'}`
        )
        .join('\n');

      const textBody = [
        `GOVERNMENT OF INDIA · OFFICE OF THE CONTROLLER OF LEGAL METROLOGY`,
        `STATUTORY SHOW-CAUSE NOTICE (${payload.noticeNumber})`,
        ``,
        `To: ${payload.recipientName}`,
        `Premises: ${payload.recipientAddress}`,
        `Commodity: ${payload.productName} (Brand: ${payload.brandName})`,
        ``,
        `Violations Recorded:`,
        violationsLines || '- See attached inspection record.',
        ``,
        `Compounding Schedule (Section 48): INR ${payload.compoundingAmountInr.toLocaleString('en-IN')}`,
        `Reply Deadline: ${new Date(payload.replyDeadlineDate).toLocaleDateString('en-IN')}`,
        payload.appUrl ? `Portal Reference: ${payload.appUrl}` : '',
        ``,
        `Note: Statutory fine schedules and citations require verification against official Government of India Gazette notifications.`,
      ]
        .filter(Boolean)
        .join('\n');

      const info = await transporter.sendMail({
        from: this.config.from,
        to: payload.to,
        subject: `[Legal Metrology Notice ${payload.noticeNumber}] ${payload.productName}`,
        text: textBody,
      });

      return {
        status: 'SENT',
        messageId: info.messageId || `smtp-${Date.now()}`,
      };
    } catch (err: any) {
      return {
        status: 'FAILED',
        reason: err?.message || 'SMTP transport failed to deliver statutory notice email.',
      };
    }
  }
}
