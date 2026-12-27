import { buildCatalogReceipt } from '../../supabase/functions/_shared/catalog-order-receipt.mjs';

// Preparação local da mensagem para revisão. Não acede à fila nem ao fornecedor.
export function prepareIsolatedAcceptanceReceipt(projectRef) {
  if (projectRef !== 'thqhyetvxledlgjdtmzp') {
    throw new Error('isolated_project_required');
  }

  const receipt = buildCatalogReceipt({
    request_id: 'ae051226-0001-4aa0-8e00-000000000001',
    email: 'geral@artessenciatlier.pt',
    customer_name: 'Cliente de teste',
    notes: 'Encomenda fictícia para validação do email. Sem produção, entrega ou cobrança.',
    products: ['T01 — Vela de teste', 'T02 — Sabonete de teste'],
    personalization: {
      source: 'catalog',
      request_kind: 'catalog_contact',
      intent: 'order',
      privacy_consent: true,
      capacity_mode: 'completion_v1',
      catalogCapacityV1: { estimatedDate: '2026-12-20', quote: false },
      requested_order: {
        version: 2,
        items: [
          { product_ref: 'T01', quantity: 2, price_mode: 'fixed', unit_price: 5.50, colors: ['Branco'], fragrance: 'Lavanda' },
          { product_ref: 'T02', quantity: 1, price_mode: 'fixed', unit_price: 4.00, colors: ['Verde'], fragrance: 'Verbena' },
        ],
      },
    },
  });

  return {
    ...receipt,
    subject: 'TESTE — Resumo de encomenda ArtEssencia',
    text: 'TESTE — Encomenda fictícia\n\n' + receipt.text,
  };
}
