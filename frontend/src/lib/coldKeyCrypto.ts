/**
 * Seguridad 100% local en navegador (Web Crypto API):
 * - Genera el par maestro de Llave Fría ECDSA P-256 en el dispositivo del dueño.
 * - Cifra la llave privada con PBKDF2-SHA256 (600,000 iteraciones) + AES-256-GCM en un contenedor .sellokey.
 * - La llave privada y la frase de respaldo NUNCA salen del navegador hacia el servidor.
 */

export interface ColdKeyVaultFile {
  format: 'SELLOMX-COLDKEY-V1';
  alg: 'ECDSA-P256';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltBase64: string;
  ivBase64: string;
  ciphertextBase64: string;
  publicKeyJwk: JsonWebKey;
  createdAt: number;
}

export function assertSecureWebCryptoContext(): void {
  if (!window.isSecureContext || !window.crypto?.subtle) {
    throw new Error(
      'Web Crypto API requiere un contexto seguro (HTTPS o localhost). No se puede generar la Llave Fría en HTTP inseguro.'
    );
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  assertSecureWebCryptoContext();
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function generateEncryptedColdKey(passphrase: string): Promise<{
  vault: ColdKeyVaultFile;
  publicKeyJwk: JsonWebKey;
}> {
  assertSecureWebCryptoContext();
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );

  const publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const privateKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iterations = 600000;
  const aesKey = await deriveAesKey(passphrase, salt, iterations);

  const plaintext = new TextEncoder().encode(JSON.stringify(privateKeyJwk));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    aesKey,
    plaintext
  );

  const vault: ColdKeyVaultFile = {
    format: 'SELLOMX-COLDKEY-V1',
    alg: 'ECDSA-P256',
    kdf: 'PBKDF2-SHA256',
    iterations,
    saltBase64: bytesToBase64(salt),
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(encrypted)),
    publicKeyJwk,
    createdAt: Math.floor(Date.now() / 1000),
  };

  return { vault, publicKeyJwk };
}

export type SignedColdAction = 'REVOKE_SESSION' | 'PAIR_TERMINAL' | 'REGISTER_GUARDIAN';

export async function signActionWithColdKey(params: {
  vault: ColdKeyVaultFile;
  passphrase: string;
  action: SignedColdAction;
  sessionId: string;
}): Promise<{ sessionId: string; timestamp: number; nonce: string; signatureBase64: string }> {
  assertSecureWebCryptoContext();
  const salt = base64ToBytes(params.vault.saltBase64);
  const iv = base64ToBytes(params.vault.ivBase64);
  const ciphertext = base64ToBytes(params.vault.ciphertextBase64);

  const aesKey = await deriveAesKey(params.passphrase, salt, params.vault.iterations);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    aesKey,
    ciphertext as unknown as BufferSource
  );

  const privateKeyJwk = JSON.parse(new TextDecoder().decode(decrypted)) as JsonWebKey;
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    privateKeyJwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const timestamp = Math.floor(Date.now() / 1000);
  const nonceBytes = crypto.getRandomValues(new Uint8Array(12));
  const nonce = Array.from(nonceBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const message = `${params.action}|${params.sessionId}|${timestamp}|${nonce}`;

  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(message)
  );

  return {
    sessionId: params.sessionId,
    timestamp,
    nonce,
    signatureBase64: bytesToBase64(new Uint8Array(sig)),
  };
}

export function signKillSwitchWithColdKey(params: {
  vault: ColdKeyVaultFile;
  passphrase: string;
  sessionId: string;
}): Promise<{ sessionId: string; timestamp: number; nonce: string; signatureBase64: string }> {
  return signActionWithColdKey({ ...params, action: 'REVOKE_SESSION' });
}
