/** Error que se puede mostrar al usuario, con su código HTTP. */
export class StellarError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "StellarError";
  }
}

/** Traduce los códigos de la red a algo que una persona pueda resolver. */
export function mensajeDeRechazo(codigos: string[]): string {
  if (codigos.includes("tx_bad_seq")) return "Another operation ran at the same time. Please try again.";
  if (codigos.includes("tx_too_late")) return "The operation expired. Please try again.";
  if (codigos.includes("op_underfunded")) return "Insufficient balance";
  if (codigos.includes("tx_insufficient_balance")) {
    return "That account does not have enough XLM for the network fee";
  }
  if (codigos.includes("tx_bad_auth")) return "The signature does not match that account";
  if (codigos.includes("op_no_trust") || codigos.includes("op_no_destination")) {
    return "The destination account cannot receive USDC on Stellar";
  }
  return "The network rejected the operation";
}
