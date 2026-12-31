"""Federated algorithms: shared preprocessing, FedAvg / FedProx / DP-FedAvg logistic regression, and a federated
histogram gradient-boosted tree model (horizontal SecureBoost-style).

Every quantity that crosses an institution boundary goes through :func:`app.federated.secure.secure_sum`:

* preprocessing: per-feature counts, sums, sums of squares, per-feature quantile sketches, category counts;
* logistic regression: n_k-weighted model parameters (FedAvg/FedProx), or clipped deltas plus Gaussian noise (DP);
* boosted trees: per-node, per-feature, per-bin sums of gradients and hessians (one secure sum per tree level) and the
  validation loss used for early stopping.

Given the same bin edges, the federated tree model is *lossless*: the summed histograms equal the pooled histograms (up to
2^-16 fixed-point rounding), so it builds the same trees a centralised histogram GBDT would. The only approximation is the
bin edges, taken as the n-weighted average of the clients' quantile sketches.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

import numpy as np
import pandas as pd

from app.federated.ledger import RoundLog, array_digest
from app.federated.secure import clip, rdp_epsilon, secure_sum

N_BINS = 32
RARE_SHARE = 0.005


def _text(s: pd.Series) -> bool:
    return not pd.api.types.is_numeric_dtype(s)


@dataclass
class Client:
    name: str
    X: pd.DataFrame
    y: np.ndarray
    val_mask: np.ndarray  # rows the client holds back for federated early stopping

    @property
    def n(self) -> int:
        return len(self.y)


# ---------------------------------------------------------------- preprocessing

@dataclass
class FedPreprocessor:
    numeric: list[str] = field(default_factory=list)
    categorical: list[str] = field(default_factory=list)
    mean: np.ndarray | None = None
    std: np.ndarray | None = None
    has_missing: np.ndarray | None = None
    edges: list[np.ndarray] = field(default_factory=list)
    levels: dict[str, list[str]] = field(default_factory=dict)

    def fit(self, clients: list[Client], features: list[str], tag: str = "prep") -> "FedPreprocessor":
        ref = clients[0].X
        self.categorical = [f for f in features if _text(ref[f])]
        self.numeric = [f for f in features if f not in self.categorical]
        q = np.linspace(0, 1, N_BINS + 1)[1:-1]
        stats, sketches = [], []
        for c in clients:
            v = c.X[self.numeric].to_numpy(dtype=float)
            ok = ~np.isnan(v)
            z = np.where(ok, v, 0.0)
            stats.append(np.concatenate([ok.sum(0), z.sum(0), (z ** 2).sum(0), (~ok).sum(0)]))
            sk = np.zeros((len(self.numeric), len(q) + 1))
            for j in range(len(self.numeric)):
                col = v[ok[:, j], j]
                if len(col):
                    sk[j, :-1] = np.quantile(col, q) * len(col)
                    sk[j, -1] = len(col)
            sketches.append(sk)
        tot, _ = secure_sum(stats, f"{tag}|moments")
        p = len(self.numeric)
        cnt, s1, s2, miss = tot[:p], tot[p:2 * p], tot[2 * p:3 * p], tot[3 * p:]
        self.mean = s1 / np.maximum(cnt, 1)
        self.std = np.sqrt(np.maximum(s2 / np.maximum(cnt, 1) - self.mean ** 2, 1e-12))
        self.has_missing = miss > 0
        sk_tot, _ = secure_sum(sketches, f"{tag}|sketch")
        self.edges = [np.unique(sk_tot[j, :-1] / max(sk_tot[j, -1], 1)) for j in range(p)]
        # category vocabulary: each client reveals which levels it has (not how many); counts are securely summed
        for f in self.categorical:
            vocab = sorted(set().union(*[set(c.X[f].dropna().astype(str)) for c in clients]))
            counts, _ = secure_sum([c.X[f].astype(str).value_counts().reindex(vocab, fill_value=0).to_numpy(float) for c in clients], f"{tag}|cat|{f}")
            keep = [lv for lv, k in zip(vocab, counts) if k >= RARE_SHARE * counts.sum()]
            self.levels[f] = keep
        return self

    def _onehot(self, X: pd.DataFrame) -> np.ndarray:
        blocks = []
        for f in self.categorical:
            s = X[f].astype(str)
            blocks.append(np.stack([(s == lv).to_numpy(float) for lv in self.levels[f]], 1) if self.levels[f] else np.zeros((len(X), 0)))
        return np.concatenate(blocks, 1) if blocks else np.zeros((len(X), 0))

    def lr_matrix(self, X: pd.DataFrame) -> np.ndarray:
        v = X[self.numeric].to_numpy(dtype=float)
        miss = np.isnan(v)
        z = np.clip(np.where(miss, 0.0, (v - self.mean) / self.std), -5, 5)
        return np.concatenate([z, miss[:, self.has_missing].astype(float), self._onehot(X)], 1)

    def lr_names(self) -> list[str]:
        return (self.numeric + [f"{f}_missing" for f, m in zip(self.numeric, self.has_missing) if m]
                + [f"{f}={lv}" for f in self.categorical for lv in self.levels[f]])

    def bin_matrix(self, X: pd.DataFrame) -> np.ndarray:
        """uint8 bins: numeric -> 0..len(edges), missing -> MISSING; one-hot categoricals -> 0/1."""
        v = X[self.numeric].to_numpy(dtype=float)
        cols = []
        for j in range(len(self.numeric)):
            b = np.searchsorted(self.edges[j], v[:, j], side="right").astype(np.uint8)
            b[np.isnan(v[:, j])] = MISSING
            cols.append(b)
        oh = self._onehot(X).astype(np.uint8)
        return np.concatenate([np.stack(cols, 1) if cols else np.zeros((len(X), 0), np.uint8), oh], 1)

    def bin_names(self) -> list[str]:
        return self.numeric + [f"{f}={lv}" for f in self.categorical for lv in self.levels[f]]


MISSING = N_BINS + 1  # bin index reserved for missing values (numeric bins use 0..N_BINS)
NB = N_BINS + 2


def _sigmoid(z):
    return 1.0 / (1.0 + np.exp(-np.clip(z, -35, 35)))


def _logloss(y, p):
    p = np.clip(p, 1e-12, 1 - 1e-12)
    return float(-(y * np.log(p) + (1 - y) * np.log(1 - p)).sum())


# ---------------------------------------------------------------- logistic regression

@dataclass
class FedLogistic:
    algorithm: str = "fedavg"        # fedavg | fedprox | dp_fedavg | centralised
    rounds: int = 40
    local_epochs: int = 2
    batch: int = 512
    lr: float = 0.2
    l2: float = 1e-4
    mu: float = 0.1                   # FedProx proximal weight
    clip_norm: float = 0.3            # DP: L2 clip of each client's delta
    noise_multiplier: float = 0.0     # DP: z
    seed: int = 42
    w: np.ndarray | None = None
    history: list[dict[str, float]] = field(default_factory=list)
    epsilon: float | None = None

    def _local(self, X, y, w0, rng):
        w = w0.copy()
        n = len(y)
        for _ in range(self.local_epochs):
            for idx in np.array_split(rng.permutation(n), max(1, n // self.batch)):
                xb, yb = X[idx], y[idx]
                p = _sigmoid(xb @ w[1:] + w[0])
                g = np.concatenate([[np.mean(p - yb)], xb.T @ (p - yb) / len(yb) + self.l2 * w[1:]])
                if self.algorithm == "fedprox":
                    g = g + self.mu * (w - w0)
                w -= self.lr * g
        return w

    def fit(self, mats: list[tuple[np.ndarray, np.ndarray, np.ndarray]], log: RoundLog | None = None):
        """mats: per client (X, y, val_mask). Training uses the non-validation rows."""
        rng = np.random.default_rng(self.seed)
        d = mats[0][0].shape[1]
        rate, _ = secure_sum([np.array([y[~v].sum(), (~v).sum()], float) for _, y, v in mats], "lr|prior")
        self.w = np.zeros(d + 1)
        self.w[0] = np.log(rate[0] / (rate[1] - rate[0]))
        k = len(mats)
        for r in range(self.rounds):
            rid = f"lr|{self.algorithm}|{r}"
            locals_ = [self._local(X[~v], y[~v], self.w, rng) for X, y, v in mats]
            if self.algorithm == "dp_fedavg":
                deltas = [clip(wk - self.w, self.clip_norm) for wk in locals_]
                tot, uploads = secure_sum(deltas, rid)
                noise = rng.normal(0, self.noise_multiplier * self.clip_norm, size=tot.shape)
                self.w = self.w + (tot + noise) / k
            else:
                ns = [float((~v).sum()) for _, _, v in mats]
                tot, uploads = secure_sum([n * wk for n, wk in zip(ns, locals_)] + [], rid)
                self.w = tot / sum(ns)
            vl, _ = secure_sum([np.array([_logloss(y[v], self.predict_matrix(X[v])), v.sum()]) for X, y, v in mats], rid + "|val")
            self.history.append({"round": r + 1, "val_logloss": vl[0] / vl[1]})
            if log is not None:
                log.add_uploads(uploads)
                log.commit(array_digest([self.w]), val_logloss=round(vl[0] / vl[1], 6))
        if self.algorithm == "dp_fedavg":
            self.epsilon = rdp_epsilon(self.noise_multiplier, self.rounds)
        return self

    def predict_matrix(self, X):
        return _sigmoid(X @ self.w[1:] + self.w[0])


# ---------------------------------------------------------------- histogram gradient boosting

@dataclass
class Tree:
    feature: list[int] = field(default_factory=list)
    thr: list[int] = field(default_factory=list)
    miss_left: list[bool] = field(default_factory=list)
    left: list[int] = field(default_factory=list)
    right: list[int] = field(default_factory=list)
    value: list[float] = field(default_factory=list)

    def add(self) -> int:
        for a, v in ((self.feature, -1), (self.thr, 0), (self.miss_left, False), (self.left, -1), (self.right, -1), (self.value, 0.0)):
            a.append(v)
        return len(self.value) - 1

    def arrays(self):
        return (np.array(self.feature, np.int32), np.array(self.thr, np.int32), np.array(self.miss_left, bool),
                np.array(self.left, np.int32), np.array(self.right, np.int32), np.array(self.value, np.float64))

    def leaf_of(self, B: np.ndarray) -> np.ndarray:
        f, t, ml, lc, rc, _ = self.arrays()
        node = np.zeros(len(B), np.int32)
        while True:
            internal = f[node] >= 0
            if not internal.any():
                return node
            i = np.where(internal)[0]
            nd = node[i]
            b = B[i, f[nd]].astype(np.int32)
            go_left = np.where(b == MISSING, ml[nd], b <= t[nd])
            node[i] = np.where(go_left, lc[nd], rc[nd])

    def predict(self, B: np.ndarray) -> np.ndarray:
        return np.array(self.value)[self.leaf_of(B)]


@dataclass
class FedHistGBDT:
    max_trees: int = 400
    max_depth: int = 5
    learning_rate: float = 0.1
    reg_lambda: float = 1.0
    min_child_weight: float = 20.0
    gamma: float = 0.0
    patience: int = 30
    secure: bool = True
    base: float = 0.0
    trees: list[Tree] = field(default_factory=list)
    history: list[dict[str, float]] = field(default_factory=list)
    best_iteration: int = 0
    n_features: int = 0

    def _sum(self, arrays, rid, log):
        if self.secure:
            tot, uploads = secure_sum(arrays, rid)
            if log is not None:
                log.add_uploads(uploads)
            return tot
        return np.sum(arrays, axis=0)

    def _best_split(self, G, H):
        """G, H: (F, NB) for one node. Returns (gain, feature, threshold bin, missing_left)."""
        Gm, Hm = G[:, MISSING], H[:, MISSING]
        cg, ch = np.cumsum(G[:, :MISSING], 1), np.cumsum(H[:, :MISSING], 1)
        Gt, Ht = cg[:, -1] + Gm, ch[:, -1] + Hm
        parent = Gt[0] ** 2 / (Ht[0] + self.reg_lambda)
        best = (0.0, -1, 0, False)
        for miss_left in (False, True):
            GL = cg + (Gm[:, None] if miss_left else 0)
            HL = ch + (Hm[:, None] if miss_left else 0)
            GR, HR = Gt[:, None] - GL, Ht[:, None] - HL
            gain = GL ** 2 / (HL + self.reg_lambda) + GR ** 2 / (HR + self.reg_lambda) - parent - self.gamma
            gain[(HL < self.min_child_weight) | (HR < self.min_child_weight)] = -np.inf
            gain[:, -1] = -np.inf  # threshold at the last bin sends everything left
            j = np.unravel_index(np.argmax(gain), gain.shape)
            if gain[j] > best[0]:
                best = (float(gain[j]), int(j[0]), int(j[1]), miss_left)
        return best

    def fit(self, bins: list[tuple[np.ndarray, np.ndarray, np.ndarray]], log: RoundLog | None = None, tag: str = "gbdt"):
        """bins: per client (B uint8 matrix, y, val_mask)."""
        F = bins[0][0].shape[1]
        self.n_features = F
        offs = (np.arange(F, dtype=np.int64) * NB)[None, :]
        tr = [(B[~v], y[~v], (B[~v].astype(np.int64) + offs)) for B, y, v in bins]
        va = [(B[v], y[v]) for B, y, v in bins]
        prior = self._sum([np.array([y.sum(), len(y)], float) for _, y, _ in tr], f"{tag}|prior", None)
        self.base = float(np.log(prior[0] / (prior[1] - prior[0])))
        raw = [np.full(len(y), self.base) for _, y, _ in tr]
        raw_va = [np.full(len(y), self.base) for _, y in va]
        best, best_loss, stale = 0, np.inf, 0
        for t in range(self.max_trees):
            g = [_sigmoid(r) - y for r, (_, y, _) in zip(raw, tr)]
            h = [np.maximum(_sigmoid(r) * (1 - _sigmoid(r)), 1e-12) for r in raw]
            tree = Tree()
            root = tree.add()
            node_of = [np.zeros(len(y), np.int32) for _, y, _ in tr]
            frontier = [root]
            for depth in range(self.max_depth):
                if not frontier:
                    break
                pos = {nd: i for i, nd in enumerate(frontier)}
                lookup = np.full(len(tree.value), -1, np.int64)
                lookup[frontier] = np.arange(len(frontier))
                A = len(frontier)
                hists = []
                for (B, y, flat), nodes, gk, hk in zip(tr, node_of, g, h):
                    loc = lookup[nodes]
                    sel = loc >= 0
                    idx = (loc[sel][:, None] * (F * NB) + flat[sel]).ravel()
                    size = A * F * NB
                    hg = np.bincount(idx, weights=np.repeat(gk[sel], F), minlength=size)
                    hh = np.bincount(idx, weights=np.repeat(hk[sel], F), minlength=size)
                    hists.append(np.concatenate([hg, hh]))
                tot = self._sum(hists, f"{tag}|t{t}|d{depth}", log)
                Gs, Hs = tot[:A * F * NB].reshape(A, F, NB), tot[A * F * NB:].reshape(A, F, NB)
                nxt = []
                for nd in frontier:
                    a = pos[nd]
                    G, H = Gs[a], Hs[a]
                    gtot, htot = G[0].sum(), H[0].sum()
                    gain, f, thr, ml = self._best_split(G, H) if depth < self.max_depth else (0, -1, 0, False)
                    if f < 0:
                        tree.value[nd] = -self.learning_rate * gtot / (htot + self.reg_lambda)
                        continue
                    lc, rc = tree.add(), tree.add()
                    tree.feature[nd], tree.thr[nd], tree.miss_left[nd], tree.left[nd], tree.right[nd] = f, thr, ml, lc, rc
                    nxt += [lc, rc]
                    # broadcast the split: each client routes its own rows
                    for (B, _, _), nodes in zip(tr, node_of):
                        here = nodes == nd
                        b = B[here, f].astype(np.int32)
                        go_left = np.where(b == MISSING, ml, b <= thr)
                        nodes[here] = np.where(go_left, lc, rc)
                frontier = nxt
            # nodes still on the frontier after max depth become leaves: one more histogram-free secure sum of G, H
            if frontier:
                sums = []
                for nodes, gk, hk in zip(node_of, g, h):
                    sums.append(np.concatenate([[gk[nodes == nd].sum() for nd in frontier], [hk[nodes == nd].sum() for nd in frontier]]))
                tot = self._sum(sums, f"{tag}|t{t}|leaves", log)
                A = len(frontier)
                for i, nd in enumerate(frontier):
                    tree.value[nd] = -self.learning_rate * tot[i] / (tot[A + i] + self.reg_lambda)
            self.trees.append(tree)
            for k, (B, _, _) in enumerate(tr):
                raw[k] += tree.predict(B)
            for k, (B, _) in enumerate(va):
                raw_va[k] += tree.predict(B)
            vl = self._sum([np.array([_logloss(y, _sigmoid(r)), len(y)]) for (_, y), r in zip(va, raw_va)], f"{tag}|t{t}|val", None)
            loss = vl[0] / vl[1]
            self.history.append({"tree": t + 1, "val_logloss": loss})
            if log is not None:
                log.commit(array_digest([a for tr_ in self.trees[-1:] for a in tr_.arrays()]), val_logloss=round(loss, 6))
            if loss < best_loss - 1e-6:
                best, best_loss, stale = t + 1, loss, 0
            else:
                stale += 1
                if stale >= self.patience:
                    break
        self.best_iteration = best
        self.trees = self.trees[:best]
        if log is not None:
            log.truncate(best)
        return self

    def raw_bins(self, B: np.ndarray) -> np.ndarray:
        out = np.full(len(B), self.base)
        for tr in self.trees:
            out += tr.predict(B)
        return out

    def predict_bins(self, B: np.ndarray) -> np.ndarray:
        return _sigmoid(self.raw_bins(B))

    def gain_importance(self) -> np.ndarray:
        imp = np.zeros(self.n_features)
        for tr in self.trees:
            for f in tr.feature:
                if f >= 0:
                    imp[f] += 1
        return imp / max(imp.sum(), 1)


# ---------------------------------------------------------------- servable bundle

@dataclass
class FederatedModel:
    """What a federated run publishes: the shared preprocessor plus the federated tree model."""
    prep: FedPreprocessor
    gbdt: FedHistGBDT
    features: list[str]
    info: dict[str, Any] = field(default_factory=dict)

    def predict_proba(self, X: pd.DataFrame) -> np.ndarray:
        return self.gbdt.predict_bins(self.prep.bin_matrix(X[self.features]))


def make_clients(df: pd.DataFrame, features: list[str], partition: Callable[[pd.DataFrame], pd.Series],
                 val_share: float = 0.1, seed: int = 42) -> list[Client]:
    rng = np.random.default_rng(seed)
    part = partition(df)
    clients = []
    for name in sorted(part.dropna().unique()):
        sub = df[part == name]
        clients.append(Client(str(name), sub[features].reset_index(drop=True), sub["target_default"].to_numpy(float),
                              rng.random(len(sub)) < val_share))
    return clients
