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
  if (codigos.includes("tx_bad_seq")) return "Hubo otra operación al mismo tiempo. Probá de nuevo.";
  if (codigos.includes("tx_too_late")) return "La operación venció. Probá de nuevo.";
  if (codigos.includes("op_underfunded")) return "Saldo insuficiente";
  if (codigos.includes("tx_insufficient_balance")) {
    return "A esa cuenta no le alcanza el XLM para la comisión de red";
  }
  if (codigos.includes("tx_bad_auth")) return "La firma no corresponde a esa cuenta";
  if (codigos.includes("op_no_trust") || codigos.includes("op_no_destination")) {
    return "La cuenta de destino no puede recibir USDC en Stellar";
  }
  return "La red rechazó la operación";
}
