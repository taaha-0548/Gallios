import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('merchants')
export class MerchantEntity {
  @PrimaryGeneratedColumn('uuid')
  merchant_id!: string;

  @Column({ type: 'varchar', length: 50 })
  business_registration_number!: string;

  @Column({ type: 'varchar', length: 200 })
  merchant_name!: string;

  @Column({ type: 'date' })
  registration_date!: string;

  @Column({ type: 'varchar', length: 20 })
  merchant_status!: string;

  @OneToMany(() => StoreEntity, (s) => s.merchant)
  stores!: StoreEntity[];
}

@Entity('stores')
export class StoreEntity {
  @PrimaryGeneratedColumn('uuid')
  store_id!: string;

  @Column({ type: 'uuid' })
  merchant_id!: string;

  @ManyToOne(() => MerchantEntity, (m) => m.stores)
  @JoinColumn({ name: 'merchant_id' })
  merchant!: MerchantEntity;

  @Column({ type: 'varchar', length: 200 })
  store_name!: string;

  @Column({ type: 'varchar', length: 100 })
  store_category!: string;

  @Column({ type: 'varchar', length: 100 })
  city!: string;

  @OneToMany(() => ProductEntity, (p) => p.store)
  products!: ProductEntity[];

  @OneToMany(() => OrderEntity, (o) => o.store)
  orders!: OrderEntity[];
}

@Entity('products')
export class ProductEntity {
  @PrimaryGeneratedColumn('uuid')
  product_id!: string;

  @Column({ type: 'uuid' })
  store_id!: string;

  @ManyToOne(() => StoreEntity, (s) => s.products)
  @JoinColumn({ name: 'store_id' })
  store!: StoreEntity;

  @Column({ type: 'varchar', length: 255 })
  product_name!: string;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  price!: string;
}

@Entity('ecommerce_customers')
export class EcommerceCustomerEntity {
  @PrimaryGeneratedColumn('uuid')
  customer_id!: string;

  @Column({ type: 'varchar', length: 30 })
  phone_number!: string;

  @Column({ type: 'date' })
  first_order_date!: string;

  @OneToMany(() => OrderEntity, (o) => o.customer)
  orders!: OrderEntity[];
}

@Entity('orders')
export class OrderEntity {
  @PrimaryGeneratedColumn('uuid')
  order_id!: string;

  @Column({ type: 'uuid' })
  store_id!: string;

  @Column({ type: 'uuid', nullable: true })
  customer_id!: string | null;

  @ManyToOne(() => StoreEntity, (s) => s.orders)
  @JoinColumn({ name: 'store_id' })
  store!: StoreEntity;

  @ManyToOne(() => EcommerceCustomerEntity, (c) => c.orders, { nullable: true })
  @JoinColumn({ name: 'customer_id' })
  customer!: EcommerceCustomerEntity | null;

  @Column({ type: 'timestamp' })
  order_date!: Date;

  @Column({ type: 'varchar', length: 30 })
  order_status!: string;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  total_amount!: string;
}

export const ECOMMERCE_ENTITIES = [
  MerchantEntity,
  StoreEntity,
  ProductEntity,
  EcommerceCustomerEntity,
  OrderEntity,
];
