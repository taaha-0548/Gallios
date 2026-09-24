#!/usr/bin/env python3
"""
generate_master_population.py

Stage 1 of the mock-data pipeline described in mock-data-generation-plan.md.

Generates the Master Population: 1,000 synthetic individuals + 100 synthetic
businesses, each tagged with a persona archetype and a per-domain
participation decision (which of the 28 provider entities, if any, they
appear in). Output: a single master_population.json.

This script does NOT touch any database. It does not generate any
domain-specific table rows (accounts, transactions, bills, etc.) — that is
Stage 2, one generator script per domain, which will read this file's
output and only needs to look up master_id / cnic / phone_number /
business_registration_number / ntn plus which entity IDs to write into.

No external dependencies beyond numpy (already used for the distributions
described in mock-data-generation-plan.md, §7). Deliberately avoids Faker so
this script has zero install-time surface area beyond numpy/scipy.

Usage:
    python generate_master_population.py --seed 42 --out master_population.json
"""

import argparse
import json
import random
import uuid
from datetime import date, timedelta

import numpy as np

# ─────────────────────────────────────────────────────────────────────────
# Entity rosters — must match docker-compose.yml / providers.md exactly
# ─────────────────────────────────────────────────────────────────────────

BANK_IDS = ["BANK001", "BANK002", "BANK003", "BANK004", "BANK005"]
WALLET_IDS = ["WAL001", "WAL002", "WAL003", "WAL004"]
UTILITY_IDS = {
    "Electricity": "UTL001",
    "Gas": "UTL002",
    "Internet_PTCL": "UTL003",
    "Internet_StormFiber": "UTL004",
    "Water": "UTL005",
}
TELCO_IDS = ["TEL001", "TEL002", "TEL003", "TEL004"]
INVESTMENT_IDS = ["INV001", "INV002", "INV003", "INV004", "INV005"]
ECOMMERCE_IDS = ["ECO001", "ECO002", "ECO003"]

# ─────────────────────────────────────────────────────────────────────────
# Reference data pools (kept in-script, no Faker dependency)
# ─────────────────────────────────────────────────────────────────────────

MALE_FIRST_NAMES = [
    "Ahmed", "Ali", "Bilal", "Danish", "Faisal", "Hamza", "Imran", "Junaid",
    "Kamran", "Mohsin", "Nasir", "Omar", "Qasim", "Rashid", "Saad", "Tariq",
    "Usman", "Waqas", "Yasir", "Zeeshan", "Adnan", "Farhan", "Haris", "Kashif",
]
FEMALE_FIRST_NAMES = [
    "Amna", "Bushra", "Erum", "Farah", "Hina", "Iqra", "Javeria", "Kiran",
    "Lubna", "Mahnoor", "Nadia", "Onaiza", "Rabia", "Sana", "Tahira", "Uzma",
    "Wajiha", "Yusra", "Zainab", "Alina", "Fatima", "Hira", "Mariam", "Sadia",
]
LAST_NAMES = [
    "Khan", "Malik", "Ahmed", "Hussain", "Sheikh", "Butt", "Chaudhry",
    "Raza", "Iqbal", "Farooq", "Baig", "Qureshi", "Siddiqui", "Abbasi",
    "Awan", "Bhatti", "Cheema", "Dar", "Gill", "Javed", "Khokhar", "Mirza",
]
CITIES = [
    ("Karachi", "Sindh"), ("Lahore", "Punjab"), ("Islamabad", "Islamabad Capital Territory"),
    ("Rawalpindi", "Punjab"), ("Faisalabad", "Punjab"), ("Multan", "Punjab"),
    ("Peshawar", "Khyber Pakhtunkhwa"), ("Quetta", "Balochistan"),
    ("Hyderabad", "Sindh"), ("Gujranwala", "Punjab"), ("Sialkot", "Punjab"),
    ("Sukkur", "Sindh"), ("Bahawalpur", "Punjab"), ("Sargodha", "Punjab"),
    ("Abbottabad", "Khyber Pakhtunkhwa"),
]
INDUSTRIES = [
    "Retail Trade", "Textile Manufacturing", "Food & Beverage", "Wholesale Trade",
    "Construction", "Transport & Logistics", "IT Services", "Auto Parts & Repair",
    "Pharmaceuticals Distribution", "Agriculture & Agri-Trade", "Hospitality",
    "Electronics Retail", "Furniture Manufacturing", "Printing & Packaging",
]
LEGAL_STRUCTURES = ["Sole Proprietorship", "Partnership", "Private Limited Company", "AOP"]
BUSINESS_NAME_SUFFIXES = ["Traders", "Enterprises", "& Sons", "Trading Co.", "Industries", "Associates", "& Brothers"]

# ─────────────────────────────────────────────────────────────────────────
# Archetype definitions
# ─────────────────────────────────────────────────────────────────────────

INDIVIDUAL_ARCHETYPES = {
    # name: (population share, domain participation probabilities)
    "salaried_professional": {
        "share": 0.35,
        "bank_p": 0.97, "second_bank_p": 0.12,
        "wallet_p": 0.90, "second_wallet_p": 0.10,
        "utility_p": 0.90, "telco_p": 0.97,
        "fbr_p": 0.55, "investment_p": 0.15,
        "credit_bureau_p_if_bank": 0.55,
        "ecommerce_buyer_p": 0.45,
    },
    "gig_informal_worker": {
        "share": 0.20,
        "bank_p": 0.25, "second_bank_p": 0.0,
        "wallet_p": 0.45, "second_wallet_p": 0.05,
        "utility_p": 0.45, "telco_p": 0.95,
        "fbr_p": 0.10, "investment_p": 0.01,
        "credit_bureau_p_if_bank": 0.20,
        "ecommerce_buyer_p": 0.30,
    },
    "sme_owner": {
        "share": 0.08,
        "bank_p": 0.90, "second_bank_p": 0.25,
        "wallet_p": 0.75, "second_wallet_p": 0.05,
        "utility_p": 0.85, "telco_p": 0.95,
        "fbr_p": 0.75, "investment_p": 0.20,
        "credit_bureau_p_if_bank": 0.65,
        "ecommerce_buyer_p": 0.35,
    },
    "high_net_worth_investor": {
        "share": 0.07,
        "bank_p": 0.99, "second_bank_p": 0.45,
        "wallet_p": 0.70, "second_wallet_p": 0.05,
        "utility_p": 0.95, "telco_p": 0.98,
        "fbr_p": 0.90, "investment_p": 0.85,
        "credit_bureau_p_if_bank": 0.70,
        "ecommerce_buyer_p": 0.55,
    },
    "young_thin_file": {
        "share": 0.12,
        "bank_p": 0.08, "second_bank_p": 0.0,
        "wallet_p": 0.45, "second_wallet_p": 0.05,
        "utility_p": 0.10, "telco_p": 0.90,
        "fbr_p": 0.02, "investment_p": 0.01,
        "credit_bureau_p_if_bank": 0.05,
        "ecommerce_buyer_p": 0.40,
    },
    "distressed_defaulting": {
        "share": 0.08,
        "bank_p": 0.75, "second_bank_p": 0.10,
        "wallet_p": 0.50, "second_wallet_p": 0.05,
        "utility_p": 0.80, "telco_p": 0.90,
        "fbr_p": 0.30, "investment_p": 0.05,
        "credit_bureau_p_if_bank": 0.85,  # distressed people are overrepresented in bureau (they have credit exposure that went bad)
        "ecommerce_buyer_p": 0.25,
    },
    "unbanked_wallet_only": {
        "share": 0.10,
        "bank_p": 0.0, "second_bank_p": 0.0,
        "wallet_p": 0.60, "second_wallet_p": 0.10,
        "utility_p": 0.30, "telco_p": 0.92,
        "fbr_p": 0.03, "investment_p": 0.0,
        "credit_bureau_p_if_bank": 0.0,
        "ecommerce_buyer_p": 0.20,
    },
}

BUSINESS_ARCHETYPES = {
    "established_sme": {
        "share": 0.50,
        "bank_p": 0.98, "second_bank_p": 0.35,
        "fbr_p": 1.0,  # 100% overlap requirement
        "ecommerce_p": 0.0,
    },
    "growing_digital_native_sme": {
        "share": 0.30,
        "bank_p": 0.90, "second_bank_p": 0.15,
        "fbr_p": 1.0,
        "ecommerce_p": 1.0,  # this archetype is where e-commerce presence comes from
        "ecommerce_platform_count_weights": [0.55, 0.35, 0.10],  # 1, 2, or 3 platforms
    },
    "micro_compliance_inconsistent_sme": {
        "share": 0.20,
        "bank_p": 0.60, "second_bank_p": 0.02,
        "fbr_p": 1.0,
        "ecommerce_p": 0.0,
    },
}

# ─────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────

# Synthetic identifiers deliberately live in ranges that cannot be issued to a
# real person or business, so a generated record can never collide with — or be
# mistaken for — somebody's actual CNIC, mobile number or NTN. Formats (field
# widths and separators) are unchanged, so downstream schemas and parsers are
# unaffected. Do not "fix" these back to realistic ranges.

# NADRA region codes occupy 1xxxx-8xxxx (province/division prefixed). 999xx is
# not an assigned region, so these are structurally valid but unissuable.
CNIC_RESERVED_REGION_MIN = 99900
CNIC_RESERVED_REGION_MAX = 99999

# PTA allocates mobile prefixes 0300-0349 (Jazz/Zong/Ufone/Telenor/SCOM).
# 039x is unallocated, so no live handset can carry these numbers.
PHONE_RESERVED_PREFIXES = ["390", "391", "392", "393", "394", "395", "396", "397", "398", "399"]

# Real FBR NTNs are 7 digits; a 9-prefixed 7-digit block is outside issued range.
NTN_RESERVED_MIN = 9900000
NTN_RESERVED_MAX = 9999999


def make_cnic(rng: random.Random) -> str:
    region = rng.randint(CNIC_RESERVED_REGION_MIN, CNIC_RESERVED_REGION_MAX)
    serial = rng.randint(1000000, 9999999)
    check = rng.randint(0, 9)
    return f"{region}-{serial}-{check}"


def make_phone(rng: random.Random) -> str:
    prefix = rng.choice(PHONE_RESERVED_PREFIXES)
    number = rng.randint(1000000, 9999999)
    return f"0{prefix}-{number}"


def make_ntn(rng: random.Random) -> str:
    return f"{rng.randint(NTN_RESERVED_MIN, NTN_RESERVED_MAX)}-{rng.randint(0,9)}"


def make_business_registration_number(rng: random.Random) -> str:
    return f"BRN-{rng.randint(100000, 999999)}"


def random_dob(rng: random.Random, min_age=19, max_age=70) -> str:
    today = date.today()
    age_days = rng.randint(min_age * 365, max_age * 365)
    return (today - timedelta(days=age_days)).isoformat()


def random_incorporation_date(rng: random.Random, min_years=1, max_years=25) -> str:
    today = date.today()
    days_ago = rng.randint(min_years * 365, max_years * 365)
    return (today - timedelta(days=days_ago)).isoformat()


def weighted_choice_archetype(rng: random.Random, archetypes: dict) -> str:
    names = list(archetypes.keys())
    weights = [archetypes[n]["share"] for n in names]
    return rng.choices(names, weights=weights, k=1)[0]


def pick_n_distinct(rng: random.Random, pool: list, n: int) -> list:
    n = min(n, len(pool))
    return rng.sample(pool, n)


# ─────────────────────────────────────────────────────────────────────────
# Individual generation
# ─────────────────────────────────────────────────────────────────────────

def generate_individual(rng: random.Random) -> dict:
    archetype = weighted_choice_archetype(rng, INDIVIDUAL_ARCHETYPES)
    cfg = INDIVIDUAL_ARCHETYPES[archetype]

    gender = rng.choice(["Male", "Female"])
    first_name = rng.choice(MALE_FIRST_NAMES if gender == "Male" else FEMALE_FIRST_NAMES)
    last_name = rng.choice(LAST_NAMES)
    city, province = rng.choice(CITIES)

    master_id = str(uuid.uuid4())
    cnic = make_cnic(rng)
    phone_number = make_phone(rng)

    participation = {
        "commercial_bank": [],
        "credit_bureau": False,
        "digital_wallet": [],
        "utility": [],
        "fbr": False,
        "telco": [],
        "investment": False,
        "ecommerce_buyer_has_history": False,
        "ecommerce_buyer_phone_match": True,
    }

    # --- Commercial Bank ---
    if rng.random() < cfg["bank_p"]:
        n_banks = 2 if rng.random() < cfg["second_bank_p"] else 1
        participation["commercial_bank"] = pick_n_distinct(rng, BANK_IDS, n_banks)

    # --- Credit Bureau (only possible if bank-linked, per 100% overlap rule) ---
    if participation["commercial_bank"] and rng.random() < cfg["credit_bureau_p_if_bank"]:
        participation["credit_bureau"] = True

    # --- Digital Wallet ---
    if rng.random() < cfg["wallet_p"]:
        n_wallets = 2 if rng.random() < cfg["second_wallet_p"] else 1
        participation["digital_wallet"] = pick_n_distinct(rng, WALLET_IDS, n_wallets)

    # --- Utility (electricity most common; gas/internet/water conditional) ---
    if rng.random() < cfg["utility_p"]:
        utilities = [UTILITY_IDS["Electricity"]]  # near-universal if participating at all
        if rng.random() < 0.55:
            utilities.append(UTILITY_IDS["Gas"])
        if rng.random() < 0.45:
            utilities.append(rng.choice([UTILITY_IDS["Internet_PTCL"], UTILITY_IDS["Internet_StormFiber"]]))
        if rng.random() < 0.30:
            utilities.append(UTILITY_IDS["Water"])
        participation["utility"] = sorted(set(utilities))

    # --- Telco ---
    if rng.random() < cfg["telco_p"]:
        n_telco = 2 if rng.random() < 0.08 else 1
        participation["telco"] = pick_n_distinct(rng, TELCO_IDS, n_telco)

    # --- FBR (individual) ---
    if rng.random() < cfg["fbr_p"]:
        participation["fbr"] = True

    # --- Investment ---
    if rng.random() < cfg["investment_p"]:
        participation["investment"] = True

    # --- E-Commerce buyer-side (separate anonymous pool downstream; here we
    #     only decide IF this person has linkable history and whether their
    #     phone number will actually match, per §2.3 of the plan) ---
    if rng.random() < cfg["ecommerce_buyer_p"]:
        participation["ecommerce_buyer_has_history"] = True
        participation["ecommerce_buyer_phone_match"] = rng.random() >= 0.125  # ~12.5% non-match

    return {
        "master_id": master_id,
        "cnic": cnic,
        "phone_number": phone_number,
        "full_name": f"{first_name} {last_name}",
        "date_of_birth": random_dob(rng),
        "gender": gender,
        "city": city,
        "province": province,
        "archetype": archetype,
        "domain_participation": participation,
    }


# ─────────────────────────────────────────────────────────────────────────
# Business generation
# ─────────────────────────────────────────────────────────────────────────

def generate_business(rng: random.Random) -> dict:
    archetype = weighted_choice_archetype(rng, BUSINESS_ARCHETYPES)
    cfg = BUSINESS_ARCHETYPES[archetype]

    industry = rng.choice(INDUSTRIES)
    last_name = rng.choice(LAST_NAMES)
    suffix = rng.choice(BUSINESS_NAME_SUFFIXES)
    business_name = f"{last_name} {suffix}"

    master_id = str(uuid.uuid4())
    ntn = make_ntn(rng)
    business_registration_number = make_business_registration_number(rng)

    participation = {
        "commercial_bank": [],
        "fbr": False,
        "ecommerce": [],
    }

    if rng.random() < cfg["bank_p"]:
        n_banks = 2 if rng.random() < cfg["second_bank_p"] else 1
        participation["commercial_bank"] = pick_n_distinct(rng, BANK_IDS, n_banks)

    if rng.random() < cfg["fbr_p"]:
        participation["fbr"] = True

    if rng.random() < cfg["ecommerce_p"]:
        weights = cfg.get("ecommerce_platform_count_weights", [1.0])
        n_platforms = rng.choices([1, 2, 3][:len(weights)], weights=weights, k=1)[0]
        participation["ecommerce"] = pick_n_distinct(rng, ECOMMERCE_IDS, n_platforms)

    return {
        "master_id": master_id,
        "ntn": ntn,
        "business_registration_number": business_registration_number,
        "business_name": business_name,
        "industry": industry,
        "legal_structure": rng.choice(LEGAL_STRUCTURES),
        "incorporation_date": random_incorporation_date(rng),
        "archetype": archetype,
        "domain_participation": participation,
    }


# ─────────────────────────────────────────────────────────────────────────
# Validation / summary stats (mirrors mock-data-generation-plan.md §9)
# ─────────────────────────────────────────────────────────────────────────

def print_summary(individuals: list, businesses: list) -> None:
    n_ind = len(individuals)
    n_bus = len(businesses)

    def pct(x, total):
        return f"{100 * x / total:.1f}%" if total else "n/a"

    print(f"\n=== Master Population Summary ===")
    print(f"Individuals: {n_ind}   Businesses: {n_bus}")

    print("\n-- Individual archetype distribution --")
    for name in INDIVIDUAL_ARCHETYPES:
        count = sum(1 for i in individuals if i["archetype"] == name)
        print(f"  {name:32s} {count:4d}  ({pct(count, n_ind)})")

    print("\n-- Business archetype distribution --")
    for name in BUSINESS_ARCHETYPES:
        count = sum(1 for b in businesses if b["archetype"] == name)
        print(f"  {name:32s} {count:4d}  ({pct(count, n_bus)})")

    bank_linked = [i for i in individuals if i["domain_participation"]["commercial_bank"]]
    n_bank_linked = len(bank_linked)
    print(f"\n-- Domain participation (individuals) --")
    print(f"  Commercial Bank rows (sum): {sum(len(i['domain_participation']['commercial_bank']) for i in individuals)}  "
          f"unique bank-linked people: {n_bank_linked} ({pct(n_bank_linked, n_ind)})")

    cb = sum(1 for i in individuals if i["domain_participation"]["credit_bureau"])
    print(f"  Credit Bureau: {cb} ({pct(cb, n_ind)}) — 100% of these are also bank-linked: "
          f"{all(i['domain_participation']['commercial_bank'] for i in individuals if i['domain_participation']['credit_bureau'])}")

    wallet_participants = [i for i in individuals if i["domain_participation"]["digital_wallet"]]
    wallet_overlap = sum(1 for i in wallet_participants if i["domain_participation"]["commercial_bank"])
    print(f"  Digital Wallet rows (sum): {sum(len(i['domain_participation']['digital_wallet']) for i in individuals)}  "
          f"unique wallet users: {len(wallet_participants)}  bank-overlap: {pct(wallet_overlap, len(wallet_participants))}")

    utility_participants = [i for i in individuals if i["domain_participation"]["utility"]]
    utility_overlap = sum(1 for i in utility_participants if i["domain_participation"]["commercial_bank"])
    print(f"  Utility rows (sum): {sum(len(i['domain_participation']['utility']) for i in individuals)}  "
          f"unique utility customers: {len(utility_participants)}  bank-overlap: {pct(utility_overlap, len(utility_participants))}")

    telco_participants = [i for i in individuals if i["domain_participation"]["telco"]]
    telco_overlap = sum(1 for i in telco_participants if i["domain_participation"]["commercial_bank"])
    print(f"  Telco rows (sum): {sum(len(i['domain_participation']['telco']) for i in individuals)}  "
          f"unique subscribers: {len(telco_participants)}  bank-overlap: {pct(telco_overlap, len(telco_participants))}")

    fbr_participants = [i for i in individuals if i["domain_participation"]["fbr"]]
    fbr_overlap = sum(1 for i in fbr_participants if i["domain_participation"]["commercial_bank"])
    print(f"  FBR (individual): {len(fbr_participants)} ({pct(len(fbr_participants), n_ind)})  "
          f"bank-overlap: {pct(fbr_overlap, len(fbr_participants))}")

    inv_participants = [i for i in individuals if i["domain_participation"]["investment"]]
    print(f"  Investment: {len(inv_participants)} ({pct(len(inv_participants), n_ind)})")

    eco_buyers = [i for i in individuals if i["domain_participation"]["ecommerce_buyer_has_history"]]
    eco_nonmatch = sum(1 for i in eco_buyers if not i["domain_participation"]["ecommerce_buyer_phone_match"])
    print(f"  E-Commerce buyer history: {len(eco_buyers)} ({pct(len(eco_buyers), n_ind)})  "
          f"phone non-match rate: {pct(eco_nonmatch, len(eco_buyers))}")

    print(f"\n-- Domain participation (businesses) --")
    bus_bank = [b for b in businesses if b["domain_participation"]["commercial_bank"]]
    print(f"  Commercial Bank rows (sum): {sum(len(b['domain_participation']['commercial_bank']) for b in businesses)}  "
          f"unique bank-linked businesses: {len(bus_bank)} ({pct(len(bus_bank), n_bus)})")
    bus_fbr = [b for b in businesses if b["domain_participation"]["fbr"]]
    print(f"  FBR (business): {len(bus_fbr)} ({pct(len(bus_fbr), n_bus)})")
    bus_eco = [b for b in businesses if b["domain_participation"]["ecommerce"]]
    print(f"  E-Commerce merchant presence: {len(bus_eco)} ({pct(len(bus_eco), n_bus)})  "
          f"rows (sum): {sum(len(b['domain_participation']['ecommerce']) for b in businesses)}")
    print()


# ─────────────────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Generate the Master Population for the Open Finance PoC mock data pipeline.")
    parser.add_argument("--seed", type=int, default=42, help="RNG seed for full reproducibility (default: 42)")
    parser.add_argument("--n-individuals", type=int, default=1000)
    parser.add_argument("--n-businesses", type=int, default=100)
    parser.add_argument("--out", type=str, default="master_population.json")
    args = parser.parse_args()

    rng = random.Random(args.seed)
    np.random.seed(args.seed)  # reserved for Stage 2 generators that will use numpy distributions

    individuals = [generate_individual(rng) for _ in range(args.n_individuals)]
    businesses = [generate_business(rng) for _ in range(args.n_businesses)]

    # Sanity: master_id must be unique across the whole population
    all_ids = [i["master_id"] for i in individuals] + [b["master_id"] for b in businesses]
    assert len(all_ids) == len(set(all_ids)), "Duplicate master_id generated — should not happen with uuid4"

    output = {
        "generated_with_seed": args.seed,
        "individuals": individuals,
        "businesses": businesses,
    }

    with open(args.out, "w") as f:
        json.dump(output, f, indent=2)

    print(f"Wrote {len(individuals)} individuals + {len(businesses)} businesses to {args.out}")
    print_summary(individuals, businesses)


if __name__ == "__main__":
    main()
