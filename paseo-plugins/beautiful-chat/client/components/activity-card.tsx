import React, { useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, StyleSheet, Text, View, type TextStyle, type ViewStyle } from "react-native";
import { Icon as HostIcon } from "@getpaseo/plugin/client/ui";
import { Glyph } from "./glyph";
import { radius, type ExtendedThemeTokens } from "./theme-tokens";
import { selectableSurface } from "./selection";
import { SyntaxHighlightBlock } from "./syntax-highlight";
import { activityStore, activityView, type ActivityPayload, type Run, type ToolEntry } from "../activity-store";
import { summarizeActivity } from "../tool-kind";
import { CardTime } from "./card-time";

type ActivityCardProps = ActivityPayload & {
  /** When this item's call started; nothing shows when undefined. */
  time: string | undefined;
  tokens: ExtendedThemeTokens;
};

/** Re-renders when the run changes; the store mutates runs in place. */
function useRun(runId: number): Run | undefined {
  useSyncExternalStore(
    activityStore.subscribe,
    () => activityStore.getRun(runId)?.version ?? -1,
    () => activityStore.getRun(runId)?.version ?? -1,
  );
  return activityStore.getRun(runId);
}

function statusMark(status: string, tokens: ExtendedThemeTokens): { icon: string; color: string } {
  switch (status) {
    case "completed":
      return { icon: "CircleCheck", color: tokens.success };
    case "failed":
      return { icon: "CircleX", color: tokens.danger };
    case "canceled":
      return { icon: "CircleSlash", color: tokens.foregroundSubtle };
    default:
      return { icon: "Loader", color: tokens.accent };
  }
}

/** The run's overall state: failed wins, then running, then done. */
function runStatus(tools: readonly ToolEntry[]): string {
  if (tools.some((tool) => tool.status === "failed")) return "failed";
  if (tools.some((tool) => tool.status === "running")) return "running";
  return "completed";
}

/**
 * One call. `time` is set only where the row is its call's own timeline item:
 * rows listed inside an opened summary have no time of their own to show.
 */
function ToolRow({
  entry,
  time,
  styles,
  tokens,
}: {
  entry: ToolEntry;
  time?: string;
  styles: {
    row: ViewStyle;
    rowHeader: ViewStyle;
    rowDetail: ViewStyle;
    rowLabel: TextStyle;
    rowPreview: TextStyle;
    detailText: TextStyle;
    detailEmpty: TextStyle;
  };
  tokens: ExtendedThemeTokens;
}) {
  const [open, setOpen] = useState(false);
  const mark = statusMark(entry.status, tokens);
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={styles.rowHeader}
      >
        <HostIcon name={entry.icon} size={13} color={tokens.foregroundMuted} />
        <Text style={styles.rowLabel} numberOfLines={1}>
          {entry.label}
        </Text>
        <Text style={styles.rowPreview} numberOfLines={1}>
          {entry.preview}
        </Text>
        <CardTime time={time} tokens={tokens} />
        <HostIcon name={mark.icon} size={13} color={mark.color} />
        <Glyph name={open ? "ChevronDown" : "ChevronRight"} size={12} color={tokens.foregroundSubtle} />
      </Pressable>
      {open ? (
        <View style={styles.rowDetail}>
          {entry.detailText && entry.detailLanguage ? (
            <SyntaxHighlightBlock
              code={entry.detailText}
              language={entry.detailLanguage}
              tokens={tokens}
              compact
            />
          ) : (
            <Text selectable style={entry.detailText ? styles.detailText : styles.detailEmpty}>
              {entry.detailText || "No output"}
            </Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

function buildStyles(tokens: ExtendedThemeTokens) {
  return StyleSheet.create({
    card: {
      // Offset the extra spacing Paseo adds between prose and plugin cards.
      marginTop: -8,
      marginBottom: 0,
      borderRadius: radius.card,
      backgroundColor: tokens.surface0,
      borderWidth: 1,
      borderColor: tokens.borderSubtle,
      overflow: "hidden",
      ...tokens.boxShadow,
      ...selectableSurface,
    },
    summary: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    summaryText: {
      flex: 1,
      fontFamily: tokens.fontUi,
      fontSize: tokens.fs(12.5),
      fontWeight: "600",
      color: tokens.foregroundMuted,
    },
    list: {
      gap: 3,
      padding: 6,
      borderTopWidth: 1,
      borderTopColor: tokens.borderSubtle,
    },
    soloWrap: {
      marginVertical: 1.5,
    },
    row: {
      borderRadius: radius.block,
      backgroundColor: tokens.surface1,
      borderWidth: 1,
      borderColor: tokens.borderSubtle,
      overflow: "hidden",
    },
    rowHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    rowLabel: {
      fontFamily: tokens.fontUi,
      fontSize: tokens.fs(12.5),
      fontWeight: "600",
      color: tokens.foreground,
      flexShrink: 0,
      maxWidth: "40%",
    },
    rowPreview: {
      flex: 1,
      fontFamily: tokens.fontMono,
      fontSize: tokens.fs(12),
      color: tokens.foregroundMuted,
    },
    rowDetail: {
      paddingHorizontal: 10,
      paddingBottom: 8,
    },
    detailText: {
      fontFamily: tokens.fontMono,
      fontSize: tokens.fs(12),
      lineHeight: tokens.fs(17),
      color: tokens.foregroundMuted,
      backgroundColor: tokens.surfaceCode,
      borderRadius: radius.block,
      padding: 8,
    },
    detailEmpty: {
      fontFamily: tokens.fontUi,
      fontSize: tokens.fs(12),
      fontStyle: "italic",
      color: tokens.foregroundSubtle,
    },
  });
}

export function ActivityCard(props: ActivityCardProps) {
  const { tokens } = props;
  const styles = useMemo(() => buildStyles(tokens), [tokens]);
  const run = useRun(props.runId);
  const [open, setOpen] = useState(false);

  const view = activityView(props, run);
  if (view.kind === "none") return null;
  if (view.kind === "row") {
    return (
      <View style={styles.soloWrap}>
        <ToolRow entry={view.entry} time={props.time} styles={styles} tokens={tokens} />
      </View>
    );
  }

  const tools = view.tools;

  const mark = statusMark(runStatus(tools), tokens);
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={styles.summary}
      >
        <HostIcon name="Wrench" size={13} color={tokens.foregroundMuted} />
        <Text style={styles.summaryText} numberOfLines={1}>
          {summarizeActivity(tools.map((tool) => tool.countBucket))}
        </Text>
        <CardTime time={props.time} tokens={tokens} />
        <HostIcon name={mark.icon} size={13} color={mark.color} />
        <Glyph name={open ? "ChevronDown" : "ChevronRight"} size={12} color={tokens.foregroundSubtle} />
      </Pressable>
      {open ? (
        <View style={styles.list}>
          {tools.map((tool) => (
            <ToolRow key={tool.callId} entry={tool} styles={styles} tokens={tokens} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
