// The History screen: the host's agents, latest activity first under date headings, with search
// and an All / Active / Archived selector. It brings back Paseo's History page, removed in Paseo
// 0.21. Opening an agent of an archived workspace shows Paseo's own Unarchive screen.

import {
  useRpc,
  type PluginScreenProps,
  type PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { FlatList, SidebarRow, TextInput } from "@getpaseo/plugin/client/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { agentHistory, type HistoryAgent, type HistoryFilter } from "../shared/history.ts";
import { compactTimeAgo, historySection, type HistorySection } from "./time.ts";

export const HISTORY_SCREEN = "history";

/** Long enough that a typed word is one request, short enough to feel live. */
const SEARCH_DEBOUNCE_MS = 200;
const BASE_FONT = Platform.OS === "web" ? 14 : 15;
const SMALL_FONT = Math.round((12 * BASE_FONT) / 14);

const FILTERS: readonly { value: HistoryFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
];

type Item =
  | { kind: "section"; key: string; section: HistorySection }
  | { kind: "agent"; key: string; agent: HistoryAgent };

function withSections(agents: readonly HistoryAgent[], now: Date): Item[] {
  const items: Item[] = [];
  let current: HistorySection | null = null;
  for (const agent of agents) {
    const section = historySection(new Date(agent.updatedAt), now);
    if (section !== current) {
      items.push({ kind: "section", key: `section:${section}`, section });
      current = section;
    }
    items.push({ kind: "agent", key: agent.id, agent });
  }
  return items;
}

function createStyles(theme: PluginScreenProps["theme"], compact: boolean) {
  const { colors } = theme;
  const gutter = compact ? 12 : 24;
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.surface0 },
    toolbar: {
      flexDirection: compact ? "column" : "row",
      alignItems: compact ? "stretch" : "center",
      gap: 8,
      marginHorizontal: gutter,
      marginTop: 16,
      marginBottom: 8,
    },
    search: {
      ...(compact ? {} : { flex: 1 }),
      paddingHorizontal: 12,
      paddingVertical: compact ? 10 : 8,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      color: colors.foreground,
      backgroundColor: colors.surface1,
      fontSize: BASE_FONT,
    },
    filters: {
      flexDirection: "row",
      alignSelf: compact ? "flex-start" : "auto",
      padding: 2,
      gap: 2,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      backgroundColor: colors.surface1,
    },
    filter: { paddingHorizontal: 12, paddingVertical: compact ? 8 : 5, borderRadius: 6 },
    filterHovered: { backgroundColor: colors.surface2 },
    filterSelected: { backgroundColor: colors.surface0 },
    filterLabel: { color: colors.foregroundMuted, fontSize: SMALL_FONT },
    filterLabelSelected: { color: colors.foreground, fontWeight: "600" },
    list: { flex: 1 },
    content: { paddingHorizontal: gutter - 8, paddingBottom: 24 },
    section: {
      paddingHorizontal: 8,
      paddingTop: 16,
      paddingBottom: 6,
      color: colors.foregroundMuted,
      fontSize: SMALL_FONT,
      fontWeight: "600",
    },
    row: {
      flexDirection: compact ? "column" : "row",
      alignItems: compact ? "stretch" : "center",
      gap: compact ? 2 : 16,
      minHeight: compact ? 56 : 36,
      paddingHorizontal: 8,
      paddingVertical: compact ? 8 : 6,
      borderRadius: 6,
      userSelect: "none",
    },
    rowHovered: { backgroundColor: colors.surface1 },
    rowPressed: { backgroundColor: colors.surface2 },
    titleLine: { ...(compact ? {} : { flex: 1 }), flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 },
    workspace: { flexShrink: 1, color: colors.foreground, fontSize: BASE_FONT, fontWeight: "500" },
    separator: { color: colors.foregroundMuted, fontSize: BASE_FONT },
    title: { flexShrink: 2, color: colors.foreground, fontSize: BASE_FONT },
    badge: {
      flexShrink: 0,
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.foregroundMuted,
      fontSize: SMALL_FONT,
    },
    meta: { flexDirection: "row", alignItems: "center", gap: compact ? 6 : 16, flexShrink: 0 },
    metaText: { color: colors.foregroundMuted, fontSize: SMALL_FONT, maxWidth: compact ? undefined : 220 },
    time: { color: colors.foregroundMuted, fontSize: SMALL_FONT, minWidth: compact ? 0 : 48, textAlign: "right" },
    notice: {
      paddingHorizontal: gutter,
      paddingVertical: 24,
      color: colors.foregroundMuted,
      fontSize: BASE_FONT,
      textAlign: "center",
    },
    error: { color: colors.statusDanger },
  });
}

type Styles = ReturnType<typeof createStyles>;

function AgentRow({
  agent,
  now,
  styles,
  compact,
  onOpen,
}: {
  agent: HistoryAgent;
  now: Date;
  styles: Styles;
  compact: boolean;
  onOpen?: (agentId: string) => void;
}) {
  const place = agent.workspaceName || agent.projectName;
  const title = agent.title || "Untitled agent";
  const time = compactTimeAgo(new Date(agent.updatedAt), now);
  const archived = agent.archivedAt ? <Text style={styles.badge}>Archived</Text> : null;
  const metaItems = [agent.projectName, agent.branch].filter((value): value is string => Boolean(value));
  return (
    <Pressable
      testID={`agent-history-agent-${agent.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${place}, ${title}${agent.archivedAt ? ", archived" : ""}`}
      disabled={!onOpen}
      onPress={() => onOpen?.(agent.id)}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.row,
        pressed ? styles.rowPressed : hovered ? styles.rowHovered : null,
      ]}
    >
      <View style={styles.titleLine}>
        <Text style={styles.workspace} numberOfLines={1}>
          {place}
        </Text>
        {compact ? null : (
          <>
            <Text style={styles.separator}>›</Text>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
          </>
        )}
        {archived}
      </View>
      {compact ? (
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      ) : null}
      <View style={styles.meta}>
        {metaItems.map((value, index) => (
          <Text key={index} style={styles.metaText} numberOfLines={1}>
            {value}
          </Text>
        ))}
        <Text style={styles.time}>{time}</Text>
      </View>
    </Pressable>
  );
}

export function HistoryScreen({ theme, layout, host, navigation }: PluginScreenProps) {
  const styles = useMemo(() => createStyles(theme, layout.compact), [theme, layout.compact]);
  const fetchHistory = useRpc(agentHistory);
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  const history = useInfiniteQuery({
    queryKey: ["agent-history", host.id, filter, search],
    queryFn: ({ pageParam }) =>
      fetchHistory({
        filter,
        ...(search ? { search } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: (previous) => previous,
  });

  const now = new Date();
  const items = useMemo(
    () => withSections(history.data?.pages.flatMap((page) => page.agents) ?? [], new Date()),
    [history.data],
  );
  const openAgent = navigation ? (agentId: string) => navigation.openAgent({ agentId }) : undefined;

  let notice: string | null = null;
  if (history.isPending) notice = "Loading...";
  else if (history.isError && items.length === 0) notice = "Unable to load the history";
  else if (items.length === 0) notice = search ? "No agents match" : "No agents";

  return (
    <View style={styles.root} testID="agent-history">
      <View style={styles.toolbar}>
        <TextInput
          testID="agent-history-search"
          style={styles.search}
          value={input}
          onChangeText={setInput}
          placeholder="Search agents, workspaces, projects, branches"
          placeholderTextColor={theme.colors.foregroundMuted}
          autoCorrect={false}
          autoCapitalize="none"
        />
        <View style={styles.filters} accessibilityRole="tablist">
          {FILTERS.map(({ value, label }) => {
            const selected = value === filter;
            return (
              <Pressable
                key={value}
                testID={`agent-history-filter-${value}`}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setFilter(value)}
                style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.filter,
                  selected ? styles.filterSelected : hovered ? styles.filterHovered : null,
                ]}
              >
                <Text style={[styles.filterLabel, selected ? styles.filterLabelSelected : null]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {notice ? (
        <Text
          testID="agent-history-notice"
          style={[styles.notice, history.isError ? styles.error : null]}
        >
          {notice}
        </Text>
      ) : (
        <FlatList
          style={styles.list}
          contentContainerStyle={styles.content}
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) =>
            item.kind === "section" ? (
              <Text style={styles.section}>{item.section}</Text>
            ) : (
              <AgentRow
                agent={item.agent}
                now={now}
                styles={styles}
                compact={layout.compact}
                onOpen={openAgent}
              />
            )
          }
          onEndReached={() => {
            if (history.hasNextPage && !history.isFetchingNextPage) void history.fetchNextPage();
          }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            history.isFetchingNextPage ? <Text style={styles.notice}>Loading...</Text> : null
          }
        />
      )}
    </View>
  );
}

export function HistoryItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="History"
      active={currentScreen?.screenId === HISTORY_SCREEN}
      onPress={() => openScreen({ screenId: HISTORY_SCREEN })}
    />
  );
}
