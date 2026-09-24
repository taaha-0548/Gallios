#!/usr/bin/env python3
"""
generate_utility_data.py

Stage 2 mock-data pipeline generator for Utility domain.
Generates full Utility data for one provider instance (e.g. UTL001), 
reading master_population.json produced by generate_master_population.py.

Usage:
    python generate_utility_data.py --provider-id UTL001 --master-population master_population.json --out utl001_data.json
"""

import argparse
import json
import random
import uuid
from datetime import date, timedelta

import numpy as np

# ─────────────────────────────────────────────────────────────────────────
# Archetype utility profiles
# ─────────────────────────────────────────────────────────────────────────

INDIVIDUAL_PROFILES = {
    "salaried_professional": dict(bill_mean=15000, bill_sigma=0.3, late_prob=0.05, arrears_prob=0.01),
    "gig_informal_worker": dict(bill_mean=6000, bill_sigma=0.4, late_prob=0.25, arrears_prob=0.10),
    "sme_owner": dict(bill_mean=25000, bill_sigma=0.4, late_prob=0.10, arrears_prob=0.02),
    "high_net_worth_investor": dict(bill_mean=80000, bill_sigma=0.3, late_prob=0.02, arrears_prob=0.0),
    "young_thin_file": dict(bill_mean=8000, bill_sigma=0.3, late_prob=0.15, arrears_prob=0.05),
    "distressed_defaulting": dict(bill_mean=10000, bill_sigma=0.5, late_prob=0.60, arrears_prob=0.40),
    "unbanked_wallet_only": dict(bill_mean=4000, bill_sigma=0.4, late_prob=0.20, arrears_prob=0.10),
}

BUSINESS_PROFILES = {
    "established_sme": dict(bill_mean=150000, bill_sigma=0.4, late_prob=0.05, arrears_prob=0.01),
    "growing_digital_native_sme": dict(bill_mean=40000, bill_sigma=0.3, late_prob=0.10, arrears_prob=0.02),
    "micro_compliance_inconsistent_sme": dict(bill_mean=12000, bill_sigma=0.4, late_prob=0.30, arrears_prob=0.15),
}

UTILITY_SERVICES = ["Electricity", "Gas", "Water", "Internet"]

# ─────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────

def new_uuid() -> str:
    return str(uuid.uuid4())

def lognormal_sample(rng_np: np.random.Generator, mean: float, sigma: float) -> float:
    if mean == 0:
        return 0.0
    mu = np.log(mean) - (sigma**2)/2
    return float(rng_np.lognormal(mu, sigma))

def random_date_within(rng: random.Random, start: date, end: date) -> date:
    span = (end - start).days
    return start + timedelta(days=rng.randint(0, max(span, 0)))

def generate_account_number(rng: random.Random) -> str:
    return "".join(str(rng.randint(0, 9)) for _ in range(12))

# ─────────────────────────────────────────────────────────────────────────
# Main generation
# ─────────────────────────────────────────────────────────────────────────

def generate_for_provider(master_pop: dict, provider_id: str, history_days: int, seed: int) -> dict:
    rng = random.Random(f"{seed}-{provider_id}")
    rng_np = np.random.default_rng(seed=abs(hash((seed, provider_id))) % (2**32))

    today = date.today()
    history_start = today - timedelta(days=history_days)
    
    individuals = [
        p for p in master_pop.get("individuals", []) 
        if provider_id in p.get("domain_participation", {}).get("utility", [])
    ]
    businesses = [
        b for b in master_pop.get("businesses", []) 
        if provider_id in b.get("domain_participation", {}).get("utility", [])
    ]

    utility_services = []
    service_id_map = {}
    for svc in UTILITY_SERVICES:
        sid = new_uuid()
        service_id_map[svc] = sid
        utility_services.append({
            "service_id": sid,
            "service_name": svc
        })

    utility_customers = []
    utility_accounts = []
    monthly_bills = []
    bill_payments = []

    def process_customer(entity: dict, is_business: bool):
        profile = BUSINESS_PROFILES[entity["archetype"]] if is_business else INDIVIDUAL_PROFILES[entity["archetype"]]
        
        customer_id = new_uuid()
        reg_date = random_date_within(rng, history_start - timedelta(days=365*5), today - timedelta(days=30))
        
        name = entity["business_name"] if is_business else entity["full_name"]
        
        utility_customers.append({
            "utility_customer_id": customer_id,
            "customer_id": None if is_business else entity["master_id"],
            "business_id": entity["master_id"] if is_business else None,
            "cnic": entity.get("cnic"),
            "business_registration_number": entity.get("business_registration_number"),
            "customer_name": name,
            "registration_date": reg_date.isoformat()
        })
        
        n_accounts = rng.choices([1, 2, 3], weights=[0.8, 0.15, 0.05])[0]
        assigned_services = rng.sample(UTILITY_SERVICES, n_accounts)
        
        for svc in assigned_services:
            account_id = new_uuid()
            conn_date = random_date_within(rng, reg_date, today - timedelta(days=30))
            
            utility_accounts.append({
                "utility_account_id": account_id,
                "utility_customer_id": customer_id,
                "service_id": service_id_map[svc],
                "account_number": generate_account_number(rng),
                "connection_date": conn_date.isoformat(),
                "account_status": rng.choices(["Active", "Suspended"], weights=[0.98, 0.02])[0]
            })
            
            # Generate Monthly Bills
            n_months = (today - conn_date).days // 30
            n_months = min(n_months, int(history_days / 30))
            
            arrears = 0.0
            
            for i in reversed(range(n_months)):
                billing_month_date = today - timedelta(days=30 * (i + 1))
                bill_issue = billing_month_date + timedelta(days=5)
                due_date = bill_issue + timedelta(days=15)
                
                base_bill = lognormal_sample(rng_np, profile["bill_mean"], profile["bill_sigma"])
                if svc == "Water":
                    base_bill *= 0.3
                elif svc == "Internet":
                    base_bill = rng.choice([2000, 3500, 5000, 10000])
                elif svc == "Gas":
                    base_bill *= 0.5
                    
                bill_amt = round(base_bill, 2)
                total_payable = bill_amt + arrears
                
                bill_id = new_uuid()
                monthly_bills.append({
                    "bill_id": bill_id,
                    "utility_account_id": account_id,
                    "billing_month": billing_month_date.replace(day=1).isoformat(),
                    "bill_issue_date": bill_issue.isoformat(),
                    "due_date": due_date.isoformat(),
                    "bill_amount": bill_amt,
                    "units_consumed": round(bill_amt / 45.0, 2) if svc == "Electricity" else 0.0,
                    "arrears_amount": round(arrears, 2)
                })
                
                # Payment logic
                is_late = rng.random() < profile["late_prob"]
                will_arrear = rng.random() < profile["arrears_prob"]
                
                if not will_arrear:
                    days_delay = rng.randint(1, 10) if is_late else rng.randint(-5, 0)
                    payment_date = due_date + timedelta(days=days_delay)
                    
                    if payment_date <= today:
                        bill_payments.append({
                            "payment_id": new_uuid(),
                            "bill_id": bill_id,
                            "payment_date": payment_date.isoformat(),
                            "paid_amount": total_payable,
                            "payment_channel": rng.choice(["Bank App", "Wallet App", "Retailer"])
                        })
                        arrears = 0.0
                    else:
                        arrears = total_payable
                else:
                    arrears = total_payable
                    
    for p in individuals:
        process_customer(p, False)
    for b in businesses:
        process_customer(b, True)

    return {
        "provider_id": provider_id,
        "utility_customers": utility_customers,
        "utility_services": utility_services,
        "utility_accounts": utility_accounts,
        "monthly_bills": monthly_bills,
        "bill_payments": bill_payments,
    }


def print_summary(data: dict):
    print(f"\n=== Utility data summary: {data['provider_id']} ===")
    for key in ["utility_customers", "utility_services", "utility_accounts", 
                "monthly_bills", "bill_payments"]:
        print(f"  {key:24s} {len(data[key])}")
    print()


def main():
    parser = argparse.ArgumentParser(description="Generate Utility domain data.")
    parser.add_argument("--provider-id", required=True, help="e.g. UTL001")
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
