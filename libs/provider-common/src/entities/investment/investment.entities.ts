import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('investors')
export class InvestorEntity {
  @PrimaryGeneratedColumn('uuid')
  investor_id!: string;

  @Column({ type: 'varchar', length: 15, nullable: true })
  cnic!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  business_registration_number!: string | null;

  @Column({ type: 'date' })
  registration_date!: string;

  @Column({ type: 'varchar', length: 20 })
  investor_status!: string;

  @OneToMany(() => InvestmentAccountEntity, (a) => a.investor)
  investment_accounts!: InvestmentAccountEntity[];
}

@Entity('investment_accounts')
export class InvestmentAccountEntity {
  @PrimaryGeneratedColumn('uuid')
  investment_account_id!: string;

  @Column({ type: 'uuid' })
  investor_id!: string;

  @ManyToOne(() => InvestorEntity, (i) => i.investment_accounts)
  @JoinColumn({ name: 'investor_id' })
  investor!: InvestorEntity;

  @Column({ type: 'varchar', length: 50 })
  account_number!: string;

  @Column({ type: 'varchar', length: 30 })
  account_type!: string;

  @Column({ type: 'date' })
  opened_date!: string;

  @Column({ type: 'varchar', length: 20 })
  account_status!: string;

  @OneToMany(() => InvestmentHoldingEntity, (h) => h.investment_account)
  holdings!: InvestmentHoldingEntity[];
}

@Entity('investment_holdings')
export class InvestmentHoldingEntity {
  @PrimaryGeneratedColumn('uuid')
  holding_id!: string;

  @Column({ type: 'uuid' })
  investment_account_id!: string;

  @ManyToOne(() => InvestmentAccountEntity, (a) => a.holdings)
  @JoinColumn({ name: 'investment_account_id' })
  investment_account!: InvestmentAccountEntity;

  @Column({ type: 'varchar', length: 200 })
  product_name!: string;

  @Column({ type: 'decimal', precision: 15, scale: 4 })
  quantity!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  current_value!: string;
}

export const INVESTMENT_ENTITIES = [
  InvestorEntity,
  InvestmentAccountEntity,
  InvestmentHoldingEntity,
];
