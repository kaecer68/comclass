import { randomInt } from 'node:crypto';

const JOIN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateJoinCode(): string {
  let code = '';
  for (let index = 0; index < 6; index += 1) {
    code += JOIN_ALPHABET[randomInt(0, JOIN_ALPHABET.length)];
  }
  return code;
}

export function generatePairingCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function generateAuditCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function observerAlias(sequence: number): string {
  return `O-${String(sequence).padStart(2, '0')}`;
}

export function studentAlias(sequence: number): string {
  return `S-${String(sequence).padStart(2, '0')}`;
}
