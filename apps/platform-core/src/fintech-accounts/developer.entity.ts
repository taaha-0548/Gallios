import { Column, CreateDateColumn, Entity, JoinColumn, OneToOne, PrimaryGeneratedColumn } from 'typeorm';
import { FintechEntity } from './fintech.entity';

/** The person at a fintech who signs in to manage it. One per fintech in v1. */
@Entity('developer')
export class DeveloperEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Lower-cased, so an address can't be registered twice by changing its case. */
  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  /** bcrypt, as staff passwords are stored. */
  @Column({ type: 'varchar', length: 255, name: 'password_hash' })
  passwordHash!: string;

  @OneToOne(() => FintechEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'fintech_id' })
  fintech!: FintechEntity;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
