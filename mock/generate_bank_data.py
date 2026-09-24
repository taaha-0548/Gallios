#!/usr/bin/env python3
"""
generate_bank_data.py

Stage 2 of the mock-data pipeline (see mock-data-generation-plan.md).
Generates full Commercial Bank domain data for ONE provider instance
(e.g. BANK001/HBL), reading master_population.json produced by
generate_master_population.py.

Run once per bank instance:
    python generate_bank_data.py --provider-id BANK001 --provider-name HBL \
        --master-population master_population.json --out bank001_data.json

Output JSON contains one array per table, ready for Stage 3 (a loader
script, not yet built) to bulk-insert into that bank's own Postgres
database. This script does not touch any database itself.

Known simplification (stated explicitly, not hidden): transaction
`running_balance` is approximated from the account's daily balance series
plus small noise — it is not a fully reconciled double-entry ledger where
every transaction's delta exactly matches the balance change. That level of
ledger fidelity is out of scope for this PoC; the balance trend and
transaction volume are still archetype-realistic and internally consistent
in direction and rough magnitude.
"""

import argparse
import json
import random
import uuid
from datetime import date, timedelta, datetime

import numpy as np

# ─────────────────────────────────────────────────────────────────────────
# Archetype financial profiles (independent from Stage 1's participation
# probabilities — these control the SHAPE of the actual banking data)
# ─────────────────────────────────────────────────────────────────────────

INDIVIDUAL_PROFILES = {
    # income: lognormal(median PKR/month, sigma)
    "salaried_professional": dict(
        income_median=90_000, income_sigma=0.35,
        card_p=0.50, loan_p=0.35, loan_default_risk=0.06, fd_p=0.15,
        txn_rate_per_day=0.6, balance_savings_ratio=1.3,
    ),
    "gig_informal_worker": dict(
        income_median=45_000, income_sigma=0.60,
        card_p=0.10, loan_p=0.08, loan_default_risk=0.20, fd_p=0.02,
        txn_rate_per_day=0.9, balance_savings_ratio=0.4,
    ),
    "sme_owner": dict(
        income_median=150_000, income_sigma=0.55,
        card_p=0.35, loan_p=0.40, loan_default_risk=0.12, fd_p=0.15,
        txn_rate_per_day=0.8, balance_savings_ratio=0.9,
    ),
    "high_net_worth_investor": dict(
        income_median=400_000, income_sigma=0.45,
        card_p=0.85, loan_p=0.30, loan_default_risk=0.02, fd_p=0.50,
        txn_rate_per_day=0.7, balance_savings_ratio=2.5,
    ),
    "young_thin_file": dict(
        income_median=55_000, income_sigma=0.30,
        card_p=0.15, loan_p=0.10, loan_default_risk=0.12, fd_p=0.03,
        txn_rate_per_day=0.5, balance_savings_ratio=0.6,
    ),
    "distressed_defaulting": dict(
        income_median=60_000, income_sigma=0.50,
        card_p=0.40, loan_p=0.55, loan_default_risk=0.55, fd_p=0.05,
        txn_rate_per_day=0.5, balance_savings_ratio=0.3,
    ),
    # unbanked_wallet_only never appears here (bank_p == 0 in Stage 1)
}

BUSINESS_PROFILES = {
    "established_sme": dict(
        turnover_median=3_000_000, turnover_sigma=0.45,
        card_p=0.30, loan_p=0.40, loan_default_risk=0.08,
        txn_rate_per_day=2.5, balance_savings_ratio=0.8,
    ),
    "growing_digital_native_sme": dict(
        turnover_median=1_200_000, turnover_sigma=0.55,
        card_p=0.35, loan_p=0.25, loan_default_risk=0.12,
        txn_rate_per_day=3.2, balance_savings_ratio=0.5,
    ),
    "micro_compliance_inconsistent_sme": dict(
        turnover_median=400_000, turnover_sigma=0.50,
        card_p=0.15, loan_p=0.30, loan_default_risk=0.35,
        txn_rate_per_day=1.5, balance_savings_ratio=0.3,
    ),
}

ACCOUNT_TYPES = ["Current", "Savings"]
CARD_TYPES = ["Debit", "Credit"]
LOAN_TYPES_INDIVIDUAL = ["Personal Loan", "Auto Loan", "Home Loan"]
LOAN_TYPES_BUSINESS = ["Working Capital Loan", "Term Loan", "Trade Finance"]

TRANSACTION_TYPES = [
    "salary_credit", "purchase", "online_purchase", "bill_payment",
    "atm_withdrawal", "transfer_in", "transfer_out", "cash_deposit",
    "loan_repayment", "utility_payment",
]
PAYMENT_CHANNELS = ["card", "online_banking", "mobile_app", "atm", "branch", "raast"]

MERCHANT_CATEGORY_NAMES = [
    "Grocery & Supermarket", "Fuel Station", "Restaurants & Dining",
    "Utilities Bill Payment", "E-Commerce", "Pharmacy & Healthcare",
    "Apparel & Fashion", "Electronics", "Telecom Recharge", "Education",
    "Travel & Transport", "Home & Furniture",
]
MERCHANT_NAME_POOL = [
    "Imtiaz Super Market", "Al-Fatah Departmental Store", "Shell Pakistan",
    "PSO Fuel Station", "Total Parco", "KFC", "McDonald's", "Cheezious",
    "OK Tours", "Chase Value Center", "Naheed Supermarket", "D-Watson Pharmacy",
    "Servaid Pharmacy", "Khaadi", "Outfitters", "Daraz.pk", "Foodpanda",
    "Careem", "Metro Cash & Carry", "Hyperstar", "Utility Bill Center",
]
COUNTERPARTY_TYPES = ["Individual", "Business", "Government", "Utility Provider"]
COUNTERPARTY_PROVIDER_NAMES = [
    "HBL", "UBL", "MCB", "Bank Alfalah", "Meezan Bank", "JazzCash",
    "Easypaisa", "SadaPay", "K-Electric", "SSGC",
]

ACCOUNT_STATUSES_ACTIVE_WEIGHTED = ["Active"] * 9 + ["Dormant"]
CARD_STATUSES = ["Active", "Active", "Active", "Blocked", "Expired"]


# ─────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────

def new_uuid() -> str:
    return str(uuid.uuid4())


def lognormal_sample(rng_np: np.random.Generator, median: float, sigma: float) -> float:
    mu = np.log(median)
    return float(rng_np.lognormal(mu, sigma))


def random_date_within(rng: random.Random, start: date, end: date) -> date:
    span = (end - start).days
    return start + timedelta(days=rng.randint(0, max(span, 0)))


def generate_account_number(rng: random.Random) -> str:
    return "".join(str(rng.randint(0, 9)) for _ in range(14))


def generate_balance_path(rng_np: np.random.Generator, n_days: int, base_level: float, volatility: float) -> np.ndarray:
    """Mean-reverting random walk (simple Ornstein-Uhlenbeck-style), floored at 0.
    Produces a non-repeating, individually-jittered daily balance series."""
    balances = np.empty(n_days)
    balances[0] = max(base_level * rng_np.lognormal(0, 0.15), 0)
    reversion = 0.04
    for t in range(1, n_days):
        noise = rng_np.normal(0, base_level * volatility * 0.05)
        balances[t] = balances[t - 1] + reversion * (base_level - balances[t - 1]) + noise
        if balances[t] < 0:
            balances[t] = abs(noise) * 0.1  # small positive bounce instead of negative
    return balances


# ─────────────────────────────────────────────────────────────────────────
# Per-person/business generation
# ─────────────────────────────────────────────────────────────────────────

def build_customer_row(person: dict) -> dict:
    first, last = person["full_name"].split(" ", 1)
    return {
        "customer_id": person["master_id"],
        "cnic": person["cnic"],
        "first_name": first,
        "last_name": last,
        "date_of_birth": person["date_of_birth"],
        "gender": person["gender"],
        "marital_status": random.choice(["Single", "Married", "Divorced", "Widowed"]),
        "phone_number": person["phone_number"],
        "email": f"{first.lower()}.{last.lower().replace(' ', '')}{random.randint(1,999)}@gmail.com",
        "address": f"House {random.randint(1,999)}, Street {random.randint(1,50)}, {person['city']}",
        "occupation": None,
        "employer_name": None,
        "employment_type": None,
        "employment_start_date": None,
        "annual_income_declared": None,  # filled in build_accounts_and_products via profile
        "created_at": datetime.utcnow().isoformat(),
    }


def build_business_row(biz: dict) -> dict:
    return {
        "business_id": biz["master_id"],
        "ntn": biz["ntn"],
        "business_registration_number": biz["business_registration_number"],
        "business_name": biz["business_name"],
        "incorporation_date": biz["incorporation_date"],
        "legal_structure": biz["legal_structure"],
        "industry": biz["industry"],
        "phone_number": f"021-{random.randint(30000000,39999999)}",
        "email": f"info@{biz['business_name'].lower().replace(' ', '')}.com",
        "registered_address": f"Plot {random.randint(1,999)}, {random.choice(['Industrial Area','Commercial Zone','Main Boulevard'])}",
        "annual_turnover_declared": None,  # filled in generator via profile
        "created_at": datetime.utcnow().isoformat(),
    }


# ─────────────────────────────────────────────────────────────────────────
# Main generation
# ─────────────────────────────────────────────────────────────────────────

def generate_for_provider(master_pop: dict, provider_id: str, history_days: int, seed: int) -> dict:
    rng = random.Random(f"{seed}-{provider_id}")
    rng_np = np.random.default_rng(seed=abs(hash((seed, provider_id))) % (2**32))

    today = date.today()
    history_start = today - timedelta(days=history_days)

    individuals = [
        p for p in master_pop["individuals"]
        if provider_id in p["domain_participation"]["commercial_bank"]
    ]
    businesses = [
        b for b in master_pop["businesses"]
        if provider_id in b["domain_participation"]["commercial_bank"]
    ]

    customers, biz_rows = [], []
    accounts, balances, cards, loans, repayments, fixed_deposits, transactions = [], [], [], [], [], [], []

    # ---- reference/lookup data, generic, not tied to master population ----
    merchant_categories = [{"category_id": new_uuid(), "category_name": name} for name in MERCHANT_CATEGORY_NAMES]
    merchants = []
    for name in MERCHANT_NAME_POOL:
        merchants.append({
            "merchant_id": new_uuid(),
            "merchant_name": name,
            "merchant_category_id": rng.choice(merchant_categories)["category_id"],
            "country": "Pakistan",
            "city": rng.choice(["Karachi", "Lahore", "Islamabad", "Rawalpindi", "Faisalabad"]),
            "status": "Active",
        })
    counterparties = []
    for _ in range(40):
        counterparties.append({
            "counterparty_id": new_uuid(),
            "counterparty_type": rng.choice(COUNTERPARTY_TYPES),
            "counterparty_name": rng.choice(["Family Member", "Business Associate", "Landlord", "Employer", "Client Payment", "Vendor Payment"]),
            "provider_name": rng.choice(COUNTERPARTY_PROVIDER_NAMES),
        })

    def add_account_and_products(owner_id: str, is_business: bool, archetype: str, extra_income_field: dict):
        profile = BUSINESS_PROFILES[archetype] if is_business else INDIVIDUAL_PROFILES[archetype]
        income = lognormal_sample(rng_np, profile.get("turnover_median") or profile.get("income_median"),
                                   profile.get("turnover_sigma") or profile.get("income_sigma"))
        extra_income_field["annual_turnover_declared" if is_business else "annual_income_declared"] = round(income * 12, 2)

        n_accounts = 2 if (not is_business and rng.random() < 0.15) else 1
        base_level = income * profile["balance_savings_ratio"]

        for _ in range(n_accounts):
            account_id = new_uuid()
            opened_date = random_date_within(rng, history_start - timedelta(days=365 * rng.randint(0, 5)), history_start)
            account = {
                "account_id": account_id,
                "customer_id": None if is_business else owner_id,
                "business_id": owner_id if is_business else None,
                "account_number": generate_account_number(rng),
                "account_type": rng.choice(ACCOUNT_TYPES),
                "currency": "PKR",
                "opened_date": opened_date.isoformat(),
                "status": rng.choice(ACCOUNT_STATUSES_ACTIVE_WEIGHTED),
            }
            accounts.append(account)

            # ---- daily balances ----
            volatility = 1.6 if archetype in ("distressed_defaulting", "gig_informal_worker",
                                               "micro_compliance_inconsistent_sme") else 1.0
            path = generate_balance_path(rng_np, history_days, base_level, volatility)
            for day_offset in range(history_days):
                d = history_start + timedelta(days=day_offset)
                balances.append({
                    "balance_id": new_uuid(),
                    "account_id": account_id,
                    "balance_date": d.isoformat(),
                    "end_of_day_balance": round(float(path[day_offset]), 2),
                })

            # ---- transactions ----
            rate = profile["txn_rate_per_day"]
            n_txns = int(rng_np.poisson(rate * history_days))
            for _ in range(n_txns):
                day_offset = rng.randint(0, history_days - 1)
                txn_date = datetime.combine(history_start + timedelta(days=day_offset),
                                             datetime.min.time()) + timedelta(
                    hours=rng.randint(6, 23), minutes=rng.randint(0, 59))
                direction = rng.choices(["credit", "debit"], weights=[0.35, 0.65])[0]
                txn_type = rng.choice(TRANSACTION_TYPES)
                if txn_type == "salary_credit":
                    direction = "credit"
                    amount = round(income * rng_np.uniform(0.9, 1.05), 2)
                else:
                    amount = round(abs(rng_np.normal(base_level * 0.08, base_level * 0.05)) + 100, 2)
                day_balance = path[day_offset]
                use_merchant = txn_type in ("purchase", "online_purchase") and rng.random() < 0.8
                transactions.append({
                    "transaction_id": new_uuid(),
                    "account_id": account_id,
                    "merchant_id": rng.choice(merchants)["merchant_id"] if use_merchant else None,
                    "counterparty_id": rng.choice(counterparties)["counterparty_id"] if not use_merchant and rng.random() < 0.6 else None,
                    "transaction_date": txn_date.isoformat(),
                    "amount": amount,
                    "direction": direction,
                    "transaction_type": txn_type,
                    "payment_channel": rng.choice(PAYMENT_CHANNELS),
                    "description": None,
                    "running_balance": round(float(day_balance + rng_np.normal(0, base_level * 0.01)), 2),
                })

            # ---- card ----
            if rng.random() < profile["card_p"]:
                limit = round(income * rng.uniform(1.5, 4.0), -2)
                outstanding = round(limit * rng.uniform(0.05, 0.85), 2)
                cards.append({
                    "card_id": new_uuid(),
                    "customer_id": None if is_business else owner_id,
                    "business_id": owner_id if is_business else None,
                    "card_type": rng.choice(CARD_TYPES),
                    "issued_date": opened_date.isoformat(),
                    "expiry_date": (today + timedelta(days=365 * rng.randint(1, 4))).isoformat(),
                    "credit_limit": limit,
                    "outstanding_balance": outstanding,
                    "minimum_due": round(outstanding * 0.05, 2),
                    "due_date": (today + timedelta(days=rng.randint(1, 28))).isoformat(),
                    "card_status": rng.choice(CARD_STATUSES),
                })

            # ---- fixed deposit (individuals mostly) ----
            if not is_business and rng.random() < profile.get("fd_p", 0):
                principal = round(income * rng.uniform(3, 15), -2)
                rate_pct = round(rng.uniform(9, 14), 2)
                fd_start = random_date_within(rng, history_start, today)
                term_months = rng.choice([3, 6, 12, 24])
                fixed_deposits.append({
                    "deposit_id": new_uuid(),
                    "customer_id": owner_id,
                    "business_id": None,
                    "principal_amount": principal,
                    "interest_rate": rate_pct,
                    "start_date": fd_start.isoformat(),
                    "maturity_date": (fd_start + timedelta(days=30 * term_months)).isoformat(),
                    "maturity_amount": round(principal * (1 + rate_pct / 100 * term_months / 12), 2),
                })

        # ---- loan (once per owner, not per account) ----
        if rng.random() < profile["loan_p"]:
            loan_types = LOAN_TYPES_BUSINESS if is_business else LOAN_TYPES_INDIVIDUAL
            approved = round(income * rng.uniform(4, 20), -2)
            start_date = random_date_within(rng, history_start - timedelta(days=365 * 2), history_start)
            term_months = rng.choice([12, 24, 36, 60])
            maturity_date = start_date + timedelta(days=30 * term_months)
            rate_pct = round(rng.uniform(11, 22), 2)
            monthly_installment = round(approved * (rate_pct / 1200) / (1 - (1 + rate_pct / 1200) ** -term_months), 2)
            is_defaulting = rng.random() < profile["loan_default_risk"]
            status = rng.choice(["Overdue", "Default"]) if is_defaulting else rng.choices(
                ["Active", "Closed"], weights=[0.85, 0.15])[0]
            outstanding = round(approved * rng.uniform(0.3, 0.9), 2) if status in ("Active", "Overdue", "Default") else 0.0

            loan_id = new_uuid()
            loans.append({
                "loan_id": loan_id,
                "customer_id": None if is_business else owner_id,
                "business_id": owner_id if is_business else None,
                "loan_type": rng.choice(loan_types),
                "approved_amount": approved,
                "outstanding_balance": outstanding,
                "interest_rate": rate_pct,
                "monthly_installment": monthly_installment,
                "start_date": start_date.isoformat(),
                "maturity_date": maturity_date.isoformat(),
                "status": status,
            })

            # repayment history, monthly, up to today or maturity
            n_installments = min(term_months, max(1, (min(today, maturity_date) - start_date).days // 30))
            for i in range(n_installments):
                installment_date = start_date + timedelta(days=30 * (i + 1))
                if installment_date > today:
                    break
                late_days = 0
                if is_defaulting:
                    late_days = int(abs(rng_np.normal(35, 25)))
                elif rng.random() < 0.08:
                    late_days = int(abs(rng_np.normal(5, 4)))
                payment_date = installment_date + timedelta(days=late_days)
                paid_amount = monthly_installment if late_days < 60 else round(monthly_installment * rng.uniform(0, 0.6), 2)
                repayments.append({
                    "repayment_id": new_uuid(),
                    "loan_id": loan_id,
                    "installment_date": installment_date.isoformat(),
                    "due_amount": monthly_installment,
                    "paid_amount": paid_amount,
                    "payment_date": payment_date.isoformat(),
                    "days_late": late_days,
                })

    for person in individuals:
        row = build_customer_row(person)
        add_account_and_products(person["master_id"], False, person["archetype"], row)
        customers.append(row)

    for biz in businesses:
        row = build_business_row(biz)
        add_account_and_products(biz["master_id"], True, biz["archetype"], row)
        biz_rows.append(row)

    return {
        "provider_id": provider_id,
        "customers": customers,
        "businesses": biz_rows,
        "accounts": accounts,
        "account_daily_balance": balances,
        "cards": cards,
        "loans": loans,
        "loan_repayments": repayments,
        "fixed_deposits": fixed_deposits,
        "transactions": transactions,
        "merchant_categories": merchant_categories,
        "merchants": merchants,
        "counterparties": counterparties,
    }


def print_summary(data: dict):
    print(f"\n=== Bank data summary: {data['provider_id']} ===")
    for key in ["customers", "businesses", "accounts", "account_daily_balance", "cards",
                "loans", "loan_repayments", "fixed_deposits", "transactions",
                "merchant_categories", "merchants", "counterparties"]:
        print(f"  {key:24s} {len(data[key])}")
    print()


def main():
    parser = argparse.ArgumentParser(description="Generate Commercial Bank domain data for one provider instance.")
    parser.add_argument("--provider-id", required=True, help="e.g. BANK001")
    parser.add_argument("--master-population", type=str, default="master_population.json")
    parser.add_argument("--history-days", type=int, default=180)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out", type=str, default=None)
    args = parser.parse_args()

    with open(args.master_population) as f:
        master_pop = json.load(f)

    data = generate_for_provider(master_pop, args.provider_id, args.history_days, args.seed)

    out_path = args.out or f"{args.provider_id.lower()}_data.json"
    with open(out_path, "w") as f:
        json.dump(data, f, indent=2)

    print(f"Wrote {out_path}")
    print_summary(data)


if __name__ == "__main__":
    main()
