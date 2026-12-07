import { lazy, Suspense, type ReactNode } from 'react'
import { HashRouter, Route, Routes } from 'react-router'
import { Layout } from './Layout'
import { ProfileProvider } from './profileContext'
import { Loading, Page, LinkButton } from '@/shared/ui/kit'

const TodayPage = lazy(() => import('@/features/dashboard/TodayPage'))
const SkillsPage = lazy(() => import('@/features/skills/SkillsPage'))
const SkillDetailPage = lazy(() => import('@/features/skills/SkillDetailPage'))
const CardsPage = lazy(() => import('@/features/flashcards/CardsPage'))
const DeckPage = lazy(() => import('@/features/flashcards/DeckPage'))
const ReviewPage = lazy(() => import('@/features/flashcards/ReviewPage'))
const LibraryPage = lazy(() => import('@/features/dictionary/LibraryPage'))
const WordPage = lazy(() => import('@/features/dictionary/WordPage'))
const KanjiPage = lazy(() => import('@/features/dictionary/KanjiPage'))
const GrammarPage = lazy(() => import('@/features/dictionary/GrammarPage'))
const ProfilePage = lazy(() => import('@/features/profile/ProfilePage'))
const LessonPage = lazy(() => import('@/features/lessons/LessonPage'))
const PracticePage = lazy(() => import('@/features/practice/PracticePage'))
const MistakesPage = lazy(() => import('@/features/mistakes/MistakesPage'))
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'))
const ContentPage = lazy(() => import('@/features/settings/ContentPage'))
const BackupPage = lazy(() => import('@/features/settings/BackupPage'))
const InstallGuidePage = lazy(() => import('@/features/settings/InstallGuidePage'))
const ExamsPage = lazy(() => import('@/features/exams/ExamsPage'))
const ExamRunPage = lazy(() => import('@/features/exams/ExamRunPage'))
const ExamResultPage = lazy(() => import('@/features/exams/ExamResultPage'))
const CampaignPage = lazy(() => import('@/features/campaign/CampaignPage'))
const ChapterPage = lazy(() => import('@/features/campaign/ChapterPage'))
const EditorHomePage = lazy(() => import('@/features/editor/EditorHomePage'))
const DraftPage = lazy(() => import('@/features/editor/DraftPage'))
const CollectionPage = lazy(() => import('@/features/editor/CollectionPage'))
const ItemPage = lazy(() => import('@/features/editor/ItemPage'))

function S({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Loading />}>{children}</Suspense>
}

function NotFound() {
  return (
    <Page title="Страница не найдена" back="/">
      <LinkButton to="/" variant="primary">
        На главную
      </LinkButton>
    </Page>
  )
}

export function App() {
  return (
    <ProfileProvider>
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<S><TodayPage /></S>} />
            <Route path="skills" element={<S><SkillsPage /></S>} />
            <Route path="skills/:id" element={<S><SkillDetailPage /></S>} />
            <Route path="cards" element={<S><CardsPage /></S>} />
            <Route path="cards/deck/:id" element={<S><DeckPage /></S>} />
            <Route path="cards/review" element={<S><ReviewPage /></S>} />
            <Route path="library" element={<S><LibraryPage /></S>} />
            <Route path="library/word/:id" element={<S><WordPage /></S>} />
            <Route path="library/kanji/:id" element={<S><KanjiPage /></S>} />
            <Route path="library/grammar/:id" element={<S><GrammarPage /></S>} />
            <Route path="profile" element={<S><ProfilePage /></S>} />
            <Route path="lesson/:id" element={<S><LessonPage /></S>} />
            <Route path="practice/:mode/:id?" element={<S><PracticePage /></S>} />
            <Route path="mistakes" element={<S><MistakesPage /></S>} />
            <Route path="exams" element={<S><ExamsPage /></S>} />
            <Route path="exams/result/:id" element={<S><ExamResultPage /></S>} />
            <Route path="exam/:id" element={<S><ExamRunPage /></S>} />
            <Route path="campaign" element={<S><CampaignPage /></S>} />
            <Route path="campaign/:id" element={<S><ChapterPage /></S>} />
            <Route path="editor" element={<S><EditorHomePage /></S>} />
            <Route path="editor/:draftId" element={<S><DraftPage /></S>} />
            <Route path="editor/:draftId/c/:collection" element={<S><CollectionPage /></S>} />
            <Route path="editor/:draftId/c/:collection/:itemId" element={<S><ItemPage /></S>} />
            <Route path="settings" element={<S><SettingsPage /></S>} />
            <Route path="settings/content" element={<S><ContentPage /></S>} />
            <Route path="settings/backup" element={<S><BackupPage /></S>} />
            <Route path="settings/install" element={<S><InstallGuidePage /></S>} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </HashRouter>
    </ProfileProvider>
  )
}
