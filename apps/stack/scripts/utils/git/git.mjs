import { runCapture } from '../proc/proc.mjs';

export async function gitCapture({ cwd, args }) {
  return String(await runCapture('git', args, { cwd }));
}

export async function gitOk({ cwd, args }) {
  try {
    await runCapture('git', args, { cwd });
    return true;
  } catch {
    return false;
  }
}
