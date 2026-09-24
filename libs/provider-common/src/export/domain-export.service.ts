import { Injectable } from '@nestjs/common';
import type { BaseExportQueryDto } from './export-query.dto.js';

@Injectable()
export abstract class DomainExportService {
  abstract export(dto: BaseExportQueryDto): Promise<Record<string, unknown>>;
}
