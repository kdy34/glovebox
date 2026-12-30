// T102, T129: every save form reports failures the same way. The real error goes to the console
// and Sentry; the returned alert text is always a plain message (FR-037), in every build.
import i18n from '@/i18n';
import { errorCode, saveErrorKey } from '@/domain/errors';
import { captureError } from './sentry';

export function reportSaveError(context: string, err: unknown, friendly: string): string {
  console.error(`[save:${context}] ${errorCode(err)}`.trim(), err);
  captureError(err);
  const key = saveErrorKey(err);
  return key ? i18n.t(key) : friendly;
}
