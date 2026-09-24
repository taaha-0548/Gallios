import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AccountEntity } from './account.entity.js';

@Entity('transactions')
export class TransactionEntity {
  @PrimaryGeneratedColumn('uuid')
  transaction_id!: string;

  @Column({ type: 'uuid' })
  account_id!: string;

  @ManyToOne(() => AccountEntity, (a) => a.transactions)
  @JoinColumn({ name: 'account_id' })
  account!: AccountEntity;

  @Column({ type: 'timestamp' })
  transaction_date!: Date;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  amount!: string;

  @Column({ type: 'varchar', length: 10 })
  direction!: string;

  @Column({ type: 'varchar', length: 50 })
  transaction_type!: string;

  @Column({ type: 'varchar', length: 30 })
  payment_channel!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  running_balance!: string;
}

@Entity('account_daily_balances')
export class AccountDailyBalanceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  account_id!: string;

  @ManyToOne(() => AccountEntity, (a) => a.daily_balances)
  @JoinColumn({ name: 'account_id' })
  account!: AccountEntity;

  @Column({ type: 'date' })
  balance_date!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  closing_balance!: string;

  @Column({ type: 'varchar', length: 3 })
  currency!: string;
}
