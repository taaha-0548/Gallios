#!/usr/bin/env python3
"""
generate_investment_data.py

Stage 2 mock-data pipeline generator for Investment domain.
Generates full Investment data for one provider instance (e.g. INV001), 
reading master_population.json produced by generate_master_population.py.

Usage:
    python generate_investment_data.py --provider-id INV001 --master-population master_population.json --out inv001_data.json
"""

import argparse
import json
import random
import uuid
from datetime import date, timedelta

import numpy as np

# ─────────────────────────────────────────────────────────────────────────
# Archetype investment profiles
# ─────────────────────────────────────────────────────────────────────────

INDIVIDUAL_PROFILES = {
    "salaried_professional": dict(accounts_prob=0.8, volume_median=50000, txn_rate=0.5),
    "gig_informal_worker": dict(accounts_prob=0.0, volume_median=0, txn_rate=0.0),
    "sme_owner": dict(accounts_prob=0.5, volume_median=200000, txn_rate=0.2),
    "high_net_worth_investor": dict(accounts_prob=1.0, volume_median=5000000, txn_rate=2.0),
    "young_thin_file": dict(accounts_prob=0.2, volume_median=10000, txn_rate=1.0),
    "distressed_defaulting": dict(accounts_prob=0.0, volume_median=0, txn_rate=0.0),
    "unbanked_wallet_only": dict(accounts_prob=0.0, volume_median=0, txn_rate=0.0),
}

BUSINESS_PROFILES = {
    "established_sme": dict(accounts_prob=0.6, volume_median=10000000, txn_rate=0.5),
    "growing_digital_native_sme": dict(accounts_prob=0.4, volume_median=2000000, txn_rate=1.0),
    "micro_compliance_inconsistent_sme": dict(accounts_prob=0.0, volume_median=0, txn_rate=0.0),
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

def generate_account_number(rng: random.Random) -> str:
    return "".join(str(rng.randint(0, 9)) for _ in range(10))

# ─────────────────────────────────────────────────────────────────────────
# Main generation
# ─────────────────────────────────────────────────────────────────────────

def generate_for_provider(master_pop: dict, provider_id: str, history_days: int, seed: int) -> dict:
    rng = random.Random(f"{seed}-{provider_id}")
    rng_np = np.random.default_rng(seed=abs(hash((seed, provider_id))) % (2**32))

    today = date.today()
    history_start = today - timedelta(days=history_days)
    
    individuals = [p for p in master_pop.get("individuals", []) if p.get("domain_participation", {}).get("investment", False)]
    # Assume 10% of businesses that use commercial banks also invest
    businesses = [
        b for b in master_pop.get("businesses", []) 
        if len(b.get("domain_participation", {}).get("commercial_bank", [])) > 0 and rng.random() < 0.1
    ]

    investment_products = []
    product_map = {}
    for i in range(10):
        pid = new_uuid()
        ptype = rng.choice(["Mutual Fund", "Stock", "Bond"])
        risk = "Low" if ptype == "Bond" else ("High" if ptype == "Stock" else "Medium")
        product = {
            "product_id": pid,
            "product_name": f"{ptype} {i+1}",
            "product_type": ptype,
            "risk_category": risk,
            "current_price": round(rng.uniform(10.0, 500.0), 2)
        }
        investment_products.append(product)
        product_map[pid] = product

    investors = []
    investment_accounts = []
    investment_holdings = []
    investment_transactions = []
    dividend_payments = []

    def process_investor(entity: dict, is_business: bool):
        profile = BUSINESS_PROFILES[entity["archetype"]] if is_business else INDIVIDUAL_PROFILES[entity["archetype"]]
        if rng.random() > profile["accounts_prob"] or profile["volume_median"] == 0:
            return
            
        investor_id = new_uuid()
        reg_date = random_date_within(rng, history_start - timedelta(days=365*3), today - timedelta(days=30))
        
        investors.append({
            "investor_id": investor_id,
            "customer_id": None if is_business else entity["master_id"],
            "business_id": entity["master_id"] if is_business else None,
            "cnic": entity.get("cnic"),
            "business_registration_number": entity.get("business_registration_number"),
            "registration_date": reg_date.isoformat(),
            "investor_status": "Active"
        })
        
        account_id = new_uuid()
        investment_accounts.append({
            "investment_account_id": account_id,
            "investor_id": investor_id,
            "account_number": generate_account_number(rng),
            "account_type": "Brokerage",
            "opened_date": reg_date.isoformat(),
            "account_status": "Active"
        })
        
        # Holdings & Transactions
        n_products = rng.randint(1, 5)
        selected_products = rng.sample(investment_products, n_products)
        
        n_txns = int(rng_np.poisson(profile["txn_rate"] * (history_days / 30.0)))
        
        for prod in selected_products:
            holding_id = new_uuid()
            units_owned = 0.0
            total_cost = 0.0
            
            for _ in range(n_txns):
                txn_date = random_date_within(rng, reg_date, today)
                txn_type = "Buy" if rng.random() < 0.7 else "Sell"
                
                txn_val = lognormal_sample(rng_np, profile["volume_median"] / n_products, 0.5)
                price = prod["current_price"] * rng.uniform(0.9, 1.1)
                units = txn_val / price
                
                if txn_type == "Sell" and units > units_owned:
                    units = units_owned # Can't sell more than we have
                    if units == 0:
                        continue
                        
                investment_transactions.append({
                    "transaction_id": new_uuid(),
                    "investment_account_id": account_id,
                    "transaction_date": txn_date.isoformat(),
                    "transaction_type": txn_type,
                    "product_id": prod["product_id"],
                    "units": round(units, 4),
                    "price_per_unit": round(price, 2),
                    "total_amount": round(units * price, 2)
                })
                
                if txn_type == "Buy":
                    total_cost += (units * price)
                    units_owned += units
                else:
                    avg_cost = total_cost / units_owned if units_owned > 0 else 0
                    total_cost -= (units * avg_cost)
                    units_owned -= units
            
            if units_owned > 0:
                avg_purchase = total_cost / units_owned
                investment_holdings.append({
                    "holding_id": holding_id,
                    "investment_account_id": account_id,
                    "product_id": prod["product_id"],
                    "units_owned": round(units_owned, 4),
                    "average_purchase_price": round(avg_purchase, 2),
                    "current_market_price": round(prod["current_price"], 2),
                    "market_value": round(units_owned * prod["current_price"], 2),
                    "purchase_date": reg_date.isoformat()
                })
                
                # Dividends
                if prod["product_type"] in ["Mutual Fund", "Stock"]:
                    if rng.random() < 0.5: # 50% chance they paid dividend
                        dividend_payments.append({
                            "dividend_id": new_uuid(),
                            "holding_id": holding_id,
                            "payment_date": (today - timedelta(days=rng.randint(10, 100))).isoformat(),
                            "dividend_amount": round(units_owned * prod["current_price"] * 0.05, 2)
                        })
                        
    for p in individuals:
        process_investor(p, False)
    for b in businesses:
        process_investor(b, True)

    return {
        "provider_id": provider_id,
        "investors": investors,
        "investment_accounts": investment_accounts,
        "investment_products": [{k: v for k, v in p.items() if k != "current_price"} for p in investment_products],
        "investment_holdings": investment_holdings,
        "investment_transactions": investment_transactions,
        "dividend_payments": dividend_payments,
    }

def print_summary(data: dict):
    print(f"\n=== Investment data summary: {data['provider_id']} ===")
    for key in ["investors", "investment_accounts", "investment_products", 
                "investment_holdings", "investment_transactions", "dividend_payments"]:
        print(f"  {key:24s} {len(data[key])}")
    print()

def main():
    parser = argparse.ArgumentParser(description="Generate Investment domain data.")
    parser.add_argument("--provider-id", required=True, help="e.g. INV001")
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
