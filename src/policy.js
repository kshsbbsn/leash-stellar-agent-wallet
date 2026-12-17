// Leash policy engine — pure, deterministic, unit-tested.
// A policy describes what an AI agent is allowed to spend from a Stellar
// vault account. The policy signer only co-signs when evaluate() approves.

export function evaluate({ policy, spentTodayUsd, request, price, nowSec }) {
  const reasons = [];
  const { destination, amountXlm } = request;

  if (!policy.allowlist.includes(destination)) {
    reasons.push(`destination ${destination} is not on the merchant allowlist`);
  }
  if (nowSec > policy.expiresAtSec) {
    reasons.push("policy has expired");
  }
  if (!(amountXlm > 0)) {
    reasons.push("amount must be positive");
  }

  // Price guard: never price a budget with a stale or jumping oracle.
  const priceAgeSec = nowSec - price.timestampSec;
  if (priceAgeSec > policy.maxPriceAgeSec) {
    reasons.push(`oracle price is stale (${priceAgeSec}s > ${policy.maxPriceAgeSec}s)`);
  }
  if (price.referenceUsd > 0) {
    const deviationBps = Math.abs(price.xlmUsd - price.referenceUsd) / price.referenceUsd * 10_000;
    if (deviationBps > policy.maxDeviationBps) {
      reasons.push(
        `oracle price deviates ${deviationBps.toFixed(0)}bps from 1h-ago reference price ` +
        `(limit ${policy.maxDeviationBps}bps) — refusing to price the budget`,
      );
    }
  }

  const amountUsd = amountXlm * price.xlmUsd;
  if (amountUsd > policy.perTxCapUsd) {
    reasons.push(`$${amountUsd.toFixed(2)} exceeds per-transaction cap $${policy.perTxCapUsd}`);
  }
  if (spentTodayUsd + amountUsd > policy.dailyBudgetUsd) {
    reasons.push(
      `$${amountUsd.toFixed(2)} would exceed daily budget ` +
      `$${policy.dailyBudgetUsd} (already spent $${spentTodayUsd.toFixed(2)})`,
    );
  }

  return { approved: reasons.length === 0, reasons, amountUsd };
}

export function receiptHashInput({ policy, request, decision, price, nowSec }) {
  // Canonical string hashed into the payment memo / rejection anchor.
  return JSON.stringify({
    v: 1,
    destination: request.destination,
    amountXlm: request.amountXlm,
    amountUsd: Number(decision.amountUsd.toFixed(6)),
    approved: decision.approved,
    reasons: decision.reasons,
    dailyBudgetUsd: policy.dailyBudgetUsd,
    perTxCapUsd: policy.perTxCapUsd,
    xlmUsd: price.xlmUsd,
    oracleTimestampSec: price.timestampSec,
    decidedAtSec: nowSec,
  });
}
