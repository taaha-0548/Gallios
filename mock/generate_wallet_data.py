#!/usr/bin/env python3
"""
generate_wallet_data.py

Stage 2 mock-data pipeline generator for Digital Wallet domain.
Generates full Wallet data for one provider instance (e.g. WAL001), 
reading master_population.json produced by generate_master_population.py.

Usage:
    python generate_wallet_data.py --provider-id WAL001 --master-population master_population.json --out wal001_data.json
"""

import argparse
import json
import random
import uuid
from datetime import date, timedelta, datetime

import numpy as np

# ─────────────────────────────────────────────────────────────────────────
# Archetype wallet profiles 
# ─────────────────────────────────────────────────────────────────────────

PROFILES = {
    "salaried_professional": dict(
        txn_rate_per_day=0.5,
        avg_txn_amount=2500,
        kyc_weights=[0.1, 0.3, 0.6], # level 0, 1, 2
    ),
    "gig_informal_worker": dict(
        txn_rate_per_day=1.2,
        avg_txn_amount=800,
        kyc_weights=[0.3, 0.5, 0.2],
    ),
    "sme_owner": dict(
        txn_rate_per_day=0.8,
        avg_txn_amount=5000,
        kyc_weights=[0.05, 0.25, 0.7],
    ),
    "high_net_worth_investor": dict(
        txn_rate_per_day=0.3,
        avg_txn_amount=15000,
        kyc_weights=[0.0, 0.1, 0.9],
    ),
    "young_thin_file": dict(
        txn_rate_per_day=1.5,
        avg_txn_amount=500,
        kyc_weights=[0.4, 0.4, 0.2],
    ),
    "distressed_defaulting": dict(
        txn_rate_per_day=0.2,
        avg_txn_amount=300,
        kyc_weights=[0.5, 0.4, 0.1],
    ),
    "unbanked_wallet_only": dict(
        txn_rate_per_day=2.0,
        avg_txn_amount=600,
        kyc_weights=[0.1, 0.6, 0.3],
    ),
}

KYC_LEVELS = ["Level 0", "Level 1", "Level 2"]
WALLET_TYPES = ["Basic", "Premium"]

MERCHANT_CATS = ["Food & Beverage", "Retail", "Utilities", "Transport", "Entertainment", "Health"]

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

def random_datetime_within(rng: random.Random, start: datetime, end: datetime) -> datetime:
    span = int((end - start).total_seconds())
    return start + timedelta(seconds=rng.randint(0, max(span, 0)))

# ─────────────────────────────────────────────────────────────────────────
# Main generation
# ─────────────────────────────────────────────────────────────────────────

def generate_for_provider(master_pop: dict, provider_id: str, history_days: int, seed: int) -> dict:
    rng = random.Random(f"{seed}-{provider_id}")
    rng_np = np.random.default_rng(seed=abs(hash((seed, provider_id))) % (2**32))

    today = date.today()
    history_start = today - timedelta(days=history_days)
    
    # 1. Extract participating populations
    # Digital wallets are consumer-only in this PoC
    individuals = [
        p for p in master_pop.get("individuals", []) 
        if provider_id in p.get("domain_participation", {}).get("digital_wallet", [])
    ]

    wallet_customers = []
    wallets = []
    wallet_transactions = []
    
    merchant_categories = []
    wallet_merchants = []
    
    # Generate Merchants
    cat_id_map = {}
    for cat in MERCHANT_CATS:
        cid = new_uuid()
        cat_id_map[cat] = cid
        merchant_categories.append({
            "category_id": cid,
            "category_name": cat
        })
        
    for i in range(20):
        wallet_merchants.append({
            "merchant_id": new_uuid(),
            "merchant_name": f"Wallet Merchant {i}",
            "category_id": rng.choice(list(cat_id_map.values())),
            "city": rng.choice(["Karachi", "Lahore", "Islamabad", "Rawalpindi", "Faisalabad"]),
            "status": "Active"
        })

    def process_customer(entity: dict):
        profile = PROFILES[entity["archetype"]]
        
        wallet_customer_id = new_uuid()
        registration_date = random_date_within(rng, history_start - timedelta(days=365*3), today - timedelta(days=30))
        
        kyc = rng.choices(KYC_LEVELS, weights=profile["kyc_weights"])[0]
        
        wallet_customers.append({
            "wallet_customer_id": wallet_customer_id,
            "customer_id": entity["master_id"],
            "cnic": entity.get("cnic"),
            "mobile_number": entity.get("phone_number"),
            "wallet_status": "Active",
            "kyc_level": kyc,
            "registration_date": registration_date.isoformat(),
        })
        
        # Wallet
        wallet_id = new_uuid()
        wallets.append({
            "wallet_id": wallet_id,
            "wallet_customer_id": wallet_customer_id,
            "wallet_type": "Premium" if kyc == "Level 2" else "Basic",
            "currency": "PKR",
            "opened_date": registration_date.isoformat(),
            "wallet_status": "Active"
        })
        
        # Transactions
        start_dt = datetime.combine(max(registration_date, history_start), datetime.min.time())
        end_dt = datetime.combine(today, datetime.min.time())
        n_days = (end_dt - start_dt).days
        if n_days > 0:
            n_txns = int(rng_np.poisson(profile["txn_rate_per_day"] * n_days))
            
            for _ in range(n_txns):
                txn_dt = random_datetime_within(rng, start_dt, end_dt)
                amount = lognormal_sample(rng_np, profile["avg_txn_amount"], 0.8)
                amount = round(amount, 2)
                if amount < 10:
                    continue
                    
                txn_type = rng.choices(["P2P Transfer", "Merchant Payment", "Bill Payment", "Cash In", "Cash Out"], weights=[0.4, 0.3, 0.1, 0.1, 0.1])[0]
                
                direction = "Debit"
                if txn_type == "Cash In":
                    direction = "Credit"
                elif txn_type == "P2P Transfer":
                    direction = rng.choice(["Credit", "Debit"])
                
                merchant_id = None
                if txn_type == "Merchant Payment":
                    merchant_id = rng.choice(wallet_merchants)["merchant_id"]
                
                wallet_transactions.append({
                    "transaction_id": new_uuid(),
                    "wallet_id": wallet_id,
                    "merchant_id": merchant_id,
                    "transaction_date": txn_dt.isoformat(),
                    "transaction_type": txn_type,
                    "direction": direction,
                    "amount": amount,
                    "payment_channel": "Mobile App",
                    "reference_number": f"REF-{rng.randint(10000000, 99999999)}",
                    "remarks": rng.choice(["Payment", "Transfer", "Topup", None])
                })


    for p in individuals:
        process_customer(p)

    return {
        "provider_id": provider_id,
        "wallet_customers": wallet_customers,
        "wallets": wallets,
        "merchant_categories": merchant_categories,
        "wallet_merchants": wallet_merchants,
        "wallet_transactions": wallet_transactions,
    }


def print_summary(data: dict):
    print(f"\n=== Wallet data summary: {data['provider_id']} ===")
    for key in ["wallet_customers", "wallets", "merchant_categories", 
                "wallet_merchants", "wallet_transactions"]:
        print(f"  {key:24s} {len(data[key])}")
    print()


def main():
    parser = argparse.ArgumentParser(description="Generate Digital Wallet domain data.")
    parser.add_argument("--provider-id", required=True, help="e.g. WAL001")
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
