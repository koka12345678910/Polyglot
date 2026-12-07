/**
 * Описания форм редактора для каждой коллекции пакета.
 * Формы строятся из этих описаний; схема пакета (Zod) остаётся единственным источником правил.
 */
import type { z } from 'zod'
import {
  EXERCISE_TYPES,
  examSchema,
  exerciseSchema,
  grammarSchema,
  kanjiSchema,
  lessonSchema,
  mediaSchema,
  particleSchema,
  skillSchema,
  sourceSchema,
  topicSchema,
  wordSchema,
  type ExerciseType,
} from '@/content/schema'
import type { EditorCollection, EditorDraft } from '@/data/types'

type Opt = { value: string; label: string }

interface Base {
  key: string
  label: string
  help?: string
  optional?: boolean
}

export type FieldSpec =
  | (Base & { kind: 'text'; ja?: boolean })
  | (Base & { kind: 'textarea'; ja?: boolean })
  /** Текст с разметкой фуриганы и словарных ссылок; кнопка автоссылок. */
  | (Base & { kind: 'markup' })
  | (Base & { kind: 'number'; min?: number; max?: number })
  | (Base & { kind: 'bool' })
  | (Base & { kind: 'select'; options: Opt[] | 'levels'; resets?: (value: string, current: Record<string, unknown>) => Record<string, unknown> })
  | (Base & { kind: 'checks'; options: Opt[] })
  | (Base & { kind: 'lines'; ja?: boolean })
  | (Base & { kind: 'ref'; targets: EditorCollection[] })
  | (Base & { kind: 'refs'; targets: EditorCollection[] })
  | (Base & { kind: 'rows'; columns: FieldSpec[] | ((row: Record<string, unknown>) => FieldSpec[]); blank: () => Record<string, unknown>; itemLabel: string })
  /** Выбор одного из вариантов задания (по id из списка по пути from). */
  | (Base & { kind: 'optionPick'; from: string })
  | (Base & { kind: 'optionPicks'; from: string })
  | (Base & { kind: 'pairs'; left: string; right: string })
  | (Base & { kind: 'orders'; from: string })
  /** Константа (не редактируется), например selfAssessed: true. */
  | (Base & { kind: 'const'; value: unknown })

export interface CollectionMeta {
  title: string
  /** Сегмент ID: user.pack.<segment>.<name> */
  segment: string
  newLabel: string
  schema: z.ZodType
  label(item: Record<string, unknown>): string
  fields(item: Record<string, unknown>): FieldSpec[]
  blank(id: string, draft: EditorDraft): Record<string, unknown>
}

const STATUS: FieldSpec = {
  key: 'status',
  label: 'Статус',
  kind: 'select',
  options: [
    { value: 'draft', label: 'draft — не проверено' },
    { value: 'reviewed', label: 'reviewed — проверено специалистом' },
  ],
  help: 'reviewed ставьте только после проверки человеком-специалистом. В пробные экзамены допускаются только проверенные задания.',
}
const SOURCES: FieldSpec = { key: 'sourceIds', label: 'Источники', kind: 'refs', targets: ['sources'] }
const LEVEL: FieldSpec = { key: 'level', label: 'Уровень', kind: 'select', options: 'levels' }
const exampleRows = (key: string, label: string): FieldSpec => ({
  key,
  label,
  kind: 'rows',
  itemLabel: 'Пример',
  blank: () => ({ ja: '', ru: '' }),
  columns: [
    { key: 'ja', label: 'По-японски', kind: 'markup' },
    { key: 'ru', label: 'Перевод', kind: 'text' },
    { key: 'note', label: 'Примечание', kind: 'text', optional: true },
  ],
})
const optionRows = (key: string, label = 'Варианты'): FieldSpec => ({
  key,
  label,
  kind: 'rows',
  itemLabel: 'Вариант',
  blank: () => ({ id: '', text: '' }),
  columns: [
    { key: 'id', label: 'Код', kind: 'text', help: 'Короткий код: a, b, wa…' },
    { key: 'text', label: 'Текст', kind: 'markup' },
  ],
})
const contrastRows = (key: string): FieldSpec => ({
  key,
  label: 'Контрасты с похожими правилами',
  kind: 'rows',
  itemLabel: 'Контраст',
  blank: () => ({ note: '' }),
  columns: [
    { key: 'withId', label: 'С чем сравнить', kind: 'ref', targets: ['grammar', 'particles'], optional: true },
    { key: 'note', label: 'Пояснение', kind: 'text' },
  ],
})

const accepted: FieldSpec = { key: 'answerSpec.accepted', label: 'Допустимые ответы', kind: 'lines', ja: true, help: 'По одному на строку. Принимаются все указанные варианты.' }
const correctOne: FieldSpec = { key: 'answerSpec.correctId', label: 'Правильный вариант', kind: 'optionPick', from: 'payload.options' }
const correctMany: FieldSpec = { key: 'answerSpec.correctIds', label: 'Правильные варианты', kind: 'optionPicks', from: 'payload.options' }

/** Поля payload/answerSpec по типу задания. */
const EXERCISE_FIELDS: Record<ExerciseType, FieldSpec[]> = {
  single_choice: [{ key: 'payload.context', label: 'Контекст', kind: 'markup', optional: true }, optionRows('payload.options'), correctOne],
  multiple_choice: [{ key: 'payload.context', label: 'Контекст', kind: 'markup', optional: true }, optionRows('payload.options'), correctMany],
  particle_contrast: [
    { key: 'payload.sentence', label: 'Предложение (＿ на месте частицы)', kind: 'markup' },
    { key: 'payload.translation', label: 'Перевод', kind: 'text', optional: true },
    optionRows('payload.options'),
    { ...correctMany, label: 'Допустимые частицы' },
  ],
  fill_blank: [
    { key: 'payload.before', label: 'Текст до пропуска', kind: 'markup' },
    { key: 'payload.after', label: 'Текст после пропуска', kind: 'markup' },
    { key: 'payload.translation', label: 'Перевод', kind: 'text', optional: true },
    accepted,
  ],
  reorder: [
    optionRows('payload.tokens', 'Фрагменты'),
    { key: 'payload.translation', label: 'Перевод', kind: 'text', optional: true },
    { key: 'answerSpec.orders', label: 'Правильные порядки', kind: 'orders', from: 'payload.tokens' },
  ],
  matching: [
    optionRows('payload.left', 'Левый столбец'),
    optionRows('payload.right', 'Правый столбец'),
    { key: 'answerSpec.pairs', label: 'Пары', kind: 'pairs', left: 'payload.left', right: 'payload.right' },
  ],
  conjugation: [
    { key: 'payload.base', label: 'Исходная форма', kind: 'text', ja: true },
    { key: 'payload.baseReading', label: 'Чтение', kind: 'text', ja: true, optional: true },
    { key: 'payload.targetForm', label: 'Нужная форма', kind: 'text' },
    accepted,
  ],
  translation: [
    { key: 'payload.text', label: 'Текст', kind: 'markup' },
    {
      key: 'payload.direction',
      label: 'Направление',
      kind: 'select',
      options: [
        { value: 'ja-ru', label: 'японский → русский' },
        { value: 'ru-ja', label: 'русский → японский' },
      ],
    },
    { ...accepted, help: 'Все допустимые переводы, по одному на строку. Свободный ответ не оценивается «точным совпадением» как единственной истиной — перечислите варианты.' },
  ],
  kana_typing: [{ key: 'payload.display', label: 'Что показать', kind: 'text', ja: true }, accepted],
  kanji_recognition: [{ key: 'payload.kanji', label: 'Кандзи', kind: 'text', ja: true }, optionRows('payload.options'), correctOne],
  reading_comprehension: [
    { key: 'payload.passage', label: 'Текст для чтения', kind: 'markup', help: 'Словарные ссылки [[表示|id]] открывают статью по нажатию (в экзаменах отключены).' },
    { key: 'payload.question', label: 'Вопрос', kind: 'text' },
    optionRows('payload.options'),
    correctOne,
  ],
  listening_comprehension: [
    { key: 'payload.mediaId', label: 'Аудиофайл', kind: 'ref', targets: ['media'] },
    { key: 'payload.transcript', label: 'Транскрипт (скрыт до ответа)', kind: 'markup' },
    { key: 'payload.question', label: 'Вопрос', kind: 'text' },
    optionRows('payload.options'),
    correctOne,
  ],
  dictation: [
    { key: 'payload.mediaId', label: 'Аудиофайл', kind: 'ref', targets: ['media'] },
    { key: 'payload.transcript', label: 'Транскрипт', kind: 'markup' },
    accepted,
  ],
  speaking_self: [
    { key: 'payload.situation', label: 'Ситуация / роль', kind: 'textarea' },
    { key: 'payload.modelAnswers', label: 'Эталонные ответы', kind: 'lines', ja: true, help: 'По одному на строку. Пользователь сравнивает себя с эталоном сам.' },
    { key: 'payload.mediaId', label: 'Аудио эталона (для shadowing)', kind: 'ref', targets: ['media'], optional: true },
    { key: 'answerSpec.selfAssessed', label: 'Оценка', kind: 'const', value: true, help: 'Самопроверка: автоматической оценки речи нет.' },
  ],
}

const TYPE_LABEL: Record<ExerciseType, string> = {
  single_choice: 'Выбор одного',
  multiple_choice: 'Выбор нескольких',
  particle_contrast: 'Частицы',
  fill_blank: 'Пропуск',
  reorder: 'Порядок слов',
  matching: 'Соответствия',
  conjugation: 'Спряжение',
  translation: 'Перевод',
  kana_typing: 'Ввод каной',
  kanji_recognition: 'Кандзи',
  reading_comprehension: 'Чтение',
  listening_comprehension: 'Аудирование',
  dictation: 'Диктант',
  speaking_self: 'Речь (самопроверка)',
}

export function blankExercisePart(type: ExerciseType): { payload: Record<string, unknown>; answerSpec: Record<string, unknown> } {
  const opts = [
    { id: 'a', text: '' },
    { id: 'b', text: '' },
  ]
  switch (type) {
    case 'single_choice':
    case 'kanji_recognition':
      return { payload: type === 'kanji_recognition' ? { kanji: '', options: opts } : { options: opts }, answerSpec: { correctId: 'a' } }
    case 'multiple_choice':
      return { payload: { options: opts }, answerSpec: { correctIds: ['a'] } }
    case 'particle_contrast':
      return { payload: { sentence: '＿', options: opts }, answerSpec: { correctIds: ['a'] } }
    case 'fill_blank':
      return { payload: { before: '', after: '' }, answerSpec: { accepted: [] } }
    case 'reorder':
      return { payload: { tokens: opts }, answerSpec: { orders: [['a', 'b']] } }
    case 'matching':
      return { payload: { left: opts, right: [{ id: 'x', text: '' }, { id: 'y', text: '' }] }, answerSpec: { pairs: [['a', 'x'], ['b', 'y']] } }
    case 'conjugation':
      return { payload: { base: '', targetForm: '' }, answerSpec: { accepted: [] } }
    case 'translation':
      return { payload: { text: '', direction: 'ja-ru' }, answerSpec: { accepted: [] } }
    case 'kana_typing':
      return { payload: { display: '' }, answerSpec: { accepted: [] } }
    case 'reading_comprehension':
      return { payload: { passage: '', question: '', options: opts }, answerSpec: { correctId: 'a' } }
    case 'listening_comprehension':
      return { payload: { mediaId: '', transcript: '', question: '', options: opts }, answerSpec: { correctId: 'a' } }
    case 'dictation':
      return { payload: { mediaId: '', transcript: '' }, answerSpec: { accepted: [] } }
    case 'speaking_self':
      return { payload: { situation: '', modelAnswers: [] }, answerSpec: { selfAssessed: true } }
  }
}

const DIMENSIONS = [
  { value: 'recognition', label: 'узнавание' },
  { value: 'understanding', label: 'понимание' },
  { value: 'production', label: 'воспроизведение' },
  { value: 'retention', label: 'удержание' },
  { value: 'meaning', label: 'значение (слово)' },
  { value: 'reading', label: 'чтение (слово)' },
  { value: 'listening', label: 'на слух (слово)' },
  { value: 'usage', label: 'употребление (слово)' },
]

const firstLevel = (d: EditorDraft) => d.manifest.levels[0] ?? 'N5'

const SECTION_KINDS = [
  { value: 'goal', label: 'Цель' },
  { value: 'theory', label: 'Теория' },
  { value: 'examples', label: 'Примеры' },
  { value: 'practice', label: 'Практика' },
  { value: 'summary', label: 'Итог' },
]

const sectionBlank = (kind: string): Record<string, unknown> => {
  switch (kind) {
    case 'theory':
      return { kind, title: '', body: '' }
    case 'examples':
      return { kind, title: 'Примеры', items: [{ ja: '', ru: '' }] }
    case 'practice':
      return { kind, mode: 'independent', exerciseIds: [] }
    default:
      return { kind, body: '' }
  }
}

const sectionColumns = (row: Record<string, unknown>): FieldSpec[] => {
  const kindField: FieldSpec = { key: 'kind', label: 'Тип раздела', kind: 'select', options: SECTION_KINDS, resets: (v) => sectionBlank(v) }
  switch (row.kind) {
    case 'theory':
      return [kindField, { key: 'title', label: 'Заголовок', kind: 'text' }, { key: 'body', label: 'Текст (Markdown без HTML)', kind: 'markup' }]
    case 'examples':
      return [kindField, { key: 'title', label: 'Заголовок', kind: 'text' }, exampleRows('items', 'Примеры')]
    case 'practice':
      return [
        kindField,
        {
          key: 'mode',
          label: 'Режим',
          kind: 'select',
          options: [
            { value: 'guided', label: 'с подсказками (guided)' },
            { value: 'independent', label: 'самостоятельно' },
          ],
        },
        { key: 'exerciseIds', label: 'Задания', kind: 'refs', targets: ['exercises'] },
      ]
    default:
      return [kindField, { key: 'body', label: 'Текст', kind: 'markup' }]
  }
}

export const COLLECTIONS: Record<EditorCollection, CollectionMeta> = {
  skills: {
    title: 'Навыки',
    segment: 'skill',
    newLabel: 'Новый навык',
    schema: skillSchema,
    label: (i) => String(i.title ?? i.id),
    blank: (id, d) => ({ id, languageId: d.manifest.languageId, level: firstLevel(d), kind: 'grammar', category: 'Грамматика', title: '', status: 'draft' }),
    fields: () => [
      LEVEL,
      {
        key: 'kind',
        label: 'Тип',
        kind: 'select',
        options: ['category', 'grammar', 'particle', 'vocab', 'kanji', 'kana', 'reading', 'listening', 'speaking'].map((v) => ({ value: v, label: v === 'category' ? 'category — группа в дереве' : v })),
      },
      { key: 'title', label: 'Название', kind: 'text' },
      { key: 'category', label: 'Категория (подпись)', kind: 'text' },
      { key: 'parentId', label: 'Родитель в дереве (только отображение)', kind: 'ref', targets: ['skills'], optional: true },
      { key: 'prerequisiteIds', label: 'Предпосылки (prerequisites)', kind: 'refs', targets: ['skills'], help: 'Проверяется отсутствие циклов.' },
      { key: 'description', label: 'Описание', kind: 'textarea', optional: true },
      { key: 'lessonIds', label: 'Уроки', kind: 'refs', targets: ['lessons'] },
      {
        key: 'dimensionSet',
        label: 'Набор измерений mastery',
        kind: 'select',
        options: [
          { value: 'grammar', label: 'грамматика: узнавание/понимание/воспроизведение/удержание' },
          { value: 'word', label: 'слово: значение/чтение/на слух/употребление' },
        ],
      },
      STATUS,
    ],
  },
  grammar: {
    title: 'Грамматика',
    segment: 'grammar',
    newLabel: 'Новый пункт',
    schema: grammarSchema,
    label: (i) => `${String(i.pattern ?? '')} — ${String(i.meaningRu ?? i.id)}`,
    blank: (id, d) => ({ id, skillId: '', level: firstLevel(d), pattern: '', meaningRu: '', formation: '', usage: '', register: 'neutral', examples: [{ ja: '', ru: '' }], status: 'draft' }),
    fields: () => [
      { key: 'skillId', label: 'Навык', kind: 'ref', targets: ['skills'] },
      LEVEL,
      { key: 'pattern', label: 'Конструкция', kind: 'text', ja: true },
      { key: 'meaningRu', label: 'Значение', kind: 'text' },
      { key: 'formation', label: 'Формула присоединения', kind: 'markup' },
      { key: 'usage', label: 'Употребление', kind: 'markup' },
      { key: 'restrictions', label: 'Ограничения и исключения', kind: 'markup', optional: true },
      {
        key: 'register',
        label: 'Регистр',
        kind: 'select',
        options: ['neutral', 'polite', 'casual', 'formal', 'written'].map((v) => ({ value: v, label: v })),
      },
      { ...exampleRows('examples', 'Примеры (3–5)') },
      contrastRows('contrasts'),
      {
        key: 'commonErrors',
        label: 'Типичные ошибки',
        kind: 'rows',
        itemLabel: 'Ошибка',
        blank: () => ({ wrong: '', right: '', note: '' }),
        columns: [
          { key: 'wrong', label: 'Неверно', kind: 'text', ja: true },
          { key: 'right', label: 'Верно', kind: 'text', ja: true },
          { key: 'note', label: 'Почему', kind: 'text' },
        ],
      },
      SOURCES,
      STATUS,
    ],
  },
  particles: {
    title: 'Функции частиц',
    segment: 'particle',
    newLabel: 'Новая функция',
    schema: particleSchema,
    label: (i) => `${String(i.particle ?? '')} — ${String(i.function ?? i.id)}`,
    blank: (id, d) => ({ id, skillId: '', level: firstLevel(d), particle: '', function: '', explanation: '', examples: [{ ja: '', ru: '' }], status: 'draft' }),
    fields: () => [
      { key: 'skillId', label: 'Навык (отдельный для каждой функции)', kind: 'ref', targets: ['skills'] },
      LEVEL,
      { key: 'particle', label: 'Частица', kind: 'text', ja: true },
      { key: 'function', label: 'Функция', kind: 'text' },
      { key: 'explanation', label: 'Объяснение', kind: 'markup' },
      exampleRows('examples', 'Примеры'),
      contrastRows('contrasts'),
      { key: 'restrictions', label: 'Ограничения', kind: 'markup', optional: true },
      SOURCES,
      STATUS,
    ],
  },
  words: {
    title: 'Слова',
    segment: 'word',
    newLabel: 'Новое слово',
    schema: wordSchema,
    label: (i) => `${String(i.spelling ?? '')} ${i.reading ? `(${String(i.reading)})` : ''}`.trim() || String(i.id),
    blank: (id, d) => ({ id, languageId: d.manifest.languageId, level: firstLevel(d), spelling: '', reading: '', senses: [{ ru: '' }], pos: [], status: 'draft' }),
    fields: () => [
      LEVEL,
      { key: 'spelling', label: 'Написание', kind: 'text', ja: true },
      { key: 'reading', label: 'Чтение (кана)', kind: 'text', ja: true },
      { key: 'romaji', label: 'Ромадзи', kind: 'text', optional: true },
      {
        key: 'senses',
        label: 'Значения по контексту',
        kind: 'rows',
        itemLabel: 'Значение',
        blank: () => ({ ru: '' }),
        columns: [
          { key: 'ru', label: 'Значение', kind: 'text' },
          { key: 'note', label: 'Контекст / примечание', kind: 'text', optional: true },
        ],
        help: 'Не выводите значение механически из кандзи. Англоязычные глоссы — не проверенный русский перевод.',
      },
      { key: 'pos', label: 'Часть речи', kind: 'lines' },
      { key: 'kanjiIds', label: 'Кандзи', kind: 'refs', targets: ['kanji'] },
      exampleRows('examples', 'Примеры'),
      { key: 'tags', label: 'Теги', kind: 'lines' },
      { key: 'audioId', label: 'Аудио', kind: 'ref', targets: ['media'], optional: true },
      SOURCES,
      STATUS,
    ],
  },
  kanji: {
    title: 'Кандзи',
    segment: 'kanji',
    newLabel: 'Новый кандзи',
    schema: kanjiSchema,
    label: (i) => `${String(i.character ?? '')} ${Array.isArray(i.meaningsRu) ? i.meaningsRu.join(', ') : ''}`.trim() || String(i.id),
    blank: (id, d) => ({ id, character: '', level: firstLevel(d), meaningsRu: [], strokes: 1, status: 'draft' }),
    fields: () => [
      { key: 'character', label: 'Символ', kind: 'text', ja: true },
      LEVEL,
      { key: 'meaningsRu', label: 'Значения', kind: 'lines' },
      { key: 'onyomi', label: 'Онъёми (в словах, частотные)', kind: 'lines', ja: true },
      { key: 'kunyomi', label: 'Кунъёми', kind: 'lines', ja: true },
      { key: 'radical', label: 'Ключ', kind: 'text', ja: true, optional: true },
      { key: 'components', label: 'Компоненты', kind: 'lines', ja: true },
      { key: 'strokes', label: 'Число черт', kind: 'number', min: 1, max: 40 },
      { key: 'strokeAsset', label: 'Порядок черт (изображение)', kind: 'ref', targets: ['media'], optional: true },
      { key: 'wordIds', label: 'Слова с этим кандзи', kind: 'refs', targets: ['words'] },
      { key: 'similar', label: 'Похожие символы', kind: 'lines', ja: true },
      { key: 'mnemonicRu', label: 'Мнемоника', kind: 'text', optional: true },
      SOURCES,
      STATUS,
    ],
  },
  lessons: {
    title: 'Уроки',
    segment: 'lesson',
    newLabel: 'Новый урок',
    schema: lessonSchema,
    label: (i) => String(i.title || i.id),
    blank: (id, d) => ({
      id,
      skillIds: [],
      level: firstLevel(d),
      title: '',
      estimatedMinutes: 15,
      kind: 'grammar',
      sections: [sectionBlank('goal'), sectionBlank('theory'), sectionBlank('examples'), { kind: 'practice', mode: 'guided', exerciseIds: [] }, sectionBlank('practice'), sectionBlank('summary')],
      status: 'draft',
    }),
    fields: () => [
      { key: 'title', label: 'Название', kind: 'text' },
      LEVEL,
      {
        key: 'kind',
        label: 'Тип урока (этап главы)',
        kind: 'select',
        options: ['grammar', 'vocab', 'kanji', 'kana', 'reading', 'listening', 'speaking'].map((v) => ({ value: v, label: v })),
      },
      { key: 'skillIds', label: 'Навыки', kind: 'refs', targets: ['skills'] },
      { key: 'estimatedMinutes', label: 'Минут', kind: 'number', min: 1, max: 120 },
      {
        key: 'sections',
        label: 'Разделы урока',
        kind: 'rows',
        itemLabel: 'Раздел',
        blank: () => sectionBlank('theory'),
        columns: sectionColumns,
        help: 'Стандартный порядок: цель → теория → примеры → практика с подсказками → самостоятельная → итог.',
      },
      { key: 'wordIds', label: 'Слова урока (для карточек)', kind: 'refs', targets: ['words'] },
      { key: 'kanjiIds', label: 'Кандзи урока', kind: 'refs', targets: ['kanji'] },
      STATUS,
    ],
  },
  exercises: {
    title: 'Задания',
    segment: 'ex',
    newLabel: 'Новое задание',
    schema: exerciseSchema,
    label: (i) => `${TYPE_LABEL[i.type as ExerciseType] ?? String(i.type)}: ${String(i.prompt || i.id)}`,
    blank: (id, d) => ({
      id,
      type: 'single_choice',
      skillIds: [],
      level: firstLevel(d),
      difficulty: 2,
      prompt: '',
      explanation: '',
      dimensions: ['recognition'],
      status: 'draft',
      ...blankExercisePart('single_choice'),
    }),
    fields: (item) => [
      {
        key: 'type',
        label: 'Тип задания',
        kind: 'select',
        options: EXERCISE_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] })),
        resets: (v, cur) => ({ ...cur, type: v, ...blankExercisePart(v as ExerciseType) }),
        help: 'Смена типа сбрасывает варианты и ответы.',
      },
      { key: 'skillIds', label: 'Навыки', kind: 'refs', targets: ['skills'], help: 'Ошибка меняет mastery только этих навыков.' },
      LEVEL,
      { key: 'difficulty', label: 'Сложность (1–5)', kind: 'number', min: 1, max: 5 },
      { key: 'prompt', label: 'Формулировка', kind: 'markup' },
      ...(EXERCISE_FIELDS[item.type as ExerciseType] ?? []),
      { key: 'hint', label: 'Подсказка', kind: 'markup', optional: true },
      { key: 'explanation', label: 'Объяснение (после ответа)', kind: 'markup' },
      { key: 'dimensions', label: 'Какие измерения mastery обновляет', kind: 'checks', options: DIMENSIONS },
      SOURCES,
      STATUS,
    ],
  },
  topics: {
    title: 'Главы',
    segment: 'topic',
    newLabel: 'Новая глава',
    schema: topicSchema,
    label: (i) => String(i.title || i.id),
    blank: (id, d) => ({ id, level: firstLevel(d), order: 1, title: '', lessonIds: [], status: 'draft' }),
    fields: () => [
      { key: 'title', label: 'Название', kind: 'text' },
      LEVEL,
      { key: 'order', label: 'Порядок', kind: 'number' },
      { key: 'description', label: 'Описание', kind: 'textarea', optional: true },
      { key: 'lessonIds', label: 'Уроки', kind: 'refs', targets: ['lessons'], help: 'Пустые главы не допускаются.' },
      { key: 'wordIds', label: 'Слова', kind: 'refs', targets: ['words'] },
      { key: 'kanjiIds', label: 'Кандзи', kind: 'refs', targets: ['kanji'] },
      { key: 'exerciseIds', label: 'Задания этапа «Применение»', kind: 'refs', targets: ['exercises'], help: 'Если пусто — берутся задания из уроков главы.' },
      { key: 'bossExamId', label: 'Испытание главы', kind: 'ref', targets: ['exams'], optional: true },
      STATUS,
    ],
  },
  exams: {
    title: 'Экзамены',
    segment: 'exam',
    newLabel: 'Новый экзамен',
    schema: examSchema,
    label: (i) => String(i.title || i.id),
    blank: (id, d) => ({ id, level: firstLevel(d), kind: 'boss', title: '', sections: [{ id: 'vocab', title: 'Лексика', exerciseIds: [] }], passPercent: 80, status: 'draft' }),
    fields: () => [
      { key: 'title', label: 'Название', kind: 'text' },
      LEVEL,
      {
        key: 'kind',
        label: 'Вид',
        kind: 'select',
        options: [
          { value: 'boss', label: 'испытание главы' },
          { value: 'diagnostic', label: 'диагностика' },
          { value: 'mock', label: 'пробный экзамен (только reviewed-задания)' },
        ],
      },
      {
        key: 'sections',
        label: 'Разделы',
        kind: 'rows',
        itemLabel: 'Раздел',
        blank: () => ({ id: '', title: '', exerciseIds: [] }),
        columns: [
          { key: 'id', label: 'Код раздела', kind: 'text', help: 'Для готовности: vocab, grammar, reading, listening (и kana в диагностике)' },
          { key: 'title', label: 'Название', kind: 'text' },
          { key: 'exerciseIds', label: 'Задания', kind: 'refs', targets: ['exercises'] },
        ],
      },
      { key: 'durationSec', label: 'Ограничение времени, сек', kind: 'number', min: 1, optional: true },
      { key: 'passPercent', label: 'Порог, %', kind: 'number', min: 0, max: 100 },
      STATUS,
    ],
  },
  sources: {
    title: 'Источники',
    segment: 'src',
    newLabel: 'Новый источник',
    schema: sourceSchema,
    label: (i) => String(i.title || i.id),
    blank: (id) => ({ id, title: '', license: '' }),
    fields: () => [
      { key: 'title', label: 'Название', kind: 'text' },
      { key: 'url', label: 'Ссылка (https)', kind: 'text', optional: true },
      { key: 'license', label: 'Лицензия', kind: 'text', help: 'Например: original, CC BY 2.0 FR (Tatoeba), CC BY-SA 4.0 (JMdict). Проверьте условия конкретной версии.' },
      { key: 'attribution', label: 'Атрибуция', kind: 'text', optional: true },
    ],
  },
  media: {
    title: 'Медиа',
    segment: 'media',
    newLabel: 'Загрузить файл',
    schema: mediaSchema,
    label: (i) => `${String(i.id)} · ${String(i.path ?? 'файл не загружен')}`,
    blank: (id) => ({ id, sourceId: '', license: '', synthetic: false }),
    fields: () => [
      { key: 'sourceId', label: 'Источник', kind: 'ref', targets: ['sources'] },
      { key: 'license', label: 'Лицензия файла', kind: 'text' },
      { key: 'synthetic', label: 'Синтезированный голос (TTS) — будет помечен', kind: 'bool' },
    ],
  },
}

export const COLLECTION_ORDER: EditorCollection[] = ['skills', 'grammar', 'particles', 'words', 'kanji', 'lessons', 'exercises', 'topics', 'exams', 'sources', 'media']

// ---------- Пути ----------

export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj
  for (const k of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[k]
  }
  return cur
}

/** Иммутабельная запись по пути; undefined удаляет ключ. */
export function setPath<T extends Record<string, unknown>>(obj: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.')
  const copy: Record<string, unknown> = { ...obj }
  if (rest.length === 0) {
    if (value === undefined) delete copy[head!]
    else copy[head!] = value
    return copy as T
  }
  const child = (copy[head!] && typeof copy[head!] === 'object' ? copy[head!] : {}) as Record<string, unknown>
  copy[head!] = setPath(child, rest.join('.'), value)
  return copy as T
}
