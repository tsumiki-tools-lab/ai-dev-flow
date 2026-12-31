import { expect, test, type Page } from "@playwright/test";

const EMPTY = "税抜金額を入力してください";
const NOT_DIGITS = "0以上の整数を、半角数字だけで入力してください";

const amountInput = (page: Page) => page.getByLabel("税抜金額（円）");
const rateSelect = (page: Page) => page.getByLabel("税率");
const calcButton = (page: Page) => page.getByRole("button", { name: "計算する" });
const result = (page: Page) => page.getByRole("main").getByRole("status");
const errorMessage = (page: Page) => page.getByRole("main").getByRole("alert");

async function calculate(page: Page, amountText: string, rateLabel = "10%") {
  await amountInput(page).fill(amountText);
  await rateSelect(page).selectOption({ label: rateLabel });
  await calcButton(page).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("1: 開くと入力欄、税率、ボタン、版が見える", async ({ page }) => {
  await expect(amountInput(page)).toBeVisible();
  await expect(rateSelect(page)).toHaveValue("10");
  await expect(rateSelect(page).locator("option")).toHaveText(["10%", "8%"]);
  await expect(calcButton(page)).toBeVisible();
  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText(/版：[0-9a-f]{7}(?![0-9a-f])/);
});

test("2: 1000円・10%は1,100円", async ({ page }) => {
  await calculate(page, "1000");
  await expect(result(page)).toHaveText("税込金額：1,100円");
});

test("3: 99円・8%は106円", async ({ page }) => {
  await calculate(page, "99", "8%");
  await expect(result(page)).toHaveText("税込金額：106円");
});

test("4: 空欄はエラーを出し、結果は出さない", async ({ page }) => {
  await calcButton(page).click();
  await expect(errorMessage(page)).toHaveText(EMPTY);
  await expect(result(page)).toBeEmpty();
});

test("5: 数字以外はエラーを出し、結果は出さない", async ({ page }) => {
  await calculate(page, "abc");
  await expect(errorMessage(page)).toHaveText(NOT_DIGITS);
  await expect(result(page)).toBeEmpty();
});

test("6: 税率か金額を変えると前の結果が消える", async ({ page }) => {
  await calculate(page, "1000");
  await expect(result(page)).toHaveText("税込金額：1,100円");
  await rateSelect(page).selectOption({ label: "8%" });
  await expect(result(page)).toBeEmpty();

  await calcButton(page).click();
  await expect(result(page)).toHaveText("税込金額：1,080円");
  await amountInput(page).fill("2000");
  await expect(result(page)).toBeEmpty();
});

test("7: Enterキーでも計算できる", async ({ page }) => {
  await amountInput(page).fill("1000");
  await amountInput(page).press("Enter");
  await expect(result(page)).toHaveText("税込金額：1,100円");
});

test("8: 1億円・10%は110,000,000円", async ({ page }) => {
  await calculate(page, "100000000");
  await expect(result(page)).toHaveText("税込金額：110,000,000円");
});

test("9: エラーの後に金額を変えるとエラーが消える", async ({ page }) => {
  await calculate(page, "abc");
  await expect(errorMessage(page)).toHaveText(NOT_DIGITS);
  await amountInput(page).fill("1");
  await expect(errorMessage(page)).toHaveCount(0);
});
