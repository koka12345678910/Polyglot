import { useState } from 'react'
import { Link } from 'react-router'
import { commitImport, fetchPack, prepareImport } from '@/data/services/packService'
import { useProfile } from '@/app/profileContext'
import { updateProfile } from '@/data/services/profileService'
import { requestPersistence } from '@/platform/storage'
import { Button, Card, ErrorBox, Notice } from '@/shared/ui/kit'

export const CORE_PACK_URL = `${import.meta.env.BASE_URL}packs/ja.core.n5.zip`

export function WelcomeCard() {
  const profile = useProfile()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const installCore = async () => {
    setBusy(true)
    setError(null)
    try {
      const bytes = await fetchPack(CORE_PACK_URL)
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
          Курс N5, часть 1: хирагана, катакана и первые тематические главы. Материалы — черновик: написаны для проекта и ещё не проверены специалистом. Аудио пока нет.
        </p>
        <Button variant="primary" block disabled={busy} onClick={() => void installCore()}>
          {busy ? 'Устанавливаем…' : 'Установить курс N5 (≈70 КБ)'}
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
