import { expect, test } from '@playwright/test'

/**
 * Сквозной сценарий vertical slice: установка курса N5 → урок → ответ →
 * офлайн-перезагрузка продолжает урок с сохранённого шага (T01 частично, T02).
 */
test('курс N5, урок и продолжение офлайн', async ({ page, context }) => {
  await page.goto('./')
  await page.getByRole('button', { name: /Установить курс N5/ }).click()
  await page.getByRole('link', { name: 'Начать урок' }).first().click()

  await expect(page.getByText(/Шаг 1 из/)).toBeVisible()
  // Цель, три теории, примеры — до первого упражнения
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Далее' }).click()

  await page.getByRole('radio', { name: 'shi (си)' }).click()
  await page.getByRole('button', { name: 'Проверить' }).click()
  await expect(page.getByText('Верно')).toBeVisible()
  await page.getByRole('button', { name: 'Далее' }).click()
  await expect(page.getByText(/Шаг 7 из/)).toBeVisible()

  // Service Worker должен контролировать страницу, прежде чем уходить в офлайн
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText(/Шаг 7 из/)).toBeVisible()
  await context.setOffline(false)
})
