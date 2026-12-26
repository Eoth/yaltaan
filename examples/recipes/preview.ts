import { latest } from '@yaltaan/core/async';

/** Only the last file selected may replace the preview, even if the previous reader ignores its signal. */
export function createPreview(
  read: (file: string, signal: AbortSignal) => Promise<string>,
  show: (text: string) => void,
) {
  return latest(async (file: string, { signal }) => {
    const text = await read(file, signal);
    signal.throwIfAborted();
    show(text);
  });
}
