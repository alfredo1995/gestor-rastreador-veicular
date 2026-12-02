// Componente generico que renderiza qualquer listagem CRUD do RASTOR.
// Recebe um fetcher (funcao da services/api) e um mapper (item -> props
// do ListItem). Cuida de header, busca, filtros, refresh, estados.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View, RefreshControl } from 'react-native';
import { Header } from './Header';
import { ListItem } from './ListItem';
import { SearchBar } from './SearchBar';
import { FilterChips, Chip } from './FilterChips';
import { LoadingState, EmptyState, ErrorState } from './States';
import { Screen } from './Screen';
import { colors, spacing } from '../theme';

export type ListItemProps = {
  id: number | string;
  title: string;
  subtitle?: string;
  avatarLetter?: string;
  avatarColor?: string;
  status?: string;
  rightLabel?: string;
};

export function ListScreen<T extends { id: number | string }>({
  title,
  fetcher,
  mapItem,
  searchable = true,
  filterChips,
  filterParam = 'status',
  initialFilter,
  onItemPress,
  emptyText = 'Sem registros.',
  emptyIcon,
  emptyTitle,
  leadingType = 'menu',
}: {
  title: string;
  fetcher: (params?: Record<string, unknown>) => Promise<T[]>;
  mapItem: (item: T) => ListItemProps;
  searchable?: boolean;
  filterChips?: Chip[];
  // Nome do query param que recebe o valor do filtro selecionado.
  // Default 'status' (ativos/inativos), mas pode ser 'tech', 'tipo', etc.
  filterParam?: string;
  initialFilter?: string;
  onItemPress?: (item: T) => void;
  emptyText?: string;
  // O emoji e o titulo do estado vazio. Com valor padrao, porque VINTE E CINCO
  // listagens usam este componente e nenhuma deve cair em "Vazio" de novo.
  emptyIcon?: string;
  emptyTitle?: string;
  leadingType?: 'menu' | 'back';
}) {
  const [items, setItems] = useState<T[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<string>(initialFilter ?? (filterChips?.[0]?.key ?? ''));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const params = useMemo<Record<string, unknown>>(() => {
    const p: Record<string, unknown> = {};
    if (search) p.search = search;
    if (filter && filter !== '__all__') p[filterParam] = filter;
    return p;
  }, [search, filter, filterParam]);

  const load = useCallback(async (p: Record<string, unknown>) => {
    try {
      const data = await fetcher(p);
      setItems(Array.isArray(data) ? data : []);
      setError(null);
    } catch (e: any) {
      setError(e?.response?.data?.message ?? e?.message ?? 'Erro ao carregar.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [fetcher]);

  // Debounce no fetch quando params mudam
  useEffect(() => {
    const t = setTimeout(() => { setLoading(true); void load(params); }, 350);
    return () => clearTimeout(t);
  }, [params, load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load(params);
  }, [load, params]);

  return (
    <Screen>
      <Header title={title} leadingType={leadingType} />

      {searchable && <SearchBar value={search} onChange={setSearch} />}
      {filterChips && (
        <FilterChips chips={filterChips} active={filter} onSelect={setFilter} />
      )}

      {loading && items.length === 0 ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={() => { setLoading(true); void load(params); }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(it) => String(it.id)}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => {
            const props = mapItem(item);
            return (
              <ListItem
                {...props}
                onPress={onItemPress ? () => onItemPress(item) : undefined}
              />
            );
          }}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.blue} />
          }
          // Era `title="Vazio"` nas vinte e cinco listagens: uma palavra cinza
          // no meio da tela, que num celular parece falha de carregamento.
          // Agora cada tela diz o que apareceria ali.
          ListEmptyComponent={
            <EmptyState
              icone={emptyIcon}
              title={emptyTitle ?? `Nenhum item em ${title}`}
              description={emptyText}
            />
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { padding: spacing.lg, paddingTop: spacing.sm },
  sep: { height: spacing.sm },
});
