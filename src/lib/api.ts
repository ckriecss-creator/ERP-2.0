import { buildApiUrl } from './serverConnection';

let memoryToken: string | null = null;
let memoryCompanyToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setCompanyToken(token: string | null): void {
  memoryCompanyToken = token;
}

export function getCompanyToken(): string | null {
  return memoryCompanyToken;
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit & { useCompanyToken?: boolean } = {}
): Promise<T> {
  const { useCompanyToken, headers, ...rest } = options;
  const token = useCompanyToken ? memoryCompanyToken : memoryToken || memoryCompanyToken;
  const mergedHeaders = new Headers(headers);
  if (token) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }
  if (!(rest.body instanceof FormData) && !mergedHeaders.has('Content-Type')) {
    mergedHeaders.set('Content-Type', 'application/json');
  }

  const res = await fetch(buildApiUrl(url), {
    ...rest,
    headers: mergedHeaders,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const errObj =
      typeof data === 'object' && data !== null
        ? (data as { error?: string; expired?: boolean; correo?: string })
        : {};
    const err = new Error(errObj.error || `Error ${res.status}`) as Error & {
      expired?: boolean;
      correo?: string;
      status?: number;
    };
    err.expired = errObj.expired;
    err.correo = errObj.correo;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export async function uploadFile(file: File): Promise<{
  filename: string;
  originalName: string;
  url: string;
  sizeBytes: number;
}> {
  const form = new FormData();
  form.append('file', file);
  return apiRequest('/api/upload', {
    method: 'POST',
    body: form,
  });
}

export function buildUploadUrl(companyId: string, filename: string): string {
  return buildApiUrl(`/api/uploads/${encodeURIComponent(companyId)}/${encodeURIComponent(filename)}`);
}
