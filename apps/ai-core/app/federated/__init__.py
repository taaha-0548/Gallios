"""Horizontal federated learning for the Gallios credit models (docs/FEDERATED_LEARNING_IMPLEMENTATION.md).

Each participating institution (a bank, an MFB, a merchant) is a :class:`~app.federated.core.Client` that keeps its rows;
only aggregated statistics, model updates and gradient histograms leave it, and those are summed under pairwise-mask secure
aggregation (:mod:`app.federated.secure`), so the server sees only totals. Every round is hashed into a Merkle-rooted round
log (:mod:`app.federated.ledger`) that pipeline-crew anchors on-chain as an ``FL_MODEL_PUBLISHED`` audit event.
"""
