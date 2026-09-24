import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('subscribers')
export class SubscriberEntity {
  @PrimaryGeneratedColumn('uuid')
  subscriber_id!: string;

  @Column({ type: 'varchar', length: 15, nullable: true })
  cnic!: string | null;

  @Column({ type: 'varchar', length: 20 })
  mobile_number!: string;

  @Column({ type: 'date' })
  registration_date!: string;

  @Column({ type: 'varchar', length: 20 })
  subscriber_status!: string;

  @OneToMany(() => MobileConnectionEntity, (c) => c.subscriber)
  connections!: MobileConnectionEntity[];
}

@Entity('mobile_connections')
export class MobileConnectionEntity {
  @PrimaryGeneratedColumn('uuid')
  connection_id!: string;

  @Column({ type: 'uuid' })
  subscriber_id!: string;

  @ManyToOne(() => SubscriberEntity, (s) => s.connections)
  @JoinColumn({ name: 'subscriber_id' })
  subscriber!: SubscriberEntity;

  @Column({ type: 'varchar', length: 20 })
  sim_number!: string;

  @Column({ type: 'varchar', length: 20 })
  connection_type!: string;

  @Column({ type: 'date' })
  activation_date!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: string;

  @OneToMany(() => PostpaidBillEntity, (b) => b.connection)
  postpaid_bills!: PostpaidBillEntity[];

  @OneToMany(() => RechargeHistoryEntity, (r) => r.connection)
  recharge_history!: RechargeHistoryEntity[];
}

@Entity('monthly_postpaid_bills')
export class PostpaidBillEntity {
  @PrimaryGeneratedColumn('uuid')
  bill_id!: string;

  @Column({ type: 'uuid' })
  connection_id!: string;

  @ManyToOne(() => MobileConnectionEntity, (c) => c.postpaid_bills)
  @JoinColumn({ name: 'connection_id' })
  connection!: MobileConnectionEntity;

  @Column({ type: 'date' })
  bill_month!: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  total_bill!: string;

  @Column({ type: 'date' })
  due_date!: string;

  @Column({ type: 'varchar', length: 20 })
  bill_status!: string;
}

@Entity('recharge_history')
export class RechargeHistoryEntity {
  @PrimaryGeneratedColumn('uuid')
  recharge_id!: string;

  @Column({ type: 'uuid' })
  connection_id!: string;

  @ManyToOne(() => MobileConnectionEntity, (c) => c.recharge_history)
  @JoinColumn({ name: 'connection_id' })
  connection!: MobileConnectionEntity;

  @Column({ type: 'timestamp' })
  recharge_date!: Date;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount!: string;

  @Column({ type: 'varchar', length: 50 })
  channel!: string;
}

export const TELCO_ENTITIES = [
  SubscriberEntity,
  MobileConnectionEntity,
  PostpaidBillEntity,
  RechargeHistoryEntity,
];
