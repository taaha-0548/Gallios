"""
car_loan scoring entry point. The orchestrator imports this module; the choice between the trained model and the
deterministic rules (and the guards between them) lives in app.scoring.engine.
"""

from typing import Any, Dict

from app.scoring.engine import run_scoring


def run_car_loan_scoring(aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    return run_scoring("car_loan", aggregated_data)
