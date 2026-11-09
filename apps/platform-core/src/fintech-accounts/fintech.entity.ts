import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type FintechStatus = 'active' | 'disabled';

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

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status!: FintechStatus;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
