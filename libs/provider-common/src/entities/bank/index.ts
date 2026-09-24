export {
  CustomerEntity,
  BusinessEntity,
} from './customer.entity.js';
export { AccountEntity } from './account.entity.js';
export {
  TransactionEntity,
  AccountDailyBalanceEntity,
} from './transaction.entity.js';
export {
  LoanEntity,
  LoanRepaymentEntity,
  CardEntity,
  FixedDepositEntity,
} from './loan.entity.js';

import { CustomerEntity, BusinessEntity } from './customer.entity.js';
import { AccountEntity } from './account.entity.js';
import {
  TransactionEntity,
  AccountDailyBalanceEntity,
} from './transaction.entity.js';
import {
  LoanEntity,
  LoanRepaymentEntity,
  CardEntity,
  FixedDepositEntity,
} from './loan.entity.js';

export const BANK_ENTITIES = [
  CustomerEntity,
  BusinessEntity,
  AccountEntity,
  TransactionEntity,
  AccountDailyBalanceEntity,
  LoanEntity,
  LoanRepaymentEntity,
  CardEntity,
  FixedDepositEntity,
];
