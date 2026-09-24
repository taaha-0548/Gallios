#!/usr/bin/env python3
"""
generate_fbr_data.py

Stage 2 mock-data pipeline generator for FBR domain.
Generates full FBR data for one provider instance (e.g. FBR001), 
reading master_population.json produced by generate_master_population.py.

Usage:
    python generate_fbr_data.py --provider-id FBR001 --master-population master_population.json --out fbr001_data.json
"""

import argparse
import json
import random
import uuid
from datetime import date, timedelta

import numpy as np

# ─────────────────────────────────────────────────────────────────────────
# Archetype tax profiles
# ─────────────────────────────────────────────────────────────────────────

INDIVIDUAL_PROFILES = {
    "salaried_professional": dict(income_median=1200000, compliance_prob=0.95),
    "gig_informal_worker": dict(income_median=600000, compliance_prob=0.10),
    "sme_owner": dict(income_median=3500000, compliance_prob=0.80),
    "high_net_worth_investor": dict(income_median=15000000, compliance_prob=0.98),
    "young_thin_file": dict(income_median=800000, compliance_prob=0.40),
    "distressed_defaulting": dict(income_median=400000, compliance_prob=0.05),
    "unbanked_wallet_only": dict(income_median=300000, compliance_prob=0.0),
}

BUSINESS_PROFILES = {
    "established_sme": dict(income_median=25000000, compliance_prob=0.98),
    "growing_digital_native_sme": dict(income_median=10000000, compliance_prob=0.90),
    "micro_compliance_inconsistent_sme": dict(income_median=3000000, compliance_prob=0.40),
}

# ─────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────

def new_uuid() -> str:
    return str(uuid.uuid4())

def lognormal_sample(rng_np: np.random.Generator, median: float, sigma: float) -> float:
    if median == 0:
        return 0.0
    mu = np.log(median)
    return float(rng_np.lognormal(mu, sigma))

def random_date_within(rng: random.Random, start: date, end: date) -> date:
    span = (end - start).days
    return start + timedelta(days=rng.randint(0, max(span, 0)))

# ─────────────────────────────────────────────────────────────────────────
# Main generation
# ─────────────────────────────────────────────────────────────────────────

def generate_for_provider(master_pop: dict, provider_id: str, history_days: int, seed: int) -> dict:
    rng = random.Random(f"{seed}-{provider_id}")
    rng_np = np.random.default_rng(seed=abs(hash((seed, provider_id))) % (2**32))

    today = date.today()
    history_start = today - timedelta(days=history_days)
    
    individuals = [p for p in master_pop.get("individuals", []) if p.get("domain_participation", {}).get("fbr", False)]
    businesses = [b for b in master_pop.get("businesses", []) if b.get("domain_participation", {}).get("fbr", False)]

    taxpayers = []
    tax_returns = []
    tax_payments = []
    business_registrations = []
    sales_tax_profiles = []

    def process_taxpayer(entity: dict, is_business: bool):
        profile = BUSINESS_PROFILES[entity["archetype"]] if is_business else INDIVIDUAL_PROFILES[entity["archetype"]]
        
        taxpayer_id = new_uuid()
        reg_date = random_date_within(rng, history_start - timedelta(days=365*10), today - timedelta(days=365))
        
        taxpayers.append({
            "taxpayer_id": taxpayer_id,
            "customer_id": None if is_business else entity["master_id"],
            "business_id": entity["master_id"] if is_business else None,
            "cnic": entity.get("cnic"),
            "ntn": entity.get("ntn") or entity.get("cnic"),
            "business_registration_number": entity.get("business_registration_number"),
            "taxpayer_type": "Corporate" if is_business else "Individual",
            "registration_date": reg_date.isoformat(),
            "tax_status": "Active" if rng.random() < profile["compliance_prob"] else "Inactive"
        })
        
        # Business Registration for FBR
        registration_id = None
        if is_business:
            registration_id = new_uuid()
            business_registrations.append({
                "registration_id": registration_id,
                "taxpayer_id": taxpayer_id,
                "business_name": entity["business_name"],
                "business_type": entity["archetype"],
                "registration_date": reg_date.isoformat(),
                "business_status": "Active",
                "industry_sector": rng.choice(["Retail", "IT", "Manufacturing", "Services"])
            })
            
            # Sales Tax Profile
            if rng.random() < profile["compliance_prob"]:
                sales_tax_profiles.append({
                    "profile_id": new_uuid(),
                    "registration_id": registration_id,
                    "sales_tax_registered": True,
                    "gst_registration_date": reg_date.isoformat(),
                    "annual_taxable_sales": round(lognormal_sample(rng_np, profile["income_median"] * 2, 0.5), 2),
                    "annual_sales_tax_paid": round(lognormal_sample(rng_np, profile["income_median"] * 0.2, 0.5), 2)
                })
        
        # Returns
        # Simulate last 2-3 years depending on history_days
        current_year = today.year
        for y in range(current_year - 3, current_year):
            if date(y, 7, 1) < reg_date:
                continue
                
            if rng.random() > profile["compliance_prob"]:
                continue # didn't file
                
            declared = round(lognormal_sample(rng_np, profile["income_median"], 0.4), 2)
            taxable = round(declared * rng.uniform(0.7, 1.0), 2) if is_business else round(max(0, declared - 600000), 2)
            payable = round(taxable * rng.uniform(0.1, 0.29), 2)
            
            return_id = new_uuid()
            filing_date = date(y+1, 9, 30) + timedelta(days=rng.randint(-30, 30))
            if filing_date > today:
                continue
                
            tax_returns.append({
                "return_id": return_id,
                "taxpayer_id": taxpayer_id,
                "tax_year": y,
                "filing_date": filing_date.isoformat(),
                "declared_income": declared,
                "taxable_income": taxable,
                "tax_payable": payable,
                "tax_paid": payable,
                "filing_status": "Assessed"
            })
            
            # Payment
            if payable > 0:
                tax_payments.append({
                    "payment_id": new_uuid(),
                    "return_id": return_id,
                    "payment_date": filing_date.isoformat(),
                    "payment_amount": payable,
                    "payment_method": rng.choice(["Bank Transfer", "Challan", "Credit Card"])
                })
                    
    for p in individuals:
        process_taxpayer(p, False)
    for b in businesses:
        process_taxpayer(b, True)

    return {
        "provider_id": provider_id,
        "taxpayers": taxpayers,
        "tax_returns": tax_returns,
        "tax_payments": tax_payments,
        "business_registrations": business_registrations,
        "sales_tax_profiles": sales_tax_profiles,
    }

def print_summary(data: dict):
    print(f"\n=== FBR data summary: {data['provider_id']} ===")
    for key in ["taxpayers", "tax_returns", "tax_payments", "business_registrations", "sales_tax_profiles"]:
        print(f"  {key:24s} {len(data[key])}")
    print()

def main():
    parser = argparse.ArgumentParser(description="Generate FBR domain data.")
    parser.add_argument("--provider-id", required=True, help="e.g. FBR001")
    parser.add_argument("--master-population", type=str, default="master_population.json")
    parser.add_argument("--history-days", type=int, default=1825) # 5 years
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
