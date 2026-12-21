import { prepareIsolatedAcceptanceReceipt } from './isolated-catalog-acceptance-receipt.mjs';
import { sendCatalogReceipt } from '../../supabase/functions/_shared/catalog-receipt-worker.mjs';

// Server-side acceptance runner, outside the deployed function and production queue.
// The caller supplies the authenticated isolated client and existing provider configuration.
export async function runIsolatedAcceptanceReceipt(admin, config) {
  const projectRef = 'thqhyetvxledlgjdtmzp';
  if (new URL(admin.supabaseUrl).origin !== 'https://' + projectRef + '.supabase.co') {
    throw new Error('isolated_project_required');
  }
  if (!config?.apiKey || !config.from || !config.replyTo) throw new Error('missing_configuration');
  const receipt = prepareIsolatedAcceptanceReceipt(projectRef);
  if (receipt.to !== 'geral@artessenciatlier.pt' ||
      receipt.subject !== 'TESTE — Resumo de encomenda ArtEssencia' ||
      receipt.requestId !== 'ae051226-0001-4aa0-8e00-000000000001') {
    throw new Error('unexpected_acceptance_receipt');
  }
  const reservation = await admin.rpc('artessencia_reserve_receipt_acceptance_v1');
  if (reservation.error) throw new Error('reservation_failed');
  if (reservation.data !== true) return { status: 'attempt_already_reserved' };

  // After reservation all failures require reconciliation. Never retry transport.
  const response = await sendCatalogReceipt(receipt, config, fetch, AbortSignal.timeout(15000));
  if (!response.ok) throw new Error('provider_http_' + response.status);
  const { id } = await response.json();
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('invalid_provider_id');
  }
  const acknowledgement = await admin.rpc('artessencia_ack_receipt_acceptance_v1', { p_provider_id: id });
  if (acknowledgement.error || acknowledgement.data !== true) {
    return { status: 'accepted_pending_reconciliation', providerId: id };
  }
  return { status: 'accepted', providerId: id };
}
