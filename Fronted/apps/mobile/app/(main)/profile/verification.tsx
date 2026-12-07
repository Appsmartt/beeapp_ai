import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { colors } from '@beeapp/design-system';
import {
  cancelProfileVerification,
  getCurrentProfile,
  submitProfileVerification,
} from '@beeapp/api-client';
import type {
  CommercialOwnedProfile,
  CurrentUserProfile,
  ProfileVerificationDocument,
  ProfileVerificationStatus,
} from '@beeapp/shared-types';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  ChevronLeft,
  Clock,
  FileText,
  Image as ImageIcon,
  MessageCircle,
  Search,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react-native';
import { appAlert } from '../../../src/components/feedback/appAlert';
import ScreenSafeArea from '../../../src/components/layout/ScreenSafeArea';
import FloatingTabBar from '../../../src/components/FloatingTabBar';
import VerifiedBadge, { VERIFIED_COLOR } from '../../../src/components/VerifiedBadge';
import { getValidSessionCredentials } from '../../../src/services/authSession';
import { loadOwnedCommercialProfiles } from '../../../src/services/commercialService';
import { withExternalActivity } from '../../../src/services/locationPermissionAppLockGuard';
import {
  uploadProfileVerificationFile,
  validateProfileVerificationFile,
  type UploadableProfileVerificationFile,
} from '../../../src/services/profileVerificationDocumentService';

const BENEFITS = [
  {
    icon: ShieldCheck,
    title: 'Identidad confirmada',
    desc: 'La insignia azul aparece junto a tu nombre en chats, contactos, estados y publicaciones.',
  },
  {
    icon: Store,
    title: 'Más confianza al vender',
    desc: 'Los clientes ven que tu negocio fue revisado por el equipo de Buddy.',
  },
  {
    icon: Search,
    title: 'Mejor posición en la red',
    desc: 'Las cuentas verificadas se destacan en los resultados de búsqueda de la red empresarial.',
  },
  {
    icon: MessageCircle,
    title: 'Menos suplantación',
    desc: 'Nadie podrá hacerse pasar por tu empresa: la insignia distingue tu cuenta real.',
  },
];

const DOC_TYPES = [
  'Documento de identidad',
  'RUT',
  'Cámara de Comercio',
  'Otro soporte',
] as const;

const MAX_DOCUMENTS = 5;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

type VerificationRequirement = {
  text: string;
  done: boolean;
};

type DraftDocument = {
  key: string;
  docType: string;
  name: string;
  mimeType: string | null;
  uploadedFileId?: string;
  localFile?: UploadableProfileVerificationFile;
};

function hasCompanyData(businesses: CommercialOwnedProfile[]): boolean {
  return businesses.some((business) => (
    business.display_name.trim()
    && (
      business.custom_activity_text?.trim()
      || business.description.trim()
    )
  ));
}

function buildRequirements(
  profile: CurrentUserProfile | null,
  businesses: CommercialOwnedProfile[],
  hasDocuments: boolean,
): VerificationRequirement[] {
  const createdAt = Date.parse(profile?.created_at || '');
  const hasAge = (
    Number.isFinite(createdAt)
    && Date.now() - createdAt >= THIRTY_DAYS_MS
  );

  return [
    {
      text: 'Documento de identidad o soporte legal (obligatorio)',
      done: hasDocuments,
    },
    {
      text: 'Perfil completo: nombre, ocupación y foto de perfil',
      done: Boolean(
        profile?.first_name?.trim()
        && profile.last_name?.trim()
        && profile.occupation?.trim()
        && profile.avatar_file_id
      ),
    },
    {
      text: 'Número de celular verificado por SMS',
      done: Boolean(profile?.phone_number?.trim()),
    },
    {
      text: 'Datos de empresa registrados (nombre y actividad)',
      done: hasCompanyData(businesses),
    },
    {
      text: 'Al menos 30 días de actividad en Buddy (referencia)',
      done: hasAge,
    },
  ];
}

function extractSavedDocuments(profile: CurrentUserProfile | null): DraftDocument[] {
  const req = profile?.settings?.verification_request;
  if (!req) return [];

  if (Array.isArray(req.documents) && req.documents.length > 0) {
    return req.documents
      .filter((doc) => Boolean(doc?.file_id))
      .map((doc, idx) => ({
        key: `saved-${doc.file_id}-${idx}`,
        docType: doc.doc_type || 'Documento',
        name: doc.name || 'Documento adjunto',
        mimeType: doc.mime_type ?? null,
        uploadedFileId: doc.file_id,
      }));
  }

  if (req.document_file_id) {
    return [
      {
        key: `saved-${req.document_file_id}`,
        docType: 'Documento de identidad',
        name: 'Documento adjunto',
        mimeType: null,
        uploadedFileId: req.document_file_id,
      },
    ];
  }

  return [];
}

function isImageMime(mimeType: string | null, name: string): boolean {
  const lowerMime = String(mimeType || '').toLowerCase();
  const lowerName = name.toLowerCase();
  return lowerMime.startsWith('image/') || /\.(jpg|jpeg|png)$/.test(lowerName);
}

function normalizeVerificationStatus(value: unknown): ProfileVerificationStatus {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'verificado' || raw === 'verified') return 'verificado';
  if (raw === 'en_revision' || raw === 'pending' || raw === 'pending_review') return 'en_revision';
  if (raw === 'rechazado' || raw === 'rejected') return 'rechazado';
  return 'no_solicitado';
}

/**
 * Buddy Verify: explains the badge, lets the user upload documents, submit a request or cancel it.
 */
export default function VerificationScreen() {
  const router = useRouter();
  const [profile, setProfile] = useState<CurrentUserProfile | null>(null);
  const [businesses, setBusinesses] = useState<CommercialOwnedProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const [selectedDocType, setSelectedDocType] = useState<string>(DOC_TYPES[0]);
  const [documents, setDocuments] = useState<DraftDocument[]>([]);
  const [note, setNote] = useState('');

  const status: ProfileVerificationStatus = normalizeVerificationStatus(
    profile?.verification_status,
  );
  const reviewReason = profile?.settings?.verification_request?.review_reason || null;
  const canEdit = status === 'no_solicitado' || status === 'rechazado';
  const isInReview = status === 'en_revision';
  const isVerified = status === 'verificado';

  const requirements = useMemo(
    () => buildRequirements(profile, businesses, documents.length > 0),
    [profile, businesses, documents.length],
  );

  const previewName = useMemo(() => {
    const full = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim();
    return full || 'Tu Nombre';
  }, [profile?.first_name, profile?.last_name]);

  const previewInitials = useMemo(() => {
    const first = (profile?.first_name || 'B').trim().charAt(0).toUpperCase();
    const last = (profile?.last_name || '').trim().charAt(0).toUpperCase();
    return `${first}${last}` || 'BU';
  }, [profile?.first_name, profile?.last_name]);

  const previewSub = useMemo(() => {
    return (
      businesses[0]?.display_name?.trim()
      || profile?.occupation?.trim()
      || 'Cuenta en Buddy'
    );
  }, [businesses, profile?.occupation]);

  const loadVerification = useCallback(async () => {
    try {
      setIsLoading(true);
      const credentials = await getValidSessionCredentials();
      if (!credentials) {
        throw new Error('Tu sesión no está disponible. Inicia sesión nuevamente.');
      }

      const [profileResponse, businessResponse] = await Promise.all([
        getCurrentProfile(credentials),
        loadOwnedCommercialProfiles().catch(() => ({ profiles: [] })),
      ]);

      setProfile(profileResponse.profile);
      setBusinesses(businessResponse.profiles);
      setDocuments(extractSavedDocuments(profileResponse.profile));
      setNote(profileResponse.profile?.settings?.verification_request?.note || '');
    } catch (error) {
      appAlert(
        'No fue posible cargar la verificación',
        error instanceof Error ? error.message : 'Inténtalo nuevamente.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVerification();
  }, [loadVerification]);

  const handlePickDocument = async () => {
    if (!canEdit || isSubmitting) return;
    if (documents.length >= MAX_DOCUMENTS) {
      appAlert(
        'Límite alcanzado',
        `Puedes adjuntar máximo ${MAX_DOCUMENTS} documentos por solicitud.`,
      );
      return;
    }

    try {
      const result = await withExternalActivity(() =>
        DocumentPicker.getDocumentAsync({
          type: ['application/pdf', 'image/jpeg', 'image/png'],
          copyToCacheDirectory: true,
          multiple: false,
        }),
      );

      if (result.canceled || !result.assets?.[0]) {
        return;
      }

      const asset = result.assets[0];
      const candidate: UploadableProfileVerificationFile = {
        uri: asset.uri,
        name: asset.name ?? null,
        mimeType: asset.mimeType ?? null,
        size: typeof asset.size === 'number' ? asset.size : null,
      };

      const resolvedMime = validateProfileVerificationFile(candidate);
      setDocuments((current) => [
        ...current,
        {
          key: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          docType: selectedDocType,
          name: asset.name || 'Documento',
          mimeType: resolvedMime,
          localFile: candidate,
        },
      ]);
    } catch (error) {
      appAlert(
        'Archivo no válido',
        error instanceof Error ? error.message : 'No fue posible seleccionar el archivo.',
      );
    }
  };

  const handleRemoveDocument = (key: string) => {
    if (!canEdit || isSubmitting) return;
    setDocuments((current) => current.filter((doc) => doc.key !== key));
  };

  const handleRequestVerification = async () => {
    if (isSubmitting || !canEdit) return;

    if (documents.length === 0) {
      appAlert(
        'Faltan documentos',
        'Adjunta al menos un documento (PDF o imagen JPG/PNG) antes de enviar tu solicitud.',
      );
      return;
    }

    try {
      setIsSubmitting(true);
      const credentials = await getValidSessionCredentials();
      if (!credentials) {
        throw new Error('Tu sesión no está disponible. Inicia sesión nuevamente.');
      }

      const uploadedDocs: ProfileVerificationDocument[] = [];
      for (const doc of documents) {
        if (doc.uploadedFileId) {
          uploadedDocs.push({
            file_id: doc.uploadedFileId,
            name: doc.name,
            mime_type: doc.mimeType,
            doc_type: doc.docType,
          });
        } else if (doc.localFile) {
          const uploaded = await uploadProfileVerificationFile(credentials, doc.localFile);
          uploadedDocs.push({
            file_id: uploaded.id,
            name: uploaded.display_name || doc.name,
            mime_type: uploaded.mime_type || doc.mimeType,
            doc_type: doc.docType,
          });
        }
      }

      const response = await submitProfileVerification(credentials, {
        documents: uploadedDocs,
        note: note.trim() || null,
      });

      setProfile(response.profile);
      setDocuments(extractSavedDocuments(response.profile));
      setNote(response.profile?.settings?.verification_request?.note || '');

      appAlert(
        'Solicitud enviada',
        'Recibimos tus documentos de verificación. La revisión es manual y te avisaremos por notificación.',
      );
    } catch (error) {
      appAlert(
        'No fue posible enviar la solicitud',
        error instanceof Error ? error.message : 'Inténtalo nuevamente.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelRequest = () => {
    if (!isInReview || isCancelling) return;

    appAlert(
      'Cancelar solicitud',
      '¿Seguro que deseas cancelar tu solicitud de verificación? Tus documentos quedarán guardados para que puedas modificarlos y reenviarla cuando quieras.',
      [
        { text: 'Mantener solicitud', style: 'cancel' },
        {
          text: 'Sí, cancelar',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                setIsCancelling(true);
                const credentials = await getValidSessionCredentials();
                if (!credentials) {
                  throw new Error('Tu sesión no está disponible. Inicia sesión nuevamente.');
                }
                const response = await cancelProfileVerification(credentials);
                setProfile(response.profile);
                setDocuments(extractSavedDocuments(response.profile));
                appAlert(
                  'Solicitud cancelada',
                  'Tu solicitud fue cancelada. Puedes actualizar los documentos y enviarla nuevamente cuando desees.',
                );
              } catch (error) {
                appAlert(
                  'No fue posible cancelar',
                  error instanceof Error ? error.message : 'Inténtalo nuevamente.',
                );
              } finally {
                setIsCancelling(false);
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <ScreenSafeArea style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} activeOpacity={0.7}>
            <ChevronLeft size={24} color={colors.neutral.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Verificación</Text>
          <View style={{ width: 32 }} />
        </View>

        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Hero */}
          <View style={styles.hero}>
            <View style={styles.heroBadge}>
              <BadgeCheck size={40} color={VERIFIED_COLOR} />
            </View>
            <View style={styles.servicePill}>
              <Text style={styles.servicePillText}>Buddy Verify</Text>
            </View>
            <Text style={styles.heroTitle}>Consigue tu insignia de verificado</Text>
            <Text style={styles.heroDesc}>
              Buddy Verify es el servicio con el que el equipo de Buddy revisa tu identidad y la de tu
              empresa. Al aprobarla, tu cuenta recibe la palomita azul de cuenta verificada.
            </Text>
          </View>

          {/* Status Banner */}
          {isVerified ? (
            <View style={[styles.statusBanner, styles.statusBannerSuccess]}>
              <Check size={18} color="#059669" />
              <Text style={[styles.statusBannerText, { color: '#065F46' }]}>
                Tu cuenta está verificada. La insignia azul acompaña tu nombre en toda la app.
              </Text>
            </View>
          ) : isInReview ? (
            <View style={[styles.statusBanner, styles.statusBannerWarning]}>
              <Clock size={18} color="#B45309" />
              <Text style={[styles.statusBannerText, { color: '#92400E' }]}>
                Tu solicitud está en revisión. Te avisaremos por notificación cuando el equipo responda.
              </Text>
            </View>
          ) : status === 'rechazado' ? (
            <View style={[styles.statusBanner, styles.statusBannerError]}>
              <AlertCircle size={18} color="#DC2626" />
              <View style={{ flex: 1 }}>
                <Text style={[styles.statusBannerText, { color: '#991B1B', fontWeight: '700' }]}>
                  Tu última solicitud no fue aprobada
                </Text>
                {reviewReason ? (
                  <Text style={[styles.statusBannerText, { color: '#991B1B', marginTop: 4 }]}>
                    Motivo: {reviewReason}
                  </Text>
                ) : null}
                <Text style={[styles.statusBannerText, { color: '#991B1B', marginTop: 4 }]}>
                  Puedes actualizar los documentos y enviar tu solicitud nuevamente.
                </Text>
              </View>
            </View>
          ) : null}

          {/* Badge preview */}
          <Text style={styles.sectionTitle}>Así se verá tu cuenta</Text>
          <View style={styles.previewCard}>
            <View style={styles.previewRow}>
              <View style={styles.previewAvatar}>
                <Text style={styles.previewAvatarText}>{previewInitials}</Text>
              </View>
              <View style={styles.previewCol}>
                <View style={styles.previewNameRow}>
                  <Text style={styles.previewName}>{previewName}</Text>
                  <VerifiedBadge size={15} />
                </View>
                <Text style={styles.previewSub}>{previewSub}</Text>
              </View>
            </View>
            <Text style={styles.previewNote}>
              La insignia acompaña tu nombre en toda la app: chats, contactos, estados y tus productos/servicios.
            </Text>
          </View>

          {/* Documents & Request Section */}
          {!isVerified ? (
            <>
              <Text style={styles.sectionTitle}>Documentos de soporte</Text>
              <View style={styles.docsCard}>
                <Text style={styles.docsHint}>
                  {canEdit
                    ? 'Adjunta al menos 1 documento (PDF o imagen JPG/PNG, máx. 10 MB c/u), como tu cédula, RUT o Cámara de Comercio.'
                    : 'Estos son los documentos enviados para revisión:'}
                </Text>

                {canEdit ? (
                  <>
                    <Text style={styles.fieldLabel}>Tipo de documento a adjuntar</Text>
                    <View style={styles.docTypeWrap}>
                      {DOC_TYPES.map((type) => {
                        const active = selectedDocType === type;
                        return (
                          <TouchableOpacity
                            key={type}
                            activeOpacity={0.8}
                            onPress={() => setSelectedDocType(type)}
                            style={[
                              styles.docTypeChip,
                              active && styles.docTypeChipActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.docTypeChipText,
                                active && styles.docTypeChipTextActive,
                              ]}
                            >
                              {type}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <TouchableOpacity
                      style={styles.uploadBtn}
                      activeOpacity={0.82}
                      disabled={isSubmitting || documents.length >= MAX_DOCUMENTS}
                      onPress={() => void handlePickDocument()}
                    >
                      <Upload size={17} color={colors.brand.primary} />
                      <Text style={styles.uploadBtnText}>
                        Adjuntar documento ({documents.length}/{MAX_DOCUMENTS})
                      </Text>
                    </TouchableOpacity>
                  </>
                ) : null}

                {documents.length > 0 ? (
                  <View style={styles.docList}>
                    {documents.map((doc) => {
                      const isImg = isImageMime(doc.mimeType, doc.name);
                      return (
                        <View key={doc.key} style={styles.docRow}>
                          <View style={styles.docIconWrap}>
                            {isImg ? (
                              <ImageIcon size={16} color={colors.brand.primary} />
                            ) : (
                              <FileText size={16} color={colors.brand.primary} />
                            )}
                          </View>
                          <View style={styles.docMeta}>
                            <Text style={styles.docName} numberOfLines={1}>
                              {doc.name}
                            </Text>
                            <Text style={styles.docTypeLabel}>
                              {doc.docType} · {doc.uploadedFileId ? 'Subido' : 'Listo para enviar'}
                            </Text>
                          </View>
                          {canEdit ? (
                            <TouchableOpacity
                              onPress={() => handleRemoveDocument(doc.key)}
                              style={styles.removeDocBtn}
                              disabled={isSubmitting}
                              accessibilityLabel={`Quitar ${doc.name}`}
                            >
                              <Trash2 size={16} color="#DC2626" />
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={styles.emptyDocsText}>
                    Aún no has adjuntado documentos.
                  </Text>
                )}

                {canEdit ? (
                  <View style={{ marginTop: 14 }}>
                    <Text style={styles.fieldLabel}>Comentario opcional para el revisor</Text>
                    <TextInput
                      style={styles.noteInput}
                      multiline
                      numberOfLines={3}
                      maxLength={400}
                      editable={!isSubmitting}
                      value={note}
                      onChangeText={setNote}
                      placeholder="Ej. Adjunto mi cédula y el RUT actualizado de mi empresa..."
                      placeholderTextColor={colors.neutral.gray500}
                      textAlignVertical="top"
                    />
                  </View>
                ) : note.trim() ? (
                  <View style={styles.savedNoteBox}>
                    <Text style={styles.fieldLabel}>Comentario enviado</Text>
                    <Text style={styles.savedNoteText}>{note}</Text>
                  </View>
                ) : null}
              </View>
            </>
          ) : null}

          {/* Action Buttons */}
          {isLoading ? (
            <ActivityIndicator style={styles.loader} color={VERIFIED_COLOR} />
          ) : canEdit ? (
            <TouchableOpacity
              style={[
                styles.requestBtn,
                (isSubmitting || documents.length === 0) && styles.requestBtnDisabled,
              ]}
              activeOpacity={0.85}
              disabled={isSubmitting}
              onPress={() => void handleRequestVerification()}
            >
              {isSubmitting ? (
                <ActivityIndicator color={colors.neutral.white} />
              ) : (
                <>
                  <BadgeCheck size={18} color={colors.neutral.white} />
                  <Text style={styles.requestBtnText}>
                    {status === 'rechazado' ? 'Reenviar solicitud' : 'Enviar solicitud de verificación'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          ) : isInReview ? (
            <TouchableOpacity
              style={[styles.cancelBtn, isCancelling && styles.requestBtnDisabled]}
              activeOpacity={0.85}
              disabled={isCancelling}
              onPress={handleCancelRequest}
            >
              {isCancelling ? (
                <ActivityIndicator color="#DC2626" />
              ) : (
                <>
                  <XCircle size={18} color="#DC2626" />
                  <Text style={styles.cancelBtnText}>Cancelar solicitud</Text>
                </>
              )}
            </TouchableOpacity>
          ) : null}

          <Text style={styles.footnote}>
            La revisión es manual y tarda hasta 48 horas hábiles. Recibirás la respuesta por
            notificación dentro de la app.
          </Text>

          {/* Benefits */}
          <Text style={styles.sectionTitle}>Para qué sirve</Text>
          <View style={styles.listCard}>
            {BENEFITS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <View
                  key={item.title}
                  style={[styles.benefitRow, idx === BENEFITS.length - 1 && styles.lastRow]}
                >
                  <View style={styles.benefitIcon}>
                    <Icon size={17} color={VERIFIED_COLOR} />
                  </View>
                  <View style={styles.benefitCol}>
                    <Text style={styles.benefitTitle}>{item.title}</Text>
                    <Text style={styles.benefitDesc}>{item.desc}</Text>
                  </View>
                </View>
              );
            })}
          </View>

          {/* Requirements guide */}
          <Text style={styles.sectionTitle}>Guía de requisitos</Text>
          <View style={styles.listCard}>
            {requirements.map((req, idx) => (
              <View
                key={req.text}
                style={[styles.reqRow, idx === requirements.length - 1 && styles.lastRow]}
              >
                <View style={[styles.reqCheck, req.done ? styles.reqCheckDone : styles.reqCheckPending]}>
                  {req.done ? (
                    <Check size={12} color={colors.neutral.white} strokeWidth={3} />
                  ) : (
                    <Clock size={12} color={colors.neutral.gray600} />
                  )}
                </View>
                <Text style={[styles.reqText, !req.done && styles.reqTextPending]}>{req.text}</Text>
              </View>
            ))}
          </View>
        </ScrollView>

        <FloatingTabBar />
      </View>
    </ScreenSafeArea>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.neutral.gray50,
  },
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.neutral.white,
    borderBottomWidth: 1,
    borderColor: colors.neutral.gray100,
  },
  backBtn: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.neutral.text,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 120,
  },
  hero: {
    backgroundColor: colors.neutral.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    padding: 20,
    alignItems: 'center',
  },
  heroBadge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#EBF5FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  servicePill: {
    backgroundColor: '#EBF5FF',
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 3,
    marginBottom: 8,
  },
  servicePillText: {
    fontSize: 9.5,
    fontWeight: '900',
    color: VERIFIED_COLOR,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  heroTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.neutral.text,
    textAlign: 'center',
  },
  heroDesc: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.neutral.gray600,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 8,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginTop: 14,
  },
  statusBannerSuccess: {
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
  },
  statusBannerWarning: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  statusBannerError: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  statusBannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.neutral.gray600,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 22,
    marginBottom: 10,
  },
  previewCard: {
    backgroundColor: colors.neutral.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    padding: 14,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  previewAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  previewAvatarText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.brand.primary,
  },
  previewCol: {
    flex: 1,
  },
  previewNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  previewName: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.neutral.text,
  },
  previewSub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.neutral.gray600,
    marginTop: 2,
  },
  previewNote: {
    fontSize: 10.5,
    fontWeight: '500',
    color: colors.neutral.gray500,
    lineHeight: 15,
    marginTop: 12,
  },
  docsCard: {
    backgroundColor: colors.neutral.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    padding: 15,
  },
  docsHint: {
    fontSize: 12,
    color: colors.neutral.gray600,
    lineHeight: 17,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.neutral.text,
    marginTop: 12,
    marginBottom: 8,
  },
  docTypeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  docTypeChip: {
    borderRadius: 99,
    borderWidth: 1,
    borderColor: '#DCCBEE',
    backgroundColor: '#FAF7FD',
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  docTypeChipActive: {
    backgroundColor: colors.brand.primary,
    borderColor: colors.brand.primary,
  },
  docTypeChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#4E3B68',
  },
  docTypeChipTextActive: {
    color: colors.neutral.white,
  },
  uploadBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 13,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.brand.primary,
    backgroundColor: '#F8F4FF',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  uploadBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.brand.primary,
  },
  docList: {
    marginTop: 12,
    gap: 8,
  },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FAF8FC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  docIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: '#EFE6FD',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docMeta: {
    flex: 1,
  },
  docName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.neutral.text,
  },
  docTypeLabel: {
    fontSize: 11,
    color: colors.neutral.gray600,
    marginTop: 1,
  },
  removeDocBtn: {
    padding: 6,
  },
  emptyDocsText: {
    marginTop: 12,
    fontSize: 12,
    color: colors.neutral.gray500,
    textAlign: 'center',
  },
  noteInput: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    backgroundColor: colors.neutral.gray50,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 12.5,
    color: colors.neutral.text,
    minHeight: 74,
  },
  savedNoteBox: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.neutral.gray100,
  },
  savedNoteText: {
    fontSize: 12,
    color: colors.neutral.gray600,
    lineHeight: 17,
  },
  listCard: {
    backgroundColor: colors.neutral.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    overflow: 'hidden',
  },
  benefitRow: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral.gray100,
  },
  lastRow: {
    borderBottomWidth: 0,
  },
  benefitIcon: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: '#EBF5FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  benefitCol: {
    flex: 1,
  },
  benefitTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.neutral.text,
  },
  benefitDesc: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.neutral.gray600,
    lineHeight: 16,
    marginTop: 2,
  },
  reqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral.gray100,
  },
  reqCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  reqCheckDone: {
    backgroundColor: colors.semantic.success,
  },
  reqCheckPending: {
    backgroundColor: colors.neutral.gray100,
  },
  reqText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.neutral.text,
    lineHeight: 17,
  },
  reqTextPending: {
    color: colors.neutral.gray600,
    fontWeight: '500',
  },
  loader: {
    marginTop: 24,
  },
  requestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: VERIFIED_COLOR,
    borderRadius: 16,
    paddingVertical: 15,
    marginTop: 18,
  },
  requestBtnDisabled: {
    opacity: 0.65,
  },
  requestBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.neutral.white,
  },
  cancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 14,
    marginTop: 18,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#DC2626',
  },
  footnote: {
    fontSize: 10.5,
    fontWeight: '500',
    color: colors.neutral.gray500,
    textAlign: 'center',
    lineHeight: 15,
    marginTop: 10,
  },
});
