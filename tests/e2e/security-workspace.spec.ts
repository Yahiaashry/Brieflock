import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Generate with npm run security:fixtures before running these local journeys.
const fixturePath = "security-fixtures/fixtures.json";
const fixtures = (() => {
  try { return JSON.parse(readFileSync(fixturePath, "utf8")); }
  catch { return null; }
})();
test.skip(!fixtures, "Run npm run security:fixtures to create the local synthetic workspace.");

async function login(page: Page, key: string) {
  await page.goto("/login");
  await page.getByLabel("Work email").fill(fixtures.accounts[key].email);
  await page.getByLabel("Password", { exact: true }).fill(fixtures.password);
  await page.getByRole("button", { name: "Sign in securely" }).click();
  await expect(page).toHaveURL(/\/cases$/);
}

test("create a case, upload, send, receive, accept and revoke through the UI", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await login(page, "sender");
  await page.getByRole("button", { name: "New case", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const reference = `BURP-UI-${randomUUID().slice(0, 8)}`;
  await dialog.getByLabel("Case title").fill("Synthetic browser transfer check");
  await dialog.getByLabel("Case reference").fill(reference);
  await dialog.getByLabel("Default security level").selectOption("2");
  await dialog.getByRole("button", { name: "Create case", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/cases\/[a-f0-9-]+$/, { timeout: 20_000 });

  const casePath = new URL(page.url()).pathname;
  await page.goto(`/transfers?compose=${casePath.split("/").at(-1)}`);
  await expect(dialog.getByLabel("Case", { exact: true })).toHaveValue(casePath.split("/").at(-1)!);
  await expect(dialog.getByText(/no PDFs at your clearance/i)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Continue" })).toBeDisabled();
  await dialog.getByRole("link", { name: "Open case documents" }).click();
  await expect(page.getByRole("tab", { name: /Documents/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Upload document", exact: true }).click();
  await dialog.locator('input[type="file"]').setInputFiles("public/sample/brieflock-sample.pdf");
  await dialog.getByRole("button", { name: "Upload document", exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  await page.goto("/transfers");
  await page.getByRole("button", { name: "New transfer", exact: true }).click();
  await dialog.getByLabel("Case", { exact: true }).selectOption({ label: `Synthetic browser transfer check · ${reference}` });
  await dialog.getByLabel("Receiving firm").selectOption(fixtures.firms.beta.id);
  await dialog.getByRole("checkbox", { name: "BURP receiver (test)", exact: true }).check();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Select all" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  const preview = dialog.getByRole("region", { name: "Email preview" });
  await expect(preview.getByText(fixtures.accounts.receiver.email, { exact: false })).toBeVisible();
  await expect(preview.getByText("Encrypted files are ready in BriefLock", { exact: true })).toBeVisible();
  await dialog.getByLabel("Case instructions for the email").fill("Please review the synthetic exhibit.");
  await expect(preview.getByText("Please review the synthetic exhibit.", { exact: false })).toBeVisible();
  await expect(preview.getByText("brieflock-sample.pdf.brieflock", { exact: false })).toBeVisible();
  const key = await dialog.getByLabel("Encryption key", { exact: true }).inputValue();
  expect(key).toMatch(/^[A-Za-z0-9_-]{32}$/);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await dialog.getByRole("button", { name: "Copy key" }).click();
  await expect(dialog.getByText("Encryption key copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(key);
  await expect(preview.getByText(key, { exact: false })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Send transfer", exact: true }).click();
  await expect(page).toHaveURL(/\/transfers\/[a-f0-9-]+$/, { timeout: 20_000 });
  const transferPath = new URL(page.url()).pathname;
  await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show encryption key" })).toHaveCount(0);

  const receiverContext = await browser.newContext();
  const recipient = await receiverContext.newPage();
  try {
    await login(recipient, "receiver");
    await recipient.goto("/transfers");
    await expect(recipient.getByRole("tab", { name: /Incoming/ })).toHaveAttribute("aria-selected", "true");
    await recipient.goto(transferPath);
    await expect(recipient.getByRole("button", { name: "Show encryption key" })).toHaveCount(0);
    await expect(recipient.getByLabel("Encryption key", { exact: true })).toHaveCount(0);
    await recipient.getByRole("button", { name: "Accept transfer", exact: true }).click();
    await recipient.getByRole("dialog").getByRole("button", { name: "Accept transfer", exact: true }).click();
    await expect(recipient.getByRole("dialog")).toBeHidden();
    await expect(recipient.getByRole("button", { name: "Accept transfer", exact: true })).toHaveCount(0);
    await recipient.getByRole("button", { name: "Show encryption key" }).click();
    const keyDisplay = recipient.getByLabel("Transfer encryption key");
    await expect(keyDisplay).toBeVisible();
    const receivedKey = await keyDisplay.textContent();
    expect(receivedKey).toBe(key);
    await recipient.getByRole("link", { name: "Unlock", exact: true }).click();
    await recipient.getByLabel("Encryption key", { exact: true }).fill("incorrect-key");
    await recipient.getByRole("button", { name: "Unlock and open" }).click();
    await expect(recipient.getByRole("alert").filter({ hasText: "didn’t unlock this file" })).toBeVisible();
    await expect(recipient.locator("iframe")).toHaveCount(0);
    await recipient.getByLabel("Encryption key", { exact: true }).fill(receivedKey!);
    await recipient.getByRole("button", { name: "Unlock and open" }).click();
    await expect(recipient.getByText("Secure document viewer ready", { exact: true })).toHaveCount(1);
    const documentPath = new URL(recipient.url()).pathname;

    const packet = await recipient.request.get(
      `/api/v1/documents/${documentPath.split("/").at(-1)}/encrypted?transfer_id=${transferPath.split("/").at(-1)}&disposition=download`,
    );
    expect(packet.ok()).toBe(true);
    await recipient.goto("/unlock-attachment");
    await recipient.getByLabel("Encrypted attachment").setInputFiles({
      name: "sample.pdf.brieflock", mimeType: "application/octet-stream", buffer: await packet.body(),
    });
    await recipient.getByLabel("Encryption key or unlock code").fill(receivedKey!);
    const downloadEvent = recipient.waitForEvent("download");
    await recipient.getByRole("button", { name: "Unlock and download PDF" }).click();
    const downloaded = await downloadEvent;
    expect(downloaded.suggestedFilename()).toBe("sample.pdf");
    expect(readFileSync(await downloaded.path())).toEqual(readFileSync("public/sample/brieflock-sample.pdf"));

    await page.reload();
    await page.getByRole("button", { name: "Revoke access", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Revoke access", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("button", { name: "Revoke access", exact: true })).toHaveCount(0);
    await recipient.goto(transferPath);
    await expect(recipient.getByText("Access revoked", { exact: true })).toBeVisible();
    await expect(recipient.getByRole("button", { name: "Show encryption key" })).toHaveCount(0);
    await recipient.goto(documentPath);
    await expect(recipient.locator("iframe")).toHaveCount(0);
  } finally {
    await receiverContext.close();
  }
});

test("an invited member can redeem a renewed link and join the firm", async ({ page, browser }) => {
  await login(page, "sender");
  await expect(page.getByRole("link", { name: "Audit log", exact: true })).toHaveCount(0);
  await page.goto("/audit");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.goto("/members");
  await page.getByRole("button", { name: /Invite member/ }).click();
  const dialog = page.getByRole("dialog");
  const email = `ui-${randomUUID()}@burp-alpha.test`;
  await dialog.getByLabel("Email address").fill(email);
  await dialog.getByLabel("Role", { exact: true }).selectOption("security");
  await dialog.getByLabel("Clearance", { exact: true }).selectOption("1");
  await dialog.getByRole("button", { name: /Send invitation/ }).click();
  await expect(dialog.getByLabel("Invitation link")).toHaveValue(/\/invite\/accept\?token=/);
  const originalLink = await dialog.getByLabel("Invitation link").inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();
  const invite = page.getByRole("listitem").filter({ hasText: email });
  await invite.getByRole("button", { name: "Resend invitation" }).click();
  await expect(dialog.getByLabel("Invitation link")).toHaveValue(/\/invite\/accept\?token=/);
  const renewedLink = await dialog.getByLabel("Invitation link").inputValue();
  expect(renewedLink).not.toBe(originalLink);

  const memberContext = await browser.newContext();
  try {
    const memberPage = await memberContext.newPage();
    await memberPage.goto(originalLink);
    await expect(memberPage.getByRole("heading", { name: "This invitation is no longer valid" })).toBeVisible();
    await memberPage.goto(renewedLink);
    await expect(memberPage.getByRole("heading", { name: /^Join / })).toBeVisible();
    await memberPage.getByLabel("Full name").fill("Synthetic Invited Member");
    await memberPage.getByLabel("Create a password").fill(fixtures.password);
    await memberPage.getByRole("button", { name: "Accept invitation", exact: true }).click();
    await expect(memberPage).toHaveURL(/\/cases$/);
    await expect(memberPage.getByRole("link", { name: "Audit log", exact: true })).toBeVisible();
    await page.reload();
    const newMember = page.getByRole("row").filter({ hasText: email });
    await expect(newMember.getByText("Security personnel", { exact: true })).toBeVisible();
    await expect(newMember.getByTitle("L1 · Standard clearance")).toBeVisible();
    await expect(invite).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});

test("firm settings enforce retention bounds and persist profile and security changes", async ({ page }) => {
  await login(page, "sender");
  await page.goto("/settings");
  const name = page.getByLabel("Firm name");
  const retention = page.getByLabel("Default retention (days)");
  const watermark = page.getByRole("switch", { name: "Watermark L1 documents" });
  const l3 = page.getByRole("switch", { name: "Default new cases to view-only for L3 documents" });
  const save = page.getByRole("button", { name: "Save changes" });
  const originalName = await name.inputValue();
  const originalRetention = await retention.inputValue();
  const originalWatermark = await watermark.getAttribute("aria-checked");
  const originalL3 = await l3.getAttribute("aria-checked");
  const changedName = `Settings check ${randomUUID().slice(0, 8)}`;
  const changedRetention = originalRetention === "3600" ? "3650" : "3600";

  await retention.fill("29");
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: "between 30 and 3650 days" })).toBeVisible();
  await retention.fill(changedRetention);
  await name.fill(changedName);
  await watermark.click();
  await l3.click();
  try {
    await save.click();
    await expect(page.getByText("Firm settings saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(name).toHaveValue(changedName);
    await expect(retention).toHaveValue(changedRetention);
    await expect(watermark).toHaveAttribute("aria-checked", String(originalWatermark !== "true"));
    await expect(l3).toHaveAttribute("aria-checked", String(originalL3 !== "true"));
  } finally {
    await page.reload();
    await name.fill(originalName);
    await retention.fill(originalRetention);
    if ((await watermark.getAttribute("aria-checked")) !== originalWatermark) await watermark.click();
    if ((await l3.getAttribute("aria-checked")) !== originalL3) await l3.click();
    if (await save.isEnabled()) {
      await save.click();
      await expect(page.getByText("Firm settings saved", { exact: true })).toBeVisible();
    }
  }
});

test("security sees firm audit without gaining member management", async ({ page }) => {
  await login(page, "security");
  await expect(page.getByRole("link", { name: "Audit log", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Members", exact: true })).toHaveCount(0);
  await page.goto("/audit");
  await expect(page.getByRole("heading", { name: "Audit log", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Export/ })).toBeVisible();
  await page.goto("/members");
  await expect(page.getByRole("alertdialog")).toBeVisible();
});
