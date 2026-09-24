import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('wallet_customers')
export class WalletCustomerEntity {
  @PrimaryGeneratedColumn('uuid')
  wallet_customer_id!: string;

  @Column({ type: 'varchar', length: 15, nullable: true })
  cnic!: string | null;

  @Column({ type: 'varchar', length: 20 })
  mobile_number!: string;

  @Column({ type: 'date' })
  registration_date!: string;

  @Column({ type: 'varchar', length: 20 })
  kyc_level!: string;

  @OneToMany(() => WalletEntity, (w) => w.wallet_customer)
  wallets!: WalletEntity[];
}

@Entity('wallets')
export class WalletEntity {
  @PrimaryGeneratedColumn('uuid')
  wallet_id!: string;

  @Column({ type: 'uuid' })
  wallet_customer_id!: string;

  @ManyToOne(() => WalletCustomerEntity, (c) => c.wallets)
  @JoinColumn({ name: 'wallet_customer_id' })
  wallet_customer!: WalletCustomerEntity;

  @Column({ type: 'varchar', length: 20 })
  wallet_type!: string;

  @Column({ type: 'varchar', length: 3 })
  currency!: string;

  @Column({ type: 'date' })
  opened_date!: string;

  @Column({ type: 'varchar', length: 20 })
  wallet_status!: string;

  @OneToMany(() => WalletTransactionEntity, (t) => t.wallet)
  transactions!: WalletTransactionEntity[];
}

@Entity('wallet_transactions')
export class WalletTransactionEntity {
  @PrimaryGeneratedColumn('uuid')
  transaction_id!: string;

  @Column({ type: 'uuid' })
  wallet_id!: string;

  @ManyToOne(() => WalletEntity, (w) => w.transactions)
  @JoinColumn({ name: 'wallet_id' })
  wallet!: WalletEntity;

  @Column({ type: 'timestamp' })
  transaction_date!: Date;

  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount!: string;

  @Column({ type: 'varchar', length: 10 })
  direction!: string;

  @Column({ type: 'varchar', length: 50 })
  transaction_type!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: string;
}

export const WALLET_ENTITIES = [
  WalletCustomerEntity,
  WalletEntity,
  WalletTransactionEntity,
];
