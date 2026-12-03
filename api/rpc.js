// Única função serverless (Vercel): POST /api/rpc { action, params }
// Token de sessão no cabeçalho Authorization: Bearer <token>
import { handle } from '../lib/actions.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Use POST.' });
    return;
  }
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const out = await handle({ action: body?.action, params: body?.params, token, ip });
  res.status(out.status).json(out.body);
}
