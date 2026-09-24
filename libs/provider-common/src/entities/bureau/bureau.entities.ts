import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('borrowers')
export class BorrowerEntity {
  @PrimaryGeneratedColumn('uuid')
  borrower_id!: string;

  @Column({ type: 'varchar', length: 15, nullable: true })
  cnic!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  business_registration_number!: string | null;

  @Column({ type: 'date' })
  first_reported_date!: string;

  @Column({ type: 'date' })
  last_updated_date!: string;

  @OneToMany(() => CreditAccountEntity, (c) => c.borrower)
  credit_accounts!: CreditAccountEntity[];

  @OneToMany(() => CreditInquiryEntity, (i) => i.borrower)
  credit_inquiries!: CreditInquiryEntity[];
}

@Entity('credit_accounts')
export class CreditAccountEntity {
  @PrimaryGeneratedColumn('uuid')
  credit_account_id!: string;

  @Column({ type: 'uuid' })
  borrower_id!: string;

  @ManyToOne(() => BorrowerEntity, (b) => b.credit_accounts)
  @JoinColumn({ name: 'borrower_id' })
  borrower!: BorrowerEntity;

  @Column({ type: 'varchar', length: 50 })
  account_number!: string;

  @Column({ type: 'varchar', length: 30 })
  loan_type!: string;

  @Column({ type: 'boolean' })
  secured_flag!: boolean;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  approved_amount!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  outstanding_balance!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2, nullable: true })
  credit_limit!: string | null;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  monthly_installment!: string;

  @Column({ type: 'varchar', length: 30 })
  account_status!: string;

  @Column({ type: 'date' })
  opened_date!: string;

  @OneToMany(() => RepaymentHistoryEntity, (r) => r.credit_account)
  repayment_history!: RepaymentHistoryEntity[];

  @OneToMany(() => DefaultEntity, (d) => d.credit_account)
  defaults!: DefaultEntity[];
}

@Entity('repayment_history')
export class RepaymentHistoryEntity {
  @PrimaryGeneratedColumn('uuid')
  repayment_id!: string;

  @Column({ type: 'uuid' })
  credit_account_id!: string;

  @ManyToOne(() => CreditAccountEntity, (c) => c.repayment_history)
  @JoinColumn({ name: 'credit_account_id' })
  credit_account!: CreditAccountEntity;

  @Column({ type: 'date' })
  installment_due_date!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  installment_amount!: string;

  @Column({ type: 'date', nullable: true })
  payment_date!: string | null;

  @Column({ type: 'decimal', precision: 15, scale: 2, nullable: true })
  paid_amount!: string | null;

  @Column({ type: 'int' })
  days_past_due!: number;
}

@Entity('defaults')
export class DefaultEntity {
  @PrimaryGeneratedColumn('uuid')
  default_id!: string;

  @Column({ type: 'uuid' })
  credit_account_id!: string;

  @ManyToOne(() => CreditAccountEntity, (c) => c.defaults)
  @JoinColumn({ name: 'credit_account_id' })
  credit_account!: CreditAccountEntity;

  @Column({ type: 'date' })
  default_date!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  default_amount!: string;

  @Column({ type: 'varchar', length: 30 })
  default_status!: string;
}

@Entity('credit_inquiries')
export class CreditInquiryEntity {
  @PrimaryGeneratedColumn('uuid')
  inquiry_id!: string;

  @Column({ type: 'uuid' })
  borrower_id!: string;

  @ManyToOne(() => BorrowerEntity, (b) => b.credit_inquiries)
  @JoinColumn({ name: 'borrower_id' })
  borrower!: BorrowerEntity;

  @Column({ type: 'date' })
  inquiry_date!: string;

  @Column({ type: 'varchar', length: 50 })
  inquiry_type!: string;

  @Column({ type: 'varchar', length: 50 })
  product_type!: string;
}

export const BUREAU_ENTITIES = [
  BorrowerEntity,
  CreditAccountEntity,
  RepaymentHistoryEntity,
  DefaultEntity,
  CreditInquiryEntity,
];
