import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const FINTECH_ACTIVE = 'active';
export const FINTECH_DISABLED = 'disabled';
export type FintechStatus = typeof FINTECH_ACTIVE | typeof FINTECH_DISABLED;

@Entity('fintech')
export class FintechEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  /** Public half of the credentials. */
  @Column({ type: 'varchar', length: 100, name: 'client_id', unique: true })
  clientId!: string;

  /** SHA-256 of the secret, hex. The secret itself is never stored. */
  @Column({ type: 'varchar', length: 64, name: 'secret_hash' })
  secretHash!: string;

  /** Goes up on every rotation. An access token carries the version it was issued under, and only the current one works. */
  @Column({ type: 'int', name: 'credentials_version', default: 1 })
  credentialsVersion!: number;

  /** When the secret was last rotated, or null if it never has been. */
  @Column({ type: 'timestamptz', name: 'secret_rotated_at', nullable: true })
  secretRotatedAt!: Date | null;

  @Column({ type: 'varchar', length: 20, default: FINTECH_ACTIVE })
  status!: FintechStatus;

  /** Product keys from the shared product config. A new fintech has none. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  subscriptions!: string[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
