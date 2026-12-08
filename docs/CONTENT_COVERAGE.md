# Реестр покрытия контента

Обновлено вручную: 2026-12-08. Таблицы в разделе «Автоматический реестр» строит `npm run content:coverage`.

Курс **не готов**. Сейчас поставляется пакет `ja.core.n5` v0.1.0 — «N5, часть 1»: кана и четыре тематические главы.

- Все элементы имеют статус `draft`. Их написал Claude Code как оригинальный учебный текст, специалист их не проверял.
- Пока элементы в статусе draft, итоговые пробные экзамены (mock) собирать из них нельзя: валидатор это запрещает. В испытаниях глав и диагностике draft-задания допускаются с предупреждением.
- Аудио нет. Задания на аудирование и диктант отсутствуют: ТЗ запрещает фиктивные аудиофайлы, а записывать или скачивать чужое аудио без разрешения владельца нельзя.

Прежний демо-пакет `ja.demo.n5` перенесён в тестовые фикстуры (`tests/fixtures/packs`). Курс объявляет `supersedes: ["ja.demo.n5"]`: при установке поверх демо общие ID (уроки intro и food, 26 упражнений, диагностика) сохраняют прогресс, а глава и испытание демо помечаются retired.

Плановые объёмы ТЗ — ориентиры, а не официальные списки JLPT:
- N5: ~800 слов, 100 кандзи, 70–90 грамматических пунктов;
- N4 (накопительно): 1500–2000 слов, 300–350 кандзи, 150–200 пунктов, 30–40 глав, 1000+ упражнений, 100+ аудиодиалогов.

## Сводка относительно плана

| Показатель | Сейчас (draft) | План N5 | План N4 (накопит.) |
|---|---|---|---|
| Слова | 96 | ~800 | 1500–2000 |
| Кандзи | 22 | 100 | 300–350 |
| Грамматические пункты | 10 | 70–90 | 150–200 |
| Функции частиц | 7 | см. ТЗ §6 | — |
| Уроки | 17 | — | — |
| Главы | 6 | — | 30–40 |
| Упражнения | 219 | — | 1000+ |
| Аудиодиалоги | 0 | — | 100+ |
| Проверено специалистом | 0 | все | все |

## Обязательные группы ТЗ — статус

Обозначения: ✅ — покрыто (draft), 🟡 — частично, ⬜ — не начато.

### N5

| Группа (ТЗ §6) | Статус | Что есть |
|---|---|---|
| Хирагана/катакана, дакутэн, хандакутэн, ёон, っ, долгие гласные, は/へ/を, моры | ✅ | главы 1–2: 7 уроков, набор латиницей и каной |
| Указательные これ/この/ここ… | ✅ | главы 4 и 6 |
| Вопросительные слова | 🟡 | だれ, 何, どこ, どれ, どの; нет いつ, いくら, どうして и др. |
| Числа, даты, время, счётные суффиксы и исключения | ⬜ | следующая часть |
| です/だ: отрицание, прошедшее, вежливый и простой стиль | 🟡 | です, отрицание и вопрос; нет прошедшего и だ |
| Прилагательные い/な, наречия, сравнения | ⬜ | |
| Группы глаголов; формы ます/ない/た/て | 🟡 | группы, ます/ません, ませんか/ましょう; нет ない/た/て |
| ある/いる | ✅ | глава 6 |
| ている, てください, てもいい, てはいけない, たい, ほしい, ことができる, てから, 前に/後で, から, номинализация | ⬜ | |
| Частицы по функциям | 🟡 | は (тема), か (вопрос), も, の (принадлежность), を (объект), に (место существования), が (подлежащее) — по отдельному навыку; нет に (время, направление…), で, へ, と, や, から, まで, より, ね, よ; контрасты に/で, に/へ, を/が |
| Чтение объявлений и диалогов, бытовые сценарии | 🟡 | 4 текста (знакомство, вещи, обед, комната) со словарными ссылками; нет семьи, магазина, расписания, транспорта, погоды, хобби |
| Аудирование | ⬜ | нет аудиофайлов |

### N4

⬜ не начат.

## Дорожная карта

1. **N5, часть 2**: числа и счётные суффиксы, время и даты, прилагательные, формы ない/た/て, частицы に (время, направление), で, へ, と, から/まで, магазин и транспорт.
2. **N5, часть 3**: ている, てください, たい, ほしい, сравнения, семья, погода, хобби; пробный экзамен N5 — только из проверенных (reviewed) заданий.
3. Аудио: записи диалогов от владельца или лицензированные записи с указанием источника, загрузка через редактор (`media/`).
4. **N4** — после приёмки N5.

Каждая часть проходит редактуру специалистом. Проверенный элемент получает `"status": "reviewed"`.

## Источники и лицензии

| Источник | Где используется | Лицензия | Статус |
|---|---|---|---|
| Оригинальные объяснения и примеры (`ja.src.original`) | весь пакет `ja.core.n5` | original | draft, нужна проверка носителем или преподавателем |
| JMdict / KANJIDIC2 / KanjiVG / Tatoeba | не используются | — | скачивание требует разрешения владельца; при подключении проверить лицензию конкретной версии и сохранить attribution |

Англоязычные глоссы из словарей не считаются проверенным русским переводом (ТЗ §6). Мнемоники кандзи — учебные подсказки, а не этимология.

## Как обновлять реестр

1. Править исходники в `content-src/<pack>/`. Коллекцию можно разбивать на файлы `exercises.ch1-….json`; общие поля задаются в `_defaults.json`.
2. `npm run content:validate` — проверка схем, ссылок, DAG, покрытия форматов и draft в экзаменах.
3. `npm run content:coverage` — пересобирает автоматическую часть этого файла.
4. После проверки специалистом поставить элементу `"status": "reviewed"` и обновить ручные разделы выше.

## Автоматический реестр

<!-- coverage:auto:start -->

_Сгенерировано `npm run content:coverage`: 2026-12-08. Не редактируйте вручную — правьте исходники в content-src/._

### Пакет `ja.core.n5` v0.1.0 — Японский N5 — курс (черновик)

| Показатель | Количество |
|---|---|
| Навыки (без категорий) | 38 (проверено 0, draft 38) |
| Грамматические пункты | 10 (проверено 0, draft 10) |
| Функции частиц | 7 (проверено 0, draft 7) |
| Слова | 96 (проверено 0, draft 96) |
| Кандзи | 22 (проверено 0, draft 22) |
| Уроки | 17 (проверено 0, draft 17) |
| Упражнения | 219 (проверено 0, draft 219) |
| Главы | 6 (проверено 0, draft 6) |
| Экзамены | 7 |
| Медиафайлы | 0 |
| Задания с аудио | 0 |

#### Главы

| # | Глава | Уроки | Слов | Кандзи | Испытание |
|---|---|---|---|---|---|
| 1 | Глава 1. Хирагана | lesson.hiragana-1, lesson.hiragana-2, lesson.hiragana-3, lesson.hiragana-4 | 0 | 0 | 20 заданий (draft 20): kana 20 |
| 2 | Глава 2. Катакана | lesson.katakana-1, lesson.katakana-2, lesson.katakana-3 | 12 | 0 | 20 заданий (draft 20): kana 17, vocab 3 |
| 3 | Глава 3. Знакомство | lesson.intro, lesson.intro-2, lesson.intro-3 | 22 | 10 | 20 заданий (draft 20): vocab 9, grammar 9, reading 2 |
| 4 | Глава 4. Это и то | lesson.kore, lesson.kono | 21 | 3 | 20 заданий (draft 20): vocab 9, grammar 9, reading 2 |
| 5 | Глава 5. Еда | lesson.food, lesson.food-2, lesson.food-3 | 21 | 4 | 20 заданий (draft 20): vocab 8, grammar 8, reading 4 |
| 6 | Глава 6. Где что находится | lesson.koko-aru, lesson.position | 20 | 5 | 20 заданий (draft 20): vocab 9, grammar 9, reading 2 |

#### Диагностика и пробные экзамены

- `ja.n5.exam.diagnostic` (diagnostic): kana 6, vocab 6, grammar 11, reading 2; аудирования нет

#### Навыки

| Skill | Тип | Уровень | Статус | Уроки | Упражнений | Форматы практики | Аудио | Источник |
|---|---|---|---|---|---|---|---|---|
| skill.kana-hiragana-1 | kana | N5 | draft | lesson.hiragana-1 | 11 | matching, single_choice, kana_typing | нет | original |
| skill.kana-hiragana-2 | kana | N5 | draft | lesson.hiragana-2 | 12 | matching, single_choice, kana_typing | нет | original |
| skill.kana-hiragana-dakuten | kana | N5 | draft | lesson.hiragana-3 | 10 | matching, single_choice, kana_typing | нет | original |
| skill.kana-hiragana-special | kana | N5 | draft | lesson.hiragana-4 | 10 | single_choice, matching, kana_typing, multiple_choice | нет | original |
| skill.kana-katakana-1 | kana | N5 | draft | lesson.katakana-1 | 9 | matching, single_choice, kana_typing | нет | original |
| skill.kana-katakana-2 | kana | N5 | draft | lesson.katakana-2 | 10 | matching, single_choice, kana_typing | нет | original |
| skill.kana-katakana-loan | kana | N5 | draft | lesson.katakana-3 | 8 | single_choice, kana_typing, multiple_choice | нет | original |
| skill.desu | grammar | N5 | draft | lesson.intro | 11 | reorder, single_choice, translation, speaking_self, fill_blank | нет | original |
| skill.question-words | grammar | N5 | draft | lesson.intro-2 | 6 | single_choice, fill_blank, reorder, speaking_self | нет | original |
| skill.kosoado-kore | grammar | N5 | draft | lesson.kore | 9 | single_choice, fill_blank, reorder, translation, multiple_choice, speaking_self | нет | original |
| skill.kosoado-kono | grammar | N5 | draft | lesson.kono | 7 | single_choice, fill_blank, reorder, multiple_choice, translation, speaking_self | нет | original |
| skill.masu | grammar | N5 | draft | lesson.food | 12 | conjugation, fill_blank, single_choice, multiple_choice, reorder, translation, speaking_self | нет | original |
| skill.verb-groups | grammar | N5 | draft | lesson.food-2 | 8 | single_choice, matching, conjugation, fill_blank, multiple_choice | нет | original |
| skill.masenka-mashou | grammar | N5 | draft | lesson.food-3 | 8 | single_choice, conjugation, reorder, translation, multiple_choice, speaking_self | нет | original |
| skill.kosoado-koko | grammar | N5 | draft | lesson.koko-aru | 5 | single_choice, fill_blank, reorder, translation | нет | original |
| skill.aru-iru | grammar | N5 | draft | lesson.koko-aru | 9 | single_choice, multiple_choice, fill_blank, conjugation, reorder, translation, speaking_self | нет | original |
| skill.position-words | grammar | N5 | draft | lesson.position | 7 | particle_contrast, matching, single_choice, fill_blank, reorder, translation, speaking_self | нет | original |
| skill.particle-wa-topic | particle | N5 | draft | lesson.intro | 7 | multiple_choice, single_choice, particle_contrast, reorder, translation | нет | original |
| skill.particle-ka-question | particle | N5 | draft | lesson.intro-2 | 6 | reorder, particle_contrast, single_choice, speaking_self | нет | original |
| skill.particle-mo-also | particle | N5 | draft | lesson.intro-2 | 5 | particle_contrast, single_choice, fill_blank, translation, multiple_choice | нет | original |
| skill.particle-no-possession | particle | N5 | draft | lesson.intro-3 | 6 | particle_contrast, single_choice, reorder, fill_blank, speaking_self | нет | original |
| skill.particle-o-object | particle | N5 | draft | lesson.food | 8 | single_choice, reorder, particle_contrast, multiple_choice, translation, speaking_self | нет | original |
| skill.particle-ni-location | particle | N5 | draft | lesson.koko-aru | 5 | particle_contrast, reorder, fill_blank, translation | нет | original |
| skill.particle-ga-subject | particle | N5 | draft | lesson.koko-aru | 4 | particle_contrast, single_choice, translation | нет | original |
| skill.vocab-loanwords | vocab | N5 | draft | lesson.katakana-3 | 7 | matching, single_choice, kana_typing | нет | original |
| skill.vocab-intro | vocab | N5 | draft | lesson.intro-2, lesson.intro-3, lesson.intro | 10 | matching, single_choice, kana_typing | нет | original |
| skill.vocab-things | vocab | N5 | draft | lesson.kore, lesson.kono | 7 | matching, kana_typing | нет | original |
| skill.vocab-food | vocab | N5 | draft | lesson.food-2, lesson.food-3, lesson.food | 7 | matching, kana_typing | нет | original |
| skill.vocab-home | vocab | N5 | draft | lesson.koko-aru, lesson.position | 5 | matching, kana_typing | нет | original |
| skill.kanji-basic | kanji | N5 | draft | lesson.intro | 4 | kana_typing, kanji_recognition | нет | original |
| skill.kanji-intro-2 | kanji | N5 | draft | lesson.intro-2, lesson.intro-3 | 7 | kanji_recognition, kana_typing | нет | original |
| skill.kanji-things | kanji | N5 | draft | lesson.kono | 5 | kanji_recognition, kana_typing | нет | original |
| skill.kanji-food | kanji | N5 | draft | lesson.food-2, lesson.food | 5 | kanji_recognition, kana_typing | нет | original |
| skill.kanji-position | kanji | N5 | draft | lesson.position | 6 | kanji_recognition, kana_typing | нет | original |
| skill.reading-intro | reading | N5 | draft | lesson.intro-3 | 2 | reading_comprehension | нет | original |
| skill.reading-things | reading | N5 | draft | lesson.kono | 2 | reading_comprehension | нет | original |
| skill.reading-dialogue | reading | N5 | draft | lesson.food-3, lesson.food | 4 | reading_comprehension | нет | original |
| skill.reading-room | reading | N5 | draft | lesson.position | 2 | reading_comprehension | нет | original |

#### Кандзи

日 本 人 学 生 先 大 名 何 国 車 電 話 食 飲 水 魚 上 下 中 前 後

<!-- coverage:auto:end -->
