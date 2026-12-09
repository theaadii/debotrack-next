import { expect, it, vi } from "vitest";
import { renderQuotePdf } from "./quote-pdf";
import type { QuoteDetail } from "./quotes";

// Rendering needs no database; quotes.ts (for the quote number) would otherwise open one.
vi.mock("@/db", () => ({ db: {} }));

it("renders a quote with many long lines to a PDF", async () => {
  const items = Array.from({ length: 50 }, (_, i) => ({ id: i, sku: null, name: `Item ${i} ${"long name ".repeat(8)}`, quantity: 1, price: "100.00", discountKind: "percent", discountValue: "0.00", discountAmount: "0.00", taxPercent: "18.00", taxAmount: "18.00", total: "118.00" }));
  const quote = {
    id: 7, subject: "Full stack", description: "What the fee includes. ".repeat(40), createdAt: new Date(), expiredAt: "2026-12-31", owner: "Asha", learner: "Meera", phones: ["9876543210"], emails: [], recipientKind: "learner", recipientName: null, recipientContact: null,
    billingAddress: { city: "Pune" }, subTotal: "5000.00", discountAmount: "0.00", taxAmount: "900.00", adjustmentAmount: "0.00", grandTotal: "5900.00", items,
  } as unknown as QuoteDetail;

  const pdf = await renderQuotePdf(quote);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(10_000);
});
