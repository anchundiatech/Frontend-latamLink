# `lib/wallet` — sesión y wallets

Único lugar del frontend que importa `@privy-io/*`. ESLint lo exige
(`no-restricted-imports` en `eslint.config.mjs`).

| Archivo | Responsabilidad |
|---|---|
| `PrivyProvider.tsx` | Configura Privy y envuelve la app |
| `useSession.ts` | Quién es el usuario: sesión, login, logout y tokens. Nada de wallets |
| `cuentas.ts` | Qué dirección usar en cada red. Funciones puras, con tests |
| `useCuentaDePago.ts` | Dirección donde cobra el comercio en la red activa |
| `useWalletsVinculadas.ts` | Wallets de Solana vinculadas por el comerciante |
| `solana/useSolanaWallet.ts` | Firma de transacciones de Solana |
| `stellar/useStellarWallet.ts` | Creación de la wallet Stellar y firma de un hash |

Lo que no es de Privy queda fuera: `lib/stellar` habla con el servicio de Stellar
(cobros, retiros, historial) y `lib/services` tiene los hooks de dominio.

Las dos redes no comparten una interfaz de firma: Solana firma una transacción y
Stellar un hash. Unificarlas es parte de la issue #33.
