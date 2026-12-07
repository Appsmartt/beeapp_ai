import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { colors } from '@beeapp/design-system';
import {
  getDowngradeOverlimits,
  resolveDowngradeSelection,
  type DowngradeOverLimitDetail,
} from '@beeapp/api-client';
import { AlertTriangle, Check, Search, ShieldAlert, X } from 'lucide-react-native';
import { appAlert } from '../feedback/appAlert';
import { getAuthSession, subscribeAuthSession } from '../../services/authSession';

type DowngradeRetentionModalProps = {
  visible: boolean;
  resources: DowngradeOverLimitDetail[];
  onClose: () => void;
  onResolved: () => Promise<void> | void;
  onRenew?: () => void;
};

export function DowngradeRetentionModal({
  visible,
  resources,
  onClose,
  onResolved,
  onRenew,
}: DowngradeRetentionModalProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const current = resources[activeIndex] ?? resources[0] ?? null;

  useEffect(() => {
    if (!current) {
      setSelectedIds([]);
      return;
    }
    setQuery('');
    // Preseleccionar hasta el límite los elementos más recientes para agilizar
    const initial = current.items.slice(0, current.limit).map((item) => item.id);
    setSelectedIds(initial);
  }, [current?.resource, current?.limit, visible]);

  const filteredItems = useMemo(() => {
    if (!current) return [];
    const term = query.trim().toLowerCase();
    if (!term) return current.items;
    return current.items.filter(
      (item) =>
        item.title.toLowerCase().includes(term) ||
        item.subtitle.toLowerCase().includes(term),
    );
  }, [current, query]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const toggleItem = (id: string) => {
    if (!current) return;
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= current.limit) {
        appAlert(
          'Límite alcanzado',
          `Tu plan actual permite conservar hasta ${current.limit} en ${current.label.toLowerCase()}. Desmarca otro elemento si quieres elegir este.`,
        );
        return prev;
      }
      return [...prev, id];
    });
  };

  const confirm = async () => {
    if (!current) return;
    setSaving(true);
    try {
      const result = await resolveDowngradeSelection(current.resource, selectedIds);
      const paused = Number(result.pausedCount || 0);
      appAlert(
        'Ajuste guardado',
        `Conservaste ${selectedIds.length} de ${current.used} en ${current.label}. ${paused} quedaron pausados de forma segura y podrás restaurarlos cuando vuelvas a un plan superior.`,
      );
      await onResolved();
      setActiveIndex(0);
    } catch (error) {
      appAlert(
        'No se pudo guardar',
        error instanceof Error ? error.message : 'Intenta nuevamente.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (!current) return null;

  const toPauseCount = Math.max(current.used - selectedIds.length, 0);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <AlertTriangle size={18} color="#D97706" />
              <Text style={styles.headerTitle}>Ajusta tu plan actual</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
              <X size={20} color={colors.neutral.gray600} />
            </TouchableOpacity>
          </View>

          {resources.length > 1 ? (
            <View style={styles.tabsRow}>
              {resources.map((res, idx) => (
                <TouchableOpacity
                  key={res.resource}
                  style={[styles.tabPill, idx === activeIndex && styles.tabPillActive]}
                  onPress={() => setActiveIndex(idx)}
                >
                  <Text style={[styles.tabPillText, idx === activeIndex && styles.tabPillTextActive]}>
                    {res.label} ({res.used}/{res.limit})
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>
              Tienes {current.used} en {current.label.toLowerCase()} (límite actual: {current.limit})
            </Text>
            <Text style={styles.infoDesc}>
              Elige hasta {current.limit} elementos para mantener activos. Los {toPauseCount} restantes no se borran: quedan pausados y podrás restaurarlos cuando renueves o subas de plan.
            </Text>
          </View>

          <View style={styles.counterRow}>
            <Text style={styles.counterText}>
              Seleccionados: <Text style={styles.counterStrong}>{selectedIds.length} / {current.limit}</Text>
            </Text>
            <View style={styles.quickActions}>
              <TouchableOpacity
                onPress={() => setSelectedIds(current.items.slice(0, current.limit).map((i) => i.id))}
                style={styles.quickBtn}
              >
                <Text style={styles.quickBtnText}>Primeros {current.limit}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setSelectedIds([])} style={styles.quickBtn}>
                <Text style={styles.quickBtnText}>Limpiar</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.searchWrap}>
            <Search size={15} color={colors.neutral.gray500} />
            <TextInput
              style={styles.searchInput}
              placeholder={`Buscar en ${current.label.toLowerCase()}...`}
              placeholderTextColor={colors.neutral.gray500}
              value={query}
              onChangeText={setQuery}
            />
          </View>

          <FlatList
            data={filteredItems}
            keyExtractor={(item) => item.id}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const checked = selectedSet.has(item.id);
              return (
                <TouchableOpacity
                  style={[styles.itemRow, checked && styles.itemRowSelected]}
                  onPress={() => toggleItem(item.id)}
                  activeOpacity={0.75}
                >
                  <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                    {checked ? <Check size={13} color={colors.neutral.white} strokeWidth={3} /> : null}
                  </View>
                  <View style={styles.itemBody}>
                    <Text style={styles.itemTitle} numberOfLines={1}>{item.title}</Text>
                    {item.subtitle ? (
                      <Text style={styles.itemSub} numberOfLines={1}>{item.subtitle}</Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            }}
          />

          <View style={styles.footer}>
            <TouchableOpacity
              style={[styles.confirmBtn, saving && { opacity: 0.7 }]}
              disabled={saving}
              onPress={() => void confirm()}
              activeOpacity={0.85}
            >
              {saving ? (
                <ActivityIndicator color={colors.neutral.white} size="small" />
              ) : (
                <Text style={styles.confirmBtnText}>
                  Conservar {selectedIds.length} y pausar {toPauseCount}
                </Text>
              )}
            </TouchableOpacity>
            {onRenew ? (
              <TouchableOpacity style={styles.renewBtn} onPress={onRenew} activeOpacity={0.8}>
                <Text style={styles.renewBtnText}>Renovar o subir mi plan</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Host global montado en la raíz de la app móvil.
 * Si el usuario tiene recursos por encima del límite tras vencer un plan,
 * muestra un aviso persistente con acceso directo a elegir qué conservar o renovar.
 */
export function DowngradeRetentionHost() {
  const router = useRouter();
  const [resources, setResources] = useState<DowngradeOverLimitDetail[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [bannerMinimized, setBannerMinimized] = useState(false);

  const checkOverlimits = useCallback(async () => {
    try {
      const session = await getAuthSession();
      if (!session?.user?.id) {
        setResources([]);
        return;
      }
      const data = await getDowngradeOverlimits();
      setResources(data.overLimitResources);
      if (data.overLimitResources.length === 0) {
        setModalOpen(false);
      }
    } catch {
      // Silencioso si no hay sesión o red disponible
    }
  }, []);

  useEffect(() => {
    void checkOverlimits();
    const unsubAuth = subscribeAuthSession(() => {
      void checkOverlimits();
    });
    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkOverlimits();
    });
    return () => {
      unsubAuth();
      appSub.remove();
    };
  }, [checkOverlimits]);

  if (resources.length === 0) return null;

  const first = resources[0];

  return (
    <>
      {!modalOpen && !bannerMinimized ? (
        <View style={styles.floatingBannerWrap} pointerEvents="box-none">
          <View style={styles.floatingBanner}>
            <View style={styles.bannerTopRow}>
              <ShieldAlert size={16} color="#B45309" />
              <Text style={styles.bannerTitle} numberOfLines={2}>
                Tu plan venció: tienes {first.used} de {first.limit} en {first.label.toLowerCase()}
                {resources.length > 1 ? ` (+${resources.length - 1} más)` : ''}.
              </Text>
              <TouchableOpacity onPress={() => setBannerMinimized(true)} style={{ padding: 4 }}>
                <X size={14} color="#92400E" />
              </TouchableOpacity>
            </View>
            <View style={styles.bannerBtns}>
              <TouchableOpacity
                style={styles.bannerPrimaryBtn}
                onPress={() => setModalOpen(true)}
                activeOpacity={0.85}
              >
                <Text style={styles.bannerPrimaryText}>Elegir qué conservar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.bannerSecondaryBtn}
                onPress={() => router.push('/(main)/profile/subscription')}
                activeOpacity={0.85}
              >
                <Text style={styles.bannerSecondaryText}>Renovar plan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}

      <DowngradeRetentionModal
        visible={modalOpen}
        resources={resources}
        onClose={() => setModalOpen(false)}
        onResolved={checkOverlimits}
        onRenew={() => {
          setModalOpen(false);
          router.push('/(main)/profile/subscription');
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.neutral.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '88%',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.neutral.text,
  },
  closeBtn: {
    padding: 4,
  },
  tabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  tabPill: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: colors.neutral.gray50,
  },
  tabPillActive: {
    borderColor: colors.brand.primary,
    backgroundColor: '#F3E8FF',
  },
  tabPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.neutral.gray700,
  },
  tabPillTextActive: {
    color: colors.brand.primary,
    fontWeight: '700',
  },
  infoBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  infoTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#92400E',
    marginBottom: 4,
  },
  infoDesc: {
    fontSize: 12,
    color: '#B45309',
    lineHeight: 17,
  },
  counterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  counterText: {
    fontSize: 12.5,
    color: colors.neutral.gray700,
    fontWeight: '600',
  },
  counterStrong: {
    color: colors.brand.primary,
    fontWeight: '800',
  },
  quickActions: {
    flexDirection: 'row',
    gap: 8,
  },
  quickBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: colors.neutral.gray100,
  },
  quickBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.neutral.gray700,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.neutral.gray50,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 40,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.neutral.text,
  },
  list: {
    maxHeight: 300,
  },
  listContent: {
    gap: 8,
    paddingBottom: 10,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.neutral.gray200,
    backgroundColor: colors.neutral.white,
    gap: 10,
  },
  itemRowSelected: {
    borderColor: colors.brand.primary,
    backgroundColor: '#FAF5FF',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.neutral.gray300,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    borderColor: colors.brand.primary,
    backgroundColor: colors.brand.primary,
  },
  itemBody: {
    flex: 1,
  },
  itemTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.neutral.text,
  },
  itemSub: {
    fontSize: 11.5,
    color: colors.neutral.gray600,
    marginTop: 2,
  },
  footer: {
    marginTop: 12,
    gap: 8,
  },
  confirmBtn: {
    backgroundColor: colors.brand.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  confirmBtnText: {
    color: colors.neutral.white,
    fontSize: 14,
    fontWeight: '800',
  },
  renewBtn: {
    borderWidth: 1,
    borderColor: colors.brand.primary,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  renewBtnText: {
    color: colors.brand.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  floatingBannerWrap: {
    position: 'absolute',
    top: 46,
    left: 12,
    right: 12,
    zIndex: 90,
  },
  floatingBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 16,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 8,
    elevation: 6,
  },
  bannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  bannerTitle: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
    lineHeight: 16,
  },
  bannerBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  bannerPrimaryBtn: {
    flex: 1,
    backgroundColor: '#D97706',
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  bannerPrimaryText: {
    color: colors.neutral.white,
    fontSize: 12,
    fontWeight: '800',
  },
  bannerSecondaryBtn: {
    flex: 1,
    backgroundColor: colors.neutral.white,
    borderWidth: 1,
    borderColor: '#D97706',
    borderRadius: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  bannerSecondaryText: {
    color: '#B45309',
    fontSize: 12,
    fontWeight: '700',
  },
});
