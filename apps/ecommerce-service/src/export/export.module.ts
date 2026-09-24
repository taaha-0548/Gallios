import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ECOMMERCE_ENTITIES,
  DatabaseModule,
  MerchantEntity,
  StoreEntity,
  ProductEntity,
  OrderEntity,
  TEST_BRN,
  DomainExportService,
  ExportController,
} from '@gallio/provider-common';
import { ExportService } from './export.service.js';

@Injectable()
class EcommerceSeedRunner implements OnModuleInit {
  constructor(
    @InjectRepository(MerchantEntity)
    private readonly merchants: Repository<MerchantEntity>,
    @InjectRepository(StoreEntity)
    private readonly stores: Repository<StoreEntity>,
    @InjectRepository(ProductEntity)
    private readonly products: Repository<ProductEntity>,
    @InjectRepository(OrderEntity)
    private readonly orders: Repository<OrderEntity>,
  ) {}

  async onModuleInit() {
    if (process.env.SEED_ON_STARTUP !== 'true') return;
    let merchant = await this.merchants.findOne({
      where: { business_registration_number: TEST_BRN },
    });
    if (!merchant) {
      merchant = await this.merchants.save(
        this.merchants.create({
          business_registration_number: TEST_BRN,
          merchant_name: 'Demo Merchant',
          registration_date: '2022-01-01',
          merchant_status: 'active',
        }),
      );
    }
    let store = await this.stores.findOne({
      where: { merchant_id: merchant.merchant_id },
    });
    if (!store) {
      store = await this.stores.save(
        this.stores.create({
          merchant_id: merchant.merchant_id,
          store_name: 'Main Store',
          store_category: 'electronics',
          city: 'Lahore',
        }),
      );
    }
    if (
      (await this.products.count({ where: { store_id: store.store_id } })) === 0
    ) {
      await this.products.save(
        this.products.create({
          store_id: store.store_id,
          product_name: 'Sample SKU',
          price: '15000',
        }),
      );
    }
    if (
      (await this.orders.count({ where: { store_id: store.store_id } })) === 0
    ) {
      // Relative to now so the order falls inside the 90-day GMV window.
      const recent = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      await this.orders.save(
        this.orders.create({
          store_id: store.store_id,
          order_date: recent,
          order_status: 'delivered',
          total_amount: '45000',
        }),
      );
    }
  }
}

@Module({
  imports: [DatabaseModule.forFeature(ECOMMERCE_ENTITIES)],
  controllers: [ExportController],
  providers: [
    ExportService,
    { provide: DomainExportService, useExisting: ExportService },
    EcommerceSeedRunner,
  ],
})
export class ExportModule {}
