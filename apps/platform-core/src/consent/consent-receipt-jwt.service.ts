import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import {
  resolveReceiptSecret,
  resolveReceiptTtlSeconds,
} from './consent.constants';

export interface ReceiptJwtClaims {
  jti: string;
  consentId: string;
  customerId: string;
  institutionId: string;
  domain: string;
}

@Injectable()
export class ConsentReceiptJwtService {
  constructor(private readonly jwt: JwtService) {}

  mint(input: Omit<ReceiptJwtClaims, 'jti'>): {
    token: string;
    jti: string;
    expiresAt: Date;
    issuedAt: Date;
  } {
    const jti = randomUUID();
    const ttl = resolveReceiptTtlSeconds();
    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + ttl * 1000);
    const token = this.jwt.sign(
      {
        jti,
        consentId: input.consentId,
        customerId: input.customerId,
        institutionId: input.institutionId,
        domain: input.domain,
      },
      {
        secret: resolveReceiptSecret(),
        expiresIn: ttl,
        algorithm: 'HS256',
      },
    );
    return { token, jti, expiresAt, issuedAt };
  }
}
