export type UserRole = 'admin' | 'teacher' | 'student';
export type UserStatus = 'pending' | 'approved' | 'rejected' | 'disabled';

export interface UserSummary {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  approvedAt: string | null;
}

export interface PdfDocumentRecord {
  id: string;
  teacherId: string;
  title: string;
  originalName: string;
  fileSize: number;
  pageCount: number;
  createdAt: string;
}

export type TeacherAnnotationKind = 'draw' | 'circle' | 'highlight' | 'prompt';

export interface PointPct {
  xPct: number;
  yPct: number;
}

export interface TeacherAnnotation {
  id: string;
  page: number;
  kind: TeacherAnnotationKind;
  color: string;
  strokeWidth?: number;
  points?: PointPct[];
  xPct?: number;
  yPct?: number;
  widthPct?: number;
  heightPct?: number;
  text?: string;
}

export interface StudentTextBox {
  id: string;
  page: number;
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  text: string;
  updatedAt: number;
}

export interface AssignmentRecord {
  id: string;
  teacherId: string;
  teacherName?: string;
  pdfId: string;
  pdfTitle?: string;
  pdfPageCount?: number;
  title: string;
  instructions: string;
  dueDate: string | null;
  annotations: TeacherAnnotation[];
  assignedAll: boolean;
  assignedStudentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface StudentAssignmentItem {
  id: string;
  title: string;
  instructions: string;
  dueDate: string | null;
  teacherName: string;
  pdfPageCount: number;
  latestAttemptId: string | null;
  latestAttemptNumber: number;
  latestAttemptStatus: 'not_started' | 'in_progress' | 'submitted';
  submittedCount: number;
  lastUpdatedAt: string | null;
}

export interface AttemptRecord {
  id: string;
  assignmentId: string;
  studentId: string;
  attemptNumber: number;
  status: 'in_progress' | 'submitted';
  startedAt: number;
  submittedAt: number | null;
  updatedAt: number;
  boxes: StudentTextBox[];
  eventCount?: number;
}

export type TelemetryEventType =
  | 'session_start'
  | 'session_save'
  | 'session_submit'
  | 'visibility_hidden'
  | 'visibility_visible'
  | 'window_blur'
  | 'window_focus'
  | 'pointer_enter'
  | 'pointer_leave'
  | 'pointer_down'
  | 'pointer_move'
  | 'keydown'
  | 'beforeinput'
  | 'input'
  | 'text_snapshot'
  | 'box_create'
  | 'box_move'
  | 'box_delete'
  | 'paste';

export interface TelemetryEventInput {
  id?: string;
  ts: number;
  type: TelemetryEventType;
  page?: number | null;
  boxId?: string | null;
  xPct?: number | null;
  yPct?: number | null;
  pointerType?: string | null;
  inputType?: string | null;
  lengthDelta?: number | null;
  textSnapshot?: string | null;
  boxesSnapshot?: StudentTextBox[] | null;
  meta?: Record<string, string | number | boolean | null> | null;
}

export interface TelemetryEventRecord extends TelemetryEventInput {
  id: string;
  attemptId: string;
}

export interface SubmissionSummary {
  attemptId: string;
  assignmentId: string;
  assignmentTitle: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  attemptNumber: number;
  status: 'in_progress' | 'submitted';
  startedAt: number;
  submittedAt: number | null;
  updatedAt: number;
  eventCount: number;
  pasteCount: number;
  focusLossCount: number;
  typingEventCount: number;
}

export interface AuthBootstrapState {
  adminEnvConfigured: boolean;
  adminClaimed: boolean;
  needsAdminSetup: boolean;
  user?: UserSummary | null;
}
