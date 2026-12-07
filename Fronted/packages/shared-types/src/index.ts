export type UserRole = 'USER' | 'ADMIN' | 'SUPER_ADMIN';

export type UserStatus =
  | 'ACTIVE'
  | 'INACTIVE'
  | 'SUSPENDED'
  | 'PENDING';

export type AuthScheme = 'Bearer' | 'Session';

export type SocialPlatform =
  | 'instagram'
  | 'facebook'
  | 'linkedin'
  | 'tiktok'
  | 'youtube'
  | 'threads'
  | 'website';

export interface ProfileSocialLink {
  platform: SocialPlatform;
  url: string;
}

export interface BaseUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PaginationParams {
  page: number;
  limit: number;
  search?: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  timestamp: string;
}

export interface RegisterUserPayload {
  first_name: string;
  last_name: string;
  email: string;
  password: string;
  phone_dial_code: string;
  phone_number: string;
}

export interface RegisteredUser {
  id: string;
  email: string;
  phone: string | null;
  first_name: string;
  last_name: string;
  phone_dial_code: string;
  phone_number: string;
  role: UserRole;
}

export interface RegisterUserResponse {
  message: string;
  user: RegisteredUser;
  session?: SupabaseAuthSession | null;
}

export interface LoginUserPayload {
  email: string;
  password: string;
  device_type?: string;
  platform?: string;
  device_name?: string;
  user_agent?: string;
}

export interface SupabaseAuthSession {
  access_token: string;
  refresh_token: string;
  expires_at: number | null;
  expires_in: number | null;
  token_type: string;
}

export type AuthSession = SupabaseAuthSession;

export interface RefreshSessionPayload {
  refresh_token?: string;
  session_token?: string;
}

export interface RefreshSessionResponse {
  session: AuthSession;
}

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  phone: string | null;
}

export interface LoginUserResponse {
  message: string;
  phone_to_verify?: string | null;
  session: SupabaseAuthSession;
  user: AuthenticatedUser & {
    first_name?: string;
    last_name?: string;
    role?: UserRole | string;
  };
  device_session_id: string;
}

export interface RequestPhoneOtpPayload {
  phone: string;
}

export interface RequestPhoneOtpResponse {
  message: string;
}

export interface VerifyPhoneOtpPayload {
  phone: string;
  code: string;
}

export interface MobileAuthenticatedUser
  extends AuthenticatedUser {
  first_name: string;
  last_name: string;
  role: UserRole;
}

export interface VerifyPhoneOtpMobileResponse {
  message: string;
  session: SupabaseAuthSession;
  user: MobileAuthenticatedUser;
  device_session_id: string;
}

export interface AuthCredentials {
  token: string;
  scheme: AuthScheme;
}

export interface UserProfile {
  id: string;
  first_name: string;
  last_name: string;
  phone_dial_code: string | null;
  phone_number: string | null;
  role: UserRole;
  occupation: string | null;
  location: string | null;
  assistant_name: string | null;
  assistant_tone: string | null;
  social_links: ProfileSocialLink[];
}

export type ProfileVerificationStatus =
  | 'no_solicitado'
  | 'en_revision'
  | 'verificado'
  | 'rechazado';

export interface ProfileVerificationDocument {
  file_id: string;
  name: string;
  mime_type?: string | null;
  doc_type?: string | null;
}

export interface ProfileVerificationRequest {
  submitted_at?: string | null;
  status: ProfileVerificationStatus;
  pending_requirements?: string[];
  document_file_id?: string | null;
  documents?: ProfileVerificationDocument[];
  note?: string | null;
  review_reason?: string | null;
  reviewed_at?: string | null;
  cancelled_at?: string | null;
}

export interface CurrentUserProfile
  extends UserProfile {
  email: string | null;
  avatar_file_id: string | null;
  avatar_url?: string | null;
  verification_status?: ProfileVerificationStatus | null;
  network_visibility?: string | null;
  is_public?: boolean;
  created_at?: string | null;
  settings?: {
    verification_request?: ProfileVerificationRequest | null;
    [key: string]: unknown;
  } | null;
}

export interface GetCurrentProfileResponse {
  profile: CurrentUserProfile;
}

export interface UpdateProfilePayload {
  first_name: string;
  last_name: string;
  email: string;
  phone_dial_code: string;
  phone_number: string;
  occupation?: string | null;
  location?: string | null;
  social_links: ProfileSocialLink[];
}

export interface UpdateProfileResponse {
  message: string;
  profile: CurrentUserProfile;
}

export interface UpdateProfileAvatarPayload {
  avatar_file_id: string;
}

export interface UpdateProfileAvatarResponse {
  message: string;
  profile: CurrentUserProfile;
}

export interface RemoveProfileAvatarResponse {
  message: string;
  profile: CurrentUserProfile;
}

export interface SubmitProfileVerificationPayload {
  documents: ProfileVerificationDocument[];
  note?: string | null;
}

export interface SubmitProfileVerificationResponse {
  message: string;
  profile: CurrentUserProfile;
}

export type DeviceType = 'WEB' | 'MOBILE' | 'DESKTOP';

export interface DeviceSession {
  id: string;
  device_name: string;
  device_type: DeviceType;
  platform: string | null;
  browser: string | null;
  last_seen_at: string;
  created_at: string;
}

export interface GetDeviceSessionsResponse {
  devices: DeviceSession[];
}

export interface CreateQrLoginChallengePayload {
  browser_nonce: string;
}

export interface ActivateWebSessionPayload {
  challenge_token: string;
  browser_nonce: string;
  phone_code?: string;
}

export type ActivateWebSessionResult =
  | { status: 'SIGNED_IN' }
  | { status: 'PHONE_OTP_REQUIRED'; phone_hint: string };

export interface QrLoginChallengeResponse {
  challenge_token: string;
  browser_nonce?: string;
  expires_at: string;
}

export interface QrLoginChallengeStatusResponse {
  status:
    | 'PENDING'
    | 'APPROVED'
    | 'CONSUMED'
    | 'EXPIRED'
    | 'CANCELLED';
  expires_at: string;
}

export interface ScanQrLoginPayload {
  challenge_token: string;
}

export interface ScanQrLoginResponse {
  message: string;
  device: DeviceSession;
}

export interface WebSessionProfileResponse {
  user: {
    id: string;
    first_name: string;
    last_name: string;
  };
}

export interface UpdateOnboardingProfilePayload {
  occupation: string;
  location: string;
}

export interface UpdateOnboardingProfileResponse {
  message: string;
  profile: UserProfile;
}

export interface UpdateAssistantSettingsPayload {
  assistant_name: string;
  assistant_tone: string;
}

export interface UpdateAssistantSettingsResponse {
  message: string;
  profile: UserProfile;
}

export interface PasswordResetRequestPayload {
  phone: string;
}

export interface PasswordResetRequestResponse {
  message: string;
}

export interface PasswordResetVerifyPayload {
  phone: string;
  code: string;
}

export interface PasswordResetVerifyResponse {
  message: string;
  reset_token: string;
}

export interface PasswordResetConfirmPayload {
  reset_token: string;
  new_password: string;
  confirm_password: string;
}

export interface PasswordResetConfirmResponse {
  message: string;
}

export type StorageFileKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'archive'
  | 'other';

export type StorageFileStatus =
  | 'uploading'
  | 'ready'
  | 'failed'
  | 'trashed';

export type StorageScope =
  | 'all'
  | 'recent'
  | 'documents'
  | 'media';

export type FileSharePermission =
  | 'viewer'
  | 'editor';

export interface StorageSummary {
  quota_bytes: number;
  used_bytes: number;
  reserved_bytes: number;
  available_bytes: number;
  usage_percentage: number;
  updated_at: string | null;
}

export interface StorageFolder {
  id: string;
  owner_id: string;
  parent_id: string | null;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface StorageFile {
  id: string;
  owner_id?: string;
  folder_id: string | null;
  bucket_id?: string;
  storage_path?: string;
  original_name: string;
  display_name: string;
  extension: string | null;
  mime_type: string;
  kind: StorageFileKind;
  size_bytes: number;
  status: StorageFileStatus;
  is_starred: boolean;
  trashed_at: string | null;
  purge_after: string | null;
  created_at: string;
  updated_at: string;
}

export interface StorageTag {
  id: string;
  owner_id: string;
  name: string;
  icon: string;
  color: string;
  is_default: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface StorageShareRecipient {
  id: string;
  email: string | null;
  first_name: string;
  last_name: string;
  phone_dial_code: string | null;
  phone_number: string | null;
}

export interface StorageShareProfile {
  id: string;
  first_name: string;
  last_name: string;
  phone_dial_code: string | null;
  phone_number: string | null;
}

export interface StorageFileShare {
  id: string;
  file_id: string;
  shared_by_user_id: string;
  shared_with_user_id: string;
  permission: FileSharePermission;
  accepted_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
  hidden_at: string | null;
  shared_with_displayed_at: string | null;
  created_at: string;
  updated_at: string;
  file?: StorageFile;
  shared_by?: StorageShareProfile | null;
}

export interface StorageFilesQuery {
  folder_id?: string | null;
  status?: 'ready' | 'trashed';
  scope?: StorageScope;
  kind?: StorageFileKind;
  tag_id?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface StorageFoldersQuery {
  parent_id?: string | null;
}

export interface ReceivedSharesQuery {
  include_hidden?: boolean;
  limit?: number;
  offset?: number;
}

export interface CreateStorageFolderPayload {
  name: string;
  parent_id?: string | null;
}

export interface UpdateStorageFolderPayload {
  name: string;
}

export interface MoveStorageFolderPayload {
  parent_id: string | null;
}

export interface UpdateStorageFilePayload {
  display_name: string;
}

export interface MoveStorageFilePayload {
  folder_id: string | null;
}

export interface UpdateStorageFileResponse {
  file: StorageFile;
}

export interface CreateStorageTagPayload {
  name: string;
  icon?: string;
  color?: string;
  sort_order?: number;
}

export interface UpdateStorageTagPayload {
  name?: string;
  icon?: string;
  color?: string;
  sort_order?: number;
}

export interface ReplaceFileTagsPayload {
  tag_ids: string[];
}

export interface CreateFileSharePayload {
  recipient_id: string;
  permission?: FileSharePermission;
  expires_at?: string | null;
}

export interface GetStorageSummaryResponse {
  storage: StorageSummary;
}

export interface GetStorageFilesResponse {
  files: StorageFile[];
  count: number;
  limit: number;
  offset: number;
}

export interface GetStorageFoldersResponse {
  folders: StorageFolder[];
}

export interface GetStorageTagsResponse {
  tags: StorageTag[];
}

export interface GetStorageFileTagsResponse {
  tags: StorageTag[];
}

export interface GetStorageShareRecipientsResponse {
  recipients: StorageShareRecipient[];
}

export interface GetReceivedSharesResponse {
  shares: StorageFileShare[];
  count: number;
  limit: number;
  offset: number;
}

export interface CreateStorageFolderResponse {
  folder: StorageFolder;
}

export interface UpdateStorageFolderResponse {
  folder: StorageFolder;
}

export interface CreateStorageTagResponse {
  tag: StorageTag;
}

export interface UpdateStorageTagResponse {
  tag: StorageTag;
}

export interface ReplaceFileTagsResponse {
  tags: StorageTag[];
}

export interface CreateFileShareResponse {
  share: StorageFileShare;
}

export interface UpdateFileShareResponse {
  share: StorageFileShare;
}

export interface UploadFailedFile {
  name: string;
  detail: string;
  code: 'quota_exceeded' | 'upload_failed';
}

export interface CreateStorageUploadResponse {
  files: StorageFile[];
  failed_files: UploadFailedFile[];
  success_count: number;
  failure_count: number;
}

export interface GetStorageFileAccessResponse {
  file: StorageFile;
  url: string;
  expires_in_seconds: number;
  download: boolean;
}

export type NotificationModule = string;

export interface AppNotification {
  id: string;
  module: NotificationModule;
  type: string;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  read_at: string | null;
  push_sent_at: string | null;
  push_error: string | null;
  created_at: string;
  expires_at: string;
}

export interface NotificationsQuery {
  module?: NotificationModule;
  unread_only?: boolean;
  limit?: number;
  offset?: number;
}

export interface GetNotificationsResponse {
  notifications: AppNotification[];
  count: number;
  limit: number;
  offset: number;
  unread_count: number;
}

export interface MarkNotificationReadResponse {
  notification: AppNotification;
}

export interface MarkAllNotificationsReadResponse {
  message: string;
  updated_count: number;
}

export interface RegisterPushDevicePayload {
  onesignal_subscription_id: string;
  platform: 'android' | 'ios';
  device_id?: string;
  device_session_id?: string;
  app_version?: string;
}

export interface PushDevice {
  id: string;
  user_id: string;
  onesignal_subscription_id: string;
  platform: string;
  device_id: string | null;
  app_version: string | null;
  is_active: boolean;
  last_seen_at: string;
  created_at?: string;
  updated_at?: string;
}

export interface RegisterPushDeviceResponse {
  device: PushDevice;
}

export type NoteBlockType =
  | 'text'
  | 'heading'
  | 'field'
  | 'textarea'
  | 'checklist'
  | 'bulleted_list'
  | 'numbered_list'
  | 'date'
  | 'date_list'
  | 'number_list'
  | 'image'
  | 'file'
  | 'file_list'
  | 'divider';


export interface NoteTextBlock {
  id: string;
  type: 'text' | 'textarea';
  text: string;
}


export interface NoteHeadingBlock {
  id: string;
  type: 'heading';
  text: string;
  level?: 1 | 2;
}


export interface NoteFieldBlock {
  id: string;
  type: 'field';
  label: string;
  value: string;
}


export interface NoteChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}


export interface NoteChecklistBlock {
  id: string;
  type: 'checklist';
  items: NoteChecklistItem[];
}


export interface NoteBulletedListBlock {
  id: string;
  type: 'bulleted_list';
  items: string[];
}


export interface NoteNumberedListBlock {
  id: string;
  type: 'numbered_list';
  items: string[];
}


export interface NoteDateBlock {
  id: string;
  type: 'date';
  value: string | null;
  label?: string;
}


export interface NoteDateListItem {
  id: string;
  label: string;
  value: string | null;
}


export interface NoteDateListBlock {
  id: string;
  type: 'date_list';
  items: NoteDateListItem[];
}


export interface NoteNumberListItem {
  id: string;
  label: string;
  value: number | null;
}


export interface NoteNumberListBlock {
  id: string;
  type: 'number_list';
  items: NoteNumberListItem[];
}


export interface NoteAttachmentReference {
  attachment_id?: string;
  file_id?: string;
  caption?: string;
}


export interface NoteImageBlock
  extends NoteAttachmentReference {
  id: string;
  type: 'image';
}


export interface NoteFileBlock
  extends NoteAttachmentReference {
  id: string;
  type: 'file';
}


export interface NoteFileListBlock {
  id: string;
  type: 'file_list';
  attachments: NoteAttachmentReference[];
}


export interface NoteDividerBlock {
  id: string;
  type: 'divider';
}


export type NoteBlock =
  | NoteTextBlock
  | NoteHeadingBlock
  | NoteFieldBlock
  | NoteChecklistBlock
  | NoteBulletedListBlock
  | NoteNumberedListBlock
  | NoteDateBlock
  | NoteDateListBlock
  | NoteNumberListBlock
  | NoteImageBlock
  | NoteFileBlock
  | NoteFileListBlock
  | NoteDividerBlock;


export interface NoteContent {
  version: number;
  blocks: NoteBlock[];
}


export interface Note {
  id: string;
  owner_id: string;
  folder_id: string | null;
  template_id: string | null;
  title: string | null;
  content?: NoteContent | null;
  template_snapshot?: NoteContent | null;
  color: string | null;
  is_favorite: boolean;
  is_pinned: boolean;
  is_archived: boolean;
  position: string | number | null;
  deleted_at: string | null;
  purge_after: string | null;
  last_opened_at: string | null;
  created_at: string;
  updated_at: string;
}


export interface NoteFolder {
  id: string;
  owner_id: string;
  parent_id: string | null;
  name: string;
  created_at: string;
  updated_at: string;
}


export interface NoteTag {
  id: string;
  owner_id: string;
  name: string;
  color: string;
  icon: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}


export interface NoteTemplate {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon: string;
  color: string;
  content: NoteContent;
  is_active: boolean;
  display_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}


export type NoteAttachmentType =
  | 'attachment'
  | 'image'
  | 'cover';


export interface NoteAttachmentFile {
  id: string;
  owner_id: string;
  folder_id: string | null;
  bucket_id: string;
  storage_path: string;
  original_name: string;
  display_name: string;
  extension: string | null;
  mime_type: string;
  kind: StorageFileKind;
  size_bytes: number;
  status: StorageFileStatus;
  is_starred: boolean;
  trashed_at: string | null;
  purge_after: string | null;
  created_at: string;
  updated_at: string;
}


export interface NoteAttachment {
  id: string;
  note_id: string;
  file_id: string;
  attachment_type: NoteAttachmentType;
  display_order: number;
  created_at: string;
  file: NoteAttachmentFile;
}


export interface NoteAttachmentUploadFailure {
  name: string;
  detail: string;
  code: 'quota_exceeded' | 'upload_failed';
}


export interface NoteAttachmentAccessResponse {
  attachment: NoteAttachment;
  url: string;
  expires_in_seconds: number;
  download: boolean;
}


export interface NoteShareRecipient {
  id: string;
  email: string | null;
  first_name: string;
  last_name: string;
  phone_dial_code: string | null;
  phone_number: string | null;
}


export interface NoteShareProfile {
  id: string;
  first_name: string;
  last_name: string;
  phone_dial_code: string | null;
  phone_number: string | null;
}


export interface NoteShare {
  id: string;
  note_id: string;
  shared_by_user_id: string;
  shared_with_user_id: string;
  permission: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
  hidden_at: string | null;
  shared_with_displayed_at: string | null;
  created_at: string;
  updated_at: string;
  note?: Note;
  shared_by?: NoteShareProfile | null;
  shared_with?: NoteShareProfile | null;
}


export interface NotesQuery {
  folder_id?: string | null;
  template_id?: string;
  search?: string;
  is_favorite?: boolean;
  is_pinned?: boolean;
  is_archived?: boolean;
  deleted?: boolean;
  limit?: number;
  offset?: number;
}


export interface NoteFoldersQuery {
  parent_id?: string | null;
}


export interface ReceivedNoteSharesQuery {
  include_hidden?: boolean;
  limit?: number;
  offset?: number;
}


export interface CreateNotePayload {
  title?: string;
  template_id?: string | null;
  folder_id?: string | null;
}


export interface UpdateNotePayload {
  title?: string;
  content?: NoteContent;
  color?: string;
  folder_id?: string | null;
  is_favorite?: boolean;
  is_pinned?: boolean;
  is_archived?: boolean;
  position?: string | number;
  last_opened_at?: string | null;
}


export interface CreateNoteFolderPayload {
  name: string;
  parent_id?: string | null;
}


export interface RenameNoteFolderPayload {
  name: string;
}


export interface MoveNoteFolderPayload {
  parent_id: string | null;
}


export interface CreateNoteTagPayload {
  name: string;
  icon?: string;
  color?: string;
  sort_order?: number;
}


export interface UpdateNoteTagPayload {
  name?: string;
  icon?: string;
  color?: string;
  sort_order?: number;
}


export interface ReplaceNoteTagsPayload {
  tag_ids: string[];
}


export interface CreateNoteAttachmentPayload {
  file_id: string;
  attachment_type?: NoteAttachmentType;
  display_order?: number;
}


export interface UpdateNoteAttachmentPayload {
  attachment_type?: NoteAttachmentType;
  display_order?: number;
}


export interface CreateNoteSharePayload {
  recipient_id: string;
  expires_at?: string | null;
}


export interface GetNotesResponse {
  notes: Note[];
  count: number;
  limit: number;
  offset: number;
}


export interface GetNoteResponse {
  note: Note;
}


export interface CreateNoteResponse {
  note: Note;
}


export interface UpdateNoteResponse {
  note: Note;
}


export interface GetNoteFoldersResponse {
  folders: NoteFolder[];
}


export interface CreateNoteFolderResponse {
  folder: NoteFolder;
}


export interface UpdateNoteFolderResponse {
  folder: NoteFolder;
}


export interface GetNoteTagsResponse {
  tags: NoteTag[];
}


export interface CreateNoteTagResponse {
  tag: NoteTag;
}


export interface UpdateNoteTagResponse {
  tag: NoteTag;
}


export interface GetNoteTemplatesResponse {
  templates: NoteTemplate[];
}


export interface GetNoteAttachmentsResponse {
  attachments: NoteAttachment[];
}


export interface CreateNoteAttachmentResponse {
  attachment: NoteAttachment;
}


export interface UpdateNoteAttachmentResponse {
  attachment: NoteAttachment;
}


export interface UploadNoteAttachmentsResponse {
  attachments: NoteAttachment[];
  failed_files: NoteAttachmentUploadFailure[];
  success_count: number;
  failure_count: number;
}


export interface GetNoteShareRecipientsResponse {
  recipients: NoteShareRecipient[];
}


export interface CreateNoteShareResponse {
  share: NoteShare;
}


export interface UpdateNoteShareResponse {
  share: NoteShare;
}


export interface GetReceivedNoteSharesResponse {
  shares: NoteShare[];
  count: number;
  limit: number;
  offset: number;
}


export interface GetSentNoteSharesResponse {
  shares: NoteShare[];
  count: number;
  limit: number;
  offset: number;
}


export interface GetNoteOutgoingSharesResponse {
  shares: NoteShare[];
  count: number;
  limit: number;
  offset: number;
}


export interface GetSharedNoteResponse {
  note: Note;
  share: NoteShare;
}


export type CalendarEventKind =
  | 'virtual'
  | 'in_person'
  | 'hybrid';


export type CalendarEventSource =
  | 'beeapp'
  | 'google'
  | 'microsoft'
  | 'detached';


export type CalendarEventStatus =
  | 'confirmed'
  | 'cancelled';


export type CalendarSharePermission =
  | 'owner'
  | 'viewer'
  | 'editor';


export type CalendarAttendeeResponseStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'removed';


export type CalendarReminderChannel =
  | 'push'
  | 'in_app';


export type CalendarRecurrenceFrequency =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'custom';


export type CalendarDefaultView =
  | 'day'
  | 'week'
  | 'month'
  | 'agenda';


export interface Calendar {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  color: string;
  visibility: string;
  is_default: boolean;
  is_archived: boolean;
  timezone: string;
  integration_id: string | null;
  created_at: string;
  updated_at: string;
  share_permission: CalendarSharePermission;
}


export interface CalendarTag {
  id: string;
  owner_id: string;
  name: string;
  color: string;
  created_at: string;
  updated_at: string;
}


export interface CalendarConference {
  id?: string;
  event_id?: string;
  provider:
    | 'agora'
    | 'external'
    | 'google_meet'
    | 'microsoft_teams';
  label: string | null;
  join_url: string;
  external_conference_id?: string | null;
  status?: string;
  is_primary: boolean;
  metadata?: Record<string, unknown> | null;
  created_at?: string;
  updated_at?: string;
}


export interface CalendarReminder {
  id?: string;
  event_id?: string;
  recipient_id?: string;
  channel: CalendarReminderChannel;
  offset_minutes: number;
  all_day_reminder_time?: string | null;
  status?: string;
  scheduled_for?: string | null;
  sent_at?: string | null;
  cancelled_at?: string | null;
  failure_reason?: string | null;
  created_at?: string;
  updated_at?: string;
}


export interface CalendarRecurrence {
  id?: string;
  event_id?: string;
  rrule: string;
  frequency: CalendarRecurrenceFrequency;
  interval_count: number;
  week_days?: number[] | null;
  month_day?: number | null;
  nth_weekday?: number | null;
  until_at?: string | null;
  occurrence_count?: number | null;
  timezone?: string;
  created_at?: string;
  updated_at?: string;
}


export interface CalendarEventAttendee {
  id: string;
  event_id: string;
  attendee_kind: string;
  attendee_user_id: string | null;
  external_email: string | null;
  external_display_name: string | null;
  is_organizer: boolean;
  response_status: CalendarAttendeeResponseStatus;
  responded_at: string | null;
  invitation_sent_at: string | null;
  invitation_read_at: string | null;
  hidden_at: string | null;
  external_attendee_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}


export interface CalendarEvent {
  id: string;
  calendar_id: string;
  organizer_id: string;
  source: CalendarEventSource;
  status: CalendarEventStatus;
  event_kind: CalendarEventKind;
  custom_type_name: string | null;
  title: string;
  description: string | null;
  color: string;
  is_all_day: boolean;
  starts_at: string | null;
  ends_at: string | null;
  starts_on: string | null;
  ends_on: string | null;
  timezone: string;
  location_name: string | null;
  location_address: string | null;
  location_maps_url: string | null;
  is_private: boolean;
  notifications_enabled: boolean;
  metadata?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;

  attendees?: CalendarEventAttendee[];
  conferences?: CalendarConference[];
  reminders?: CalendarReminder[];
  tags?: CalendarTag[];
  recurrence?: CalendarRecurrence | null;

  viewer_permission?: CalendarSharePermission
    | 'organizer'
    | null;

  can_edit?: boolean;
  can_delete?: boolean;
  can_manage_attendees?: boolean;

  current_user_attendee?: CalendarEventAttendee | null;

  current_user_response?: CalendarAttendeeResponseStatus
    | null;
}


export interface CalendarPreferences {
  user_id: string;
  timezone: string;
  week_starts_on: 0 | 1;
  show_weekends: boolean;
  default_view: CalendarDefaultView;
  default_event_color: string;
  default_event_kind: CalendarEventKind;
  default_reminders: CalendarReminder[];
  show_declined_events: boolean;
  notify_invitations: boolean;
  notify_rsvp_updates: boolean;
  notify_event_changes: boolean;
  notify_reminders: boolean;
  notify_sync_errors: boolean;
  notify_conflicts: boolean;
  created_at: string;
  updated_at: string;
}


export interface CalendarUserSearchResult {
  user_id: string;
  email: string | null;
  first_name: string;
  last_name: string;
  phone_dial_code?: string | null;
  phone_number?: string | null;
}


export interface CalendarEventsQuery {
  range_start: string;
  range_end: string;
  calendar_ids?: string[];
  source?: CalendarEventSource;
  event_kind?: CalendarEventKind;
  tag_ids?: string[];
  include_cancelled?: boolean;
  include_declined?: boolean;
  search?: string;
  limit?: number;
}


export interface CreateCalendarPayload {
  name: string;
  description?: string | null;
  color?: string;
  timezone?: string;
}


export interface CreateCalendarEventPayload {
  calendar_id: string;
  title: string;
  description?: string | null;
  event_kind?: CalendarEventKind;
  custom_type_name?: string | null;
  color?: string;
  is_all_day?: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
  timezone?: string;
  location_name?: string | null;
  location_address?: string | null;
  location_maps_url?: string | null;
  is_private?: boolean;
  notifications_enabled?: boolean;
  tag_ids?: string[];
  conferences?: CalendarConference[];
  attendee_ids?: string[];
  reminders?: CalendarReminder[];
  recurrence?: CalendarRecurrence | null;
}


export interface UpdateCalendarEventPayload {
  calendar_id?: string;
  title?: string;
  description?: string | null;
  event_kind?: CalendarEventKind;
  custom_type_name?: string | null;
  color?: string;
  is_all_day?: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
  timezone?: string;
  location_name?: string | null;
  location_address?: string | null;
  location_maps_url?: string | null;
  is_private?: boolean;
  notifications_enabled?: boolean;
  tag_ids?: string[];
  conferences?: CalendarConference[];
  attendee_ids?: string[];
  reminders?: CalendarReminder[];
  recurrence?: CalendarRecurrence | null;
}


export interface DuplicateCalendarEventPayload {
  calendar_id?: string;
  starts_at?: string | null;
  ends_at?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
  include_attendees?: boolean;
  include_reminders?: boolean;
  include_recurrence?: boolean;
}


export interface CalendarConflictQuery {
  is_all_day: boolean;
  starts_at?: string | null;
  ends_at?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
  exclude_event_id?: string;
}


export interface CalendarConflict {
  event_id: string;
  calendar_id: string;
  calendar_name: string;
  calendar_color: string;
  source: CalendarEventSource;
  event_kind: CalendarEventKind;
  is_all_day: boolean;
  starts_at: string | null;
  ends_at: string | null;
  starts_on: string | null;
  ends_on: string | null;
  details_hidden: boolean;
}


export interface GetCalendarBootstrapResponse {
  preferences: CalendarPreferences;
  calendars: Calendar[];
  tags: CalendarTag[];
  events: CalendarEvent[];
  count: number;
  range_start: string;
  range_end: string;
}


export interface GetCalendarEventsResponse {
  events: CalendarEvent[];
  count: number;
  range_start: string;
  range_end: string;
}


export interface GetCalendarEventResponse {
  event: CalendarEvent;
}


export interface CreateCalendarResponse {
  calendar: Calendar;
}


export interface CreateCalendarEventResponse {
  event: CalendarEvent;
}


export interface UpdateCalendarEventResponse {
  event: CalendarEvent;
}


export interface SearchCalendarUsersResponse {
  users: CalendarUserSearchResult[];
}


export interface RespondToCalendarEventResponse {
  attendee: CalendarEventAttendee;
}


export interface GetCalendarConflictsResponse {
  has_conflicts: boolean;
  conflicts: CalendarConflict[];
  count: number;
}

export type IntegrationProvider =
  | 'google'
  | 'microsoft'
  | 'slack'
  | 'meta'
  | 'dropbox'
  | 'notion'
  | 'other';

export type IntegrationConnectionStatus =
  | 'pending'
  | 'connected'
  | 'reauth_required'
  | 'revoked'
  | 'error'
  | 'disconnected';

export type IntegrationCapability =
  | 'calendar'
  | 'mail'
  | 'contacts'
  | 'storage'
  | 'messaging'
  | 'tasks'
  | 'crm'
  | 'analytics'
  | 'other';

export interface IntegrationConnection {
  id: string;
  user_id: string;
  provider: IntegrationProvider;
  provider_account_id: string;
  provider_tenant_id: string | null;
  provider_email: string | null;
  provider_display_name: string | null;
  provider_avatar_url: string | null;
  status: IntegrationConnectionStatus;
  granted_scopes: string[];
  capabilities: IntegrationCapability[];
  token_expires_at: string | null;
  last_token_refresh_at: string | null;
  last_successful_auth_at: string | null;
  reauth_required_at: string | null;
  disconnected_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface IntegrationProviderCatalogItem {
  id: IntegrationProvider;
  name: string;
  status: 'available' | 'coming_soon';
  capabilities: IntegrationCapability[];
}

export interface GetIntegrationCatalogResponse {
  providers: IntegrationProviderCatalogItem[];
}

export interface GetIntegrationConnectionsResponse {
  connections: IntegrationConnection[];
}

export interface GetIntegrationConnectionResponse {
  connection: IntegrationConnection;
}

export type IntegrationOAuthClientChannel =
  | 'mobile'
  | 'web';

export interface StartIntegrationAuthorizationPayload {
  capabilities?: IntegrationCapability[];
  client_channel?: IntegrationOAuthClientChannel;
}

export interface StartIntegrationAuthorizationResponse {
  request_id: string;
  authorization_url: string;
  browser_start_path: string;
  expires_at: string;
}

export interface ConfirmIntegrationOAuthResponse {
  connection: IntegrationConnection;
}

export type CalendarIntegrationStatus =
  | 'active'
  | 'reauth_required'
  | 'disconnected'
  | 'error'
  | 'pending'
  | 'inactive'
  | string;

export type CalendarIntegrationSyncStatus =
  | 'ready'
  | 'reauthorize'
  | 'unavailable'
  | string;

export type ExternalCalendarVisibility =
  | 'visible'
  | 'hidden';

export type ExternalCalendarAccessLevel =
  | 'read'
  | 'read_write'
  | 'owner'
  | 'free_busy'
  | string;

export interface CalendarIntegrationOAuthConnection {
  id: string;
  user_id: string;
  provider: IntegrationProvider;
  provider_account_id: string;
  provider_tenant_id: string | null;
  provider_email: string | null;
  provider_display_name: string | null;
  provider_avatar_url: string | null;
  status: IntegrationConnectionStatus;
  granted_scopes: string[];
  capabilities: IntegrationCapability[];
  token_expires_at: string | null;
  last_token_refresh_at: string | null;
  last_successful_auth_at: string | null;
  reauth_required_at: string | null;
  disconnected_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface CalendarIntegration {
  id: string;
  user_id: string;
  provider: IntegrationProvider;
  provider_account_id: string;
  provider_email: string | null;
  provider_display_name: string | null;
  granted_scopes: string[];
  token_expires_at: string | null;
  status: CalendarIntegrationStatus;
  connected_at: string | null;
  last_successful_sync_at: string | null;
  last_attempted_sync_at: string | null;
  next_sync_at: string | null;
  reauth_required_at: string | null;
  disconnected_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  integration_connection_id: string | null;
  integration_connection: CalendarIntegrationOAuthConnection | null;
  sync_status: CalendarIntegrationSyncStatus;
  can_sync: boolean;
  requires_reauthorization: boolean;
  status_reason: string | null;
}

export interface ExternalCalendarBeeAppCalendar {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  color: string;
  visibility: string;
  is_default: boolean;
  is_archived: boolean;
  timezone: string;
  created_at: string;
  updated_at: string;
}

export interface ExternalCalendar {
  id: string;
  integration_id: string;
  provider_calendar_id: string;
  name: string;
  description: string | null;
  timezone: string | null;
  provider_color: string | null;
  display_color: string | null;
  access_level: ExternalCalendarAccessLevel;
  is_primary: boolean;
  is_selected: boolean;
  is_visible: ExternalCalendarVisibility;
  sync_cursor: string | null;
  last_successful_sync_at: string | null;
  last_attempted_sync_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  beeapp_calendar?: ExternalCalendarBeeAppCalendar;
  account_color?: string;
}

export interface UpdateExternalCalendarPreferencesPayload {
  is_selected?: boolean;
  is_visible?: ExternalCalendarVisibility;
}

export interface GetCalendarIntegrationsResponse {
  integrations: CalendarIntegration[];
}

export interface GetCalendarIntegrationResponse {
  integration: CalendarIntegration;
}

export interface GetExternalCalendarsResponse {
  external_calendars: ExternalCalendar[];
}

export interface DiscoverExternalCalendarsResponse {
  integration_id: string;
  provider: IntegrationProvider;
  account_color: string;
  discovered_count: number;
  external_calendars: ExternalCalendar[];
}

export interface UpdateExternalCalendarPreferencesResponse {
  external_calendar: ExternalCalendar;
}

export interface SyncCalendarIntegrationPayload {
  force_full_sync?: boolean;
}

export interface SyncCalendarIntegrationResponse {
  integration_id: string;
  provider: IntegrationProvider;
  synced_external_calendar_count: number;
  fetched_event_count: number;
  created_event_count: number;
  updated_event_count: number;
  skipped_event_count: number;
  synced_events_count: number;
  integration: CalendarIntegration;
}

export type MailProvider =
  | 'google'
  | 'microsoft';

export type MailFolder =
  | 'inbox'
  | 'sent'
  | 'drafts'
  | 'archived'
  | 'spam'
  | 'trash';

export type MailDirection =
  | 'inbound'
  | 'outbound'
  | 'unknown'
  | string;

export type MailMessageStatus =
  | 'received'
  | 'sent'
  | 'draft'
  | 'archived'
  | 'trashed'
  | string;

export type MailIntegrationStatus =
  | 'active'
  | 'reauth_required'
  | 'disconnected'
  | 'error'
  | 'pending'
  | 'inactive'
  | string;

export type MailIntegrationSyncStatus =
  | 'ready'
  | 'reauthorize'
  | 'unavailable'
  | string;

export interface MailIntegrationOAuthConnection {
  id: string;
  user_id: string;
  provider: IntegrationProvider;
  provider_account_id: string;
  provider_tenant_id: string | null;
  provider_email: string | null;
  provider_display_name: string | null;
  provider_avatar_url: string | null;
  status: IntegrationConnectionStatus;
  granted_scopes: string[];
  capabilities: IntegrationCapability[];
  token_expires_at: string | null;
  last_token_refresh_at: string | null;
  last_successful_auth_at: string | null;
  reauth_required_at: string | null;
  disconnected_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface MailIntegration {
  id: string;
  user_id: string;
  integration_connection_id: string | null;
  provider: MailProvider;
  provider_account_id: string;
  provider_email: string | null;
  provider_display_name: string | null;
  status: MailIntegrationStatus;
  connected_at: string | null;
  initial_sync_completed_at: string | null;
  initial_sync_started_at: string | null;
  last_successful_sync_at: string | null;
  last_attempted_sync_at: string | null;
  next_sync_at: string | null;
  sync_cursor: string | null;
  sync_cursor_updated_at: string | null;
  reauth_required_at: string | null;
  disconnected_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  integration_connection: MailIntegrationOAuthConnection | null;
  sync_status: MailIntegrationSyncStatus;
  can_sync: boolean;
  requires_reauthorization: boolean;
  status_reason: string | null;
}

export interface MailMessageSender {
  email: string | null;
  display_name: string | null;
}

export interface MailMessageRecipient {
  id?: string;
  recipient_type?: 'to' | 'cc' | 'bcc' | 'from' | 'reply_to' | string;
  email: string | null;
  display_name: string | null;
}

export interface MailMessageAttachment {
  id: string;
  source?: string | null;
  provider_attachment_id: string | null;
  provider_message_attachment_id: string | null;
  filename: string;
  mime_type: string | null;
  size_bytes: number | null;
  content_id: string | null;
  content_disposition: string | null;
  is_inline: boolean;
  checksum_sha256?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at?: string;
  updated_at?: string;
}

export interface MailMessageRecipients {
  from?: MailMessageRecipient[];
  to?: MailMessageRecipient[];
  cc?: MailMessageRecipient[];
  bcc?: MailMessageRecipient[];
  reply_to?: MailMessageRecipient[];
}

export interface MailMessage {
  id: string;
  mail_integration_id: string;
  provider: MailProvider;
  provider_message_id?: string | null;
  provider_thread_id: string | null;
  provider_conversation_id: string | null;
  direction: MailDirection;
  status: MailMessageStatus;
  folder: MailFolder;
  is_read: boolean;
  is_starred: boolean;
  is_archived?: boolean;
  is_spam?: boolean;
  is_trashed?: boolean;
  subject: string | null;
  body_preview: string | null;
  snippet: string | null;
  body_text?: string | null;
  body_html?: string | null;
  sent_at: string | null;
  received_at: string | null;
  has_attachments: boolean;
  attachment_count: number;
  sender: MailMessageSender | null;
  recipients?: MailMessageRecipients;
  attachments?: MailMessageAttachment[];
  created_at?: string | null;
  updated_at?: string | null;
  last_synced_at?: string | null;
}


export interface UpdateMailMessageStatePayload {
  is_read?: boolean;
  is_starred?: boolean;
}

export interface UpdateMailMessageStateResponse {
  message: MailMessage;
}

export interface MoveMailMessagePayload {
  folder:
    | 'inbox'
    | 'archived'
    | 'spam'
    | 'trash';
}

export interface MoveMailMessageResponse {
  message: MailMessage;
}

export type MailBodyContentType =
  | 'text'
  | 'html';

export interface MailDraftRecipientPayload {
  email: string;
  display_name?: string | null;
}

export interface CreateMailDraftPayload {
  integration_id: string;
  to?: MailDraftRecipientPayload[];
  cc?: MailDraftRecipientPayload[];
  bcc?: MailDraftRecipientPayload[];
  subject?: string | null;
  body?: string | null;
  body_content_type?: MailBodyContentType;
  file_ids?: string[];
}

export interface UpdateMailDraftPayload {
  integration_id?: string;
  to?: MailDraftRecipientPayload[];
  cc?: MailDraftRecipientPayload[];
  bcc?: MailDraftRecipientPayload[];
  subject?: string | null;
  body?: string | null;
  body_content_type?: MailBodyContentType;
  file_ids?: string[];
}

export interface CreateMailDraftResponse {
  message: MailMessage;
}

export interface UpdateMailDraftResponse {
  message: MailMessage;
}

export interface SendMailDraftResponse {
  message: MailMessage;
}

export interface MailMessagesQuery {
  integration_id?: string;
  folder?: MailFolder;
  unread_only?: boolean;
  starred_only?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface MailMessagesPagination {
  limit: number;
  offset: number;
  count: number;
  total_count: number;
  has_more: boolean;
  next_offset: number | null;
}

export interface GetMailIntegrationsResponse {
  integrations: MailIntegration[];
}

export interface GetMailIntegrationResponse {
  integration: MailIntegration;
}

export interface GetMailMessagesResponse {
  messages: MailMessage[];
  pagination: MailMessagesPagination;
}

export interface GetMailMessageResponse {
  message: MailMessage;
}

export interface MailSyncPayload {
  integration_ids?: string[];
  force_full_sync?: boolean;
}

export interface MailSyncRun {
  id: string;
  user_id?: string;
  mail_integration_id: string;
  trigger: string;
  status: string;
  is_full_sync: boolean;
  started_at: string;
  completed_at: string | null;
  messages_fetched_count: number;
  messages_created_count: number;
  messages_updated_count: number;
  messages_deleted_count: number;
  messages_skipped_count: number;
  cursor_before: string | null;
  cursor_after: string | null;
  error_code: string | null;
  error_message: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface MailSyncIntegrationResult {
  in_progress?: boolean;
  has_more?: boolean;
  integration_id: string;
  provider: MailProvider;
  sync_run: MailSyncRun;
  fetched_message_count: number;
  created_message_count: number;
  updated_message_count: number;
  skipped_message_count: number;
  initial_sync: boolean;
  cursor_after: string | null;
}

export interface MailSyncFailure {
  integration_id?: string;
  provider?: MailProvider;
  detail?: string;
  error_code?: string;
}

export interface MailSyncResponse {
  requested_integration_count: number;
  synced_integration_count: number;
  failed_integration_count: number;
  results: MailSyncIntegrationResult[];
  failures: MailSyncFailure[];
}

/* ============================================================
 * Statuses
 * ============================================================ */

export type StatusActorType =
  | 'profile'
  | 'commercial_profile';

export type StatusStoryKind =
  | 'text'
  | 'image'
  | 'gif'
  | 'video';

export interface StatusActor {
  actor_type: StatusActorType;
  actor_id: string;
  profile_id: string | null;
  commercial_profile_id: string | null;
  display_name: string;
  avatar_file_id: string | null;
  avatar_url: string | null;
  avatar_url_expires_in_seconds: number | null;
}

export interface StatusMedia {
  id: string;
  bucket_id: string;
  storage_path: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  url: string | null;
  url_expires_in_seconds: number | null;
}

export interface StatusImageLayer {
  id: string;
  file_id?: string | null;
  bucket_id: string;
  storage_path: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  size: number;
  sort_order: number;
  url: string | null;
  url_expires_in_seconds: number | null;
}

export interface StatusImageLayerUpload {
  id: string;
  uri: string;
  name: string;
  mimeType: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  size: number;
  sortOrder: number;
}

export interface StatusCommercialOfferLink {
  commercial_offer_id: string;
  commercial_offer_image_id: string;
  image_layer_id: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  size: number;

  commercial_profile_id?: string;
  offer_title_snapshot?: string;
  offer_kind_snapshot?: 'product' | 'service';

  image_file_id?: string;
  image_bucket_id?: string;
  image_storage_path?: string;
  image_original_name?: string;
  image_mime_type?: string;
  image_size_bytes?: number;
  image_url?: string | null;
  image_url_expires_in_seconds?: number | null;
}

export interface StatusStory {
  id: string;
  actor: StatusActor;
  kind: StatusStoryKind;
  caption: string | null;
  text_content: string | null;
  text_background_id: string | null;
  editor_metadata: Record<string, unknown>;
  created_at: string;
  expires_at: string;
  manually_archived_at: string | null;
  deleted_at: string | null;
  is_owner: boolean;
  is_viewed: boolean;
  media: StatusMedia | null;
  image_layers: StatusImageLayer[];
  commercial_offer_link?: StatusCommercialOfferLink | null;
  viewer_count?: number;
  reply_allowed?: boolean;
}

export interface StatusTextBackground {
  id: string;
  code: string;
  label: string;
  hex_color: string;
  sort_order: number;
}

export interface StatusFeedAuthor {
  actor_type: StatusActorType;
  actor_id: string;
  profile_id: string | null;
  commercial_profile_id: string | null;
  display_name: string;
  avatar_file_id: string | null;
  avatar_url: string | null;
  avatar_url_expires_in_seconds: number | null;
  active_story_count: number;
  unseen_story_count: number;
  has_unseen: boolean;
  latest_story_at: string;
}

export interface StatusFeedItem {
  author: StatusFeedAuthor;
  stories: StatusStory[];
}

export type StatusFollowState =
  | 'pending'
  | 'accepted'
  | 'rejected';

export interface StatusFollow {
  id: string;
  follower_profile_id: string;
  target_actor_type: StatusActorType;
  target_profile_id: string | null;
  target_commercial_profile_id: string | null;
  state: StatusFollowState;
  requested_at: string | null;
  responded_at: string | null;
  accepted_at: string | null;
  rejected_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface CreateStatusFollowPayload {
  target_actor_type: StatusActorType;
  target_profile_id?: string | null;
  target_commercial_profile_id?: string | null;
}

export interface CreateStatusFollowResponse {
  follow: StatusFollow;
}

export interface StatusFollowTarget {
  actor_type: StatusActorType;
  profile_id: string | null;
  commercial_profile_id: string | null;
  display_name: string;
  avatar_file_id: string | null;
  avatar_url: string | null;
  is_available: boolean;
}

export interface StatusFollowListItem {
  id: string;
  state: StatusFollowState;
  requested_at: string;
  responded_at: string | null;
  accepted_at: string | null;
  rejected_at: string | null;
  target: StatusFollowTarget;
}

export interface StatusFollowDiscoverItem {
  actor_type: StatusActorType;
  profile_id: string | null;
  commercial_profile_id: string | null;
  identity_id: string | null;
  display_name: string;
  avatar_file_id: string | null;
  avatar_url: string | null;
  occupation?: string | null;
  follow_id: string | null;
  follow_state: StatusFollowState | null;
}

export interface StatusFollowDiscoverQuery {
  q: string;
  limit?: number;
  cursor?: string;
}

export interface StatusFollowListQuery {
  actor_type?: StatusActorType;
  commercial_profile_id?: string;
  limit?: number;
  cursor?: string;
}

export interface StatusFollowersQuery
  extends StatusFollowListQuery {
  actor_type?: StatusActorType;
  commercial_profile_id?: string;
}

export interface GetStatusFollowDiscoverResponse {
  query: string;
  limit: number;
  items: StatusFollowDiscoverItem[];
  next_cursor: string | null;
}

export interface GetStatusFollowingResponse {
  items: StatusFollowListItem[];
  count: number;
  limit: number;
  next_cursor: string | null;
}

export interface GetStatusFollowersResponse {
  items: StatusFollowListItem[];
  count: number;
  limit: number;
  next_cursor: string | null;
}

export interface GetStatusFollowRequestsResponse {
  items: StatusFollowListItem[];
  count: number;
  limit: number;
  next_cursor: string | null;
}

export interface UpdateStatusFollowResponse {
  follow: StatusFollow;
}

export interface StatusProfileStories {
  actor: StatusActor | null;
  stories: StatusStory[];
}

export interface StatusCommercialProfileStories {
  actor: StatusActor;
  stories: StatusStory[];
}

export interface StatusMineActive {
  profile: StatusProfileStories;
  commercial_profiles: StatusCommercialProfileStories[];
}

export interface StatusMineResponse {
  active: StatusMineActive;
  archive: StatusMineActive | null;
}

export interface StatusViewer {
  profile_id: string;
  display_name: string;
  avatar_file_id: string | null;
  avatar_url: string | null;
  avatar_url_expires_in_seconds: number | null;
  viewed_at: string;
}

export interface StatusStoryView {
  id?: string;
  story_id?: string;
  viewer_profile_id?: string;
  viewed_at?: string;
  [key: string]: unknown;
}

export interface StatusReplyResult {
  conversation?: unknown;
  message?: unknown;
  [key: string]: unknown;
}

export interface StatusFeedQuery {
  limit?: number;
}

export interface StatusMineQuery {
  include_archived?: boolean;
}

export interface StatusDetailQuery {
  include_archived?: boolean;
}

export interface StatusFollowersQuery {
  actor_type?: StatusActorType;
  commercial_profile_id?: string;
  limit?: number;
  cursor?: string;
}

export interface CreateTextStatusPayload {
  actor_type?: StatusActorType;
  actor_commercial_profile_id?: string;
  kind: 'text';
  caption?: string | null;
  text_content: string;
  text_background_id: string;
  editor_metadata?: Record<string, unknown>;
  image_layers?: StatusImageLayerUpload[];
  commercial_offer_link?: StatusCommercialOfferLink;
}

export interface CreateMediaStatusPayload {
  actor_type?: StatusActorType;
  actor_commercial_profile_id?: string;
  kind: 'image' | 'gif' | 'video';
  caption?: string | null;
  editor_metadata?: Record<string, unknown>;
  duration_seconds?: number;
  image_layers?: StatusImageLayerUpload[];
  commercial_offer_link?: StatusCommercialOfferLink;
}

export interface CreateStatusResponse {
  status: StatusStory;
}

export interface GetStatusTextBackgroundsResponse {
  backgrounds: StatusTextBackground[];
}

export interface GetStatusFeedResponse {
  items: StatusFeedItem[];
  limit: number;
}

export interface GetStatusDetailResponse {
  status: StatusStory;
}

export interface ArchiveStatusResponse {
  status: StatusStory;
  archived: boolean;
}

export interface RegisterStatusViewResponse {
  view: StatusStoryView;
}

export interface GetStatusViewersResponse {
  story_id: string;
  count: number;
  viewers: StatusViewer[];
}

export interface SendStatusReplyPayload {
  sender_identity_id: string;
  body: string;
}

/* ============================================================
 * Chat
 * ============================================================ */

export type ChatConversationType =
  | 'direct'
  | 'group'
  | 'ai';

export type ChatGroupPostingPolicy =
  | 'all_members'
  | 'admins_only';

export type ChatParticipantRole =
  | 'owner'
  | 'admin'
  | 'member';

export type ChatGroupInviteStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'cancelled'
  | 'expired';

export type ChatMessageType =
  | 'text'
  | 'image'
  | 'file'
  | 'audio'
  | 'location'
  | 'system';

export type ChatMessageStatus =
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed';

export interface ChatContactSocialLink {
  platform: string;
  url: string;
}

export interface ChatContactProfile {
  identity_id: string;
  identity_type: 'profile' | 'commercial_profile';
  profile_id: string | null;
  commercial_profile_id: string | null;
  display_name: string;
  occupation: string | null;
  location: string | null;
  social_links: ChatContactSocialLink[];
  avatar_file_id: string | null;
  is_available: boolean;
}

export interface ChatProfileSummary {
  id: string;
  first_name: string;
  last_name: string;
  email?: string | null;
  occupation?: string | null;
  location?: string | null;
  avatar_url?: string | null;
  is_verified?: boolean;
  is_online?: boolean;
  last_seen_at?: string | null;
}

export interface ChatParticipant {
  id: string;
  conversation_id: string;
  identity_id: string;
  user_id: string;
  role: ChatParticipantRole;
  joined_at: string;
  left_at?: string | null;
  removed_at?: string | null;
  removed_by_identity_id?: string | null;
  cleared_at?: string | null;
  cleared_before_message_id?: string | null;
  last_read_message_id?: string | null;
  last_read_at?: string | null;
  last_delivered_message_id?: string | null;
  last_delivered_at?: string | null;
  unread_count?: number;
  notifications_enabled?: boolean;
  is_pinned?: boolean;
  muted_until?: string | null;
  created_at?: string;
  updated_at?: string;
  user?: ChatProfileSummary | null;
}

export interface ChatConversationPermissions {
  own_role: ChatParticipantRole | null;
  is_active_participant: boolean;
  can_send_messages: boolean;
  can_invite_members: boolean;
  can_remove_members: boolean;
  can_promote_members: boolean;
  can_demote_admins: boolean;
  can_update_group: boolean;
  can_transfer_ownership: boolean;
  can_deactivate_group: boolean;
  can_leave_group: boolean;
}

export interface ChatAttachment {
  id: string;
  message_id?: string;
  file_id?: string | null;
  name: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  url?: string | null;
  thumbnail_url?: string | null;
  duration_seconds?: number | null;
}

export interface ChatReplyPreview {
  id: string;
  sender_name: string;
  content: string;
  message_type: ChatMessageType;
}

export interface ChatMessageReference {
  type: string;
  id: string;
  is_available: boolean;
  unavailable_reason?: string | null;
}

export interface ChatStatusStoryReference extends ChatMessageReference {
  type: 'status_story';
  status?: StatusStory | null;
}

export interface ChatMessageReaction {
  id: string;
  message_id: string;
  identity_id: string;
  owner_user_id?: string;
  emoji: string;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  sender_identity_id?: string | null;
  sequence_number?: number;
  message_type: ChatMessageType;
  content: string;
  metadata?: Record<string, unknown>;
  status: ChatMessageStatus;
  created_at: string;
  updated_at?: string;
  edited_at?: string | null;
  deleted_at?: string | null;
  destroyed_at?: string | null;
  reply_to_id?: string | null;
  reply_to?: ChatReplyPreview | null;
  reference_type?: string | null;
  reference_id?: string | null;
  reference?: ChatMessageReference | ChatStatusStoryReference | null;
  attachments?: ChatAttachment[];
  sender?: ChatProfileSummary | null;
  is_pinned?: boolean;
  pinned_at?: string | null;
  is_sent_by_ai?: boolean;
  reactions?: ChatMessageReaction[];
}

export interface ChatConversation {
  reaction_preview?: {
    message_id: string;
    identity_id: string;
    emoji: string;
    created_at: string;
    event_sequence: number;
    deleted?: boolean;
  } | null;
  id: string;
  conversation_type: ChatConversationType;
  business_id?: string | null;
  name: string | null;
  description?: string | null;
  avatar_url?: string | null;
  cached_avatar_url?: string | null;
  image_file_id?: string | null;
  created_by_id?: string | null;
  created_by_identity_id?: string | null;
  posting_identity_id?: string | null;
  posting_policy?: ChatGroupPostingPolicy | null;
  created_at: string;
  updated_at: string;
  last_message_at?: string | null;
  last_message?: ChatMessage | null;
  participants?: ChatParticipant[];
  own_participant?: ChatParticipant | null;
  permissions?: ChatConversationPermissions | null;
  unread_count: number;
  is_pinned?: boolean;
  is_muted?: boolean;
  is_archived?: boolean;
  is_protected?: boolean;
  is_ai?: boolean;
  direct_profile?: ChatProfileSummary | null;
  other_identity_id?: string | null;
  other_identity_type?: 'profile' | 'commercial_profile' | null;
  other_profile_id?: string | null;
  other_commercial_profile_id?: string | null;
  other_display_name?: string | null;
  other_logo_file_id?: string | null;
  commercial?: {
    id: string;
    display_name: string;
    logo_file_id?: string | null;
  } | null;
}

export interface ChatGroupInvite {
  id: string;
  conversation_id: string;
  invited_identity_id: string;
  invited_by_identity_id: string;
  status: ChatGroupInviteStatus;
  responded_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  conversation?: ChatConversation | null;
  invited_identity?: ChatIdentitySummary | null;
  invited_by_identity?: ChatIdentitySummary | null;
}

export interface ChatIdentitySummary {
  id: string;
  identity_type: 'profile' | 'commercial_profile' | null;
  profile_id: string | null;
  commercial_profile_id: string | null;
  display_name: string;
  avatar_file_id: string | null;
  avatar_url?: string | null;
  is_active: boolean;
  is_available: boolean;
}

export interface ChatConversationsQuery {
  archived?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ChatMessagesQuery {
  limit?: number;
  offset?: number;
  before?: string;
}

export interface SearchChatUsersQuery {
  q: string;
  limit?: number;
}

export interface CreateDirectConversationPayload {
  user_id: string;
}

export interface CreateGroupConversationPayload {
  name: string;
  description?: string | null;
  posting_policy?: ChatGroupPostingPolicy;
  image_file_id?: string | null;
}

export interface UpdateChatConversationPayload {
  name?: string;
  description?: string | null;
  posting_policy?: ChatGroupPostingPolicy;
  image_file_id?: string | null;
  is_muted?: boolean;
  is_archived?: boolean;
  is_pinned?: boolean;
}

export interface SendChatMessagePayload {
  content: string;
  message_type?: ChatMessageType;
  reply_to_id?: string | null;
  file_ids?: string[];
}

export interface UpdateChatMessagePayload {
  content: string;
}

export interface AddChatParticipantsPayload {
  user_ids: string[];
}

export interface ChatSearchUser {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  occupation?: string | null;
  location?: string | null;
  avatar_url?: string | null;
  is_verified?: boolean;
  is_online?: boolean;
}

export interface GetChatConversationsResponse {
  conversations: ChatConversation[];
  count: number;
  limit: number;
  offset: number;
}

export interface GetChatConversationResponse {
  conversation: ChatConversation;
}

export interface CreateChatConversationResponse {
  conversation: ChatConversation;
}

export interface UpdateChatConversationResponse {
  conversation: ChatConversation;
}

export interface GetChatMessagesResponse {
  messages: ChatMessage[];
  count: number;
  limit: number;
  offset: number;
  has_more?: boolean;
  next_offset?: number | null;
}

export interface GetChatMessageResponse {
  message: ChatMessage;
}

export interface SendChatMessageResponse {
  message: ChatMessage;
}

export interface UpdateChatMessageResponse {
  message: ChatMessage;
}

export interface GetChatParticipantsResponse {
  participants: ChatParticipant[];
}

export interface AddChatParticipantsResponse {
  participants: ChatParticipant[];
}

export interface SearchChatUsersResponse {
  users: ChatSearchUser[];
}

/* ============================================================
 * Chat realtime and push events
 * ============================================================ */

export type ChatRealtimeEventType =
  | 'chat.message.created'
  | 'chat.message.updated'
  | 'chat.message.deleted'
  | 'chat.conversation.updated'
  | 'chat.participant.added'
  | 'chat.participant.removed'
  | 'chat.participant.left'
  | 'chat.read.updated';

export interface ChatConversationRealtimePatch {
  id: string;
  last_message_at?: string | null;
  unread_count?: number;
  updated_at?: string;
}

export interface ChatMessageCreatedRealtimePayload {
  conversation_id: string;
  message: ChatMessage;
  conversation_patch?: ChatConversationRealtimePatch | null;
}

export interface ChatMessageUpdatedRealtimePayload {
  conversation_id: string;
  message: ChatMessage;
  conversation_patch?: ChatConversationRealtimePatch | null;
}

export interface ChatMessageDeletedRealtimePayload {
  conversation_id: string;
  message_id: string;
  deleted_at?: string | null;
  destroyed_at?: string | null;
  conversation_patch?: ChatConversationRealtimePatch | null;
}

export interface ChatConversationUpdatedRealtimePayload {
  conversation: ChatConversation;
}

export interface ChatParticipantRealtimePayload {
  conversation_id: string;
  participant: ChatParticipant;
}

export interface ChatReadUpdatedRealtimePayload {
  conversation_id: string;
  identity_id: string;
  last_read_message_id: string | null;
  last_read_at: string | null;
}

export type ChatRealtimeEventPayload =
  | ChatMessageCreatedRealtimePayload
  | ChatMessageUpdatedRealtimePayload
  | ChatMessageDeletedRealtimePayload
  | ChatConversationUpdatedRealtimePayload
  | ChatParticipantRealtimePayload
  | ChatReadUpdatedRealtimePayload;

export interface ChatRealtimeEvent {
  event_id: string;
  event_type: ChatRealtimeEventType;
  version: 1;
  occurred_at: string;
  payload: ChatRealtimeEventPayload;
}

/*
 * Payload mínimo que debe llegar mediante Expo Push.
 *
 * Para conversaciones no protegidas, el backend puede incluir `message`
 * y `conversation_patch` para que la UI se actualice sin una petición HTTP.
 * En chats protegidos, se recomienda enviar únicamente identificadores.
 */
export interface ChatPushNotificationData {
  module?: 'chat';
  type?: ChatRealtimeEventType | 'chat_message';
  event_id?: string;
  event_type?: ChatRealtimeEventType;
  version?: number | string;
  occurred_at?: string;
  conversation_id?: string;
  message_id?: string;
  sequence_number?: number | string;
  message?: ChatMessage;
  conversation_patch?: ChatConversationRealtimePatch | null;
  protected?: boolean | string;
}

export type AssistantTone = 'formal' | 'cercano' | 'neutro';

export type AssistantLevel = 'sugerir' | 'confirmar' | 'automatico';

export interface AssistantPermissions {
  calendar: boolean;
  notes: boolean;
  mail: boolean;
  marketplace: boolean;
  send_messages: boolean;
}

export interface AssistantAutoReplyEntitlements {
  chat_auto_reply_personal: boolean;
  chat_auto_reply_business: boolean;
}

export interface AssistantSettings {
  user_id: string;
  name: string;
  tone: AssistantTone;
  voice: string;
  voice_activation: boolean;
  assistance_level: AssistantLevel;
  memory_enabled: boolean;
  permissions: AssistantPermissions;
  /** Si el acceso rápido al asistente aparece fijado en el inbox de chat. */
  inbox_pinned?: boolean;
  /** Si las notificaciones del asistente en inbox están silenciadas. */
  inbox_muted?: boolean;
  /** Auto-respuesta global en chats personales 1-a-1 (direct). */
  auto_reply_personal_enabled?: boolean;
  /** Auto-respuesta global en chats de negocios propios (business). */
  auto_reply_business_enabled?: boolean;
  /** Instrucciones personalizadas del usuario para chats personales 1-a-1. */
  auto_reply_personal_prompt?: string;
  /** Minutos de pausa automática cuando el humano responde manualmente en un chat. */
  auto_reply_pause_minutes?: number;
  /** Permisos efectivos otorgados por el plan y/o overrides del Superadmin (solo lectura). */
  entitlements?: AssistantAutoReplyEntitlements;
  language: string;
  updated_at: string | null;
}

export type ConversationAiAutoReplyScope = 'personal' | 'business';

export interface ConversationAiAutoReplyState {
  conversation_id: string;
  supported: boolean;
  scope: ConversationAiAutoReplyScope | null;
  business_id?: string | null;
  entitled: boolean;
  global_enabled: boolean;
  business_enabled: boolean;
  conversation_override: boolean | null;
  effective_enabled: boolean;
  paused_until: string | null;
  pause_minutes: number;
}

export interface UpdateConversationAiAutoReplyPayload {
  enabled?: boolean | null;
  resume?: boolean;
  clear_override?: boolean;
}

export interface AssistantCardDetail {
  label: string;
  value: string;
}

export interface AssistantCard {
  type: string;
  action_id?: string;
  action?: string;
  tool?: string;
  title?: string;
  summary?: string;
  details?: AssistantCardDetail[];
  content?: string;
  conversation_id?: string;
  business_id?: string;
  effect?: string;
  pinned?: boolean;
  archived?: boolean;
  items?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  cards: AssistantCard[];
  created_at: string;
}

export interface GetAssistantSettingsResponse {
  settings: AssistantSettings;
}

export interface GetAssistantMessagesResponse {
  messages: AssistantMessage[];
}

export interface SendAssistantMessageResponse {
  message: AssistantMessage;
  cards: AssistantCard[];
  audio_base64?: string;
  audio_mime?: string;
}

export * from './commercial';
