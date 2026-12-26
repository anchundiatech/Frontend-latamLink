import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { SplitStellar } from "./SplitStellar"

const m = vi.hoisted(() => ({
  splits: vi.fn(),
  guardarSplits: vi.fn(),
  repartos: vi.fn(),
  crearReparto: vi.fn(),
  descartarPendiente: vi.fn(),
  firmarYEnviar: vi.fn(),
}))
vi.mock("@/lib/stellar/api", () => ({ stellarApi: m }))
vi.mock("@/lib/stellar/useStellarSigner", () => ({
  useStellarSigner: () => ({ firmarYEnviar: m.firmarYEnviar }),
}))

const destinos = [
  { label: "My account", address: "GMIA", percentage: 60 },
  { label: "Supplier", address: "GPROVEEDOR", percentage: 40 },
]
const pending = {
  charges: 2,
  total: "0.6000000",
  fee: "0.0048000",
  recipients: [{ label: "Supplier", address: "GPROVEEDOR", amount: "0.5952000" }],
}
const vacio = { charges: 0, total: "0.0000000", fee: "0.0000000", recipients: [] }
const repartos = { mode: "MANUAL", inProgress: false, pending, history: [] }

describe("SplitStellar", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    m.splits.mockResolvedValue(destinos)
    m.repartos.mockResolvedValue(repartos)
    m.guardarSplits.mockResolvedValue(destinos)
    m.crearReparto.mockResolvedValue({ id: "i1", ...pending })
    m.descartarPendiente.mockResolvedValue({ ...repartos, pending: vacio })
    m.firmarYEnviar.mockResolvedValue({ status: "CONFIRMED" })
  })

  it("muestra el modo guardado y guarda el que se elige", async () => {
    const user = userEvent.setup()
    render(<SplitStellar />)
    expect(await screen.findByRole("radio", { name: "Manual" })).toBeChecked()
    await user.click(screen.getByRole("radio", { name: "Automatic" }))
    await user.click(screen.getByRole("button", { name: /save split/i }))
    await waitFor(() => expect(m.guardarSplits).toHaveBeenCalledWith(destinos, "AUTOMATIC"))
  })

  it("muestra el detalle antes de pedir la firma, y firma una sola vez", async () => {
    const user = userEvent.setup()
    render(<SplitStellar />)
    await user.click(await screen.findByRole("button", { name: /review split/i }))
    const confirmar = await screen.findByRole("button", { name: /confirm and send/i })
    expect(screen.getByText("0.5952 USDC")).toBeInTheDocument()
    expect(m.firmarYEnviar).not.toHaveBeenCalled()

    m.repartos.mockResolvedValue({ ...repartos, pending: vacio })
    await user.click(confirmar)
    expect(await screen.findByText(/nothing pending/i)).toBeInTheDocument()
    expect(m.firmarYEnviar).toHaveBeenCalledTimes(1)
  })

  it("no descarta lo pendiente sin confirmación", async () => {
    const user = userEvent.setup()
    render(<SplitStellar />)
    await user.click(await screen.findByRole("button", { name: /don't split/i }))
    expect(m.descartarPendiente).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: /yes, keep it/i }))
    await waitFor(() => expect(m.descartarPendiente).toHaveBeenCalledTimes(1))
  })

  it("no deja repartir mientras el anterior se confirma", async () => {
    m.repartos.mockResolvedValue({ ...repartos, inProgress: true })
    render(<SplitStellar />)
    expect(await screen.findByRole("button", { name: /review split/i })).toBeDisabled()
  })
})
