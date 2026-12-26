<div align="center">
<img src="Frontend/public/Logo.webp" alt="LatamLink Pay" width="110" />

# LatamLink Pay

**Any phone becomes a payment terminal. Merchants get paid in USDC on Stellar, and never touch crypto.**

[How it works](#how-it-works) · [Try it](#try-it) · [Architecture](#architecture) · [What is new](#what-we-built-for-this-hackathon) · [Español](#en-español)
</div>

---

Small shops in Latin America pay for card terminals, lose a cut of every sale
and wait days for their money. LatamLink Pay replaces the terminal with a QR
code: the customer scans it, pays in USDC, and the merchant sees the money
arrive in seconds.

The merchant signs in with an email. There is no seed phrase, no XLM
to buy and no wallet to install.

> Runs on **Stellar testnet**. No real money is involved.

## How it works

1. **Sign up.** The merchant's Stellar account is created behind the scenes.
   The platform sponsors its reserves, so it starts at 0 XLM.
2. **Charge.** The merchant types an amount and shows a QR. The customer opens it
   with the phone camera, signs in with an email and pays. No wallet, no XLM, no
   memo to copy. On testnet we also give them 5 test USDC the first time.
3. **Split.** If the merchant set up *Split Routing*, one payment reaches
   several accounts at once: the shop, a supplier, savings. All of them get paid
   or none does, with no smart contract.
4. **Withdraw.** The merchant sends USDC anywhere. They sign, the platform pays
   the network fee.

### See it on the network

This sale of 2.50 USDC was charged from the POS and paid with the Albedo wallet:
[one transaction, four payments](https://stellar.expert/explorer/testnet/tx/c0e138b30167e4710823c951ab96e0d1181851d89279be96c3d2ceaf4aa8ed84).

| Goes to | Share | Receives |
|---|---|---|
| Shop | 60% | 1.500 USDC |
| Supplier | 30% | 0.744 USDC |
| Savings | 10% | 0.248 USDC |
| LatamLink fee | | 0.008 USDC |

The fee is 0.8%. Money sent to third parties pays it at the time of the sale;
the shop's own share pays it on withdrawal. No dollar is charged twice.

## Try it

You need Node 22.12+, pnpm 9 and Docker.

### 1. Check the whole flow on testnet

No accounts or API keys needed. It creates merchants, charges, splits and
withdraws with real testnet transactions, and checks that tampered payments are
rejected.

```bash
docker run -d --name latamlink-db -p 5432:5432 \
  -e POSTGRES_PASSWORD=test -e POSTGRES_DB=latamlink postgres:16-alpine

cd backend
pnpm install --frozen-lockfile --ignore-workspace
cp .env.example .env
# In .env: DATABASE_URL=postgresql://postgres:test@localhost:5432/latamlink
pnpm exec prisma generate
pnpm exec prisma migrate deploy
pnpm run setup:stellar     # creates and funds the platform account
pnpm run e2e:stellar       # ends with "TODO OK"
```

### 2. Run the app

Sign-in uses [Privy](https://dashboard.privy.io). Create a free app there,
enable email login, and copy its App ID.

```bash
# In backend/.env: PRIVY_APP_ID=<your App ID>
pnpm run dev:stellar       # http://localhost:3003
```

In another terminal, from the root of the repository:

```bash
pnpm install --frozen-lockfile
cd Frontend
cp .env.example .env
# In .env: NEXT_PUBLIC_PRIVY_APP_ID=<your App ID>
#          NEXT_PUBLIC_PAYMENT_NETWORK=stellar
pnpm run dev               # http://localhost:3000
```

To pay as a customer you need a testnet wallet with USDC. Get some from the
[Circle faucet](https://faucet.circle.com) (choose Stellar testnet).

### Tests

```bash
(cd backend && pnpm test)
(cd Frontend && pnpm test)
```

## Architecture

```mermaid
sequenceDiagram
    participant M as Merchant (POS)
    participant S as LatamLink service
    participant C as Customer wallet
    participant N as Stellar
    M->>S: Charge 2.50 USDC
    S-->>M: QR
    C->>S: Open the QR
    S-->>C: One transaction, one payment per account
    C->>S: Signed transaction
    S->>S: Rebuild it and compare hashes
    S->>N: Submit
    N-->>S: Confirmed
    S-->>M: Paid, with the split
```

The QR is a web link, so the phone camera can open it. A charge without a split
works the same way, with a single payment. The API also returns a
[SEP-7](https://stellar.org/protocol/sep-7) link for those charges: a payment made
that way is found on the network by its memo.

| What we use | Why |
|---|---|
| Sponsored reserves | Merchants start without buying XLM |
| Fee-bump transactions | The platform pays the network fee on withdrawals |
| Multi-operation transactions | Atomic split without a contract |
| Memos and Horizon | Match each payment to its sale |
| Freighter, Albedo | Customers who already have a wallet can use it |
| Privy | Merchants and customers sign in with email; Privy holds the key |

**Safety rules**

- The browser never reports a payment. The service reads it from the network.
- The server builds every transaction. A changed amount or destination is rejected.
- Two customers paying the same charge at once: only one goes through.

| Folder | Contents |
|---|---|
| [`Frontend/`](Frontend/README.md) | Next.js app: POS, dashboard, onboarding, customer checkout |
| [`backend/`](backend/README.md) | Services. The Stellar one is `src/stellar/` |
| [`docs/SOLANA.md`](docs/SOLANA.md) | The earlier Solana version |

## What we built for this hackathon

**Before December 14, 2026**, LatamLink Pay existed on Solana devnet: the
interface, the onboarding, the POS, the catalog API and a relayer. The last
commit from that stage is `6a3343e` (September 2, 2026).

**During the hackathon** we built everything related to Stellar:

- The Stellar service: accounts, charges, history, withdrawals (`backend/src/stellar/`).
- The app running on Stellar: onboarding, POS, dashboard and withdrawals (`Frontend/src/lib/stellar/`).
- Split Routing on Stellar and the customer payment page (`Frontend/src/app/pay/`).
- Session checks on the app's API routes.

### Current limits

- Testnet only.
- Paying with an email has been tested with a live Privy account. The merchant screens
  have been tested end to end with a simulated Privy session.
- Payments with Freighter are built but have only been tested with Albedo.
- A customer who pays with their own wallet also pays the network fee. With an email, the
  platform pays it.
- Customers who pay with an email use test USDC. Loading real money is not built yet.

## En español

LatamLink Pay convierte cualquier teléfono en un terminal de cobro. El comercio
entra con su correo, cobra en USDC con un QR y puede repartir cada venta entre
varias cuentas en una sola transacción. La documentación técnica en español está
en [`Frontend/README.md`](Frontend/README.md), [`backend/README.md`](backend/README.md)
y [`docs/SOLANA.md`](docs/SOLANA.md).
