import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

export interface DataSourceStatus {
  domain: string;
  institutionId: string;
  status: string;
}

@Entity('scoring_audit_log')
export class ScoringAuditLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 100 })
  correlation_id!: string;

  @Column({ type: 'varchar', length: 100 })
  customer_id!: string;

  @Column({ type: 'varchar', length: 50 })
  use_case!: string;

  @Column({ type: 'jsonb' })
  data_sources!: DataSourceStatus[];

  @Column({ type: 'varchar', length: 10, nullable: true })
  cache_result!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  risk_segment!: string | null;

  @Column({ type: 'integer', nullable: true })
  credit_score!: number | null;

  @Column({ type: 'jsonb', nullable: true })
  flags!: string[] | null;

  @Column({ type: 'varchar', length: 100 })
  reason!: string;

  @Column({ type: 'integer' })
  duration_ms!: number;

  @CreateDateColumn()
  created_at!: Date;
}
