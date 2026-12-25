import { createConnection } from 'node:net';

export interface ScanResult {
  clean: boolean;
  reason: string | null;
  scanner: string;
}

export interface MediaScanner {
  scan(buffer: Buffer): Promise<ScanResult>;
}

export function createAllowAllScanner(): MediaScanner {
  return {
    async scan() {
      return { clean: true, reason: null, scanner: 'disabled' };
    },
  };
}

export function createClamAvScanner(input: {
  host: string;
  port: number;
  timeoutMs?: number;
}): MediaScanner {
  return {
    scan(buffer) {
      return new Promise<ScanResult>((resolve, reject) => {
        const socket = createConnection({ host: input.host, port: input.port });
        const chunks: Buffer[] = [];
        let settled = false;

        const finish = (error: Error | null) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          if (error) {
            reject(error);
            return;
          }
          resolve(parseClamAvResponse(Buffer.concat(chunks).toString('utf8')));
        };

        socket.setTimeout(input.timeoutMs ?? 5_000, () => {
          finish(new Error('ClamAV 掃描逾時'));
        });
        socket.on('error', (error) => finish(error));
        socket.on('data', (chunk) => chunks.push(chunk));
        socket.on('end', () => finish(null));
        socket.on('connect', () => {
          socket.write('zINSTREAM\0');
          for (let offset = 0; offset < buffer.byteLength; offset += 64 * 1024) {
            const chunk = buffer.subarray(offset, offset + 64 * 1024);
            const length = Buffer.alloc(4);
            length.writeUInt32BE(chunk.byteLength, 0);
            socket.write(length);
            socket.write(chunk);
          }
          socket.write(Buffer.alloc(4));
        });
      });
    },
  };
}

export function parseClamAvResponse(response: string): ScanResult {
  const normalized = response.replaceAll('\0', '').trim();
  if (normalized.endsWith('OK')) {
    return { clean: true, reason: null, scanner: 'clamav' };
  }
  const found = normalized.match(/([^\s:]+)\s+FOUND/);
  return {
    clean: false,
    reason: found?.[1] ?? (normalized || 'ClamAV 判定為惡意檔案'),
    scanner: 'clamav',
  };
}
