import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Logger,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import { BankCallbackSecretGuard } from './bank-callback-secret.guard.js';
import { ConsentOtpStore, STUB_OTP } from './consent-otp.store.js';

class StartConsentDto {
  @IsString()
  @IsNotEmpty()
  consentId!: string;

  @IsString()
  @IsNotEmpty()
  customerId!: string;
}

class AuthorizeFormDto {
  @IsString()
  @IsNotEmpty()
  consentId!: string;

  @IsString()
  @IsNotEmpty()
  otp!: string;
}

/**
 * THIS IS A STUB.
 *
 * Simulates customer authentication at the bank (OTP on the customer's
 * device). Real bank auth (OTP, push, redirect login, etc.) is defined by
 * whichever bank we eventually pair with — do not treat this contract as final.
 */
@ApiTags('ConsentStub')
@Controller('consent')
export class ConsentStubController {
  private readonly logger = new Logger(ConsentStubController.name);

  constructor(private readonly otp: ConsentOtpStore) {}

  @Post('start')
  @HttpCode(204)
  @UseGuards(BankCallbackSecretGuard)
  @ApiSecurity('bank-callback')
  @ApiOperation({
    summary: 'Start stub OTP (called by platform-core)',
    description:
      'THIS IS A STUB. Logs that an OTP was "sent". Accepts hardcoded 000000 on /consent/authorize.',
  })
  start(@Body() body: StartConsentDto): void {
    this.otp.start(body.consentId, body.customerId);
    this.logger.log(
      `[STUB] OTP "sent" for consentId=${body.consentId} customerId=${body.customerId} (code ${STUB_OTP})`,
    );
  }

  @Get('authorize')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @ApiQuery({ name: 'consentId', required: true })
  @ApiOperation({
    summary: 'Stub bank Allow page (customer device)',
    description:
      'THIS IS A STUB. Simple HTML form. OTP is 000000. Not a production bank login.',
  })
  authorizePage(@Query('consentId') consentId: string): string {
    return renderPage({
      consentId: consentId ?? '',
      message: 'OTP sent to the mobile number on file at this bank (stub). Enter 000000 to Allow.',
      error: null,
    });
  }

  @Post('authorize')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @ApiOperation({ summary: 'Submit stub OTP' })
  async authorizeSubmit(@Body() body: AuthorizeFormDto): Promise<string> {
    const result = this.otp.submit(body.consentId, body.otp?.trim() ?? '');
    if (result.ok) {
      await this.callback(body.consentId, true, {
        otpVerifiedAt: new Date().toISOString(),
      });
      return renderPage({
        consentId: body.consentId,
        message: 'Allowed. You can close this page. The fintech can now score.',
        error: null,
        done: true,
      });
    }
    if (result.locked) {
      await this.callback(body.consentId, false, { reason: 'otp_locked' });
      return renderPage({
        consentId: body.consentId,
        message: null,
        error: 'Too many incorrect attempts. Authorization denied.',
        done: true,
      });
    }
    return renderPage({
      consentId: body.consentId,
      message: 'OTP sent (stub).',
      error: `Incorrect OTP. ${result.remaining} attempt(s) remaining.`,
    });
  }

  private async callback(
    consentId: string,
    verified: boolean,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    // A full URL, or the host:port a hosted platform hands out when one service references another.
    const base = (
      process.env.PLATFORM_CORE_BASE_URL?.trim() ||
      (process.env.PLATFORM_CORE_HOSTPORT ? `http://${process.env.PLATFORM_CORE_HOSTPORT}` : 'http://localhost:3000')
    ).replace(/\/$/, '');
    const secret =
      process.env.CONSENT_CALLBACK_SECRET?.trim() ||
      'change-me-consent-callback-local-only';
    const url = `${base}/v1/consents/${consentId}/authorize`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-bank-callback-secret': secret,
        },
        body: JSON.stringify({ verified, metadata }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        this.logger.warn(
          `Platform authorize callback ${res.status} for ${consentId}: ${text}`,
        );
      }
    } catch (err: unknown) {
      this.logger.warn(
        `Platform authorize callback failed for ${consentId}: ${
          err instanceof Error ? err.message : err
        }`,
      );
    }
  }
}

function renderPage(opts: {
  consentId: string;
  message: string | null;
  error: string | null;
  done?: boolean;
}): string {
  const { consentId, message, error, done } = opts;
  const form = done
    ? ''
    : `
    <form method="POST" action="/consent/authorize">
      <input type="hidden" name="consentId" value="${escapeHtml(consentId)}" />
      <label>One-time password
        <input name="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" />
      </label>
      <button type="submit">Allow</button>
    </form>`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>Bank authorization (stub)</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 2rem auto; padding: 0 1rem; }
    .note { background: #fff3cd; padding: 0.75rem; border-radius: 6px; font-size: 0.9rem; }
    .err { color: #b00020; }
    input { display: block; margin: 0.5rem 0 1rem; padding: 0.4rem; width: 100%; box-sizing: border-box; }
  </style>
</head>
<body>
  <p class="note"><strong>THIS IS A STUB.</strong> Real bank auth is defined by the partner bank. OTP is not sent over SMS. Demo code: <code>000000</code>.</p>
  <h1>Authorize data sharing</h1>
  ${message ? `<p>${escapeHtml(message)}</p>` : ''}
  ${error ? `<p class="err">${escapeHtml(error)}</p>` : ''}
  ${form}
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
