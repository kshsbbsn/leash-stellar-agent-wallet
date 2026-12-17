import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../src/policy.js";

const NOW = 1_800_000_000;
const policy = {
  dailyBudgetUsd: 5,
  perTxCapUsd: 3,
  allowlist: ["GMERCHANT"],
  expiresAtSec: NOW + 3600,
  maxPriceAgeSec: 900,
  maxDeviationBps: 500,
};
const price = { xlmUsd: 0.12, referenceUsd: 0.12, timestampSec: NOW - 60 };
const req = (destination, amountXlm) => ({ destination, amountXlm });

test("approves allowlisted payment inside cap and budget", () => {
  const d = evaluate({ policy, spentTodayUsd: 0, request: req("GMERCHANT", 10), price, nowSec: NOW });
  assert.equal(d.approved, true);
  assert.equal(d.amountUsd, 1.2);
});

test("rejects non-allowlisted destination", () => {
  const d = evaluate({ policy, spentTodayUsd: 0, request: req("GSTRANGER", 5), price, nowSec: NOW });
  assert.equal(d.approved, false);
  assert.match(d.reasons.join(" "), /allowlist/);
});

test("rejects over per-transaction cap", () => {
  const d = evaluate({ policy, spentTodayUsd: 0, request: req("GMERCHANT", 100), price, nowSec: NOW });
  assert.equal(d.approved, false);
  assert.match(d.reasons.join(" "), /per-transaction cap/);
});

test("rejects when daily budget would be exceeded", () => {
  const d = evaluate({ policy, spentTodayUsd: 4.5, request: req("GMERCHANT", 10), price, nowSec: NOW });
  assert.equal(d.approved, false);
  assert.match(d.reasons.join(" "), /daily budget/);
});

test("rejects expired policy", () => {
  const d = evaluate({ policy, spentTodayUsd: 0, request: req("GMERCHANT", 1), price, nowSec: NOW + 7200 });
  assert.equal(d.approved, false);
  assert.match(d.reasons.join(" "), /expired/);
});

test("rejects stale oracle price", () => {
  const stale = { ...price, timestampSec: NOW - 5000 };
  const d = evaluate({ policy, spentTodayUsd: 0, request: req("GMERCHANT", 1), price: stale, nowSec: NOW });
  assert.equal(d.approved, false);
  assert.match(d.reasons.join(" "), /stale/);
});

test("rejects oracle price far from 1h-ago reference price", () => {
  const jumping = { xlmUsd: 0.2, referenceUsd: 0.12, timestampSec: NOW - 60 };
  const d = evaluate({ policy, spentTodayUsd: 0, request: req("GMERCHANT", 1), price: jumping, nowSec: NOW });
  assert.equal(d.approved, false);
  assert.match(d.reasons.join(" "), /deviates/);
});
