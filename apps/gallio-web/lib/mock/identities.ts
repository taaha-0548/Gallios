// apps/gallio-web/lib/mock/identities.ts
//
// Synthetic identifiers use the same reserved, never-issuable ranges as
// mock/generate_master_population.py (see that file's module comment and
// mock/README.md "Synthetic identifiers"): CNIC region 999xx (NADRA issues
// 1xxxx-8xxxx), mobile prefix 039x (PTA allocates 0300-0349). No fixture here
// can collide with, or be mistaken for, a real person's CNIC or phone number.
import { hashSeed, mulberry32 } from './rng';

export function makeCnic(seed: string): string {
  const rand = mulberry32(hashSeed(seed));
  const region = 99900 + Math.floor(rand() * 100);
  const serial = 1000000 + Math.floor(rand() * 9000000);
  const check = Math.floor(rand() * 10);
  return `${region}-${serial}-${check}`;
}

export function maskCnic(cnic: string): string {
  const [region, , check] = cnic.split('-');
  return `${region}-•••••••-${check}`;
}

export function makePhone(seed: string): string {
  const rand = mulberry32(hashSeed(seed + ':phone'));
  const prefix = ['390', '391', '392', '393', '394', '395'][Math.floor(rand() * 6)];
  const number = 1000000 + Math.floor(rand() * 9000000);
  return `0${prefix}-${number}`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace('-', '');
  return `${phone.slice(0, 4)}-••••${digits.slice(-3)}`;
}

export const APPLICANT_NAMES = [
  'Ahmed Raza',
  'Bilal Hussain',
  'Fatima Sheikh',
  'Hina Malik',
  'Imran Qureshi',
  'Kashif Iqbal',
  'Mariam Chaudhry',
  'Omar Farooq',
  'Saad Aziz',
  'Sana Baig',
  'Tariq Mahmood',
  'Zara Khan',
];
