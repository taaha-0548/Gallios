import {
  Column,
  CreateDateColumn,
  Entity,
  Generated,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const APPLICATION_USE_CASES = ['bnpl', 'car_loan', 'home_loan', 'sme_lending'] as const;
export type ApplicationUseCase = (typeof APPLICATION_USE_CASES)[number];

export const APPLICATION_STATUSES = ['new', 'awaiting_consent', 'scored', 'referred', 'decided'] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** A loan application captured by staff at intake. The scoring itself stays stateless; this is the case record around it. */
@Entity('applications')
export class ApplicationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Database-assigned counter the human-readable reference is built from. */
  @Column({ type: 'int', unique: true })
  @Generated('increment')
  seq!: number;

  @Column({ type: 'varchar', length: 24, unique: true, nullable: true })
  reference!: string | null;

  @Column({ type: 'varchar', length: 20, name: 'use_case' })
  useCase!: ApplicationUseCase;

  @Column({ type: 'varchar', length: 20, default: 'new' })
  status!: ApplicationStatus;

  @Column({ type: 'varchar', length: 200, name: 'applicant_name' })
  applicantName!: string;

  /** What scoring identifies the applicant by: a CNIC, or a BRN for a business. */
  @Column({ type: 'varchar', length: 100, name: 'customer_id' })
  customerId!: string;

  @Column({ type: 'varchar', length: 20 })
  segment!: string;

  @Column({ type: 'int', name: 'amount_pkr' })
  amountPKR!: number;

  @Column({ type: 'int', name: 'tenure_months' })
  tenureMonths!: number;

  @Column({ type: 'varchar', length: 100, name: 'assigned_to', nullable: true })
  assignedTo!: string | null;

  @Column({ type: 'varchar', length: 100, name: 'created_by_staff_id' })
  createdByStaffId!: string;

  @Column({ type: 'varchar', length: 100, name: 'created_by_name' })
  createdByName!: string;

  /** The whole intake form, plus the product-specific details (vehicle, property, business financials). */
  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
