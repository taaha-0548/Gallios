import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { ConsentStatus } from './consent-status';

@Entity('consent')
export class ConsentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 100, name: 'customer_id' })
  customerId!: string;

  @Column({ type: 'varchar', length: 100, name: 'institution_id' })
  institutionId!: string;

  @Column({ type: 'varchar', length: 50 })
  domain!: string;

  @Column({ type: 'varchar', length: 50, name: 'use_case' })
  useCase!: string;

  @Column({ type: 'jsonb' })
  scopes!: string[];

  @Column({ type: 'varchar', length: 255 })
  purpose!: string;

  @Column({ type: 'varchar', length: 100, name: 'requested_by_staff_id', nullable: true })
  requestedByStaffId!: string | null;

  @Column({ type: 'varchar', length: 20 })
  status!: ConsentStatus;

  @Column({ type: 'timestamptz', name: 'pending_expires_at' })
  pendingExpiresAt!: Date;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
