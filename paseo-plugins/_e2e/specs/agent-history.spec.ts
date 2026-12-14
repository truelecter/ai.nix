import { createMockAgent, workspaceRoute } from "../support/paseo";
import { expect, openApp, test } from "../support/fixtures";

test("the History screen lists active and archived agents, filters and searches them, and opens one", async ({
  page,
  seed,
  client,
}) => {
  const archived = await seed("agent-history-archived");
  const active = await seed("agent-history-active");
  const suffix = archived.workspaceId.slice(-6);
  const alpha = await createMockAgent(archived, { title: `History alpha ${suffix}` });
  const beta = await createMockAgent(archived, { title: `History beta ${suffix}` });
  const live = await createMockAgent(active, { title: `History live ${suffix}` });
  await client.archiveWorkspace(archived.workspaceId);

  await openApp(page);
  await page.getByTestId("plugin-sidebar-agent-history-history").click();
  const row = (id: string) => page.getByTestId(`agent-history-agent-${id}`);
  await expect(row(alpha)).toBeVisible({ timeout: 30_000 });
  await expect(row(beta)).toBeVisible();
  await expect(row(live)).toBeVisible();
  await expect(row(alpha)).toContainText("Archived");
  await expect(row(live)).not.toContainText("Archived");

  await page.getByTestId("agent-history-filter-active").click();
  await expect(row(alpha)).toHaveCount(0);
  await expect(row(live)).toBeVisible();

  await page.getByTestId("agent-history-filter-archived").click();
  await expect(row(live)).toHaveCount(0);
  await expect(row(alpha)).toBeVisible();
  await expect(row(beta)).toBeVisible();

  await page.getByTestId("agent-history-search").fill(`alpha ${suffix}`);
  await expect(row(beta)).toHaveCount(0);
  await expect(row(alpha)).toBeVisible();

  // Paseo offers Unarchive on the archived workspace's own screen.
  await row(alpha).click();
  await expect(page).toHaveURL((url) => url.pathname === workspaceRoute(archived.workspaceId));
  await expect(page.getByTestId("workspace-recovery-action")).toBeVisible();
});
