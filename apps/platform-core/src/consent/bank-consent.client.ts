import { Injectable, Logger } from '@nestjs/common';
import { resolveCallbackSecret } from './consent.constants';

@Injectable()
export class BankConsentClient {
  private readonly logger = new Logger(BankConsentClient.name);

  async startStubOtp(
    startBaseUrl: string,
    consentId: string,
    customerId: string,
  ): Promise<void> {
    const url = `${startBaseUrl.replace(/\/$/, '')}/consent/start`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-bank-callback-secret': resolveCallbackSecret(),
      },
      body: JSON.stringify({ consentId, customerId }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      this.logger.warn(`Bank consent start failed ${res.status}: ${text}`);
      throw new Error(`BANK_CONSENT_START_FAILED:${res.status}`);
    }
  }
}
