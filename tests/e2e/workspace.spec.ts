import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("the signup page can load its scripts under the production security policy", async ({ page }) => {
  const response = await page.goto("/signup");
  expect(response?.status()).toBe(200);
  const nonce = response?.headers()["content-security-policy"]?.match(/'nonce-([^']+)'/)?.[1];
  expect(nonce).toBeTruthy();
  expect(await response?.text()).toContain(`nonce="${nonce}"`);
});

test("theme selection persists across navigation and reload", async ({ page }) => {
  await page.goto("/login");
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(root).toHaveCSS("color-scheme", "dark");
  await page.goto("/signup");
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await page.reload();
  await expect(root).toHaveCSS("color-scheme", "light");
});

test("sign-in controls work in a narrow viewport and private routes redirect", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const login = await page.goto("/cases");
  await expect(page).toHaveURL(/\/login\?next=%2Fcases$/);
  expect(login?.headers()["content-security-policy"]).toMatch(/script-src 'self' 'nonce-/);
  await expect(page.getByRole("heading", { name: "Sign in to BriefLock" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  const password = page.getByLabel("Password", { exact: true });
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await page.getByLabel("Work email").fill("example@firm.test");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(password).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await expect(page.getByLabel("Work email")).toHaveValue("example@firm.test");
  await expect(page.getByRole("button", { name: "Send password reset link" })).toBeVisible();
  await page.getByRole("button", { name: "Use a password instead" }).click();
  await expect(password).toBeVisible();
  await page.getByRole("button", { name: "Email me a sign-in link instead" }).click();
  await expect(page.getByRole("button", { name: "Email me a sign-in link", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Use a password instead" }).click();

  const email = page.getByLabel("Work email");
  await email.fill("example@firm.test");
  await page.getByRole("button", { name: "Resend confirmation email" }).click();
  await expect(password).toHaveCount(0);
  await expect(email).toHaveValue("example@firm.test");
  await expect(page.getByRole("button", { name: "Resend confirmation email" })).toBeVisible();

  await page.goto("/auth/callback");
  await expect(page).toHaveURL(/\/login\?link=invalid$/);
  await expect(page.getByRole("alert").filter({ hasText: "This sign-in link is no longer valid" })).toBeVisible();

  await page.goto("/cases?tab=documents");
  expect(new URL(page.url()).searchParams.get("next")).toBe("/cases?tab=documents");

  await page.goto("/auth/callback?next=%2Fcases%3Ftab%3Ddocuments");
  expect(new URL(page.url()).searchParams.get("next")).toBe("/cases?tab=documents");

  await page.goto("/reset-password/callback");
  await expect(page).toHaveURL(/\/reset-password\?error=invalid$/);
  await expect(page.getByRole("alert").filter({ hasText: "invalid or has expired" })).toBeVisible();
  await expect(page.getByLabel("New password", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Request a new reset link" }).click();
  await expect(page.getByRole("button", { name: "Send password reset link" })).toBeVisible();
});

test("search lists cases before their matching documents", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/search?q=2026-CR-0114");
  await page.getByLabel("Work email").fill("marcus@hartwellroe.test");
  await page.getByLabel("Password", { exact: true }).fill("BriefLock!23");
  await page.getByRole("button", { name: "Sign in securely" }).click();

  const cases = page.getByRole("region", { name: "Cases", exact: true });
  const documents = page.getByRole("region", { name: "Documents", exact: true });
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Cases", "Documents"]);
  await expect(cases.getByRole("link", { name: /State v\. Dolan/ })).toBeVisible();
  await expect(documents.getByRole("link", { name: "engagement-letter.pdf" })).toBeVisible();
  await expect(documents.getByRole("link", { name: "witness-statement.pdf" })).toBeVisible();
  const locked = documents.getByRole("listitem").filter({ hasText: "protected-witness.pdf" });
  await expect(locked.getByText("Requires L3 clearance")).toBeVisible();
  await expect(locked.getByRole("link", { name: "protected-witness.pdf" })).toHaveCount(0);

  await page.getByRole("searchbox", { name: "Search cases and documents" }).fill("engagement-letter.pdf");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(cases.getByRole("link", { name: /State v\. Dolan/ })).toBeVisible();
  await expect(documents.getByRole("listitem")).toHaveCount(1);
  await expect(documents.getByRole("link", { name: "engagement-letter.pdf" })).toBeVisible();
});

test("workspace search opens with cases and documents before typing", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/search");
  await page.getByLabel("Work email").fill("marcus@hartwellroe.test");
  await page.getByLabel("Password", { exact: true }).fill("BriefLock!23");
  await page.getByRole("button", { name: "Sign in securely" }).click();

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2 })).toHaveText(["Cases", "Documents"]);
  await expect(main.getByRole("link", { name: "engagement-letter.pdf" })).toBeVisible();

  const search = page.getByRole("search", { name: "Workspace search" }).getByRole("searchbox");
  const suggestions = page.getByRole("region", { name: "Search suggestions" });
  await search.click();
  await expect(search).toHaveValue("");
  await expect(suggestions.getByRole("heading")).toHaveText(["Cases", "Documents"]);
  await expect(suggestions.getByRole("link", { name: "Browse all cases and documents" })).toBeVisible();

  await search.fill("witness-statement.pdf");
  await expect(suggestions.getByRole("link", { name: /witness-statement\.pdf/ })).toBeVisible();
  await expect(suggestions.getByRole("link", { name: /engagement-letter\.pdf/ })).toHaveCount(0);
  await search.press("Escape");
  await expect(suggestions).toBeHidden();
  await expect(search).toBeFocused();
});

test("a case row opens its details and workspace tabs", async ({ page }) => {
  await page.goto("/cases");
  await page.getByLabel("Work email").fill("marcus@hartwellroe.test");
  await page.getByLabel("Password", { exact: true }).fill("BriefLock!23");
  await page.getByRole("button", { name: "Sign in securely" }).click();

  const row = page.getByRole("row").filter({ hasText: "State v. Dolan" });
  const statusCell = row.getByRole("cell").nth(2);
  await statusCell.scrollIntoViewIfNeeded();
  const bounds = await statusCell.boundingBox();
  if (!bounds) throw new Error("The case status cell has no clickable area.");
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await expect(page.getByRole("heading", { name: "Case overview" })).toBeVisible();
  await expect(page.getByText("Retention policy", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /Members/ }).click();
  await expect(page.getByRole("tabpanel").getByText("Case lead", { exact: true }).first()).toBeVisible();
  await page.getByRole("tab", { name: /Documents/ }).click();
  await expect(page.getByRole("button", { name: "Upload document" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Transfers/ })).toBeVisible();
});

test("sign in, upload a case PDF, and open the watermarked viewer", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in to BriefLock" })).toBeVisible();
  await page.getByLabel("Work email").fill("marcus@hartwellroe.test");
  await page.getByLabel("Password", { exact: true }).fill("BriefLock!23");
  await page.getByRole("button", { name: "Sign in securely" }).click();
  await expect(page.getByRole("heading", { name: "Your matters, at a glance" })).toBeVisible();

  await page.getByRole("link", { name: /State v\. Dolan/ }).click();
  await expect(page.getByRole("heading", { name: "Case overview" })).toBeVisible();
  const overview = page.getByRole("tab", { name: "Overview" });
  await overview.focus();
  await overview.press("ArrowRight");
  await expect(page.getByRole("tab", { name: /Documents/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Upload document" }).click();

  const dialog = page.getByRole("dialog");
  const name = `viewer-check-${randomUUID()}.pdf`;
  await dialog.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer: await readFile("public/sample/brieflock-sample.pdf"),
  });
  await dialog.getByRole("button", { name: "Upload document" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Open secure viewer" }).click();
  await expect(page.getByTitle(`Secure viewer for ${name}`)).toBeVisible();
  await expect(page.getByText("Secure document viewer ready", { exact: true })).toHaveCount(1);
});
