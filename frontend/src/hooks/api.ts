import {
  AuthCodeRequest, AuthCodeResponse, AuthVerifyRequest, AuthVerifyResponse,
  Section, SectionObject, SectionResponse, SiteTree, Inquiry,
  CreateSectionRequest,
} from '../types/models';

const API_BASE = process.env.REACT_APP_API_URL || '';

// ─── Token management (httpOnly not feasible for SPA, so we use
//     sessionStorage which is tab-scoped and not accessible cross-origin) ──

function getToken(): string | null {
  return sessionStorage.getItem('gossip_token');
}

export function setToken(token: string, expires: number) {
  sessionStorage.setItem('gossip_token', token);
  sessionStorage.setItem('gossip_token_exp', String(expires));
}

export function clearToken() {
  sessionStorage.removeItem('gossip_token');
  sessionStorage.removeItem('gossip_token_exp');
}

export function isAuthenticated(): boolean {
  const token = getToken();
  const exp = sessionStorage.getItem('gossip_token_exp');
  if (!token || !exp) return false;
  return Date.now() / 1000 < Number(exp);
}

// ─── Fetch helpers ────────────────────────────────────────────────────

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(opts.headers as Record<string, string> || {}),
  };

  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (!(opts.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_BASE}${path}`, { ...opts, headers });

  if (res.status === 401) {
    clearToken();
    window.location.href = '/admin/login';
    throw new Error('Unauthorized');
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'API Error');
  }

  return res.json();
}

// ─── Public Site API ──────────────────────────────────────────────────

export const siteApi = {
  getTree: () =>
    apiFetch<SiteTree>('/api/site/tree'),

  getSection: (path: string) =>
    apiFetch<SectionResponse>(`/api/site/section/${path}`),

  objectUrl: (key: string) =>
    `${API_BASE}/api/site/objects/${key}`,

  submitInquiry: (data: {
    section_id: string; name: string; email: string;
    subject: string; body: string; fields?: Record<string, string>;
  }) =>
    apiFetch<{ ok: boolean; message: string }>('/api/site/inquiry', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// ─── Auth API ─────────────────────────────────────────────────────────

export const authApi = {
  requestCode: (data: AuthCodeRequest) =>
    apiFetch<AuthCodeResponse>('/api/auth/code', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  verifyCode: (data: AuthVerifyRequest) =>
    apiFetch<AuthVerifyResponse>('/api/auth/verify', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// ─── Admin API ────────────────────────────────────────────────────────

export const adminApi = {
  // Tree
  getTree: () =>
    apiFetch<SiteTree>('/api/admin/tree'),

  // Sections
  listSections: (parentId?: string, kind?: string) => {
    const params = new URLSearchParams();
    if (parentId) params.set('parent_id', parentId);
    if (kind) params.set('kind', kind);
    return apiFetch<{ sections: Section[] }>(`/api/admin/sections?${params}`);
  },

  createSection: (data: CreateSectionRequest) =>
    apiFetch<Section>('/api/admin/sections', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getSection: (id: string) =>
    apiFetch<Section>(`/api/admin/sections/${id}`),

  updateSection: (id: string, data: Partial<Section>) =>
    apiFetch<Section>(`/api/admin/sections/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteSection: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/sections/${id}`, { method: 'DELETE' }),

  reorderSections: (ids: string[]) =>
    apiFetch<{ ok: boolean }>('/api/admin/sections/reorder', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  // Objects
  listObjects: (sectionId: string) =>
    apiFetch<{ objects: SectionObject[] }>(`/api/admin/sections/${sectionId}/objects`),

  uploadFile: (sectionId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ object: SectionObject }>(`/api/admin/sections/${sectionId}/objects/upload`, {
      method: 'POST',
      body: form,
    });
  },

  createTextBlock: (sectionId: string, name: string, content: string, attributes?: Record<string, string>) =>
    apiFetch<SectionObject>(`/api/admin/sections/${sectionId}/objects/text`, {
      method: 'POST',
      body: JSON.stringify({ name, content, attributes: attributes || {} }),
    }),

  createLinkObject: (sectionId: string, name: string, href: string, attributes?: Record<string, string>) =>
    apiFetch<SectionObject>(`/api/admin/sections/${sectionId}/objects/link`, {
      method: 'POST',
      body: JSON.stringify({ name, href, attributes: attributes || {} }),
    }),

  createSectionRef: (sectionId: string, refSectionId: string, name?: string) =>
    apiFetch<SectionObject>(`/api/admin/sections/${sectionId}/objects/ref`, {
      method: 'POST',
      body: JSON.stringify({ ref_section_id: refSectionId, name: name || '' }),
    }),

  updateObject: (id: string, data: Partial<SectionObject>) =>
    apiFetch<SectionObject>(`/api/admin/objects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteObject: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/objects/${id}`, { method: 'DELETE' }),

  getObjectContent: (id: string) =>
    apiFetch<{ object: SectionObject; content: string; encoded?: boolean }>(
      `/api/admin/objects/${id}/content`
    ),

  updateObjectContent: (id: string, content: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/objects/${id}/content`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),

  reorderObjects: (sectionId: string, ids: string[]) =>
    apiFetch<{ ok: boolean }>(`/api/admin/sections/${sectionId}/objects/reorder`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  // Inquiries
  listInquiries: (sectionId?: string) => {
    const params = sectionId ? `?section_id=${sectionId}` : '';
    return apiFetch<{ inquiries: Inquiry[]; total: number }>(`/api/admin/inquiries${params}`);
  },

  markInquiryRead: (id: string, read: boolean) =>
    apiFetch<{ ok: boolean }>(`/api/admin/inquiries/${id}/read`, {
      method: 'PUT',
      body: JSON.stringify({ read }),
    }),

  // Export
  exportUrl: () => `${API_BASE}/api/admin/export`,
};
