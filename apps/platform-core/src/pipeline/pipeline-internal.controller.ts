import {
  Body,
  Controller,
  HttpCode,
  Post,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { ConsentService } from '../consent/consent.service';
import { ConsumeReceiptsDto, VerifyConsentDto } from './dto/pipeline-internal.dto';
import { InternalTokenGuard } from './internal-token.guard';

/**
 * Service-to-service endpoints for pipeline-crew. The consent rules stay
 * implemented once, in ConsentService; the Consent Agent calls them here.
 * Not part of the public API (excluded from Swagger, not rate-limited).
 */
@ApiExcludeController()
@SkipThrottle()
@UseGuards(InternalTokenGuard)
@Controller('internal/pipeline')
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class PipelineInternalController {
  constructor(private readonly consent: ConsentService) {}

  /**
   * 200 → `{ receipts: [{ institutionId, receipt }] }` (one live AccessReceipt per banking connection)
   * 400 → `CONSENT_REQUIRED` with the precise reason (missing, revoked, expired, mismatched)
   */
  @Post('consent/verify')
  @HttpCode(200)
  async verify(@Body() body: VerifyConsentDto) {
    const receipts = await this.consent.assertBankingReceipts(
      body.customerId,
      body.connections,
      body.consents,
    );
    return {
      receipts: [...receipts.entries()].map(([institutionId, receipt]) => ({
        institutionId,
        receipt,
      })),
    };
  }

  /** Receipts are single use: mark the ones a banking holder accepted. */
  @Post('consent/receipts/consume')
  @HttpCode(204)
  async consume(@Body() body: ConsumeReceiptsDto): Promise<void> {
    for (const token of body.receipts) {
      await this.consent.markReceiptUsed(token);
    }
  }
}
