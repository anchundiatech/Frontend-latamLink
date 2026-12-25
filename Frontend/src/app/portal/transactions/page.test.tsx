import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"
import TransactionsPage from "./page"

const tx = (id: string, amount: number, status: string) => ({
  id,
  amount,
  token: "USDC",
  status,
  date: new Date(),
  terminal: "T1",
  payer: "G",
  signature: id,
})
vi.mock("@/lib/services/useTransactions", () => ({
  useTransactions: () => ({
    transactions: [tx("a", 2.5, "confirmed"), tx("b", 7, "pending")],
    loading: false,
    refresh: vi.fn(),
  }),
}))

it("los filtros cambian lo que muestra la tabla", async () => {
  const user = userEvent.setup()
  render(<TransactionsPage />)
  expect(screen.getByText("2.50 USDC")).toBeInTheDocument()
  expect(screen.getByText("7.00 USDC")).toBeInTheDocument()

  await user.selectOptions(screen.getByLabelText("Status"), "pending")
  expect(screen.queryByText("2.50 USDC")).not.toBeInTheDocument()
  expect(screen.getByText("7.00 USDC")).toBeInTheDocument()

  await user.selectOptions(screen.getByLabelText("Status"), "failed")
  expect(screen.getByText(/try changing the filters/i)).toBeInTheDocument()
})
