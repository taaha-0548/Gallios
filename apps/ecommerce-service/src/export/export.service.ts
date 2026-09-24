import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  assertHasIdentity,
  wantsInclude,
  BaseExportQueryDto,
  MerchantEntity,
  StoreEntity,
  ProductEntity,
  OrderEntity,
  DomainExportService,
} from '@gallio/provider-common';

@Injectable()
export class ExportService extends DomainExportService {
  constructor(
    @InjectRepository(MerchantEntity)
    private readonly merchants: Repository<MerchantEntity>,
    @InjectRepository(StoreEntity)
    private readonly stores: Repository<StoreEntity>,
    @InjectRepository(ProductEntity)
    private readonly products: Repository<ProductEntity>,
    @InjectRepository(OrderEntity)
    private readonly orders: Repository<OrderEntity>,
  ) {
    super();
  }

  async export(dto: BaseExportQueryDto) {
    assertHasIdentity(dto);
    if (!dto.brn) throw new Error('NOT_FOUND');
    const merchant = await this.merchants.findOne({
      where: { business_registration_number: dto.brn },
    });
    if (!merchant) throw new Error('NOT_FOUND');

    const result: Record<string, unknown> = {
      provider_id: process.env.PROVIDER_ID ?? 'ECO001',
      provider_name: process.env.PROVIDER_NAME ?? 'Ecommerce Provider',
      identity: {
        brn: merchant.business_registration_number,
        merchant_name: merchant.merchant_name,
        merchant_status: merchant.merchant_status,
      },
    };

    if (
      wantsInclude(dto, 'stores') ||
      wantsInclude(dto, 'products') ||
      wantsInclude(dto, 'orders')
    ) {
      const storeRows = await this.stores.find({
        where: { merchant_id: merchant.merchant_id },
      });
      const out = [];
      for (const s of storeRows) {
        const row: Record<string, unknown> = {
          store_id: s.store_id,
          store_name: s.store_name,
          store_category: s.store_category,
          city: s.city,
        };
        if (wantsInclude(dto, 'products')) {
          row.products = await this.products.find({
            where: { store_id: s.store_id },
          });
        }
        if (wantsInclude(dto, 'orders')) {
          const qb = this.orders
            .createQueryBuilder('o')
            .where('o.store_id = :id', { id: s.store_id });
          if (dto.start_date) {
            qb.andWhere('o.order_date >= :start', { start: dto.start_date });
          }
          if (dto.end_date) {
            qb.andWhere('o.order_date <= :end', { end: dto.end_date });
          }
          row.orders = await qb.getMany();
        }
        out.push(row);
      }
      result.stores = out;
    }

    return result;
  }
}
