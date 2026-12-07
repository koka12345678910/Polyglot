import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { exerciseSchema, type Exercise } from '@/content/schema'
import { grade } from '@/domain/learning/grading'
import { ExerciseView } from '@/features/lessons/ExerciseView'
import { Markdown } from '@/shared/ui/Markdown'
import { parseRuby, Ruby } from '@/shared/ui/Ruby'
import { useSession } from '@/app/sessionStore'
import { useWordPeek } from '@/shared/ui/wordPeekStore'
import { applyPendingUpdate } from '@/platform/pwa'

const choice = exerciseSchema.parse({
  id: 'ja.test.choice',
  type: 'single_choice',
  skillIds: ['ja.s'],
  level: 'N5',
  prompt: 'Как сказать «Я студент»?',
  explanation: 'Тема отмечается **は**.',
  dimensions: ['recognition'],
  payload: { options: [{ id: 'a', text: '{私|わたし}は{学生|がくせい}です。' }, { id: 'b', text: '{私|わたし}を{学生|がくせい}です。' }] },
  answerSpec: { correctId: 'a' },
}) as Exercise

describe('Фуригана и Markdown', () => {
  it('разбор {漢字|かな}', () => {
    expect(parseRuby('{私|わたし}は')).toEqual([{ base: '私', rt: 'わたし' }, 'は'])
  })
  it('ruby рендерится элементами, HTML из текста не исполняется', () => {
    const { container } = render(
      <>
        <Ruby text="{学生|がくせい}" />
        <Markdown text={'**жирный** <b>не тег</b>\n- пункт'} />
      </>,
    )
    expect(container.querySelector('ruby rt')?.textContent).toBe('がくせい')
    expect(container.querySelector('b')).toBeNull()
    expect(container.textContent).toContain('<b>не тег</b>')
    expect(container.querySelector('li')?.textContent).toBe('пункт')
  })
})

describe('Словарные ссылки в тексте', () => {
  const reading = exerciseSchema.parse({
    id: 'ja.test.reading',
    type: 'reading_comprehension',
    skillIds: ['ja.s'],
    level: 'N5',
    prompt: 'Прочитайте',
    explanation: '—',
    dimensions: ['understanding'],
    payload: { passage: '[[{学生|がくせい}|ja.n5.word.gakusei]]です。', question: 'Кто?', options: [{ id: 'a', text: 'студент' }, { id: 'b', text: 'учитель' }] },
    answerSpec: { correctId: 'a' },
  }) as Exercise
  const noop = async () => ({ grade: grade(reading, { kind: 'choice', id: 'a' }), xpAwarded: 0 })

  it('ссылка — кнопка, открывающая словарную статью', async () => {
    useWordPeek.getState().close()
    render(
      <MemoryRouter>
        <ExerciseView exercise={reading} onSubmit={noop} onNext={() => undefined} />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: '学生 — открыть в словаре' }))
    expect(useWordPeek.getState().id).toBe('ja.n5.word.gakusei')
    useWordPeek.getState().close()
  })

  it('в экзамене ссылки отключены (не подсказка)', () => {
    const { container } = render(
      <MemoryRouter>
        <ExerciseView exercise={reading} examMode onSubmit={noop} onNext={() => undefined} />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button', { name: /открыть в словаре/ })).toBeNull()
    expect(container.querySelector('ruby rt')?.textContent).toBe('がくせい')
  })
})

describe('ExerciseView', () => {
  it('выбор → проверка → обратная связь с объяснением; ошибка не блокирует «Далее»', async () => {
    const onNext = vi.fn()
    const onSubmit = vi.fn(async (answer: Parameters<typeof grade>[1]) => ({ grade: grade(choice, answer), xpAwarded: 0 }))
    render(
      <MemoryRouter>
        <ExerciseView exercise={choice} onSubmit={onSubmit} onNext={onNext} />
      </MemoryRouter>,
    )
    const check = screen.getByRole('button', { name: 'Проверить' })
    expect(check).toBeDisabled()
    await userEvent.click(screen.getAllByRole('radio')[1]!)
    await userEvent.click(check)
    expect(await screen.findByText(/Неверно/)).toBeInTheDocument()
    expect(screen.getByText('Правильный ответ:')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(onNext).toHaveBeenCalled()
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })
})

describe('T15: обновление Service Worker во время урока', () => {
  it('не применяется, пока идёт активность', async () => {
    useSession.getState().beginActivity()
    expect(await applyPendingUpdate()).toBe(false)
    useSession.getState().endActivity()
  })
})
