#!/usr/bin/env python3
"""
generate_telco_data.py

Stage 2 mock-data pipeline generator for Telco domain.
Generates full Telco data for one provider instance (e.g. TEL001), 
reading master_population.json produced by generate_master_population.py.

Usage:
    python generate_telco_data.py --provider-id TEL001 --master-population master_population.json --out tel001_data.json
"""

import argparse
import json
import random
import uuid
from datetime import date, timedelta

import numpy as np

# ─────────────────────────────────────────────────────────────────────────
# Archetype telco profiles
# ─────────────────────────────────────────────────────────────────────────

INDIVIDUAL_PROFILES = {
    "salaried_professional": dict(postpaid_prob=0.8, arpu=3000, devices=2),
    "gig_informal_worker": dict(postpaid_prob=0.05, arpu=800, devices=1),
    "sme_owner": dict(postpaid_prob=0.6, arpu=4000, devices=2),
    "high_net_worth_investor": dict(postpaid_prob=0.95, arpu=8000, devices=3),
    "young_thin_file": dict(postpaid_prob=0.1, arpu=1200, devices=1),
    "distressed_defaulting": dict(postpaid_prob=0.05, arpu=500, devices=1),
    "unbanked_wallet_only": dict(postpaid_prob=0.0, arpu=400, devices=1),
}

BUSINESS_PROFILES = {
    "established_sme": dict(postpaid_prob=1.0, arpu=20000, devices=5),
    "growing_digital_native_sme": dict(postpaid_prob=0.9, arpu=10000, devices=3),
    "micro_compliance_inconsistent_sme": dict(postpaid_prob=0.2, arpu=2000, devices=1),
}

# ─────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────

def new_uuid() -> str:
    return str(uuid.uuid4())

def random_date_within(rng: random.Random, start: date, end: date) -> date:
    span = (end - start).days
    return start + timedelta(days=rng.randint(0, max(span, 0)))

def generate_imei(rng: random.Random) -> str:
    return "".join(str(rng.randint(0, 9)) for _ in range(15))

# ─────────────────────────────────────────────────────────────────────────
# Main generation
# ─────────────────────────────────────────────────────────────────────────

def generate_for_provider(master_pop: dict, provider_id: str, history_days: int, seed: int) -> dict:
    rng = random.Random(f"{seed}-{provider_id}")
    rng_np = np.random.default_rng(seed=abs(hash((seed, provider_id))) % (2**32))

    today = date.today()
    history_start = today - timedelta(days=history_days)
    
    individuals = [p for p in master_pop.get("individuals", []) if provider_id in p.get("domain_participation", {}).get("telco", [])]
    businesses = [b for b in master_pop.get("businesses", []) if provider_id in b.get("domain_participation", {}).get("telco", [])]

    subscribers = []
    mobile_connections = []
    recharge_history = []
    monthly_postpaid_bills = []
    device_history = []

    def process_subscriber(entity: dict, is_business: bool):
        profile = BUSINESS_PROFILES[entity["archetype"]] if is_business else INDIVIDUAL_PROFILES[entity["archetype"]]
        
        subscriber_id = new_uuid()
        reg_date = random_date_within(rng, history_start - timedelta(days=365*3), today - timedelta(days=30))
        
        subscribers.append({
            "subscriber_id": subscriber_id,
            "customer_id": None if is_business else entity["master_id"],
            "business_id": entity["master_id"] if is_business else None,
            "cnic": entity.get("cnic"),
            "business_registration_number": entity.get("business_registration_number"),
            "mobile_number": entity.get("phone_number"),
            "registration_date": reg_date.isoformat(),
            "subscriber_status": "Active",
            "biometric_verified": True
        })
        
        n_connections = max(1, profile["devices"])
        for c in range(n_connections):
            connection_id = new_uuid()
            conn_type = "Postpaid" if rng.random() < profile["postpaid_prob"] else "Prepaid"
            
            mobile_connections.append({
                "connection_id": connection_id,
                "subscriber_id": subscriber_id,
                "connection_type": conn_type,
                "activation_date": reg_date.isoformat(),
                "current_plan": f"Plan_{rng.randint(1, 5)}",
                "monthly_plan_amount": float(profile["arpu"]) if conn_type == "Postpaid" else 0.0
            })
            
            # Devices
            device_history.append({
                "device_history_id": new_uuid(),
                "connection_id": connection_id,
                "imei": generate_imei(rng),
                "manufacturer": rng.choice(["Samsung", "Apple", "Xiaomi", "Oppo", "Vivo"]),
                "model": f"Model {rng.randint(1, 20)}",
                "first_seen_date": reg_date.isoformat(),
                "last_seen_date": today.isoformat()
            })
            
            n_months = (today - reg_date).days // 30
            n_months = min(n_months, int(history_days / 30))
            
            if conn_type == "Postpaid":
                for i in range(n_months):
                    bill_date = today - timedelta(days=30 * i)
                    monthly_postpaid_bills.append({
                        "bill_id": new_uuid(),
                        "connection_id": connection_id,
                        "billing_month": bill_date.replace(day=1).isoformat(),
                        "bill_amount": float(profile["arpu"]),
                        "due_date": (bill_date + timedelta(days=15)).isoformat(),
                        "payment_date": (bill_date + timedelta(days=10)).isoformat(),
                        "paid_amount": float(profile["arpu"]),
                        "outstanding_amount": 0.0
                    })
            else:
                # Prepaid recharges
                # Rough approximation: arpu / 500 recharges per month
                recharges_per_month = max(1, int(profile["arpu"] / 500))
                for i in range(n_months):
                    for _ in range(recharges_per_month):
                        r_date = today - timedelta(days=30 * i + rng.randint(0, 29))
                        recharge_history.append({
                            "recharge_id": new_uuid(),
                            "connection_id": connection_id,
                            "recharge_date": r_date.isoformat(),
                            "recharge_amount": 500.0,
                            "recharge_channel": rng.choice(["Scratch Card", "Mobile Wallet", "Banking App"])
                        })

    for p in individuals:
        process_subscriber(p, False)
    for b in businesses:
        process_subscriber(b, True)

    return {
        "provider_id": provider_id,
        "subscribers": subscribers,
        "mobile_connections": mobile_connections,
        "recharge_history": recharge_history,
        "monthly_postpaid_bills": monthly_postpaid_bills,
        "device_history": device_history,
    }

def print_summary(data: dict):
    print(f"\n=== Telco data summary: {data['provider_id']} ===")
    for key in ["subscribers", "mobile_connections", "recharge_history", "monthly_postpaid_bills", "device_history"]:
        print(f"  {key:24s} {len(data[key])}")
    print()

def main():
    parser = argparse.ArgumentParser(description="Generate Telco domain data.")
    parser.add_argument("--provider-id", required=True, help="e.g. TEL001")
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
