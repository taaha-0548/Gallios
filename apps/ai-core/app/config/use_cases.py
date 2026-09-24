import json
import os
from pathlib import Path

def load_use_case_config():
    # Try local path first (relative to apps/ai-core)
    base_dir = Path(__file__).resolve().parent.parent.parent.parent.parent
    local_path = base_dir / "packages" / "use-case-config" / "use_case_config.json"
    
    # Inside docker, it might be at /packages/use-case-config/use_case_config.json
    docker_path = Path("/packages/use-case-config/use_case_config.json")
    
    if docker_path.exists():
        path_to_load = docker_path
    elif local_path.exists():
        path_to_load = local_path
    else:
        # Fallback to looking in the current working directory hierarchy
        current_dir = Path.cwd()
        fallback_path = current_dir / "packages" / "use-case-config" / "use_case_config.json"
        if fallback_path.exists():
            path_to_load = fallback_path
        else:
            fallback_path = current_dir.parent.parent / "packages" / "use-case-config" / "use_case_config.json"
            if fallback_path.exists():
                path_to_load = fallback_path
            else:
                raise FileNotFoundError(f"Could not find use_case_config.json. Tried {local_path} and {docker_path}")

    with open(path_to_load, "r") as f:
        return json.load(f)

USE_CASE_CONFIG = load_use_case_config()
