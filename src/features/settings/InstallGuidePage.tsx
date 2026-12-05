import { isStandalone } from '@/platform/pwa'
import { Card, Notice, Page } from '@/shared/ui/kit'

export default function InstallGuidePage() {
  return (
    <Page title="Установка и напоминания" back="/settings">
      {isStandalone() && <Notice tone="ok">Приложение уже открыто как установленное — всё готово.</Notice>}
      <Card>
        <h2 className="mb-2 font-semibold">Установка на iPhone</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Откройте адрес приложения в <strong>Safari</strong> (не в другом браузере и не во встроенном окне мессенджера).</li>
          <li>
            Нажмите кнопку <strong>«Поделиться»</strong> (квадрат со стрелкой вверх).
          </li>
          <li>
            Выберите <strong>«На экран „Домой“»</strong> и подтвердите.
          </li>
          <li>Запустите Polyglot с главного экрана и установите учебный пакет — для этого нужен интернет один раз.</li>
          <li>Дальше уроки, карточки и прогресс работают без сети.</li>
        </ol>
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">Важно знать</h2>
        <ul className="list-disc space-y-2 pl-5 text-sm">
          <li>Данные хранятся только на этом устройстве. Регулярно делайте резервную копию (Настройки → Резервная копия).</li>
          <li>Данные установленного приложения и вкладки Safari на iOS хранятся раздельно.</li>
          <li>Если долго не открывать приложение, iOS может очистить хранилище — копия защищает прогресс.</li>
          <li>Обновления приходят при запуске с интернетом; урок при этом не прерывается.</li>
        </ul>
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold">Напоминания</h2>
        <p className="text-sm">
          Приложение не отправляет фоновые уведомления — iOS не гарантирует их для веб-приложений. Поставьте ежедневное напоминание сами:
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>
            <strong>Напоминания</strong> → новое напоминание «Японский 20 минут» → повтор: ежедневно.
          </li>
          <li>
            <strong>Календарь</strong> → повторяющееся событие с оповещением.
          </li>
          <li>
            <strong>Команды → Автоматизация</strong> → «Время суток» → открыть приложение Polyglot.
          </li>
        </ul>
        <p className="mt-2 text-xs text-muted">План дня формируется при открытии приложения. Пропущенные дни не штрафуются.</p>
      </Card>
    </Page>
  )
}
