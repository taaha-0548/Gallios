import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CustomerEntity } from './customer.entity.js';
import { BusinessEntity } from './customer.entity.js';
import { TransactionEntity } from './transaction.entity.js';
import { AccountDailyBalanceEntity } from './transaction.entity.js';

@Entity('accounts')
export class AccountEntity {
  @PrimaryGeneratedColumn('uuid')
  account_id!: string;

  @Column({ type: 'uuid', nullable: true })
  customer_id!: string | null;

  @Column({ type: 'uuid', nullable: true })
  business_id!: string | null;

  @ManyToOne(() => CustomerEntity, (c) => c.accounts, { nullable: true })
  @JoinColumn({ name: 'customer_id' })
  customer!: CustomerEntity | null;

  @ManyToOne(() => BusinessEntity, (b) => b.accounts, { nullable: true })
  @JoinColumn({ name: 'business_id' })
  business!: BusinessEntity | null;

  @Column({ type: 'varchar', length: 50 })
  account_number!: string;

  @Column({ type: 'varchar', length: 30 })
  account_type!: string;

  @Column({ type: 'varchar', length: 3 })
  currency!: string;

  @Column({ type: 'date' })
  opened_date!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: string;

  @OneToMany(() => TransactionEntity, (t) => t.account)
  transactions!: TransactionEntity[];

  @OneToMany(() => AccountDailyBalanceEntity, (b) => b.account)
  daily_balances!: AccountDailyBalanceEntity[];
}
