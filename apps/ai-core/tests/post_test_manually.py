# Saved as post_test_manually.py - manual POST script for local testing
import urllib.request
import json

def run_test():
    url = "http://localhost:8000/internal/score"
    headers = {"Content-Type": "application/json"}

    bnpl_payload = {
        "correlationId": "test-bnpl-e2e-01",
        "use_case": "bnpl",
        "aggregatedData": {
          "schemaVersion": 1,
          "useCase": "bnpl",
          "banking": {
            "rollup": {
              "monthlyIncomeEstimate": 320000,
              "monthlyDebtService": 35000,
              "monthsOfHistory": 28,
              "avgMonthlyInflow": 320000,
              "avgMonthlyOutflow": 275000,
              "salaryCreditDetected": True
            },
            "institutions": []
          },
          "wallet": {
            "institutions": [
              {
                "institutionId": "sadapay",
                "holderStatus": { "accountMatch": True, "sharingAllowed": True },
                "features": {
                  "wallets": [
                    {
                      "walletId": "w01",
                      "kycLevel": "full",
                      "currentBalance": 85000,
                      "avgMonthlyInflow": 65000,
                      "avgMonthlyOutflow": 60000,
                      "merchantSpendShare": 0.55,
                      "p2pShare": 0.25
                    }
                  ]
                }
              }
            ]
          },
          "bureau": {
            "institutions": [
              {
                "institutionId": "bureau_pak",
                "holderStatus": { "accountMatch": True, "sharingAllowed": True },
                "features": {
                  "bureauScore": 612,
                  "score": 612,
                  "utilizationRatio": 0.41,
                  "delinquencies30d": 0,
                  "delinquencies90d": 0,
                  "activeDefaults": 0,
                  "inquiriesLast90d": 1,
                  "thinFile": False
                }
              }
            ]
          },
          "telco": {
            "institutions": [
              {
                "institutionId": "jazz",
                "holderStatus": { "accountMatch": True, "sharingAllowed": True },
                "features": {
                  "connections": [
                    {
                      "lineType": "postpaid",
                      "tenureMonths": 48,
                      "billPaymentOnTimeRate12m": 0.92
                    }
                  ]
                }
              }
            ]
          },
          "degraded_domains": []
        }
    }

    req = urllib.request.Request(
        url, 
        data=json.dumps(bnpl_payload).encode("utf-8"), 
        headers=headers, 
        method="POST"
    )

    try:
        with urllib.request.urlopen(req) as response:
            res_body = response.read().decode("utf-8")
            print("Response received successfully:\n")
            print(json.dumps(json.loads(res_body), indent=2))
    except Exception as e:
        print(f"Error occurred: {e}")

if __name__ == "__main__":
    run_test()
