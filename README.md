# Leash — a policy-guarded wallet for AI agents on Stellar

AI agents can finally hold wallets and pay for things (x402, MPP). What they
still lack is a leash: a hard, owner-defined limit on **how much** they may
spend, **where**, and **until when** — enforced even if the agent is
prompt-injected, buggy, or simply over-eager.

Leash gives an agent a Stellar vault account it cannot spend from alone:

- **On-chain enforcement, no smart contract needed.** The vault's medium
  threshold (payments) is 2. The agent signer has weight 1, the Leash policy
  signer has weight 1, the owner master key has weight 2. Agent + policy can
  pay; the owner alone can always recover; **the agent alone gets
  `op_bad_auth` from the network itself.**
- **USD-denominated policy.** Daily budget, per-transaction cap, merchant
  allowlist, and policy expiry — priced in USD, converted at decision time
  with the Reflector SEP-40 oracle on Stellar.
- **Price guard.** The policy signer refuses to price a budget with a stale
  oracle (>15 min) or when the latest price deviates >5% from the price one
  hour earlier.
- **Auditable decisions.** Every approval carries a SHA-256 hash of the
  canonical policy receipt in the payment memo. Every rejection is anchored
  on-chain from the policy account (`manageData`), so "the agent tried to
  pay a stranger" is provable, not just logged.

## Who is it for?

Anyone letting an AI agent pay for APIs, data, compute, or goods on Stellar —
solo builders first, then teams running agent fleets that need per-agent
budgets with an audit trail.

## Run it (Stellar testnet, free)

Requires Node.js 20+.

```bash
npm install
npm test        # 7 policy-engine unit tests
npm run demo    # full end-to-end run on testnet, writes demo-output.json
```

The demo creates fresh testnet accounts via friendbot, builds the vault, and
proves four things in one run:

1. Agent alone tries to pay → blocked on-chain (`op_bad_auth`).
2. Allowlisted payment inside budget → policy co-signs, payment lands.
3. Payment to a non-allowlisted stranger → refused, rejection anchored.
4. Over-cap / over-budget payment → refused, rejection anchored.

## Live testnet evidence (17 Dec 2026 run)

| What | Transaction |
|---|---|
| Vault setup (signers + thresholds) | [`ccd26aaf…a056`](https://stellar.expert/explorer/testnet/tx/ccd26aaff3d275da28c3f7d5aa9c842cda3b0b371e5d70a04806448f10f6a056) |
| Approved 10 XLM payment ($1.18 of $5 daily budget) | [`e1ff0dbf…04b3`](https://stellar.expert/explorer/testnet/tx/e1ff0dbfa4b1cdfa425623617cb58dc7df85c226cbfb51fefaa3224331d504b3) |
| Rejected stranger payment (anchored) | [`ff898c5e…6006`](https://stellar.expert/explorer/testnet/tx/ff898c5e826b0f6eaf48e389113ccbfd97e2ceb8bc59ed21c9c6b6941a4b6006) |
| Rejected over-budget payment (anchored) | [`98e35a73…a5a3c`](https://stellar.expert/explorer/testnet/tx/98e35a7339812bf91a1e89e44e57389fbf0cbf1e5a49a2891fa8a6a4848045ca) |

Vault account: `GCLBCB5NRQSJVP7FATBUE4PKC7H5KBHLLIBCK4RX22ZT62CMRDQLRYPU`
Oracle: Reflector SEP-40 testnet feed `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`
(XLM/USD read live at decision time: $0.1185, 1h reference $0.1172).

## Architecture

```
src/policy.js   Pure policy engine: allowlist, caps, budget, expiry,
                staleness + deviation price guard. Unit-tested.
src/oracle.js   Reflector SEP-40 reads (lastprice + price(t-1h)) via
                Soroban RPC simulation — free, no transaction needed.
src/wallet.js   Vault setup (multisig thresholds), payment building with
                receipt-hash memo, rejection anchoring.
src/demo.js     One-command end-to-end proof on testnet.
test/           Policy tests (node:test, no framework).
```

## Honest limitations

- The policy signer is a service you run (or a provider runs for you); the
  on-chain part guarantees the agent cannot bypass it, but the policy logic
  itself runs off-chain. A Soroban policy contract is the natural v2.
- Daily-budget state is tracked by the policy signer, not on-chain; the
  receipt hashes make tampering detectable after the fact.
- Reflector's `twap()` traps on testnet today, so the deviation guard
  compares against the SEP-40 price from one hour ago.
- Testnet only in this submission. Mainnet needs key custody hardening
  (HSM/KMS for the policy signer) before real funds.

## License

MIT
