import subprocess
import sys
import os

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
OUTPUT_DIR = os.path.join(REPO_ROOT, "output")
MASTER_POP = os.path.join(SCRIPT_DIR, "master_population.json")
MASTER_POP_OUT = os.path.join(OUTPUT_DIR, "master_population.json")

PROVIDERS = {
    "generate_bank_data.py": ["BANK001", "BANK002", "BANK003", "BANK004", "BANK005"],
    "generate_bureau_data.py": ["CB001"],
    "generate_wallet_data.py": ["WAL001", "WAL002", "WAL003", "WAL004"],
    "generate_utility_data.py": ["UTL001", "UTL002", "UTL003", "UTL004", "UTL005"],
    "generate_fbr_data.py": ["FBR001"],
    "generate_telco_data.py": ["TEL001", "TEL002", "TEL003", "TEL004"],
    "generate_investment_data.py": ["INV001", "INV002", "INV003", "INV004", "INV005"],
    "generate_ecommerce_data.py": ["ECO001", "ECO002", "ECO003"],
}


def main():
    os.makedirs(OUTPUT_DIR, exist_ok=True)

    master_source = MASTER_POP if os.path.exists(MASTER_POP) else MASTER_POP_OUT
    if not os.path.exists(master_source):
        print("Running generate_master_population.py...")
        subprocess.run(
            [
                sys.executable,
                os.path.join(SCRIPT_DIR, "generate_master_population.py"),
                "--out",
                MASTER_POP,
            ],
            cwd=SCRIPT_DIR,
            check=True,
        )
        master_source = MASTER_POP

    for script, pids in PROVIDERS.items():
        script_path = os.path.join(SCRIPT_DIR, script)
        if not os.path.exists(script_path):
            print(f"Skipping {script} - file not found.")
            continue

        print(f"\n========================================")
        print(f"Running {script}")
        print(f"========================================")

        for pid in pids:
            out_file = os.path.join(OUTPUT_DIR, f"{pid.lower()}_data.json")
            print(f"-> Generating for {pid}...")
            cmd = [
                sys.executable,
                script_path,
                "--provider-id",
                pid,
                "--master-population",
                master_source,
                "--out",
                out_file,
            ]
            try:
                subprocess.run(cmd, check=True, capture_output=True, text=True, cwd=SCRIPT_DIR)
                print(f"   Success: {out_file}")
            except subprocess.CalledProcessError as e:
                print(f"   ERROR running {script} for {pid}:")
                print(e.stderr)

    print("\nAll mock data generation complete!")


if __name__ == "__main__":
    main()
