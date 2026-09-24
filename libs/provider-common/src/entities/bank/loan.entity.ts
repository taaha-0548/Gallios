import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CustomerEntity } from './customer.entity.js';

@Entity('loans')
export class LoanEntity {
  @PrimaryGeneratedColumn('uuid')
  loan_id!: string;

  @Column({ type: 'uuid', nullable: true })
  customer_id!: string | null;

  @ManyToOne(() => CustomerEntity, (c) => c.loans, { nullable: true })
  @JoinColumn({ name: 'customer_id' })
  customer!: CustomerEntity | null;

  @Column({ type: 'varchar', length: 30 })
  loan_type!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  approved_amount!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  outstanding_balance!: string;

  @Column({ type: 'decimal', precision: 5, scale: 2 })
  interest_rate!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  monthly_installment!: string;

  @Column({ type: 'date' })
  start_date!: string;

  @Column({ type: 'date' })
  maturity_date!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: string;

  @OneToMany(() => LoanRepaymentEntity, (r) => r.loan)
  repayments!: LoanRepaymentEntity[];
}

@Entity('loan_repayments')
export class LoanRepaymentEntity {
  @PrimaryGeneratedColumn('uuid')
  repayment_id!: string;

  @Column({ type: 'uuid' })
  loan_id!: string;

  @ManyToOne(() => LoanEntity, (l) => l.repayments)
  @JoinColumn({ name: 'loan_id' })
  loan!: LoanEntity;

  @Column({ type: 'date' })
  payment_date!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  amount_paid!: string;

  @Column({ type: 'varchar', length: 30 })
  payment_method!: string;
}

@Entity('cards')
export class CardEntity {
  @PrimaryGeneratedColumn('uuid')
  card_id!: string;

  @Column({ type: 'uuid', nullable: true })
  customer_id!: string | null;

  @ManyToOne(() => CustomerEntity, (c) => c.cards, { nullable: true })
  @JoinColumn({ name: 'customer_id' })
  customer!: CustomerEntity | null;

  @Column({ type: 'varchar', length: 30 })
  card_type!: string;

  @Column({ type: 'varchar', length: 20 })
  card_network!: string;

  @Column({ type: 'varchar', length: 4 })
  last_four_digits!: string;

  @Column({ type: 'date' })
  expiry_date!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: string;
}

@Entity('fixed_deposits')
export class FixedDepositEntity {
  @PrimaryGeneratedColumn('uuid')
  deposit_id!: string;

  @Column({ type: 'uuid', nullable: true })
  customer_id!: string | null;

  @ManyToOne(() => CustomerEntity, (c) => c.fixed_deposits, { nullable: true })
  @JoinColumn({ name: 'customer_id' })
  customer!: CustomerEntity | null;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  deposit_amount!: string;

  @Column({ type: 'decimal', precision: 5, scale: 2 })
  interest_rate!: string;

  @Column({ type: 'date' })
  start_date!: string;

  @Column({ type: 'date' })
  maturity_date!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: string;
}
