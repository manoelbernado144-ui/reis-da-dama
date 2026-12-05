/**
 * Firebase Cloud Functions — Reis da Dama
 *
 * Variáveis de ambiente obrigatórias no deploy (nunca hardcoded):
 * - MERCADOPAGO_ACCESS_TOKEN: Access Token de produção do Mercado Pago
 * - ADMIN_EMAIL: email do administrador autorizado (padrão: manoelbernado144@gmail.com)
 */
import { onRequest } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

initializeApp();
const db = getFirestore();

/**
 * Webhook do Mercado Pago:
 * Escuta notificações do Mercado Pago, consulta o pagamento na API oficial usando
 * process.env.MERCADOPAGO_ACCESS_TOKEN e, somente quando status === "approved",
 * credita automaticamente o mesmo valor no SALDO do jogador (1 única vez por payment_id).
 */
export const webhookMercadoPago = onRequest(async (req, res) => {
  const accessToken = (process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
  if (!accessToken) {
    res.status(500).json({ error: 'MERCADOPAGO_ACCESS_TOKEN não configurado nas variáveis de ambiente.' });
    return;
  }

  const rawId =
    req.body?.data?.id ??
    req.query?.['data.id'] ??
    req.query?.id ??
    req.body?.id;
  const paymentId = rawId ? String(rawId).trim() : '';

  if (!paymentId || !/^[A-Za-z0-9_-]{3,64}$/.test(paymentId)) {
    res.status(200).json({ received: true, ignored: true });
    return;
  }

  try {
    const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!mpRes.ok) {
      res.status(200).json({ received: true, verified: false });
      return;
    }
    const payment = await mpRes.json();
    if (String(payment?.status || '').toLowerCase() !== 'approved') {
      res.status(200).json({ received: true, status: payment?.status || 'pending', credited: false });
      return;
    }

    const valor = Number(payment.transaction_amount || 0);
    const userId = String(payment.metadata?.user_id || payment.external_reference || '').trim();
    if (!userId || !Number.isFinite(valor) || valor <= 0) {
      res.status(200).json({ received: true, credited: false, reason: 'missing_user_or_amount' });
      return;
    }

    const paymentRef = db.collection('pix_payments').doc(paymentId);
    const userRef = db.collection('users').doc(userId);

    const result = await db.runTransaction(async (tx) => {
      const paySnap = await tx.get(paymentRef);
      if (paySnap.exists) {
        return { alreadyCredited: true };
      }

      tx.set(paymentRef, {
        paymentId,
        userId,
        valor,
        status: 'approved',
        createdAt: FieldValue.serverTimestamp(),
      });

      tx.set(
        userRef,
        {
          userId,
          saldo: FieldValue.increment(valor),
          creditos: FieldValue.increment(valor),
          lastPaymentId: paymentId,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );

      return { alreadyCredited: false };
    });

    res.status(200).json({
      received: true,
      status: 'approved',
      credited: !result.alreadyCredited,
      alreadyCredited: result.alreadyCredited,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erro ao processar webhook do Mercado Pago.',
    });
  }
});

/**
 * Cloud Function sacarTaxasADM:
 * Realiza saque automático das taxas acumuladas em admin/caixa (`saldo_taxas`) para a chave Pix
 * cadastrada do ADM usando process.env.MERCADOPAGO_ACCESS_TOKEN.
 * Se ocorrer qualquer erro na transferência, devolve automaticamente o valor para `saldo_taxas`.
 */
export const sacarTaxasADM = onRequest(async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Use POST.' });
    return;
  }

  const accessToken = (process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
  const amount = Number(req.body?.amount || 0);
  const pixKey = String(req.body?.pixKey || '').trim();

  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'Informe um valor válido maior que zero.' });
    return;
  }

  const caixaRef = db.doc('admin/caixa');
  let deducted = false;
  let effectivePixKey = pixKey;

  try {
    // 1. Deduz atomicamente do saldo_taxas antes de chamar a API externa
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(caixaRef);
      const data = snap.exists ? snap.data() : {};
      const currentSaldo = Number(data?.saldo_taxas || 0);
      if (!effectivePixKey && typeof data?.chavePix === 'string') {
        effectivePixKey = data.chavePix.trim();
      }
      if (!effectivePixKey) {
        throw new Error('Nenhuma chave Pix cadastrada em admin/caixa.');
      }
      if (currentSaldo < amount) {
        throw new Error('Saldo de taxas insuficiente.');
      }
      tx.set(
        caixaRef,
        {
          saldo_taxas: Number((currentSaldo - amount).toFixed(2)),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    });
    deducted = true;

    if (!accessToken) {
      throw new Error('MERCADOPAGO_ACCESS_TOKEN não configurado nas variáveis de ambiente.');
    }

    // 2. Executa transferência Pix na API do Mercado Pago
    const mpRes = await fetch('https://api.mercadopago.com/v1/transaction-intents/process', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Idempotency-Key': `adm_taxa_${Date.now()}`,
      },
      body: JSON.stringify({
        amount: Number(amount.toFixed(2)),
        currency_id: 'BRL',
        pix_key: effectivePixKey,
        description: 'Saque automático taxas ADM - Reis da Dama',
      }),
    });

    if (!mpRes.ok) {
      const errBody = await mpRes.text();
      throw new Error(`Mercado Pago recusou o saque automático (${mpRes.status}): ${errBody.slice(0, 180)}`);
    }

    res.status(200).json({ ok: true, amount, pixKey: effectivePixKey });
  } catch (err) {
    // 3. Rollback garantido: se o saque der erro, devolve o valor para saldo_taxas
    if (deducted) {
      await caixaRef.set(
        {
          saldo_taxas: FieldValue.increment(amount),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    }
    res.status(400).json({
      ok: false,
      refunded: deducted,
      error: err instanceof Error ? err.message : 'Erro ao executar saque automático; valor devolvido para saldo_taxas.',
    });
  }
});
