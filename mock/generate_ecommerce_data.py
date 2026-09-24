#!/usr/bin/env python3
"""
generate_ecommerce_data.py

Stage 2 mock-data pipeline generator for E-Commerce domain.
Generates full E-Commerce data for one provider instance (e.g. ECO001), 
reading master_population.json produced by generate_master_population.py.

Usage:
    python generate_ecommerce_data.py --provider-id ECO001 --master-population master_population.json --out eco001_data.json
"""

import argparse
import json
import random
import uuid
from datetime import date, timedelta, datetime

import numpy as np

# ─────────────────────────────────────────────────────────────────────────
# Archetype e-commerce profiles
# ─────────────────────────────────────────────────────────────────────────

INDIVIDUAL_PROFILES = {
    "salaried_professional": dict(orders_per_month=3, avg_order_value=4000, refund_prob=0.10),
    "gig_informal_worker": dict(orders_per_month=0.5, avg_order_value=1200, refund_prob=0.02),
    "sme_owner": dict(orders_per_month=2, avg_order_value=8000, refund_prob=0.05),
    "high_net_worth_investor": dict(orders_per_month=5, avg_order_value=15000, refund_prob=0.15),
    "young_thin_file": dict(orders_per_month=4, avg_order_value=2500, refund_prob=0.12),
    "distressed_defaulting": dict(orders_per_month=0.2, avg_order_value=1000, refund_prob=0.05),
    "unbanked_wallet_only": dict(orders_per_month=1, avg_order_value=1500, refund_prob=0.01),
}

PRODUCT_CATEGORIES = ["Electronics", "Fashion", "Home & Garden", "Beauty", "Sports", "Groceries"]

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

def fake_phone(rng: random.Random) -> str:
    return f"03{rng.randint(0,9)}{rng.randint(0,9)}-{rng.randint(1000000, 9999999)}"

# ─────────────────────────────────────────────────────────────────────────
# Main generation
# ─────────────────────────────────────────────────────────────────────────

def generate_for_provider(master_pop: dict, provider_id: str, history_days: int, seed: int) -> dict:
    rng = random.Random(f"{seed}-{provider_id}")
    rng_np = np.random.default_rng(seed=abs(hash((seed, provider_id))) % (2**32))

    today = date.today()
    history_start = today - timedelta(days=history_days)
    
    # Buyers
    individuals = [p for p in master_pop.get("individuals", []) if p.get("domain_participation", {}).get("ecommerce_buyer_has_history", False)]
    # Merchants
    businesses = [b for b in master_pop.get("businesses", []) if provider_id in b.get("domain_participation", {}).get("ecommerce", [])]

    merchants = []
    stores = []
    products = []
    
    customers = []
    orders = []
    order_items = []
    payments = []
    refunds = []

    # 1. Generate Merchants, Stores, and Products
    for b in businesses:
        merchant_id = new_uuid()
        reg_date = random_date_within(rng, history_start - timedelta(days=365*3), today - timedelta(days=90))
        
        merchants.append({
            "merchant_id": merchant_id,
            "business_id": b["master_id"],
            "business_registration_number": b.get("business_registration_number"),
            "merchant_name": b["business_name"],
            "registration_date": reg_date.isoformat(),
            "merchant_status": "Active"
        })
        
        # 1-3 stores per merchant
        n_stores = rng.choices([1, 2, 3], weights=[0.8, 0.15, 0.05])[0]
        for _ in range(n_stores):
            store_id = new_uuid()
            platform = rng.choice(["Shopify", "WooCommerce", "Magento", "Custom"])
            stores.append({
                "store_id": store_id,
                "merchant_id": merchant_id,
                "platform_name": platform,
                "store_name": f"{b['business_name']} Store",
                "created_date": reg_date.isoformat(),
                "store_status": "Active"
            })
            
            # 10-50 products per store
            for p in range(rng.randint(10, 50)):
                products.append({
                    "product_id": new_uuid(),
                    "store_id": store_id,
                    "product_name": f"Product {p+1}",
                    "category": rng.choice(PRODUCT_CATEGORIES),
                    "unit_price": round(rng.uniform(100, 10000), 2),
                    "active_status": True
                })

    if not stores:
        # If no merchants were selected for this exact provider, just create some mock ones so customers can buy
        store_id = new_uuid()
        stores.append({
            "store_id": store_id,
            "merchant_id": new_uuid(),
            "platform_name": "MockStore",
            "store_name": "Default Market",
            "created_date": (today - timedelta(days=1000)).isoformat(),
            "store_status": "Active"
        })
        for p in range(20):
            products.append({
                "product_id": new_uuid(),
                "store_id": store_id,
                "product_name": f"Product {p+1}",
                "category": rng.choice(PRODUCT_CATEGORIES),
                "unit_price": round(rng.uniform(100, 10000), 2),
                "active_status": True
            })

    # 2. Generate Buyers and Orders
    for ind in individuals:
        profile = INDIVIDUAL_PROFILES[ind["archetype"]]
        customer_id = new_uuid()
        first_order = random_date_within(rng, history_start, today - timedelta(days=1))
        
        # E-commerce customers are anonymous in this PoC schema (no CNIC), linked only by phone number.
        # We simulate the 13.5% of people who use a different phone number for online shopping.
        phone = ind.get("phone_number")
        if not ind["domain_participation"].get("ecommerce_buyer_phone_match", True):
            phone = fake_phone(rng)
            
        customers.append({
            "customer_id": customer_id,
            "phone_number": phone,
            "first_order_date": first_order.isoformat()
        })
        
        # Orders
        n_months = (today - first_order).days / 30.0
        n_orders = int(rng_np.poisson(profile["orders_per_month"] * n_months))
        
        for _ in range(n_orders):
            order_id = new_uuid()
            store = rng.choice(stores)
            
            # Select 1-5 products from this store
            store_products = [p for p in products if p["store_id"] == store["store_id"]]
            if not store_products: continue
            
            n_items = rng.randint(1, min(5, len(store_products)))
            selected = rng.sample(store_products, n_items)
            
            total_amt = 0.0
            order_dt = random_datetime_within(rng, datetime.combine(first_order, datetime.min.time()), datetime.combine(today, datetime.min.time()))
            
            for prod in selected:
                qty = rng.randint(1, 3)
                line_total = round(prod["unit_price"] * qty, 2)
                total_amt += line_total
                
                order_items.append({
                    "order_item_id": new_uuid(),
                    "order_id": order_id,
                    "product_id": prod["product_id"],
                    "quantity": qty,
                    "unit_price": prod["unit_price"],
                    "line_total": line_total
                })
                
            shipping = rng.choice([0.0, 150.0, 250.0])
            discount = round(total_amt * rng.choice([0.0, 0.0, 0.1, 0.2]), 2)
            grand_total = total_amt + shipping - discount
            
            status = rng.choices(["Delivered", "Processing", "Cancelled"], weights=[0.85, 0.10, 0.05])[0]
            
            orders.append({
                "order_id": order_id,
                "store_id": store["store_id"],
                "customer_id": customer_id,
                "order_date": order_dt.isoformat(),
                "order_status": status,
                "total_amount": round(total_amt, 2),
                "shipping_fee": shipping,
                "discount_amount": discount
            })
            
            if status != "Cancelled":
                payments.append({
                    "payment_id": new_uuid(),
                    "order_id": order_id,
                    "payment_date": order_dt.isoformat(),
                    "payment_method": rng.choice(["Credit Card", "Wallet", "COD", "Bank Transfer"]),
                    "paid_amount": grand_total,
                    "payment_status": "Completed" if status == "Delivered" else "Pending"
                })
                
                # Refund
                if status == "Delivered" and rng.random() < profile["refund_prob"]:
                    refunds.append({
                        "refund_id": new_uuid(),
                        "order_id": order_id,
                        "refund_date": (order_dt + timedelta(days=rng.randint(2, 14))).isoformat(),
                        "refund_amount": round(grand_total * rng.uniform(0.1, 1.0), 2),
                        "refund_reason": rng.choice(["Defective", "Not as described", "Changed mind"])
                    })

    return {
        "provider_id": provider_id,
        "merchants": merchants,
        "stores": stores,
        "products": products,
        "customers": customers,
        "orders": orders,
        "order_items": order_items,
        "payments": payments,
        "refunds": refunds,
    }

def print_summary(data: dict):
    print(f"\n=== E-Commerce data summary: {data['provider_id']} ===")
    for key in ["merchants", "stores", "products", "customers", "orders", "order_items", "payments", "refunds"]:
        print(f"  {key:24s} {len(data[key])}")
    print()

def main():
    parser = argparse.ArgumentParser(description="Generate E-Commerce domain data.")
    parser.add_argument("--provider-id", required=True, help="e.g. ECO001")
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
