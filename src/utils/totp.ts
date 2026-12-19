import QRCode from 'qrcode';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// Base32 decoding table
const base32Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32ToBytes(base32: string): Uint8Array {
  const clean = base32.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = '';
  for (let i = 0; i < clean.length; i++) {
    const val = base32Chars.indexOf(clean.charAt(i));
    if (val === -1) continue;
    bits += val.toString(2).padStart(5, '0');
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return bytes;
}

/**
 * Генерация уникального случайного Base32-секрета для TOTP (20 байт = 160 бит).
 */
export function generateBase32Secret(byteLength: number = 20): string {
  const bytes = new Uint8Array(byteLength);
  window.crypto.getRandomValues(bytes);
  let bits = '';
  for (let i = 0; i < bytes.length; i++) {
    bits += bytes[i].toString(2).padStart(8, '0');
  }
  let secret = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, '0');
    secret += BASE32_ALPHABET[parseInt(chunk, 2)];
  }
  return secret;
}

// Generate RFC 6238 TOTP code using Web Crypto API (HMAC-SHA-1)
export async function generateTOTPCode(secret: string, timeOffsetSeconds: number = 0): Promise<string> {
  const epoch = Math.floor((Date.now() / 1000 + timeOffsetSeconds) / 30);
  const timeBuffer = new ArrayBuffer(8);
  const timeView = new DataView(timeBuffer);
  timeView.setUint32(4, epoch, false);

  const keyBytes = base32ToBytes(secret);
  const cryptoKey = await window.crypto.subtle.importKey(
    'raw',
    keyBytes as ArrayBufferView<ArrayBuffer>,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );

  const signature = await window.crypto.subtle.sign('HMAC', cryptoKey, timeBuffer);
  const hashBytes = new Uint8Array(signature);
  const offset = hashBytes[hashBytes.length - 1] & 0x0f;
  const binary =
    ((hashBytes[offset] & 0x7f) << 24) |
    ((hashBytes[offset + 1] & 0xff) << 16) |
    ((hashBytes[offset + 2] & 0xff) << 8) |
    (hashBytes[offset + 3] & 0xff);

  return (binary % 1000000).toString().padStart(6, '0');
}

/**
 * Честная проверка TOTP по RFC 6238: окно ±1 шаг (±30 секунд), без обходных кодов.
 */
export async function verifyTOTPCode(secret: string, enteredCode: string): Promise<boolean> {
  const cleanCode = enteredCode.trim().replace(/\s+/g, '');
  if (!cleanCode || cleanCode.length !== 6 || !/^\d{6}$/.test(cleanCode)) return false;

  try {
    const offsets = [0, -30, 30];
    for (const offset of offsets) {
      const valid = await generateTOTPCode(secret, offset);
      if (valid === cleanCode) {
        return true;
      }
    }
  } catch (e) {
    console.warn('TOTP verification error:', e);
    return false;
  }
  return false;
}

// Generate real scannable QR Code Data URL for Google Authenticator / Yandex Key
export async function generateTOTPQRCodeUrl(secret: string, email: string): Promise<string> {
  const label = encodeURIComponent(email || 'User');
  const issuer = encodeURIComponent('HealthFinancePWA');
  const otpAuthUrl = `otpauth://totp/${issuer}:${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

  try {
    const qrDataUrl = await QRCode.toDataURL(otpAuthUrl, {
      width: 240,
      margin: 1.5,
      color: {
        dark: '#1e1b4b',
        light: '#ffffff',
      },
    });
    return qrDataUrl;
  } catch (err) {
    console.error('Failed to generate QR code', err);
    return '';
  }
}
