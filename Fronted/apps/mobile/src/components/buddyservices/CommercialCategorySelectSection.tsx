import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Check, ChevronDown, Search, X } from 'lucide-react-native';
import type { CommercialCategory } from '@beeapp/shared-types';

interface CommercialCategorySelectSectionProps {
  disabled?: boolean;
  isLoading: boolean;
  loadError: string | null;
  fieldError?: string;
  limitNotice?: string | null;
  parentCategories: CommercialCategory[];
  selectedCategories: CommercialCategory[];
  categoryIds: string[];
  categoryItemIds: string[];
  itemsByParentId: Map<string, CommercialCategory[]>;
  selectedParentCategoriesWithItems: Array<{
    category: CommercialCategory;
    items: CommercialCategory[];
  }>;
  onToggleCategory: (categoryId: string) => void;
  onToggleCategoryItem: (itemId: string) => void;
}

export default function CommercialCategorySelectSection({
  disabled = false,
  isLoading,
  loadError,
  fieldError,
  limitNotice,
  parentCategories,
  selectedCategories,
  categoryIds,
  categoryItemIds,
  itemsByParentId,
  selectedParentCategoriesWithItems,
  onToggleCategory,
  onToggleCategoryItem,
}: CommercialCategorySelectSectionProps) {
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [itemsModalOpen, setItemsModalOpen] = useState(false);
  const [catQuery, setCatQuery] = useState('');
  const [itemQuery, setItemQuery] = useState('');

  const filteredParents = useMemo(() => {
    const q = catQuery.trim().toLocaleLowerCase('es-CO');
    if (!q) return parentCategories;
    return parentCategories.filter((cat) => {
      if (cat.name.toLocaleLowerCase('es-CO').includes(q)) return true;
      const children = itemsByParentId.get(cat.id) ?? [];
      return children.some((child) =>
        child.name.toLocaleLowerCase('es-CO').includes(q),
      );
    });
  }, [parentCategories, itemsByParentId, catQuery]);

  const selectedItemsList = useMemo(() => {
    const selectedSet = new Set(categoryItemIds);
    const out: Array<{ id: string; name: string; parentName: string }> = [];
    selectedParentCategoriesWithItems.forEach(({ category, items }) => {
      items.forEach((item) => {
        if (selectedSet.has(item.id)) {
          out.push({ id: item.id, name: item.name, parentName: category.name });
        }
      });
    });
    return out;
  }, [selectedParentCategoriesWithItems, categoryItemIds]);

  const filteredItemGroups = useMemo(() => {
    const q = itemQuery.trim().toLocaleLowerCase('es-CO');
    if (!q) return selectedParentCategoriesWithItems;
    return selectedParentCategoriesWithItems
      .map(({ category, items }) => ({
        category,
        items: items.filter((item) =>
          item.name.toLocaleLowerCase('es-CO').includes(q)
          || category.name.toLocaleLowerCase('es-CO').includes(q),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [selectedParentCategoriesWithItems, itemQuery]);

  const categorySummary = selectedCategories.length > 0
    ? selectedCategories.map((c) => c.name).join(', ')
    : 'Selecciona una o más categorías';

  const itemsSummary = selectedItemsList.length > 0
    ? selectedItemsList.map((i) => i.name).join(', ')
    : 'Selecciona los ítems del negocio';

  return (
    <View style={styles.container}>
      <View style={styles.labelRow}>
        <Text style={styles.sectionTitle}>Categorías o actividad *</Text>
        <Text style={styles.counterText}>{categoryIds.length}/5</Text>
      </View>

      <TouchableOpacity
        accessibilityLabel="Seleccionar categorías"
        accessibilityRole="button"
        activeOpacity={0.82}
        disabled={disabled || isLoading}
        onPress={() => {
          setCatQuery('');
          setCatModalOpen(true);
        }}
        style={[
          styles.selectBox,
          fieldError && categoryIds.length === 0 ? styles.selectBoxError : null,
          disabled ? styles.selectBoxDisabled : null,
        ]}
      >
        {isLoading ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color="#7427D5" size="small" />
            <Text style={styles.placeholderText}>Cargando categorías…</Text>
          </View>
        ) : (
          <Text
            numberOfLines={1}
            style={
              selectedCategories.length > 0
                ? styles.selectValueText
                : styles.placeholderText
            }
          >
            {categorySummary}
          </Text>
        )}
        <ChevronDown color="#786593" size={18} />
      </TouchableOpacity>

      {selectedCategories.length > 0 ? (
        <View style={styles.selectedTagsWrap}>
          {selectedCategories.map((cat) => (
            <View key={cat.id} style={styles.selectedTag}>
              <Text style={styles.selectedTagText}>{cat.name}</Text>
              <TouchableOpacity
                accessibilityLabel={`Quitar categoría ${cat.name}`}
                disabled={disabled}
                onPress={() => onToggleCategory(cat.id)}
                hitSlop={6}
              >
                <X color="#54209E" size={13} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}

      {selectedParentCategoriesWithItems.length > 0 ? (
        <View style={styles.itemsSection}>
          <View style={styles.labelRow}>
            <Text style={styles.subLabel}>Ítems del negocio *</Text>
            <Text style={styles.counterText}>
              {selectedItemsList.length} seleccionados
            </Text>
          </View>

          <TouchableOpacity
            accessibilityLabel="Seleccionar ítems del negocio"
            accessibilityRole="button"
            activeOpacity={0.82}
            disabled={disabled}
            onPress={() => {
              setItemQuery('');
              setItemsModalOpen(true);
            }}
            style={[
              styles.selectBox,
              fieldError && selectedItemsList.length === 0
                ? styles.selectBoxError
                : null,
              disabled ? styles.selectBoxDisabled : null,
            ]}
          >
            <Text
              numberOfLines={1}
              style={
                selectedItemsList.length > 0
                  ? styles.selectValueText
                  : styles.placeholderText
              }
            >
              {itemsSummary}
            </Text>
            <ChevronDown color="#786593" size={18} />
          </TouchableOpacity>

          {selectedItemsList.length > 0 ? (
            <View style={styles.selectedTagsWrap}>
              {selectedItemsList.map((item) => (
                <View key={item.id} style={styles.selectedItemTag}>
                  <Text style={styles.selectedItemTagText}>{item.name}</Text>
                  <TouchableOpacity
                    accessibilityLabel={`Quitar ítem ${item.name}`}
                    disabled={disabled}
                    onPress={() => onToggleCategoryItem(item.id)}
                    hitSlop={6}
                  >
                    <X color="#FFFFFF" size={13} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {fieldError ? (
        <Text style={styles.errorText}>{fieldError}</Text>
      ) : null}
      {limitNotice ? (
        <Text style={styles.noticeText}>{limitNotice}</Text>
      ) : null}
      {loadError ? (
        <Text style={styles.errorText}>{loadError}</Text>
      ) : null}

      {/* Modal Select de Categorías */}
      <Modal
        animationType="slide"
        transparent
        visible={catModalOpen}
        onRequestClose={() => setCatModalOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setCatModalOpen(false)}
        >
          <Pressable
            style={styles.modalSheet}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Selecciona categorías</Text>
                <Text style={styles.modalSubtitle}>
                  Elige hasta 5 ({categoryIds.length}/5)
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setCatModalOpen(false)}
                style={styles.modalCloseBtn}
              >
                <X color="#5F52C5" size={18} />
              </TouchableOpacity>
            </View>

            <View style={styles.searchBox}>
              <Search color="#8A72B2" size={16} />
              <TextInput
                style={styles.searchInput}
                placeholder="Buscar categoría o ítem…"
                placeholderTextColor="#A692B7"
                value={catQuery}
                onChangeText={setCatQuery}
              />
            </View>

            <ScrollView style={styles.optionsList} keyboardShouldPersistTaps="handled">
              {filteredParents.map((cat) => {
                const selected = categoryIds.includes(cat.id);
                const disableAdd = !selected && categoryIds.length >= 5;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    activeOpacity={0.8}
                    disabled={disableAdd}
                    onPress={() => onToggleCategory(cat.id)}
                    style={[
                      styles.optionRow,
                      selected && styles.optionRowSelected,
                      disableAdd && { opacity: 0.45 },
                    ]}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        selected && styles.checkboxSelected,
                      ]}
                    >
                      {selected ? (
                        <Check color="#FFFFFF" size={13} strokeWidth={3} />
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.optionText,
                        selected && styles.optionTextSelected,
                      ]}
                    >
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              {filteredParents.length === 0 ? (
                <Text style={styles.emptyText}>
                  No encontramos categorías con esa búsqueda.
                </Text>
              ) : null}
            </ScrollView>

            <TouchableOpacity
              style={styles.doneBtn}
              onPress={() => setCatModalOpen(false)}
            >
              <Text style={styles.doneBtnText}>Listo</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal Select de Ítems */}
      <Modal
        animationType="slide"
        transparent
        visible={itemsModalOpen}
        onRequestClose={() => setItemsModalOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setItemsModalOpen(false)}
        >
          <Pressable
            style={styles.modalSheet}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Ítems del negocio</Text>
                <Text style={styles.modalSubtitle}>
                  Selecciona al menos uno ({selectedItemsList.length} elegidos)
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setItemsModalOpen(false)}
                style={styles.modalCloseBtn}
              >
                <X color="#5F52C5" size={18} />
              </TouchableOpacity>
            </View>

            <View style={styles.searchBox}>
              <Search color="#8A72B2" size={16} />
              <TextInput
                style={styles.searchInput}
                placeholder="Buscar ítem…"
                placeholderTextColor="#A692B7"
                value={itemQuery}
                onChangeText={setItemQuery}
              />
            </View>

            <ScrollView style={styles.optionsList} keyboardShouldPersistTaps="handled">
              {filteredItemGroups.map(({ category, items }) => (
                <View key={category.id} style={styles.groupBlock}>
                  <Text style={styles.groupTitle}>{category.name}</Text>
                  {items.map((item) => {
                    const selected = categoryItemIds.includes(item.id);
                    return (
                      <TouchableOpacity
                        key={item.id}
                        activeOpacity={0.8}
                        onPress={() => onToggleCategoryItem(item.id)}
                        style={[
                          styles.optionRow,
                          selected && styles.optionRowSelected,
                        ]}
                      >
                        <View
                          style={[
                            styles.checkbox,
                            selected && styles.checkboxSelected,
                          ]}
                        >
                          {selected ? (
                            <Check color="#FFFFFF" size={13} strokeWidth={3} />
                          ) : null}
                        </View>
                        <Text
                          style={[
                            styles.optionText,
                            selected && styles.optionTextSelected,
                          ]}
                        >
                          {item.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
              {filteredItemGroups.length === 0 ? (
                <Text style={styles.emptyText}>
                  No encontramos ítems con esa búsqueda.
                </Text>
              ) : null}
            </ScrollView>

            <TouchableOpacity
              style={styles.doneBtn}
              onPress={() => setItemsModalOpen(false)}
            >
              <Text style={styles.doneBtnText}>Listo</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 24,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    color: '#261743',
    fontSize: 15,
    fontWeight: '800',
  },
  subLabel: {
    color: '#2D1A47',
    fontSize: 13.5,
    fontWeight: '800',
  },
  counterText: {
    color: '#786593',
    fontSize: 12,
    fontWeight: '700',
  },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderColor: '#DCCBEE',
    borderWidth: 1,
    borderRadius: 13,
    minHeight: 48,
    paddingHorizontal: 13,
    gap: 10,
  },
  selectBoxError: {
    borderColor: '#E5484D',
    borderWidth: 2,
  },
  selectBoxDisabled: {
    opacity: 0.6,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectValueText: {
    flex: 1,
    color: '#261743',
    fontSize: 14,
    fontWeight: '600',
  },
  placeholderText: {
    flex: 1,
    color: '#A692B7',
    fontSize: 14,
  },
  selectedTagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  selectedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EBDCFD',
    borderColor: '#7427D5',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  selectedTagText: {
    color: '#54209E',
    fontSize: 12,
    fontWeight: '700',
  },
  itemsSection: {
    marginTop: 14,
  },
  selectedItemTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#6025D2',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  selectedItemTagText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  errorText: {
    color: '#B42318',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
  },
  noticeText: {
    color: '#9A5B00',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(38, 23, 67, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '82%',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: {
    color: '#261743',
    fontSize: 16,
    fontWeight: '800',
  },
  modalSubtitle: {
    color: '#786593',
    fontSize: 12,
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8F5FC',
    borderColor: '#DCCBEE',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    color: '#261743',
    fontSize: 13.5,
  },
  optionsList: {
    maxHeight: 340,
  },
  groupBlock: {
    marginBottom: 10,
  },
  groupTitle: {
    color: '#6C5A86',
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
    marginTop: 4,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#EFE8F8',
    backgroundColor: '#FFFFFF',
    marginBottom: 6,
  },
  optionRowSelected: {
    borderColor: '#7427D5',
    backgroundColor: '#FAF5FF',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#CBB8E6',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxSelected: {
    borderColor: '#7427D5',
    backgroundColor: '#7427D5',
  },
  optionText: {
    flex: 1,
    color: '#261743',
    fontSize: 13.5,
    fontWeight: '600',
  },
  optionTextSelected: {
    color: '#54209E',
    fontWeight: '700',
  },
  emptyText: {
    textAlign: 'center',
    color: '#786593',
    fontSize: 13,
    paddingVertical: 20,
  },
  doneBtn: {
    marginTop: 12,
    backgroundColor: '#7427D5',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
