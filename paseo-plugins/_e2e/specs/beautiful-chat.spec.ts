import type { Locator, Page } from "@playwright/test";
import { expect, openAgent, openApp, test } from "../support/fixtures";
import { env } from "../support/env";
import { createMockAgent, finishTurn } from "../support/paseo";

// Paseo tags each timeline row with `data-history-row-id`; since 0.19 a row a plugin's renderer
// draws has the JSON id `["<plugin id>", "<source row id>", "<plugin item id>"]`.
const PLUGIN_ROW = `[data-history-row-id^='["beautiful-chat",']`;

// The `ten-second-stream` mock turn repeats one cycle: a reply, reasoning, read and grep calls,
// a reply, then an edit and a bash call, then a closing reply. The edit and bash calls follow a
// reply with no reasoning, so they form a folded run; read and grep follow the reasoning and draw
// as their own rows. These match the run's calls by their preview (file path, command) and the
// bash call's output.
const EDIT_CALL = /use-scroll-anchor\.ts/;
const SHELL_CALL = /simulate-stream-burst/;
const SHELL_OUTPUT = "drag-end isDragging=false";
const SUMMARY = /Used \d+ tools?/;

// Since 0.14 Paseo folds a finished turn into one summary line by default (Settings > Chat
// display: collapse turns), so the plugin's rows mount only once the turn is opened. Returning to
// a workspace in-app can keep the turn open, so this only opens a closed one.
async function openTurn(chat: Locator): Promise<void> {
  const row = chat.locator(PLUGIN_ROW).first();
  if (!(await row.isVisible())) await chat.getByTestId("turn-summary").first().click();
  await expect(row).toBeVisible();
}

// A plugin item whose renderer draws nothing still gets Paseo's row wrapper and its vertical
// margins: an empty gap in the chat. No mounted plugin row may be blank.
async function expectNoBlankPluginRows(chat: Locator): Promise<void> {
  await expect
    .poll(async () => {
      const texts = await chat.locator(PLUGIN_ROW).allInnerTexts();
      return texts.filter((text) => text.trim() === "").length;
    })
    .toBe(0);
}

/** Plugin rows holding the call that matches `name` as their own row or inside a summary. */
function callRows(page: Page, chat: Locator, name: RegExp): Locator {
  return chat.locator(PLUGIN_ROW).filter({ has: page.getByRole("button", { name }) });
}

async function setCombineToolCalls(page: Page, on: boolean): Promise<void> {
  await page.getByTestId("plugin-row-beautiful-chat").click();
  const toggle = page.getByRole("switch", { name: "Combine tool calls" });
  await expect(toggle).toBeChecked({ checked: !on });
  await toggle.click();
  await expect(toggle).toBeChecked({ checked: on });
}

// Earlier rows can scroll out of the virtualized history. The last run stays mounted.
test("a folded run draws one summary row, with no blank rows for its other calls, that opens into its calls", async ({
  page,
  seed,
}) => {
  const workspace = await seed("beautiful-chat");
  const agentId = await createMockAgent(workspace, {
    title: "Beautiful chat agent",
    initialPrompt: "Walk through the scroll anchor",
    model: "ten-second-stream",
  });
  await finishTurn(workspace.client, agentId);
  await openAgent(page, workspace.workspaceId, agentId);

  const chat = page.getByTestId("agent-chat-scroll");
  await openTurn(chat);

  const summaryRow = chat
    .locator(PLUGIN_ROW)
    .filter({ hasText: SUMMARY })
    .last();
  await expect(summaryRow).toBeVisible();
  // Because the plugin intercepts tool_call rows, Paseo's own tool badge is gone.
  await expect(chat.getByTestId("tool-call-badge")).toHaveCount(0);

  // The run's later call draws nothing of its own, and leaves no empty row behind.
  await expect(callRows(page, chat, SHELL_CALL)).toHaveCount(0);
  await expectNoBlankPluginRows(chat);

  // Opening the summary lists every call of the run as a row inside it.
  const summary = summaryRow.getByRole("button", { name: SUMMARY });
  await expect(summary).toHaveCSS("padding", "8px 12px");
  await summary.click();
  const edit = summaryRow.getByRole("button", { name: EDIT_CALL });
  const shell = summaryRow.getByRole("button", { name: SHELL_CALL });
  await expect(edit).toBeVisible();
  await expect(shell).toBeVisible();
  const editCard = edit.locator("..");
  const shellCard = shell.locator("..");
  for (const card of [editCard, shellCard]) {
    await expect(card).toHaveCSS("border-width", "1px");
    await expect(card).toHaveCSS("border-radius", "8px");
    await expect(card).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }
  const [editBox, shellBox] = await Promise.all([editCard.boundingBox(), shellCard.boundingBox()]);
  expect(shellBox!.y - (editBox!.y + editBox!.height)).toBeCloseTo(3, 0);

  // Opening a call's row shows its output.
  await expect(summaryRow).not.toContainText(SHELL_OUTPUT);
  await shell.click();
  await expect(summaryRow).toContainText(SHELL_OUTPUT);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(summary).toBeVisible();
  await summary.click();
  await expect(shell).toHaveCount(0);
  await expectNoBlankPluginRows(chat);
});

// Turning Combine tool calls off in the plugin's settings draws every call of a folded run as its
// own compact row, so the turn has no summary line left; turning it back on folds them again.
test("the Combine tool calls setting draws each call as its own row when off, and folds them again when back on", async ({
  page,
  seed,
}) => {
  const workspace = await seed("beautiful-chat-combine");
  const agentId = await createMockAgent(workspace, {
    title: "Beautiful chat rows agent",
    initialPrompt: "Walk through the scroll anchor",
    model: "ten-second-stream",
  });
  await finishTurn(workspace.client, agentId);

  await openApp(page, `/settings/hosts/${env.serverId}/plugins`);
  // The row opens the plugin's page, which shows its first settings screen inline.
  await setCombineToolCalls(page, false);

  await openAgent(page, workspace.workspaceId, agentId);
  const chat = page.getByTestId("agent-chat-scroll");
  await openTurn(chat);

  const shellRow = callRows(page, chat, SHELL_CALL).last();
  await expect(shellRow).toBeVisible();
  await expect(callRows(page, chat, EDIT_CALL).last()).toBeVisible();
  await expect(chat.locator(PLUGIN_ROW).filter({ hasText: SUMMARY })).toHaveCount(0);
  await expectNoBlankPluginRows(chat);

  const shell = shellRow.getByRole("button", { name: SHELL_CALL });
  await expect(shell.locator("..")).toHaveCSS("border-radius", "8px");
  await shell.click();
  await expect(shellRow).toContainText(SHELL_OUTPUT);

  // Back on, through the app's own navigation so the loaded chat redraws in place.
  await page.getByTestId("sidebar-settings").filter({ visible: true }).first().click();
  await page.getByTestId("settings-host-section-plugins").click();
  await setCombineToolCalls(page, true);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByTestId(`workspace-tab-agent_${agentId}`)).toBeVisible();
  await expect(chat).toBeVisible();
  await openTurn(chat);

  const summaryRow = chat
    .locator(PLUGIN_ROW)
    .filter({ hasText: SUMMARY })
    .last();
  await expect(summaryRow).toBeVisible();
  await expect(callRows(page, chat, SHELL_CALL)).toHaveCount(0);
  await expectNoBlankPluginRows(chat);
});

// Cards show when their item arrived, worded like Paseo's message times (a same-day turn shows
// only the time), and the Show times setting hides it.
test("cards show their time, and the Show times setting hides it", async ({
  page,
  seed,
}) => {
  const workspace = await seed("beautiful-chat-times");
  const agentId = await createMockAgent(workspace, {
    title: "Beautiful chat times agent",
    initialPrompt: "Walk through the scroll anchor",
    model: "ten-second-stream",
  });
  await finishTurn(workspace.client, agentId);

  await openAgent(page, workspace.workspaceId, agentId);
  const chat = page.getByTestId("agent-chat-scroll");
  await openTurn(chat);
  // Row text runs together (`list.tsx12:39 AM`), so no word boundary before the hour.
  const timedCards = chat
    .locator(PLUGIN_ROW)
    .filter({ hasText: /\d{1,2}:\d{2}/ });
  await expect(timedCards.first()).toBeVisible();

  await openApp(page, `/settings/hosts/${env.serverId}/plugins`);
  await page.getByTestId("plugin-row-beautiful-chat").click();
  const toggle = page.getByRole("switch", { name: "Show times" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();

  await openAgent(page, workspace.workspaceId, agentId);
  await openTurn(chat);
  await expect(chat.locator(PLUGIN_ROW).first()).toBeVisible();
  await expect(timedCards).toHaveCount(0);
});
