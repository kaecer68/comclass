import { spawn } from 'node:child_process';
import { access, mkdir, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export const SYNTHETIC_DURATIONS_MINUTES = [5, 15, 30, 45] as const;
export type SyntheticDuration = (typeof SYNTHETIC_DURATIONS_MINUTES)[number];

export interface HlsMaster {
  minutes: SyntheticDuration;
  directory: string;
  playlist: string;
  relativeFiles: string[];
  sizeBytes: number;
}

function run(command: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${command} 逾時（${timeoutMs} ms）`));
    }, timeoutMs);
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-4000);
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${command} 失敗（exit ${code}）：${stderr}`));
    });
  });
}

async function isReady(directory: string): Promise<boolean> {
  try {
    await access(path.join(directory, 'index.m3u8'));
    return true;
  } catch {
    return false;
  }
}

async function walk(root: string, relative = ''): Promise<string[]> {
  const entries = await readdir(path.join(root, relative), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const child = relative ? path.posix.join(relative, entry.name) : entry.name;
    if (entry.isDirectory()) files.push(...(await walk(root, child)));
    else if (entry.isFile()) files.push(child);
  }
  return files.sort();
}

/**
 * 用 ffmpeg 產生一份低碼率、合成畫面的 HLS 母帶。
 * 母帶只生成一次，之後複製到各錄影前綴（20 段共用 4 個長度母帶）。
 */
export async function ensureHlsMaster(
  cacheDir: string,
  minutes: SyntheticDuration,
): Promise<HlsMaster> {
  const directory = path.join(cacheDir, `hls-${minutes}m`);
  if (!(await isReady(directory))) {
    await mkdir(directory, { recursive: true });
    await run(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=160x90:rate=2',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=8000',
        '-t',
        String(minutes * 60),
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-tune',
        'zerolatency',
        '-b:v',
        '24k',
        '-maxrate',
        '40k',
        '-bufsize',
        '80k',
        '-g',
        '60',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '16k',
        '-ac',
        '1',
        '-ar',
        '8000',
        '-f',
        'hls',
        '-hls_time',
        '30',
        '-hls_list_size',
        '0',
        '-hls_segment_type',
        'mpegts',
        path.join(directory, 'index.m3u8'),
      ],
      Math.max(10 * 60 * 1000, minutes * 60 * 1000),
    );
  }
  const relativeFiles = await walk(directory);
  let sizeBytes = 0;
  for (const file of relativeFiles) {
    sizeBytes += (await stat(path.join(directory, file))).size;
  }
  return {
    minutes,
    directory,
    playlist: await readFile(path.join(directory, 'index.m3u8'), 'utf8'),
    relativeFiles,
    sizeBytes,
  };
}

function formatTimestamp(seconds: number): string {
  const millis = Math.round(seconds * 1000);
  const h = Math.floor(millis / 3_600_000);
  const m = Math.floor((millis % 3_600_000) / 60_000);
  const s = Math.floor((millis % 60_000) / 1000);
  const ms = millis % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/** 合成 VTT：每 60 秒一句，內容明確標示 synthetic。 */
export function syntheticVtt(durationSeconds: number): string {
  const lines = ['WEBVTT', ''];
  let index = 1;
  for (let start = 0; start < durationSeconds; start += 60) {
    const end = Math.min(durationSeconds, start + 60);
    lines.push(`${formatTimestamp(start)} --> ${formatTimestamp(end)}`);
    lines.push(`[synthetic] 合成字幕第 ${index} 段（非真實課堂）`);
    lines.push('');
    index += 1;
  }
  return `${lines.join('\n')}\n`;
}
