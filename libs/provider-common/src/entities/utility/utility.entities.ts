import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('utility_customers')
export class UtilityCustomerEntity {
  @PrimaryGeneratedColumn('uuid')
  utility_customer_id!: string;

  @Column({ type: 'varchar', length: 15, nullable: true })
  cnic!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  business_registration_number!: string | null;

  @Column({ type: 'varchar', length: 200 })
  customer_name!: string;

  @Column({ type: 'date' })
  registration_date!: string;

  @OneToMany(() => UtilityAccountEntity, (a) => a.utility_customer)
  utility_accounts!: UtilityAccountEntity[];
}

@Entity('utility_accounts')
export class UtilityAccountEntity {
  @PrimaryGeneratedColumn('uuid')
  utility_account_id!: string;

  @Column({ type: 'uuid' })
  utility_customer_id!: string;

  @ManyToOne(() => UtilityCustomerEntity, (c) => c.utility_accounts)
  @JoinColumn({ name: 'utility_customer_id' })
  utility_customer!: UtilityCustomerEntity;

  @Column({ type: 'varchar', length: 50 })
  account_number!: string;

  @Column({ type: 'text' })
  address!: string;

  @Column({ type: 'varchar', length: 50 })
  connection_type!: string;

  @Column({ type: 'date' })
  connection_date!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: string;

  @OneToMany(() => MonthlyBillEntity, (b) => b.utility_account)
  monthly_bills!: MonthlyBillEntity[];
}

@Entity('monthly_bills')
export class MonthlyBillEntity {
  @PrimaryGeneratedColumn('uuid')
  bill_id!: string;

  @Column({ type: 'uuid' })
  utility_account_id!: string;

  @ManyToOne(() => UtilityAccountEntity, (a) => a.monthly_bills)
  @JoinColumn({ name: 'utility_account_id' })
  utility_account!: UtilityAccountEntity;

  @Column({ type: 'date' })
  bill_month!: string;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  bill_amount!: string;

  @Column({ type: 'date' })
  due_date!: string;

  @Column({ type: 'varchar', length: 20 })
  bill_status!: string;

  @OneToMany(() => BillPaymentEntity, (p) => p.bill)
  bill_payments!: BillPaymentEntity[];
}

@Entity('bill_payments')
export class BillPaymentEntity {
  @PrimaryGeneratedColumn('uuid')
  payment_id!: string;

  @Column({ type: 'uuid' })
  bill_id!: string;

  @ManyToOne(() => MonthlyBillEntity, (b) => b.bill_payments)
  @JoinColumn({ name: 'bill_id' })
  bill!: MonthlyBillEntity;

  @Column({ type: 'date' })
  payment_date!: string;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount_paid!: string;

  @Column({ type: 'varchar', length: 50 })
  payment_method!: string;
}

export const UTILITY_ENTITIES = [
  UtilityCustomerEntity,
  UtilityAccountEntity,
  MonthlyBillEntity,
  BillPaymentEntity,
];
