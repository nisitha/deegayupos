// soldQty is the cashier's physical count, inclusive of completed POS packs.
export function counterSale(soldQty: number, bulkUnits: number, rate: number) {
  const retailUnits = Math.max(0, soldQty - bulkUnits);
  return { retailUnits, amount: Math.round(retailUnits * rate * 100) / 100 };
}

export function counterError(sold: number, bulk: number, available: number) {
  if (![sold, bulk, available].every(Number.isSafeInteger) || sold < 0 || bulk < 0)
    return 'Enter whole, non-negative unit counts.';
  if (sold < bulk) return `Include all ${bulk} POS bulk units in total sold.`;
  if (sold > available) return `Total sold exceeds the ${available} units available.`;
  return '';
}

export function drawerCash(total: number, payments: {payment_method: string; amount: number | string; status?: string}[]) {
  if (!payments.length) return total;
  const cash = payments.reduce((sum, p) =>
    p.payment_method === 'CASH' && (!p.status || p.status === 'SUCCESS')
      ? sum + Number(p.amount) : sum, 0);
  return Math.max(0, Math.min(total, Math.round(cash * 100) / 100));
}

export function expectedCash(inflow: number, goods: number, expenses: number) {
  return Math.round((inflow - goods - expenses) * 100) / 100;
}
