import { Injectable } from '@nestjs/common';

type InputItem = {
  description: string;
  quantity: number;
  unitPrice: number;
  serviceId?: string;
  priceRuleId?: string;
  metadata?: Record<string, unknown>;
  selectedVariants?: Array<{
    serviceVariantId?: string;
    name: string;
    code?: string | null;
    priceDelta: number;
    metadata?: Record<string, unknown>;
  }>;
};

type CalculatedItem = InputItem & {
  lineTotal: number;
};

type CalculationResult = {
  items: CalculatedItem[];
  subtotal: number;
  displacementFee: number;
  discountTotal: number;
  totalAmount: number;
};

@Injectable()
export class QuoteCalculationService {
  calculate(
    items: InputItem[],
    displacementFee?: number,
    discountTotal?: number,
  ): CalculationResult {
    const normalizedItems = items.map((item) => {
      const quantity = Math.max(1, Number(item.quantity) || 1);
      const unitPrice = this.normalizeMoney(item.unitPrice);
      const lineTotal = this.normalizeMoney(quantity * unitPrice);

      return {
        ...item,
        quantity,
        unitPrice,
        lineTotal,
      };
    });

    const subtotal = this.normalizeMoney(
      normalizedItems.reduce((acc, item) => acc + item.lineTotal, 0),
    );

    const normalizedDisplacementFee = this.normalizeMoney(displacementFee);
    const normalizedDiscountTotal = this.normalizeMoney(discountTotal);

    const totalAmount = this.normalizeMoney(
      subtotal + normalizedDisplacementFee - normalizedDiscountTotal,
    );

    return {
      items: normalizedItems,
      subtotal,
      displacementFee: normalizedDisplacementFee,
      discountTotal: normalizedDiscountTotal,
      totalAmount,
    };
  }

  normalizeMoney(value?: number | null): number {
    const parsed = Number(value ?? 0);
    if (!Number.isFinite(parsed)) {
      return 0;
    }

    return Number(parsed.toFixed(2));
  }
}
