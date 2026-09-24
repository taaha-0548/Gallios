import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AccountEntity } from './account.entity.js';
import { LoanEntity } from './loan.entity.js';
import { CardEntity, FixedDepositEntity } from './loan.entity.js';

@Entity('customers')
export class CustomerEntity {
  @PrimaryGeneratedColumn('uuid')
  customer_id!: string;

  @Column({ type: 'varchar', length: 15 })
  cnic!: string;

  @Column({ type: 'varchar', length: 100 })
  first_name!: string;

  @Column({ type: 'varchar', length: 100 })
  last_name!: string;

  @Column({ type: 'date' })
  date_of_birth!: string;

  @Column({ type: 'varchar', length: 20 })
  gender!: string;

  @Column({ type: 'varchar', length: 20 })
  marital_status!: string;

  @Column({ type: 'varchar', length: 50 })
  phone_number!: string;

  @Column({ type: 'varchar', length: 100 })
  email!: string;

  @Column({ type: 'text' })
  address!: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  occupation!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  employer_name!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  employment_type!: string | null;

  @Column({ type: 'date', nullable: true })
  employment_start_date!: string | null;

  @Column({ type: 'decimal', precision: 15, scale: 2, nullable: true })
  annual_income_declared!: string | null;

  @CreateDateColumn()
  created_at!: Date;

  @OneToMany(() => AccountEntity, (a) => a.customer)
  accounts!: AccountEntity[];

  @OneToMany(() => LoanEntity, (l) => l.customer)
  loans!: LoanEntity[];

  @OneToMany(() => CardEntity, (c) => c.customer)
  cards!: CardEntity[];

  @OneToMany(() => FixedDepositEntity, (f) => f.customer)
  fixed_deposits!: FixedDepositEntity[];
}

@Entity('businesses')
export class BusinessEntity {
  @PrimaryGeneratedColumn('uuid')
  business_id!: string;

  @Column({ type: 'varchar', length: 20 })
  ntn!: string;

  @Column({ type: 'varchar', length: 50 })
  business_registration_number!: string;

  @Column({ type: 'varchar', length: 255 })
  business_name!: string;

  @Column({ type: 'date' })
  incorporation_date!: string;

  @Column({ type: 'varchar', length: 50 })
  legal_structure!: string;

  @Column({ type: 'varchar', length: 100 })
  industry!: string;

  @Column({ type: 'varchar', length: 50 })
  phone_number!: string;

  @Column({ type: 'varchar', length: 100 })
  email!: string;

  @Column({ type: 'text' })
  registered_address!: string;

  @Column({ type: 'decimal', precision: 15, scale: 2 })
  annual_turnover_declared!: string;

  @CreateDateColumn()
  created_at!: Date;

  @OneToMany(() => AccountEntity, (a) => a.business)
  accounts!: AccountEntity[];
}
