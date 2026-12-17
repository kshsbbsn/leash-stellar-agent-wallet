// Leash vault: a Stellar account whose medium threshold (payments) needs
// agent (weight 1) + policy signer (weight 1). The owner key has weight 2,
// so the owner alone can always recover funds. The agent alone can never pay.
import * as StellarSdk from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";

export const HORIZON = "https://horizon-testnet.stellar.org";
export const RPC = "https://soroban-testnet.stellar.org";

export function sha256Hex(text) {
  return createHash("sha256").update(text).digest("hex");
}

export async function fundWithFriendbot(horizon, publicKey) {
  const res = await horizon.friendbot(publicKey).call();
  return res.hash;
}

/** Turn a fresh account into a Leash vault. Signed by the owner (master) key. */
export async function setupVault(horizon, { owner, agent, policySigner }) {
  const account = await horizon.loadAccount(owner.publicKey());
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(StellarSdk.Operation.setOptions({
      signer: { ed25519PublicKey: agent.publicKey(), weight: 1 },
    }))
    .addOperation(StellarSdk.Operation.setOptions({
      signer: { ed25519PublicKey: policySigner.publicKey(), weight: 1 },
    }))
    .addOperation(StellarSdk.Operation.setOptions({
      masterWeight: 2,
      lowThreshold: 1,
      medThreshold: 2,
      highThreshold: 2,
    }))
    .setTimeout(60)
    .build();
  tx.sign(owner);
  const res = await horizon.submitTransaction(tx);
  return res.hash;
}

/** Build a payment from the vault; memo carries the policy receipt hash. */
export async function buildPayment(horizon, { vaultPublicKey, destination, amountXlm, receipt }) {
  const account = await horizon.loadAccount(vaultPublicKey);
  return new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(StellarSdk.Operation.payment({
      destination,
      asset: StellarSdk.Asset.native(),
      amount: String(amountXlm),
    }))
    .addMemo(StellarSdk.Memo.hash(sha256Hex(receipt)))
    .setTimeout(60)
    .build();
}

/** Anchor a rejected decision on-chain from the policy account (audit trail). */
export async function anchorRejection(horizon, { policySigner, receipt }) {
  const account = await horizon.loadAccount(policySigner.publicKey());
  const digest = sha256Hex(receipt);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(StellarSdk.Operation.manageData({
      name: `leash:rej:${digest.slice(0, 16)}`,
      value: digest,
    }))
    .setTimeout(60)
    .build();
  tx.sign(policySigner);
  const res = await horizon.submitTransaction(tx);
  return res.hash;
}
