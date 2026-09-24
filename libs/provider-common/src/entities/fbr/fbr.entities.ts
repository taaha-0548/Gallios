import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('taxpayers')
export class TaxpayerEntity {
  @PrimaryGeneratedColumn('uuid')
  taxpayer_id!: string;

  @Column({ type: 'varchar', length: 15, nullable: true })
  cnic!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  business_registration_number!: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  ntn!: string | null;

  @Column({ type: 'varchar', length: 30 })
  taxpayer_type!: string;

  @Column({ type: 'date' })
  registration_date!: string;

  @Column({ type: 'varchar', length: 20 })
  tax_status!: string;

  @OneToMany(() => TaxReturnEntity, (r) => r.taxpayer)
  tax_returns!: TaxReturnEntity[];

  @OneToMany(() => TaxPaymentEntity, (p) => p.taxpayer)
  tax_payments!: TaxPaymentEntity[];
}

@Entity('tax_returns')
export class TaxReturnEntity {
  @PrimaryGeneratedColumn('uuid')
  return_id!: string;

  @Column({ type: 'uuid' })
  taxpayer_id!: string;

  @ManyToOne(() => TaxpayerEntity, (t) => t.tax_returns)
  @JoinColumn({ name: 'taxpayer_id' })
  taxpayer!: TaxpayerEntity;

  @Column({ type: 'int' })
  tax_year!: number;

  @Column({ type: 'date' })
  filing_date!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  gross_income!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  tax_payable!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  tax_paid!: string;

  @Column({ type: 'varchar', length: 20 })
  return_status!: string;
}

@Entity('tax_payments')
export class TaxPaymentEntity {
  @PrimaryGeneratedColumn('uuid')
  payment_id!: string;

  @Column({ type: 'uuid' })
  taxpayer_id!: string;

  @ManyToOne(() => TaxpayerEntity, (t) => t.tax_payments)
  @JoinColumn({ name: 'taxpayer_id' })
  taxpayer!: TaxpayerEntity;

  @Column({ type: 'date' })
  payment_date!: string;

  @Column({ type: 'int' })
  tax_year!: number;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  amount!: string;

  @Column({ type: 'varchar', length: 50 })
  payment_type!: string;
}

export const FBR_ENTITIES = [TaxpayerEntity, TaxReturnEntity, TaxPaymentEntity];
