// Leash end-to-end demo on Stellar testnet. One command: npm run demo
// Creates fresh testnet accounts (friendbot, free), builds a policy-guarded
// vault, then proves: agent alone cannot pay, policy-approved payment lands,
// allowlist and budget violations are refused and anchored on-chain.
import * as StellarSdk from "@stellar/stellar-sdk";
import { writeFileSync } from "node:fs";
import { evaluate, receiptHashInput } from "./policy.js";
import { fetchXlmPrice } from "./oracle.js";
import { HORIZON, RPC, fundWithFriendbot, setupVault, buildPayment, anchorRejection } from "./wallet.js";

const horizon = new StellarSdk.Horizon.Server(HORIZON);
const rpc = new StellarSdk.rpc.Server(RPC);
const log = (...a) => console.log(...a);
const explorer = (hash) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

const owner = StellarSdk.Keypair.random();       // vault master key, weight 2
const agent = StellarSdk.Keypair.random();       // AI agent signer, weight 1
const policySigner = StellarSdk.Keypair.random();// Leash policy signer, weight 1
const merchant = StellarSdk.Keypair.random();    // allowlisted merchant
const stranger = StellarSdk.Keypair.random();    // not allowlisted

const out = {
  network: "Stellar testnet",
  accounts: {
    vault: owner.publicKey(),
    agent: agent.publicKey(),
    policySigner: policySigner.publicKey(),
    merchant: merchant.publicKey(),
    stranger: stranger.publicKey(),
  },
  transactions: {},
  decisions: [],
};

log("== Leash demo (Stellar testnet) ==");
for (const [name, kp] of Object.entries({ owner, agent, policySigner, merchant, stranger })) {
  out.transactions[`friendbot_${name}`] = await fundWithFriendbot(horizon, kp.publicKey());
  log(`funded ${name}: ${kp.publicKey()}`);
}

out.transactions.setupVault = await setupVault(horizon, { owner, agent, policySigner });
log(`vault ready (agent+policy = 2 = medium threshold): ${explorer(out.transactions.setupVault)}`);

const policy = {
  dailyBudgetUsd: 5,
  perTxCapUsd: 3,
  allowlist: [merchant.publicKey()],
  expiresAtSec: Math.floor(Date.now() / 1000) + 30 * 24 * 3600,
  maxPriceAgeSec: 900,
  maxDeviationBps: 500,
};
out.policy = policy;

const price = await fetchXlmPrice(rpc, await rpc.getAccount(policySigner.publicKey()));
out.price = price;
log(`oracle: XLM = $${price.xlmUsd.toFixed(4)} (1h-ago reference price $${price.referenceUsd.toFixed(4)}, age ${Math.floor(Date.now()/1000) - price.timestampSec}s)`);

let spentTodayUsd = 0;

async function attempt(label, request) {
  const nowSec = Math.floor(Date.now() / 1000);
  const decision = evaluate({ policy, spentTodayUsd, request, price, nowSec });
  const receipt = receiptHashInput({ policy, request, decision, price, nowSec });
  log(`\n-- ${label}: ${request.amountXlm} XLM -> ${request.destination.slice(0, 8)}... ($${decision.amountUsd.toFixed(2)})`);
  if (decision.approved) {
    const tx = await buildPayment(horizon, {
      vaultPublicKey: owner.publicKey(), ...request, receipt,
    });
    tx.sign(agent);        // agent proposes
    tx.sign(policySigner); // policy co-signs only because evaluate() approved
    const res = await horizon.submitTransaction(tx);
    spentTodayUsd += decision.amountUsd;
    log(`APPROVED + paid: ${explorer(res.hash)}`);
    out.decisions.push({ label, ...request, amountUsd: decision.amountUsd, approved: true, txHash: res.hash });
    return res.hash;
  }
  log(`REJECTED: ${decision.reasons.join("; ")}`);
  const hash = await anchorRejection(horizon, { policySigner, receipt });
  log(`rejection anchored on-chain: ${explorer(hash)}`);
  out.decisions.push({ label, ...request, amountUsd: decision.amountUsd, approved: false, reasons: decision.reasons, txHash: hash });
  return hash;
}

// 1. Agent tries to pay alone (no policy co-signature) — must fail on-chain.
log("\n-- agent alone tries to pay merchant 10 XLM (no policy signature)");
try {
  const tx = await buildPayment(horizon, {
    vaultPublicKey: owner.publicKey(),
    destination: merchant.publicKey(),
    amountXlm: 10,
    receipt: "agent-alone-attempt",
  });
  tx.sign(agent);
  await horizon.submitTransaction(tx);
  log("UNEXPECTED: agent-alone payment succeeded!");
  out.agentAlone = "succeeded (BUG)";
} catch (e) {
  const codes = e.response?.data?.extras?.result_codes;
  log(`blocked on-chain as designed: ${JSON.stringify(codes)}`);
  out.agentAlone = `blocked: ${JSON.stringify(codes)}`;
}

// 2. Approved: within allowlist, cap, and daily budget.
await attempt("approved merchant payment", { destination: merchant.publicKey(), amountXlm: 10 });

// 3. Rejected: destination not allowlisted.
await attempt("stranger payment", { destination: stranger.publicKey(), amountXlm: 5 });

// 4. Rejected: exceeds per-tx cap and remaining daily budget.
await attempt("over-budget payment", { destination: merchant.publicKey(), amountXlm: 100 });

out.spentTodayUsd = spentTodayUsd;
writeFileSync(new URL("../demo-output.json", import.meta.url), JSON.stringify(out, null, 2));
log(`\nspent today: $${spentTodayUsd.toFixed(2)} of $${policy.dailyBudgetUsd} budget`);
log("wrote demo-output.json");
