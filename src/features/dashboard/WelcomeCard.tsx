import { useState } from 'react'
import { Link } from 'react-router'
import { commitImport, fetchPack, prepareImport } from '@/data/services/packService'
import { useProfile } from '@/app/profileContext'
import { updateProfile } from '@/data/services/profileService'
import { requestPersistence } from '@/platform/storage'
import { Button, Card, ErrorBox, Notice } from '@/shared/ui/kit'

export const DEMO_PACK_URL = `${import.meta.env.BASE_URL}packs/ja.demo.n5.zip`

export function WelcomeCard() {
  const profile = useProfile()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const installDemo = async () => {
    setBusy(true)
    setError(null)
    try {
      const bytes = await fetchPack(DEMO_PACK_URL)
      const prep = await prepareImport(bytes)
      if (!prep.ok) {
        setError(prep.report.issues.filter((i) => i.level === 'error').map((i) => i.message).join('; ') || 'Пакет не прошёл проверку')
        return
      }
      const res = await commitImport(prep)
      if (!res.ok) {
        setError(res.message)
        return
      }
      await requestPersistence()
      await updateProfile(profile.id, { onboardingDone: true })
    } catch (e) {
      setError(
        e instanceof TypeError
          ? 'Нет соединения. Первый запуск и загрузка пакета требуют интернет; дальше приложение работает офлайн.'
          : e instanceof Error
            ? e.message
            : 'Не удалось установить пакет',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <p lang="ja" className="ja mb-2 text-center text-5xl text-gold">
          旅
        </p>
        <h2 className="text-center text-xl font-bold">Добро пожаловать в путешествие</h2>
        <p className="mt-3 text-muted">
          Уроки, упражнения и карточки с интервальным повторением (FSRS) для японского языка. Всё хранится на устройстве и работает без сети после установки учебного пакета.
        </p>
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">1. Установите учебный пакет</h2>
        <p className="mb-3 text-sm text-muted">
          Демо-пакет N5: 2 урока, 12 слов, 5 кандзи, частицы は и を. Это проверочный срез движка: материалы помечены как черновик и ещё не проверены специалистом.
        </p>
        <Button variant="primary" block disabled={busy} onClick={() => void installDemo()}>
          {busy ? 'Устанавливаем…' : 'Установить демо-пакет N5 (≈15 КБ)'}
        </Button>
        <p className="mt-2 text-center text-sm">
          или{' '}
          <Link to="/settings/content" className="text-gold underline">
            импортировать пакет из файла
          </Link>
        </p>
        {error && (
          <div className="mt-3">
            <ErrorBox>{error}</ErrorBox>
          </div>
        )}
      </Card>
      <Notice>
        Чтобы приложение открывалось как обычное, добавьте его на экран «Домой».{' '}
        <Link to="/settings/install" className="text-gold underline">
          Инструкция для iPhone
        </Link>
      </Notice>
    </div>
  )
}
