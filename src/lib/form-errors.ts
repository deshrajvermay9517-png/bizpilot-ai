export type FormEntityLabel = 'lead' | 'appointment' | 'invoice';

export type FormErrorAction = 'save' | 'load';

export type FormErrorKind =
  | 'auth'
  | 'permission'
  | 'network'
  | 'duplicate'
  | 'reference'
  | 'validation'
  | 'server'
  | 'unknown';

export interface ClassifiedFormError {
  kind: FormErrorKind;
  message: string;
}

export interface ClassifyFormErrorOptions {
  action?: FormErrorAction;
  isOffline?: boolean;
}

interface ExtractedErrorFields {
  message: string;
  code: string;
  name: string;
  details: string;
  status: number | null;
}

const INTERNAL_DB_NOISE_PATTERN =
  /violates|constraint|sqlstate|relation\s+"|column\s+"|pg_|pgrst|null value in column|invalid input syntax for type/i;

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function extractErrorFields(err: unknown): ExtractedErrorFields {
  if (typeof err === 'string') {
    return {
      message: err.trim(),
      code: '',
      name: '',
      details: '',
      status: null,
    };
  }

  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    const nestedError =
      record.error && typeof record.error === 'object'
        ? (record.error as Record<string, unknown>)
        : null;

    return {
      message: readString(record.message) || readString(nestedError?.message),
      code: readString(record.code) || readString(nestedError?.code),
      name: readString(record.name) || readString(nestedError?.name),
      details: readString(record.details) || readString(nestedError?.details),
      status:
        readNumber(record.status) ??
        readNumber(record.statusCode) ??
        readNumber(nestedError?.status) ??
        null,
    };
  }

  return {
    message: '',
    code: '',
    name: '',
    details: '',
    status: null,
  };
}

function isSafeUserMessage(message: string): boolean {
  if (!message || message.length > 180) return false;
  if (INTERNAL_DB_NOISE_PATTERN.test(message)) return false;
  if (/^\s*</.test(message) || /\bat\s+\S+\s*\(/.test(message)) return false;
  return true;
}

function actionVerb(action: FormErrorAction): string {
  return action === 'load' ? 'loading' : 'saving';
}

function targetPhrase(entity: FormEntityLabel, action: FormErrorAction): string {
  if (action === 'load') {
    return `${entity}s`;
  }
  return `this ${entity}`;
}

/**
 * Map runtime, network, auth, RLS, and database validation errors into
 * clear user-facing error categories and messages.
 */
export function classifyFormError(
  err: unknown,
  entity: FormEntityLabel,
  options: ClassifyFormErrorOptions = {}
): ClassifiedFormError {
  const action = options.action ?? 'save';
  const isOffline =
    options.isOffline ??
    (typeof navigator !== 'undefined' && navigator.onLine === false);
  const { message, code, name, details, status } = extractErrorFields(err);
  const combined = `${name} ${code} ${message} ${details}`.trim();

  if (
    status === 401 ||
    code === 'PGRST301' ||
    code === 'PGRST302' ||
    /user not authenticated|not authenticated|jwt expired|invalid jwt|auth session missing|session.*expired|unauthorized/i.test(
      combined
    )
  ) {
    return {
      kind: 'auth',
      message: 'Your session has expired. Please sign in again and retry.',
    };
  }

  if (
    status === 403 ||
    code === '42501' ||
    /row-level security|permission denied|forbidden|not authorized|insufficient_privilege/i.test(
      combined
    )
  ) {
    return {
      kind: 'permission',
      message: `Permission denied. You do not have access to ${action} ${targetPhrase(entity, action)}.`,
    };
  }

  if (
    isOffline ||
    name === 'AbortError' ||
    /failed to fetch|networkerror|network error|load failed|fetch failed|err_network|err_internet_disconnected|econnrefused|econnreset|enotfound|etimedout|timed out|timeout|connection.*refused|unable to connect|offline/i.test(
      combined
    )
  ) {
    return {
      kind: 'network',
      message: `Network error while ${actionVerb(action)} ${action === 'load' ? `${entity}s` : entity}. Please check your internet connection and try again.`,
    };
  }

  if (
    status === 409 ||
    code === '23505' ||
    /duplicate key|unique constraint|already exists/i.test(combined)
  ) {
    return {
      kind: 'duplicate',
      message:
        entity === 'invoice'
          ? 'An invoice with this number already exists. Please refresh and try again.'
          : `A ${entity} with these details already exists. Please check and try again.`,
    };
  }

  if (code.toUpperCase() === 'PGRST116') {
    return {
      kind: 'reference',
      message: 'This record could not be found. Please refresh and try again.',
    };
  }
  if (
    code === '23503' ||
    /foreign key constraint|violates foreign key/i.test(combined)
  ) {
    return {
      kind: 'reference',
      message:
        entity === 'appointment' || entity === 'invoice'
          ? 'The selected lead could not be found. Please refresh the list and try again.'
          : 'Referenced record could not be found. Please refresh and try again.',
    };
  }

  if (
    status === 400 ||
    status === 422 ||
    code === '23502' ||
    code === '23514' ||
    code === '22P02' ||
    code === '22001' ||
    code === '22003' ||
    /validation|invalid input|invalid syntax|not-null constraint|check constraint|value too long|must be|required/i.test(
      combined
    )
  ) {
    if (isSafeUserMessage(message)) {
      const normalized = /^validation\b/i.test(message)
        ? message
        : `Validation error: ${message}`;
      return {
        kind: 'validation',
        message: normalized,
      };
    }

    return {
      kind: 'validation',
      message: `Please check your ${entity} details — one or more fields failed validation.`,
    };
  }

  if (
    (status !== null && status >= 500 && status < 600) ||
    code.startsWith('PGRST0') ||
    code === '08006' ||
    code === '08001' ||
    /internal server error|service unavailable|bad gateway|gateway timeout|database error/i.test(
      combined
    )
  ) {
    return {
      kind: 'server',
      message: `Server error while ${actionVerb(action)} ${action === 'load' ? `${entity}s` : entity}. Please try again in a moment.`,
    };
  }

  if (/^PGRST\d+$/i.test(code) || /^[A-Z0-9]{5}$/i.test(code)) {
    return {
      kind: 'unknown',
      message: `Failed to ${action} ${action === 'load' ? `${entity}s` : entity}. Please try again.`,
    };
  }
  if (isSafeUserMessage(message)) {
    return {
      kind: 'unknown',
      message,
    };
  }

  return {
    kind: 'unknown',
    message: `Failed to ${action} ${action === 'load' ? `${entity}s` : entity}. Please try again.`,
  };
}

export interface ExecuteFormSubmitResult {
  ok: boolean;
  error?: ClassifiedFormError;
}

/**
 * Execute a sync or async submit callback with consistent error capture and classification.
 */
export async function executeFormSubmit(
  action: () => void | Promise<void>,
  entity: FormEntityLabel,
  options?: ClassifyFormErrorOptions
): Promise<ExecuteFormSubmitResult> {
  try {
    await action();
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: classifyFormError(err, entity, options),
    };
  }
}
