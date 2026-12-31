# Federated learning in Gallios: how it is implemented

This document explains, file by file and function by function, how federated learning (FL) works in the Gallios code base. It covers what each piece computes, what leaves each institution, how the results are checked, and how a federated model reaches the audit trail, the blockchain and live scoring. Section 9 lists the numbers from the latest runs. Section 10 lists the deliberate simplifications that must be stated whenever the results are reported.

> Every number in this document is copied from `apps/ai-core/models_fl/fl_<task>.json`, which `run_fl.py` writes. Nothing is estimated or invented.

---

## 1. The idea in one paragraph

Each lender (a bank, a microfinance bank, a merchant) holds only its own customers and may not share their records. With **federated learning**, all lenders train one shared model, while every customer row stays inside the lender that owns it. Only *summaries* leave a lender: counts, sums, model parameters, and histograms of gradients. Those summaries are also hidden from the coordinator by **secure aggregation**. Each lender adds random masks that cancel only when every upload is added together, so the coordinator learns the total and nothing about any single lender. Every training round is fingerprinted into a hash-chained **round log**. Its Merkle root is written into the Gallios audit trail and anchored on the blockchain.

```
 lender 1 ─┐  masked summary
 lender 2 ─┼──────────────────►  coordinator: adds uploads, masks cancel ──► shared model
 lender K ─┘                       (sees only the total)                    │
      ▲                                                                     │
      └──────────────── split / new parameters sent back ◄──────────────────┘
                                   every round ──► round log ──► Merkle root ──► audit chain ──► on-chain anchor
```

The setting is **horizontal FL**: all lenders have the same features for different customers.

---

## 2. Where the code is

| Piece | File | Main names |
|---|---|---|
| Secure aggregation, differential privacy | `apps/ai-core/app/federated/secure.py` | `encode`, `decode`, `mask`, `unmask_sum`, `secure_sum`, `clip`, `rdp_epsilon` |
| Clients, shared preprocessing, learners, servable bundle | `apps/ai-core/app/federated/core.py` | `Client`, `make_clients`, `FedPreprocessor`, `FedLogistic`, `Tree`, `FedHistGBDT`, `FederatedModel` |
| Round log | `apps/ai-core/app/federated/ledger.py` | `RoundLog`, `merkle_root`, `array_digest`, `canonical` |
| Registry and shadow scoring | `apps/ai-core/app/federated/registry.py` | `federated_view`, `federated_shadow` |
| API endpoint | `apps/ai-core/app/main.py` | `GET /federated` |
| Hook in live scoring | `apps/ai-core/app/ml/inference.py` | response field `federatedShadow` |
| Experiment runner | `apps/ai-core/scripts/federated/run_fl.py` | `TASKS`, `run`, `write_registry` |
| Report tables and figures | `apps/ai-core/scripts/federated/report_fl.py` | writes `tab_fl*.tex`, `fig_fl_*.pdf`, `fl_macros.tex` into `docs/ieee_report` |
| Batch scripts | `apps/ai-core/models_fl/run_fl.sh`, `queue_fl.sh` | one task at a time, which suits low RAM; resumable |
| Audit and blockchain registration | `apps/pipeline-crew/app/ledger/federated.py` | `FederatedRegistrar` (`sync`, `view`, `start`) |
| Audit event type | `apps/pipeline-crew/app/schemas.py` | `AuditEventType.FL_MODEL_PUBLISHED` |
| Tests | `apps/ai-core/tests/test_federated.py`, `apps/pipeline-crew/tests/test_ledger.py` | see Section 8 |

Outputs:

| Output | Path |
|---|---|
| Results per task | `apps/ai-core/models_fl/fl_<task>.json` |
| Test-set predictions | `models_fl/pred_fl_<task>.npz` |
| Round logs (one JSON record per line) | `models_fl/rounds/<task>_<algorithm>.jsonl` |
| Registry of all tasks | `models_fl/fl_registry.json` |
| Servable bundles and the product registry (the four products only) | `apps/ai-core/app/models/federated/<use_case>_fed_gbdt.joblib` and `fl_registry.json` |

---

## 3. Clients: how institutions are simulated

`make_clients(df, features, partition, val_share=0.1, seed=42)` in `core.py` splits the training rows into one `Client` per institution. A client holds `X` (its features), `y` (its labels) and a `val_mask`: a random 10% of its rows that it keeps back for federated early stopping.

The split is **never random**. `run_fl.py` (`TASKS`) uses a column that marks a real boundary in each source, so the clients differ from each other the way real institutions do:

| Task | Data | Feature set | Clients come from |
|---|---|---|---|
| `bnpl` | Home Credit | deployable | region rating of the client's city (1, 2, 3) |
| `car_loan` | L&T vehicle loans | deployable | state of the branch: top 7 + "other" |
| `home_loan` | LendingClub home loans | deployable | US census region of the borrower |
| `sme_lending` | SBA 7(a) | deployable | US census region of the project |
| `pk_credit_access` | HIES 2024-25 | research | province |
| `pk_cod_nonpayment` | Pakistani e-commerce, COD orders | research | merchant category: top 5 + "other" |
| `pk_order_failure` | Pakistani e-commerce, all orders | research | merchant category: top 5 + "other" |

The four products use the **deployable** feature set, the one the live payload can supply. The comparisons in Section 9 are therefore against the deployable centralised stack. Rows whose partition value is missing are dropped. The train/test split is the same `split` column used by the centralised models, so every model is scored on the same test rows.

---

## 4. Secure aggregation (`secure.py`)

Every value that crosses an institution boundary passes through one function:

```python
total, uploads = secure_sum(per_client_arrays, round_id)
```

### 4.1 Fixed-point encoding

Masks only cancel exactly in integer arithmetic. `encode` therefore multiplies each float by 2^16 (`FRAC_BITS = 16`), rounds it, and stores it as `int64` reinterpreted as `uint64`. `decode` reverses this. All additions wrap modulo 2^64. Negative numbers work because of two's-complement wrapping.

### 4.2 Pairwise masks

For every pair of clients (i, j) with i < j, `_pair_mask(round_id, i, j, shape)` produces a pseudo-random `uint64` array. Its seed is `SHA-256(f"{round_id}|{i}|{j}")`, so it depends on the round as well as the pair. `mask(values, client, n_clients, round_id)` builds what one client uploads:

```
upload_i = encode(values_i)  +  Σ_{j > i} mask(i, j)  −  Σ_{j < i} mask(j, i)      (mod 2^64)
```

Each upload on its own looks uniformly random. `unmask_sum` adds all uploads; every mask appears once with `+` and once with `−`, so all masks cancel and the result is `Σ_i encode(values_i)`, which is then decoded.

### 4.3 Overflow guard

Before masking, `secure_sum` bounds the possible total (the sum of each client's largest absolute value × 2^16). It raises `OverflowError` if that could reach 2^62, so a result can never wrap silently. The caller must then rescale its inputs.

### 4.4 What is returned

`secure_sum` returns the decoded total and every client's masked upload as `bytes`. The uploads are exactly what an honest-but-curious server would see. They are hashed into the round log (Section 7), so a client can later prove which upload it sent without revealing its values.

### 4.5 Differential privacy helpers

| Function | What it does |
|---|---|
| `clip(delta, c)` | Scales a client's model update down to L2 norm at most `c` |
| `rdp_epsilon(z, rounds, delta=1e-5)` | Privacy accountant for `rounds` Gaussian mechanisms with noise multiplier `z`, all clients taking part every round: RDP(α) = rounds·α / (2z²), converted to ε = min over α of RDP(α) + ln(1/δ)/(α − 1). α runs over 1.01 to 10 and 11 to 511 |

---

## 5. Shared preprocessing (`FedPreprocessor.fit`)

The learners need common statistics: means, standard deviations, bin edges and category levels. Computing these centrally would need the pooled data, so each one is built from secure sums.

1. **Numeric moments.** Each client sends, per feature, the number of non-missing values, their sum, their sum of squares and the number of missing values. One secure sum gives the global mean, the standard deviation (the square root of E[x²] − mean²) and whether a feature ever has missing values.
2. **Bin edges** for the tree model. Each client computes 31 internal quantiles of each feature (32 bins), multiplied by its own row count, plus that row count. The secure sum divided by the total count gives the **row-weighted average of the clients' quantiles**. These become the shared bin edges (`np.unique` removes duplicates).
3. **Categories.** Each client reveals *which* category levels it has (the union forms the vocabulary). The *counts* per level are securely summed, and levels below 0.5% of all rows (`RARE_SHARE`) are dropped.

From these, two matrices are built locally at each client:

| Method | Gives | Contents |
|---|---|---|
| `lr_matrix(X)` | input for logistic regression | standardised numeric values, clipped to ±5 with missing set to 0; a missing-value flag for features that have missing values; one-hot categories |
| `bin_matrix(X)` | input for the tree model, as `uint8` | numeric values as bin 0..32 via `searchsorted`; missing values as bin `MISSING = 33` (`NB = 34` slots per feature); one-hot categories as 0/1 |

---

## 6. The learners

### 6.1 Federated logistic regression (`FedLogistic`)

Defaults: 40 rounds, 2 local passes, mini-batch 512, learning rate 0.2, L2 penalty 1e-4, seed 42.

- **Start.** The intercept is set to the log-odds of the global default rate, obtained from one secure sum of (defaults, rows).
- **Local step (`_local`).** Each client runs mini-batch gradient descent on its non-validation rows, starting from the current shared weights `w0`. With `algorithm="fedprox"` the gradient gains the proximal term `mu·(w − w0)`, with `mu = 0.1`, which keeps each client's version close to the shared one.
- **Combining, FedAvg / FedProx.** Each client uploads `n_k · w_k`, its weights multiplied by its training-row count. The secure sum divided by Σ n_k is the new shared model. The coordinator never sees a single client's weights or its row count.
- **Combining, DP-FedAvg** (`algorithm="dp_fedavg"`).
  1. Each client uploads `clip(w_k − w, 0.3)`, its clipped update.
  2. The coordinator adds Gaussian noise N(0, (z·0.3)²) to the secure sum.
  3. It divides by the number of clients K.
  4. At the end, `epsilon = rdp_epsilon(z, 40)`.
  5. Runs use z ∈ {0.5, 1, 2, 5}.
- **Monitoring.** Every round securely sums each client's validation (log loss, row count) to give the global validation loss. That loss is logged and committed to the round log.
- **Baseline.** `centralised_lr` in `run_fl.py` is scikit-learn `LogisticRegression(C=1.0)` on the pooled matrix: the exact optimum that FedAvg is compared with.

### 6.2 Federated gradient-boosted trees (`FedHistGBDT`)

Defaults: up to 400 trees, depth 5, learning rate 0.1, λ = 1, minimum child Hessian 20, γ = 0, early-stopping patience 30.

The XGBoost split score needs only sums of gradients `g` and Hessians `h` on each side of a split, and a sum over all customers equals the sum of each lender's sums. So the coordinator only needs **histograms**: for every open tree node, feature and bin, the totals of `g` and `h`.

Building one tree (`fit`):

1. **Start.** `base` is the log-odds of the global default rate, from one secure sum.
2. **Gradients.** Each client computes, locally, `g_i = σ(F(x_i)) − y_i` and `h_i = σ(F)(1 − σ(F))` for its rows.
3. **One secure sum per tree level.** For every node on the current frontier, each client builds its gradient and Hessian histograms with one vectorised `np.bincount`. The index is `node_slot · F·NB + feature·NB + bin`, so all nodes and all features go in one array. That array is securely summed, with round id `"{task}|gbdt|t{tree}|d{depth}"`.
4. **Best split** (`_best_split`), at the coordinator, per node.
   - Cumulative sums over the bins give `G_L` and `H_L` for every threshold.
   - The gain formula is applied twice: once sending missing values left and once sending them right, so the model **learns a direction for missing values**.
   - Splits whose child would have Hessian below 20 are skipped, and so is the last bin (which would send everything left).
   - A node with no positive gain becomes a leaf with value `−η·G/(H + λ)`.
5. **Broadcast.** The chosen (feature, threshold bin, missing direction) is sent back. Each client moves its own rows to the left or right child; the coordinator never learns which rows went where.
6. **Final leaves.** Nodes still open at depth 5 become leaves. Their G and H come from one more small secure sum.
7. **Early stopping.** After each tree, each client's validation (log loss, rows) is securely summed. Training stops when the loss has not improved for 30 trees, and the model is cut back to the best tree. `RoundLog.truncate` drops the later rounds too.

**Why it is lossless.** The summed histograms are exactly the pooled histograms, up to the 2^-16 fixed-point rounding. Given the same bin edges, the federated model therefore picks the same splits and leaf values as a centralised histogram GBDT. `run_fl.py` checks this on every run. It trains `centralised_gbdt` with **the same class** on one pooled client with `secure=False` (plain sums), then records `max |PD_fed − PD_central|` and both tree counts in `lossless_check`.

**When splits can differ.** If two candidate splits have almost the same gain, the rounding can tip the choice the other way. Later trees then differ slightly, and individual PDs move by up to about 10⁻²; the AUC still matches to four decimals (Section 9). This happened on `car_loan`, `sme_lending`, `pk_cod_nonpayment` and `pk_order_failure`.

**Tree storage (`Tree`).** Flat arrays `feature`, `thr`, `miss_left`, `left`, `right`, `value`; a leaf has `feature = −1`. `leaf_of(B)` routes all rows at once in a vectorised loop. `gain_importance` counts how often each feature is used to split (reported as `fed_gbdt_split_share`).

### 6.3 What the lender gets without federation

For each client with at least 20 training defaults, `run_fl.py` trains `local_gbdt`, the same algorithm on that client's rows only. It scores the whole test set; `local_gbdt` in the results scores **each test row with its own lender's model**. `federation_gain_auc` is, per lender, the federated model's AUC minus the local model's AUC on that lender's test rows. It also reports how many lenders are better off.

### 6.4 The servable bundle (`FederatedModel`)

`FederatedModel(prep, gbdt, features, info)` bundles the shared preprocessor and the federated trees. `predict_proba(X)` runs `bin_matrix` and then the trees. `info` stores:

- the algorithm;
- the client names;
- `rounds_root`;
- the test AUC;
- the SHA-256 of the training data.

For the four products, `run_fl.py` saves the bundle to `app/models/federated/<use_case>_fed_gbdt.joblib` and records its SHA-256.

---

## 7. Auditable rounds (`ledger.py`)

A `RoundLog(task, algorithm)` is created for every federated run.

- `add_uploads(uploads)` hashes each client's masked upload (SHA-256). A tree round has several uploads per client, one per level, so the client's hash is chained across them: `h ← SHA-256(h ‖ SHA-256(upload))`.
- `commit(model_digest, **metrics)` closes a round and appends a record with these fields:

| Field | Contents |
|---|---|
| `task`, `algorithm`, `round` | which run and which round |
| `global_model_sha256` | digest of the model after this round; for trees, the newest tree's arrays; from `array_digest` |
| `prev_record_sha256` | hash of the previous record (`"0"*64` for the first) |
| `client_update_sha256` | one hash per client, of its masked uploads |
| `client_updates_root` | Merkle root over those hashes |
| `metrics` | e.g. `val_logloss` |
| `record_sha256` | SHA-256 of the canonical JSON of all the fields above |

  `canonical` sorts keys, rounds floats to 10 digits and maps NaN to null, so the hash is reproducible.
- `verify()` recomputes every record hash and every `prev_record_sha256` link. It returns `False` if any record was edited, removed or reordered.
- `root` is `merkle_root` over all `record_sha256` values. It uses SHA-256 with sorted pairs, and an unpaired node is promoted, the same tree shape as `apps/pipeline-crew/app/ledger/merkle.py`. This one 32-byte value stands for the whole training run.
- `write(path)` writes the log as JSON Lines to `models_fl/rounds/<task>_<algorithm>.jsonl`.

Example record (round 1 of `bnpl_fed_gbdt.jsonl`, hashes shortened):

```json
{"algorithm": "fed_gbdt", "round": 1, "global_model_sha256": "a6d73424…",
 "prev_record_sha256": "0000…0000", "client_update_sha256": ["9cf1d859…", "534341d2…", "ed123460…"],
 "client_updates_root": "5fb931b4…", "metrics": {"val_logloss": 0.275681}, "record_sha256": "1109ba53…"}
```

### 7.1 From round log to blockchain

1. **`write_registry`** (`run_fl.py`) collects one entry per task in `models_fl/fl_registry.json`, and the product entries in `app/models/federated/fl_registry.json`. An entry holds:
   - `task` and `use_case`;
   - `clients` and `client_names`;
   - `rounds`;
   - `rounds_merkle_root`;
   - `round_chain_verified` (the result of `verify()`);
   - `test_roc_auc` and `centralised_gbdt_roc_auc`;
   - `artifact_sha256` (the bundle) and `training_data_sha256`.
2. **AI Core `GET /federated`** (`registry.federated_view`) serves that registry. It adds a live `intact` flag: whether the bundle on disk still hashes to `artifact_sha256`.
3. **pipeline-crew `FederatedRegistrar.sync()`** fetches `/federated`. For every model not yet registered, keyed by (task, artifact hash, rounds root), it:
   - refuses an entry with `round_chain_verified = false`;
   - otherwise writes one audit event with type `FL_MODEL_PUBLISHED`, application id `federated-registry`, `payload_hash` = hash of (task, artifact hash, rounds root, data hash), and the metadata above.
4. The event enters the normal **audit hash chain** and is **anchored on-chain** with the next Merkle batch (`AuditLedger.sol`), like every other audit event.
5. `sync` is **idempotent**. Running it twice publishes nothing new, and a new training run (with a new rounds root) is a new publication. `start()` runs it in the background at service start-up, retrying with growing waits until AI Core is reachable.
6. Endpoints (internal token required): `GET /internal/federated`, the registry plus each model's audit event id, anchor transaction and batch id; and `POST /internal/federated/sync`.

As a result, nobody can later claim a different training history: any round can be proven against the anchored root, and changing, dropping or reordering a round changes the root.

### 7.2 Shadow scoring in live requests

`app/ml/inference.py` adds `"federatedShadow": federated_shadow(use_case, row)` to every ML response. `federated_shadow`:

- returns `None` if `FEDERATED_SHADOW=false`, if no bundle exists, or if the bundle does **not** match the registry hash; in that last case it logs a warning and turns shadow scoring off for that product;
- otherwise returns `{defaultProbability, algorithm, clients, roundsRoot, note: "shadow only: does not affect the score or decision"}`;
- never raises: any error is logged and the response carries `None`, so a shadow model can never break scoring.

Shadow mode lets the federated model be compared with the centralised one on live traffic before anyone relies on it.

---

## 8. Tests

`apps/ai-core/tests/test_federated.py`:

| Test | Checks |
|---|---|
| `test_secure_sum_is_exact_and_uploads_are_masked` | the secure total equals the plain sum, and a single upload is not the client's encoded values |
| `test_secure_sum_refuses_values_outside_the_fixed_point_range` | the overflow guard raises |
| `test_federated_gbdt_matches_centralised_on_the_same_bins` | same number of trees and PDs within 1e-4 of the centralised GBDT (lossless) |
| `test_fedavg_logistic_learns_signal` | FedAvg logistic regression reaches AUC > 0.7 on synthetic test data |
| `test_round_log_chains_and_detects_tampering` | `verify()` passes, then fails after a record is edited |
| `test_rdp_epsilon_falls_with_more_noise_and_rises_with_rounds` | the accountant behaves correctly |
| `test_shadow_is_absent_without_a_published_bundle` | no bundle means no shadow field and no error |

`apps/pipeline-crew/tests/test_ledger.py::test_federated_models_are_published_once_and_anchored` checks three things:

- publication happens once and is idempotent;
- the event is anchored;
- a new rounds root is a new publication, while an unverified round chain is refused.

Run them with:

```bash
cd apps/ai-core && python -m pytest tests/test_federated.py -q
cd apps/pipeline-crew && .venv/Scripts/python -m pytest tests/test_ledger.py -q
```

---

## 9. Running it, and the latest results

```bash
cd apps/ai-core
python -I scripts/federated/run_fl.py models_fl bnpl home_loan      # any subset of the seven tasks
bash models_fl/run_fl.sh                                            # all tasks, one at a time; skips tasks already done
python -I scripts/federated/report_fl.py models_fl ../../docs/ieee_report   # tables + figures for the IEEE report
```

Each run prints the client sizes and default rates, the AUC of every model, the lossless check and the run time.

Latest results: test ROC-AUC on each task's held-out test split.

| Task | Clients | Pooled GBDT | **Federated GBDT** | max \|ΔPD\| | Local only | Pooled LR | FedAvg LR | FedProx LR | Trees | Lenders better off | Time (s) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| bnpl | 3 | 0.7314 | **0.7314** | 1.4e-07 | 0.7312 | 0.7263 | 0.7261 | 0.7265 | 47 | 2/3 | 454 |
| car_loan | 8 | 0.6206 | **0.6206** | 5.0e-03 | 0.6286 | 0.6103 | 0.6102 | 0.6104 | 125 | 7/8 | 376 |
| home_loan | 4 | 0.6412 | **0.6412** | 3.5e-07 | 0.6410 | 0.6383 | 0.6383 | 0.6386 | 53 | 3/4 | 48 |
| sme_lending | 4 | 0.5958 | **0.5958** | 2.6e-03 | 0.6074 | 0.5899 | 0.5902 | 0.5872 | 70 | 2/4 | 477 |
| pk_credit_access | 4 | 0.8081 | **0.8081** | 1.4e-07 | 0.8095 | 0.7874 | 0.7805 | 0.7797 | 90 | 2/4 | 66 |
| pk_cod_nonpayment | 6 | 0.6864 | **0.6864** | 1.9e-02 | 0.6729 | 0.6574 | 0.6477 | 0.6483 | 397 | 6/6 | 1526 |
| pk_order_failure | 6 | 0.7685 | **0.7685** | 1.2e-02 | 0.7632 | 0.7332 | 0.7296 | 0.7293 | 400 | 5/6 | 1723 |

How to read the table:

- **Federated = pooled on all seven tasks.** The federated model reaches the same test AUC as a model trained on all the data in one place, without any lender sharing rows. Where max |ΔPD| is around 10⁻⁷, the trees are identical. Where it is around 10⁻³ to 10⁻², a near-tied split was resolved differently after rounding (Section 6.2).
- **"Local only"** scores each customer with its own lender's model. It can beat the shared model (car, SME, HIES) even when most lenders individually gain from federation. Each local model has learned its own lender's default rate, which helps when customers of different lenders are ranked together; the shared model does not know a customer's lender. Adding the lender as a feature, or personalised FL, would close this gap.
- **DP-FedAvg.** On BNPL, the AUC goes from 0.726 without noise to 0.724 at z = 0.5 (ε ≈ 141) and 0.612 at z = 5 (ε ≈ 7). With only 3 to 8 lenders, a strong guarantee costs a lot of accuracy. On the Pakistani e-commerce tasks the federated GBDT is close to or above the centralised stack (COD 0.686 vs 0.687; order failure 0.768 vs 0.761). Per-task values are in `fl_<task>.json` → `models.dp_fedavg_lr_z*` and `rounds.*.epsilon_client_level_delta1e-5`.

---

## 10. Deliberate simplifications: state these whenever results are reported

| Simplification | Status, and what a deployment needs |
|---|---|
| Clients are simulated in one process | A deployment runs each client inside its institution, for example in the provider containers. The protocol is unchanged |
| The pairwise mask seeds are derived from the round id and pair, not agreed between clients | A deployment needs Diffie-Hellman key agreement between clients, as in Bonawitz et al. |
| No dropout recovery: every client must report every round | Bonawitz-style secret sharing of the seeds is needed if clients can drop out |
| The category vocabulary (which levels exist) is shared in the clear | Only the counts are secret. Hashing or a pre-agreed vocabulary would hide the levels |
| Bin edges are the row-weighted average of client quantiles | This is the only approximation. The trees are lossless *given* the edges |
| DP is client-level, with every client taking part every round | With few clients, a meaningful ε costs much accuracy. Record-level DP or more participants would help |
| The FedAvg step size and local epochs were fixed after a pilot on HIES | The same settings are used for all tasks |
| The partitions are natural boundaries in foreign loan books | They show how the *method* behaves, not Pakistani performance. That needs a pilot with partner lenders under an SBP sandbox, with legal review of data-protection and outsourcing rules |

### Threats and the defences in place

| Threat | Defence |
|---|---|
| Reconstructing customer records from updates | Secure aggregation, so only totals are seen; optional DP |
| Membership inference on the final model | DP-FedAvg; the platform releases only scores and reason codes |
| A participant poisoning the model | Norm clipping (DP mode); every masked upload is hashed into the round log, so its sender is accountable. Robust aggregation is future work |
| The coordinator rewriting training history | Hash-chained round log, a Merkle root in the audit chain, anchored on the blockchain |
| A model file swapped after publication | A live hash check (`intact`); shadow scoring switches off on a mismatch |

---

## 11. Key references

- McMahan et al., *Communication-Efficient Learning of Deep Networks from Decentralized Data*, AISTATS 2017 (FedAvg).
- Li et al., *Federated Optimization in Heterogeneous Networks*, MLSys 2020 (FedProx).
- Bonawitz et al., *Practical Secure Aggregation for Privacy-Preserving Machine Learning*, ACM CCS 2017.
- McMahan et al., *Learning Differentially Private Recurrent Language Models*, ICLR 2018 (DP-FedAvg).
- Mironov, *Rényi Differential Privacy*, IEEE CSF 2017.
- Cheng et al., *SecureBoost: A Lossless Federated Learning Framework*, IEEE Intelligent Systems 36(6), 2021.
- Chen and Guestrin, *XGBoost: A Scalable Tree Boosting System*, KDD 2016.
- Yang et al., *Federated Machine Learning: Concept and Applications*, ACM TIST 10(2), 2019.
- Kairouz et al., *Advances and Open Problems in Federated Learning*, Foundations and Trends in ML 14(1–2), 2021.
