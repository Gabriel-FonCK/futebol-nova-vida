import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

export function hashKey(key) {
  const salt = randomBytes(16).toString('hex');
  const h = scryptSync(String(key), salt, 32).toString('hex');
  return `scrypt$${salt}$${h}`;
}

export function verifyKey(key, stored) {
  const [alg, salt, h] = String(stored).split('$');
  if (alg !== 'scrypt' || !salt || !h) return false;
  const calc = scryptSync(String(key), salt, 32);
  const exp = Buffer.from(h, 'hex');
  return exp.length === calc.length && timingSafeEqual(calc, exp);
}

export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
