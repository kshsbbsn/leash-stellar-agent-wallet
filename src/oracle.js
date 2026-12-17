// Reflector SEP-40 oracle reads on Stellar testnet (free simulations).
import * as StellarSdk from "@stellar/stellar-sdk";

// Reflector "Pulse" CEX/DEX feed, testnet.
export const REFLECTOR_CEX_TESTNET =
  "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const DECIMALS = 14;

function otherAsset(symbol) {
  return StellarSdk.xdr.ScVal.scvVec([
    StellarSdk.xdr.ScVal.scvSymbol("Other"),
    StellarSdk.xdr.ScVal.scvSymbol(symbol),
  ]);
}

async function simulate(rpc, sourceAccount, contractId, method, args) {
  const contract = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(sourceAccount, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: StellarSdk.Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
  const result = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(result)) {
    throw new Error(`oracle simulation failed: ${result.error}`);
  }
  return StellarSdk.scValToNative(result.result.retval);
}

/** Latest XLM/USD from Reflector, plus 1h-ago reference price for the deviation guard. */
export async function fetchXlmPrice(rpc, sourceAccount) {
  const last = await simulate(rpc, sourceAccount, REFLECTOR_CEX_TESTNET, "lastprice", [
    otherAsset("XLM"),
  ]);
  if (!last) throw new Error("Reflector returned no XLM price");
  let referenceUsd = 0;
  try {
    // Reflector's twap() traps on testnet today, so the deviation guard
    // compares against the SEP-40 price from one hour ago instead.
    const hourAgo = Math.floor(Date.now() / 1000) - 3600;
    const past = await simulate(rpc, sourceAccount, REFLECTOR_CEX_TESTNET, "price", [
      otherAsset("XLM"),
      StellarSdk.nativeToScVal(hourAgo, { type: "u64" }),
    ]);
    if (past) referenceUsd = Number(past.price) / 10 ** DECIMALS;
  } catch {
    referenceUsd = 0; // deviation guard is skipped when reference is unavailable
  }
  return {
    xlmUsd: Number(last.price) / 10 ** DECIMALS,
    timestampSec: Number(last.timestamp),
    referenceUsd,
    source: `Reflector SEP-40 testnet ${REFLECTOR_CEX_TESTNET}`,
  };
}
