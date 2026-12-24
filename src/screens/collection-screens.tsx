import { FieldGuide } from '@/components/field-guide';
import Animated from 'react-native-reanimated';
import { useChromeScroll } from '@/components/scroll-chrome';
import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  ButtonRow,
  C,
  CardArt,
  CardCaption,
  ChoiceMenu,
  ControlButton,
  Icon,
  IconButton,
  LinkButton,
  S,
  SearchBox,
  Segmented,
  Txt,
  Button,
  mono,
  ui,
} from '@/components/pokedex-ui';
import { useCollection } from '@/lib/collection-context';
import { catalogSet, species, speciesImage, normalize } from '@/lib/catalog';
import { LANGUAGES, LANGUAGE_CODES, LANGUAGE_LABELS } from '@/lib/languages';
import { collectorNumber, discoveredIds, duplicateCards, FINISH_LABELS, totalCards } from '@/lib/model';
import { CardPriceTag, CollectionValue } from '@/components/card-values';
import { HoloShine } from '@/components/celebration';
import { isShiny } from '@/lib/shine';
import { BINDER_SORTS, needsPrinting, sortBinderEntries } from '@/lib/binder-order';
import { usePricing } from '@/lib/use-pricing';
import { TYPE_COLORS, speciesTypes, typeCounts, typeLabel, type PokemonType } from '@/lib/species-details';
import { setProgress } from '@/lib/set-progress';
import { BINDER_VIEWS, BinderPages } from '@/components/binder-pages';
import { wishesOf } from '@/lib/wishlist';
import {
  DEFAULT_BINDER_BROWSE,
  DEFAULT_DEX_BROWSE,
  useBinderBrowse,
  useBinderView,
  useDexBrowse,
  type DexShow,
} from '@/lib/browse-state';
import { activeBinderFilters, matchesBinderFilters, matchesBinderQuery, REGIONS } from '@/lib/collection-filters';
import { usePokedexNav } from '@/lib/pokedex-nav';
import { openPage } from '@/components/page';

const DEX_SHOWS: { id: DexShow; label: string }[] = [
  { id: 'all', label: 'All Pokémon' },
  { id: 'discovered', label: 'Discovered' },
  ...REGIONS.map((region) => ({ id: region.id, label: region.name })),
];

export function DexScreen() {
  const scroll = useChromeScroll();
  const { trainer } = useCollection();
  const nav = usePokedexNav();
  const [browse, setBrowse] = useDexBrowse();
  const { query, show } = browse;
  const { width, fontScale } = useWindowDimensions();
  const [listWidth, setListWidth] = useState(0);
  const contentWidth = (listWidth || Math.min(width, 1100)) - S.xl * 2;
  const gridWidth = contentWidth / Math.min(fontScale, 1.4);
  const columns = gridWidth >= 850 ? 5 : gridWidth >= 600 ? 4 : gridWidth >= 318 ? 3 : 2;
  const discovered = useMemo(() => discoveredIds(trainer), [trainer]);
  const types = useMemo(() => typeCounts(discovered), [discovered]);
  // A type disappears from the readout if its last card is deleted; stop filtering by it too.
  const activeType = types.some((t) => t.type === browse.type) ? browse.type : null;
  const region = REGIONS.find((r) => r.id === show);

  const visible = useMemo(
    () =>
      species.filter(
        (s) =>
          (show !== 'discovered' || discovered.has(s.id)) &&
          (!region || (s.id >= region.first && s.id <= region.last)) &&
          (!activeType || speciesTypes(s.id).includes(activeType)) &&
          (!query || normalize(`${LANGUAGES.map((lang) => s[lang] ?? '').join('')}${s.id}`).includes(normalize(query))),
      ),
    [query, show, region, discovered, activeType],
  );

  return (
    <Animated.FlatList
      {...scroll}
      onLayout={(event) => setListWidth(event.nativeEvent.layout.width)}
      key={columns}
      data={visible}
      numColumns={columns}
      keyExtractor={(s) => String(s.id)}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[s.list, scroll.contentContainerStyle]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      columnWrapperStyle={{ gap: S.md }}
      initialNumToRender={15}
      maxToRenderPerBatch={20}
      ListHeaderComponent={
        <View style={s.header}>
          <View style={s.titleRow}>
            <Txt accessibilityRole="header" variant="title" style={{ flex: 1 }}>
              Your Pokédex
            </Txt>
            <LinkButton icon="quiz" title="Play quiz" onPress={nav.openQuiz} />
          </View>
          {!query &&
            !activeType &&
            show === 'all' &&
            (discovered.size ? (
              <FieldGuide
                mode="card"
                title={discovered.size + ' discovered'}
                detail={
                  totalCards(trainer) +
                  ' ' +
                  (totalCards(trainer) === 1 ? 'card' : 'cards') +
                  ' · ' +
                  types.length +
                  ' ' +
                  (types.length === 1 ? 'type' : 'types')
                }
                onPress={() => openPage('/discoveries')}
              />
            ) : (
              <FieldGuide
                mode="card"
                title="First discovery"
                detail="Scan a card to light up your Pokédex."
                onPress={() => nav.openScan()}
              />
            ))}
          <SearchBox
            value={query}
            onChange={(value) => setBrowse({ query: value })}
            placeholder="Find a Pokémon by name or number"
          />
          {/* Two peer menus split the width, and stack rather than squeeze at the largest text sizes. */}
          <ButtonRow>
            <ChoiceMenu<DexShow>
              compact
              label="Show Pokémon"
              options={DEX_SHOWS}
              value={show}
              onChange={(value) => setBrowse({ show: value })}
            />
            {types.length > 0 && (
              <ChoiceMenu<PokemonType | 'all'>
                compact
                label="Pokémon type"
                options={[
                  { id: 'all', label: 'Every type' },
                  ...types.map((t) => ({ id: t.type, label: `${typeLabel(t.type)} (${t.count})` })),
                ]}
                value={activeType ?? 'all'}
                onChange={(value) => setBrowse({ type: value === 'all' ? null : value })}
              />
            )}
          </ButtonRow>
          {(query || activeType || show !== 'all') && (
            <View style={s.results}>
              <Txt muted variant="caption" style={s.resultsText}>
                {visible.length} Pokémon shown
              </Txt>
              <LinkButton title="Clear filters" onPress={() => setBrowse(DEFAULT_DEX_BROWSE)} />
            </View>
          )}
        </View>
      }
      ListEmptyComponent={
        <View style={s.empty}>
          {!discovered.size && !query && (
            <Image
              source={require('../../assets/crafted/pokeball.png')}
              style={{ width: 104, height: 104 }}
              contentFit="contain"
            />
          )}
          <Txt style={ui.subtitle}>{query || activeType ? 'No Pokémon found' : 'Your first discovery is waiting'}</Txt>
          <Txt muted style={{ textAlign: 'center', maxWidth: 280 }}>
            {query
              ? 'Try another name, or a number like 25.'
              : activeType
                ? `No ${typeLabel(activeType)} Pokémon here. Try another type or filter.`
                : 'Add a Pokémon card to bring its entry to life.'}
          </Txt>
          {!discovered.size && !query && (
            <Button title="Scan a card" icon="scan" onPress={() => nav.openScan()} style={{ marginTop: 10 }} />
          )}
        </View>
      }
      renderItem={({ item }) => {
        const owned = discovered.has(item.id);
        const type = speciesTypes(item.id)[0];
        const color = type ? TYPE_COLORS[type] : C.blue;

        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.en}, number ${item.id}, ${owned ? 'discovered' : 'not yet discovered'}`}
            onPress={() => nav.openSpecies(item.id)}
            style={({ pressed }) => [
              s.pokemon,
              { flex: 1 / columns, backgroundColor: owned ? color + '2A' : C.paper },
              pressed && { opacity: 0.7, transform: [{ scale: 0.96 }] },
            ]}
          >
            <View style={ui.between}>
              <Txt style={s.dexNumber}>#{String(item.id).padStart(3, '0')}</Txt>
              {owned ? (
                <View style={s.ownedDot}>
                  <Icon name="check" size={11} color="#fff" />
                </View>
              ) : (
                <Icon name="lock" color="#8398AD" size={13} />
              )}
            </View>
            <Image
              source={speciesImage(item.id)}
              style={[s.sprite, columns === 3 && { height: 77 }, !owned && { opacity: 0.31 }]}
              tintColor={owned ? undefined : '#466381'}
              contentFit="contain"
              cachePolicy="memory-disk"
            />
            <Txt variant="cardTitle" style={{ textAlign: 'center' }}>
              {item.en}
            </Txt>
          </Pressable>
        );
      }}
    />
  );
}

export function BinderScreen() {
  const scroll = useChromeScroll();
  const { trainer } = useCollection();
  const nav = usePokedexNav();
  const [browse, setBrowse] = useBinderBrowse();
  const [view, setView] = useBinderView();
  const [organize, setOrganize] = useState(false);
  const { query, sort } = browse;
  const wishCount = wishesOf(trainer).length;
  const { width, fontScale } = useWindowDimensions();
  const [listWidth, setListWidth] = useState(0);
  const contentWidth = (listWidth || Math.min(width, 1100)) - S.xl * 2;
  const gridWidth = contentWidth / Math.min(fontScale, 1.4);
  const columns = gridWidth >= 850 ? 5 : gridWidth >= 600 ? 4 : gridWidth >= 450 ? 3 : 2;

  const client = usePricing(
    trainer.entries.map((e) => e.card),
    20,
  );

  const confirmationCount = trainer.entries.filter(needsPrinting).length;
  const filtered = trainer.entries.filter((e) => matchesBinderFilters(e, browse) && matchesBinderQuery(e, query));
  const entries = sortBinderEntries(filtered, sort, client.snapshots, client.fx);
  const priceSort = sort === 'priceHigh' || sort === 'priceLow';
  const sets = useMemo(() => setProgress(trainer, catalogSet), [trainer]);
  const completeSets = sets.filter((set) => set.complete).length;
  const pages = view === 'pages';
  const activeFilters = activeBinderFilters(browse);
  const clearFilters = () => setBrowse({ ...DEFAULT_BINDER_BROWSE, sort });

  // Pages keep this vertical list, so the app chrome still collapses; the carousel lives in the header.
  return (
    <Animated.FlatList
      {...scroll}
      onLayout={(event) => setListWidth(event.nativeEvent.layout.width)}
      data={pages ? [] : entries}
      key={columns}
      numColumns={columns}
      keyExtractor={(e) => e.key}
      columnWrapperStyle={{ gap: S.md }}
      contentContainerStyle={[s.list, scroll.contentContainerStyle]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      ListHeaderComponent={
        <View style={s.header}>
          <View>
            <View style={s.titleRow}>
              <Txt accessibilityRole="header" variant="title" style={{ flex: 1 }}>
                Binder
              </Txt>
              <IconButton icon="plus" label="Add card" color={C.redDark} onPress={() => nav.openScan()} />
              <IconButton icon="star" label={`Wishlist (${wishCount})`} onPress={nav.openWishlist} />
            </View>
            <View style={ui.between}>
              <Txt muted variant="caption" style={{ flex: 1 }}>
                {totalCards(trainer)} {totalCards(trainer) === 1 ? 'card' : 'cards'}
                {duplicateCards(trainer)
                  ? ` · ${duplicateCards(trainer)} ${duplicateCards(trainer) === 1 ? 'double' : 'doubles'}`
                  : ''}
              </Txt>
              {sets.length > 0 && (
                <LinkButton
                  icon="binder"
                  title={completeSets ? completeSets + ' sets complete' : 'My sets (' + sets.length + ')'}
                  onPress={() => openPage('/sets')}
                />
              )}
            </View>
          </View>
          {trainer.entries.length > 0 && (
            <CollectionValue entries={trainer.entries} onPress={() => openPage('/collection-value')} />
          )}
          {trainer.entries.length > 0 && (
            <>
              <View style={ui.row}>
                <Segmented
                  style={{ flex: 1 }}
                  label="Binder view"
                  options={BINDER_VIEWS}
                  value={view}
                  onChange={setView}
                />
                <IconButton
                  icon={organize || query ? 'close' : 'search'}
                  label={organize || query ? 'Close search and sorting' : 'Search, sort and filter'}
                  onPress={() => {
                    if (query) setBrowse({ query: '' });
                    setOrganize(!(organize || query));
                  }}
                />
              </View>
              {(organize || !!query) && (
                <>
                  <SearchBox
                    value={query}
                    onChange={(value) => setBrowse({ query: value })}
                    placeholder="Search your cards"
                  />
                  {/* Wide enough for "Needs printing first" on one line: stacked on phones, side by side on wider screens. */}
                  <ButtonRow columnWidth={220}>
                    <ChoiceMenu
                      compact
                      icon="sort"
                      label="Sort cards"
                      options={BINDER_SORTS}
                      value={sort}
                      onChange={(value) => setBrowse({ sort: value })}
                    />
                    <ControlButton
                      icon="filter"
                      title="Filter"
                      count={activeFilters}
                      accessibilityHint="Shows only favorites, doubles, a language, a kind of card or printings to confirm"
                      onPress={() => openPage('/binder-filters')}
                    />
                  </ButtonRow>
                </>
              )}
              {priceSort && (
                <Txt muted variant="caption">
                  Uses the lower estimate in each range. Unpriced cards appear last.
                </Txt>
              )}
              {(activeFilters > 0 || query) && (
                <View style={s.results}>
                  <Txt muted variant="caption" style={s.resultsText}>
                    {entries.length} {entries.length === 1 ? 'card' : 'cards'}
                    {browse.needsPrinting ? ' to confirm' : ' shown'}
                  </Txt>
                  <LinkButton title="Clear filters" onPress={clearFilters} />
                </View>
              )}
            </>
          )}
          {pages && entries.length > 0 && <BinderPages entries={entries} onEntry={nav.openEntry} />}
        </View>
      }
      ListEmptyComponent={
        pages && entries.length > 0 ? null : (
          <View style={s.empty}>
            <Image
              source={require('../../assets/crafted/star-album.png')}
              style={{ width: 190, height: 190 }}
              contentFit="contain"
            />
            <Txt style={ui.subtitle}>
              {browse.needsPrinting && !confirmationCount
                ? 'All printings confirmed'
                : trainer.entries.length
                  ? 'No cards match these filters'
                  : 'A home for every card'}
            </Txt>
            <Txt muted style={{ textAlign: 'center', maxWidth: 280 }}>
              {browse.needsPrinting && !confirmationCount
                ? 'Your saved cards each have a printing selected.'
                : trainer.entries.length
                  ? 'Try a different search or clear your filters.'
                  : 'Scan one card or a whole binder page. Your favorites and doubles live here.'}
            </Txt>
            <Button
              title={trainer.entries.length ? 'Show all cards' : 'Add a card'}
              onPress={trainer.entries.length ? clearFilters : () => nav.openScan()}
              style={{ marginTop: 10 }}
            />
          </View>
        )
      }
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${item.card.name}, ${item.card.set.name}, ${collectorNumber(item.card)}, ${LANGUAGE_LABELS[item.card.language]}, ${FINISH_LABELS[item.finish]}, ${item.quantity} ${item.quantity === 1 ? 'copy' : 'copies'}${item.favorite ? ', favorite' : ''}`}
          onPress={() => nav.openEntry(item)}
          style={({ pressed }) => [{ flex: 1 / columns, marginBottom: 20 }, pressed && { opacity: 0.7 }]}
        >
          <View>
            {isShiny(item.card, item.finish) ? (
              <HoloShine>
                <CardArt card={item.card} />
              </HoloShine>
            ) : (
              <CardArt card={item.card} />
            )}
            {item.quantity > 1 && (
              <View style={s.quantity}>
                <Txt maxFontSizeMultiplier={1} style={{ color: 'white', fontWeight: '800', fontSize: 13 }}>
                  ×{item.quantity}
                </Txt>
              </View>
            )}
            {item.favorite && (
              <View style={s.favorite}>
                <Icon name="heart" size={15} color={C.red} filled />
              </View>
            )}
          </View>
          <CardCaption
            name={item.card.name}
            setName={item.card.set.name}
            detail={`${item.card.language !== 'en' ? `${LANGUAGE_CODES[item.card.language]} · ` : ''}${collectorNumber(item.card)}`}
          />
          <CardPriceTag card={item.card} finish={item.finish} />
        </Pressable>
      )}
    />
  );
}

const PAD = S.xl;

const s = StyleSheet.create({
  list: { padding: PAD, paddingBottom: 32 },
  header: { gap: S.sm, marginBottom: S.lg },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: S.xs },
  // The count wraps beside its action; "Clear filters" stays on the first line.
  results: { flexDirection: 'row', alignItems: 'center', gap: S.md },
  resultsText: { flex: 1, minWidth: 0 },

  pokemon: { borderRadius: 16, padding: S.sm, marginBottom: S.md },
  dexNumber: { fontFamily: mono, fontSize: 12, lineHeight: 18, color: C.muted },
  sprite: { width: '100%', height: 108, marginVertical: S.xs },
  ownedDot: { backgroundColor: '#187961', borderRadius: 10, padding: 3 },
  empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 38, gap: 12 },
  quantity: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: C.ink,
    paddingHorizontal: 9,
    borderRadius: 7,
  },
  favorite: { position: 'absolute', top: 7, right: 7, backgroundColor: 'white', borderRadius: 20, padding: 6 },
});
