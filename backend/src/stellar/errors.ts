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
