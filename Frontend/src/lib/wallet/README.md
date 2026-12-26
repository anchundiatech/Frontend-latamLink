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

## Recuperar o exportar la cuenta Stellar

- **Recuperar:** la wallet pertenece al usuario de Privy. Al entrar con el mismo
  email en otro dispositivo, `asegurarCuenta` encuentra la que ya existe.
- **Exportar:** Privy permite exportar la clave en todas sus redes
  ([documentación](https://docs.privy.io/wallets/wallets/export)), con
  `useExportWallet` de `@privy-io/react-auth/extended-chains`. La app todavía no
  ofrece esa opción en pantalla.

Las dos cosas salen de la documentación y del SDK: falta probarlas con una cuenta
real.
