import type {
  AssignmentRecord,
  AuthBootstrapState,
  PdfDocumentRecord,
  StudentAssignmentItem,
  StudentTextBox,
  SubmissionSummary,
  TeacherAnnotation,
  TelemetryEventInput,
  TelemetryEventRecord,
  UserSummary,
} from '../types';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export { ApiError };

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'FolioDesk');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }
    const msg = typeof data.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, data);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  // Auth
  bootstrapState: () => request<AuthBootstrapState>('/api/auth/bootstrap-state'),
  setupAdmin: (payload: { email: string; password: string; fullName: string }) =>
    request<{ token: string; user: UserSummary }>('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  signup: (payload: { email: string; password: string; fullName: string; role: 'teacher' | 'student' }) =>
    request<{ user: UserSummary; message: string }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: UserSummary }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ user: UserSummary }>('/api/auth/me'),

  // Admin
  adminUsers: () =>
    request<{ users: Array<UserSummary & { isSample?: boolean }> }>('/api/admin/users'),
  adminUpdateUser: (id: string, patch: { status?: string; role?: string }) =>
    request<{ user: UserSummary }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  adminDeleteUser: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminEnrollments: () =>
    request<{
      enrollments: Array<{
        teacherId: string;
        studentId: string;
        enrolledAt: string;
        teacherName: string;
        teacherEmail: string;
        studentName: string;
        studentEmail: string;
      }>;
    }>('/api/admin/enrollments'),
  adminAddEnrollment: (teacherId: string, studentId: string) =>
    request<{ ok: boolean }>('/api/admin/enrollments', {
      method: 'POST',
      body: JSON.stringify({ teacherId, studentId }),
    }),
  adminRemoveEnrollment: (teacherId: string, studentId: string) =>
    request<{ ok: boolean }>('/api/admin/enrollments', {
      method: 'DELETE',
      body: JSON.stringify({ teacherId, studentId }),
    }),

  // Teacher
  teacherSeedSample: () =>
    request<{ ok: boolean }>('/api/teacher/seed-sample', { method: 'POST' }),
  teacherStudents: () =>
    request<{
      students: Array<{
        id: string;
        email: string;
        fullName: string;
        status: string;
        isSample: boolean;
        enrolledAt: string;
        submittedCount: number;
        assignedCount: number;
      }>;
    }>('/api/teacher/students'),
  teacherAvailableStudents: () =>
    request<{ students: Array<{ id: string; email: string; fullName: string }> }>(
      '/api/teacher/available-students'
    ),
  teacherEnrollStudent: (payload: { studentId?: string; email?: string }) =>
    request<{ ok: boolean; student: UserSummary }>('/api/teacher/students', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  teacherRemoveStudent: (studentId: string) =>
    request<{ ok: boolean }>(`/api/teacher/students/${encodeURIComponent(studentId)}`, {
      method: 'DELETE',
    }),
  teacherPdfs: () => request<{ pdfs: PdfDocumentRecord[] }>('/api/teacher/pdfs'),
  teacherUploadPdf: (file: File, title: string) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', title);
    return request<{ pdf: PdfDocumentRecord }>('/api/teacher/pdfs', {
      method: 'POST',
      body: fd,
    });
  },
  teacherDeletePdf: (pdfId: string) =>
    request<{ ok: boolean }>(`/api/teacher/pdfs/${encodeURIComponent(pdfId)}`, { method: 'DELETE' }),
  teacherAssignments: () =>
    request<{
      assignments: Array<AssignmentRecord & { submittedStudents: number; totalAttempts: number }>;
    }>('/api/teacher/assignments'),
  teacherCreateAssignment: (payload: {
    pdfId: string;
    title: string;
    instructions: string;
    dueDate: string | null;
    annotations: TeacherAnnotation[];
    assignedAll: boolean;
    assignedStudentIds: string[];
  }) =>
    request<{ id: string }>('/api/teacher/assignments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  teacherUpdateAssignment: (
    id: string,
    payload: Partial<{
      title: string;
      instructions: string;
      dueDate: string | null;
      annotations: TeacherAnnotation[];
      assignedAll: boolean;
      assignedStudentIds: string[];
    }>
  ) =>
    request<{ ok: boolean }>(`/api/teacher/assignments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  teacherDeleteAssignment: (id: string) =>
    request<{ ok: boolean }>(`/api/teacher/assignments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  teacherAssignmentSubmissions: (assignmentId: string) =>
    request<{ submissions: SubmissionSummary[] }>(
      `/api/teacher/assignments/${encodeURIComponent(assignmentId)}/submissions`
    ),
  teacherStudentSubmissions: (studentId: string) =>
    request<{ submissions: SubmissionSummary[] }>(
      `/api/teacher/students/${encodeURIComponent(studentId)}/submissions`
    ),
  teacherAttemptDetail: (attemptId: string) =>
    request<{
      attempt: {
        id: string;
        assignmentId: string;
        assignmentTitle: string;
        instructions: string;
        dueDate: string | null;
        pdfId: string;
        pdfTitle: string;
        pdfPageCount: number;
        annotations: TeacherAnnotation[];
        studentId: string;
        studentName: string;
        studentEmail: string;
        attemptNumber: number;
        status: 'in_progress' | 'submitted';
        startedAt: number;
        submittedAt: number | null;
        updatedAt: number;
        boxes: StudentTextBox[];
      };
      siblingAttempts: Array<{
        id: string;
        attemptNumber: number;
        status: 'in_progress' | 'submitted';
        startedAt: number;
        submittedAt: number | null;
        updatedAt: number;
      }>;
      events: TelemetryEventRecord[];
    }>(`/api/teacher/attempts/${encodeURIComponent(attemptId)}`),

  // Student
  studentAssignments: () =>
    request<{ assignments: StudentAssignmentItem[] }>('/api/student/assignments'),
  studentStartAssignment: (assignmentId: string, revise = false) =>
    request<{ attemptId: string; resumed: boolean; attemptNumber?: number }>(
      `/api/student/assignments/${encodeURIComponent(assignmentId)}/start`,
      {
        method: 'POST',
        body: JSON.stringify({ revise }),
      }
    ),
  studentAttemptDetail: (attemptId: string) =>
    request<{
      attempt: {
        id: string;
        assignmentId: string;
        assignmentTitle: string;
        instructions: string;
        dueDate: string | null;
        teacherName: string;
        pdfId: string;
        pdfPageCount: number;
        annotations: TeacherAnnotation[];
        attemptNumber: number;
        status: 'in_progress' | 'submitted';
        startedAt: number;
        submittedAt: number | null;
        updatedAt: number;
        boxes: StudentTextBox[];
      };
      history: Array<{
        id: string;
        attemptNumber: number;
        status: 'in_progress' | 'submitted';
        startedAt: number;
        submittedAt: number | null;
        updatedAt: number;
      }>;
    }>(`/api/student/attempts/${encodeURIComponent(attemptId)}`),
  studentSaveAttempt: (attemptId: string, boxes: StudentTextBox[]) =>
    request<{ ok: boolean; updatedAt: number }>(
      `/api/student/attempts/${encodeURIComponent(attemptId)}/save`,
      {
        method: 'PUT',
        body: JSON.stringify({ boxes }),
      }
    ),
  studentSubmitAttempt: (attemptId: string, boxes: StudentTextBox[]) =>
    request<{ ok: boolean; submittedAt: number }>(
      `/api/student/attempts/${encodeURIComponent(attemptId)}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({ boxes }),
      }
    ),

  // Authenticated PDF bytes for PDF.js
  fetchPdfBytes: async (pdfId: string): Promise<ArrayBuffer> => {
    const headers = new Headers();
    headers.set('X-Requested-With', 'FolioDesk');
    if (inMemoryToken) {
      headers.set('Authorization', `Bearer ${inMemoryToken}`);
    }
    const res = await fetch(`/api/pdfs/${encodeURIComponent(pdfId)}/file`, {
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error(`Could not load PDF (${res.status})`);
    }
    return res.arrayBuffer();
  },

  // Telemetry batch flush
  flushTelemetry: (attemptId: string, events: TelemetryEventInput[]) =>
    request<{ ok: boolean; inserted: number }>('/api/telemetry/batch', {
      method: 'POST',
      body: JSON.stringify({ attemptId, events }),
    }),
};
