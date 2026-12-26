import { call } from '../lib/backend'
import type { RegionId } from '../types'

export interface Category { id: number; slug: string; name: string; description: string; display_order: number; is_active: boolean }

export interface Discussion {
  id: string; title: string; body: string; category_id: number; category_name: string; category_slug: string; region: RegionId
  judgment_ref: string | null; judgment_title: string | null; court_label: string | null; paragraph_ref: string | null; observation_ref: string | null
  provisions: string[]; citations: string[]; author_id: string; author_name: string; author_avatar: string | null
  status: 'published' | 'locked' | 'hidden' | 'deleted'; comment_count: number; support_count: number
  created_at: string; updated_at: string; last_activity_at: string
}

export interface CommentRow {
  id: string; discussion_id: string; parent_id: string | null; depth: number; author_id: string; author_name: string; author_avatar: string | null
  body: string | null; stance: 'support' | 'challenge' | 'supplement' | null; paragraph_ref: string | null
  status: 'published' | 'hidden' | 'removed' | 'deleted'; support_count: number; edited: boolean; created_at: string; updated_at: string
}

export interface NotificationRow { id: string; type: 'reply' | 'comment' | 'reaction'; discussion_id: string | null; comment_id: string | null; message: string; read: boolean; created_at: string }
export interface ReportRow {
  id: string; reporter_id: string; discussion_id: string | null; comment_id: string | null; reason: string; description: string
  status: 'open' | 'resolved' | 'dismissed'; resolution_note: string | null; created_at: string
}
export interface LogRow { id: number; actor_id: string; action: string; target_type: string; target_id: string; note: string | null; created_at: string }

// ---------------------------------------------------------------- reading (public)

export const listCategories = (): Promise<Category[]> => call('categories.list')

export interface SearchParams { q?: string; category?: number | null; region?: RegionId | null; court?: string; from?: string; to?: string; sort?: 'newest' | 'active' | 'supported'; limit?: number; offset?: number }

export const searchDiscussions = (p: SearchParams): Promise<Discussion[]> => call('discussions.search', {
  q: p.q?.trim() || null, category: p.category ?? null, region: p.region ?? null, court: p.court?.trim() || null,
  from: p.from ? new Date(p.from).toISOString() : null, to: p.to ? new Date(new Date(p.to).getTime() + 86_400_000).toISOString() : null,
  sort: p.sort ?? 'newest', limit: p.limit ?? 20, offset: p.offset ?? 0,
})

export const listDiscussions = (opts: { order: 'created_at' | 'comment_count' | 'support_count' | 'last_activity_at'; limit?: number; commented?: boolean; courtLike?: string; region?: RegionId }): Promise<Discussion[]> =>
  call('discussions.list', { ...opts, limit: opts.limit ?? 5 })

export const categoryCounts = (): Promise<Record<number, number>> => call('categories.counts')
export const getDiscussion = (id: string): Promise<Discussion | null> => call('discussions.get', { id })
export const listComments = (discussionId: string): Promise<CommentRow[]> => call('comments.list', { discussionId })
export const discussionsForJudgment = (ref: string): Promise<Discussion[]> => call('discussions.forJudgment', { ref })
export const observationDiscussionCounts = (ref: string): Promise<Record<string, number>> => call('discussions.obsCounts', { ref })

// ---------------------------------------------------------------- writing (signed in; the API checks role, CAPTCHA, rate limit and input)

export interface NewDiscussion {
  title: string; body: string; categoryId: number; region: RegionId; judgmentRef?: string; judgmentTitle?: string; courtLabel?: string
  paragraphRef?: string; observationRef?: string; provisions: string[]; citations: string[]
}
export const createDiscussion = (d: NewDiscussion): Promise<string> => call('discussions.create', { ...d })
export const createComment = (discussionId: string, body: string, parentId?: string | null, stance?: string | null, paragraphRef?: string | null): Promise<string> =>
  call('comments.create', { discussionId, body, parentId: parentId ?? null, stance: stance ?? null, paragraphRef: paragraphRef ?? null })
export const editDiscussion = async (id: string, title: string, body: string) => { await call('discussions.edit', { id, title, body }) }
export const editComment = async (id: string, body: string) => { await call('comments.edit', { id, body }) }
export const deleteDiscussion = async (id: string) => { await call('discussions.delete', { id }) }
export const deleteComment = async (id: string) => { await call('comments.delete', { id }) }
export const toggleReaction = (discussionId: string | null, commentId: string | null, kind: 'support' | 'like'): Promise<boolean> => call('reactions.toggle', { discussionId, commentId, kind })
export const reportContent = (discussionId: string | null, commentId: string | null, reason: string, description: string): Promise<string> => call('reports.create', { discussionId, commentId, reason, description })
export const setDisplayName = async (name: string, showAvatar: boolean) => { await call('me.setName', { name, showAvatar }) }

export async function myReactions(discussionId: string): Promise<{ discussion: boolean; comments: Set<string> }> {
  const r = await call<{ discussion: boolean; comments: string[] }>('me.reactions', { discussionId })
  return { discussion: r.discussion, comments: new Set(r.comments) }
}

// ---------------------------------------------------------------- notifications and profile

export const listNotifications = (): Promise<NotificationRow[]> => call('notifications.list')
export const markNotificationsRead = async (ids?: string[]) => { await call('notifications.markRead', ids ? { ids } : {}) }
export const unreadCount = (): Promise<number> => call('notifications.unread')
export const myCounts = (_userId?: string): Promise<{ discussions: number; comments: number }> => call('me.counts')

// ---------------------------------------------------------------- moderation (the API refuses non-moderators)

export const listReports = (status: 'open' | 'resolved' | 'dismissed'): Promise<ReportRow[]> => call('mod.reports', { status })
export const modGetDiscussions = (ids: string[]): Promise<{ id: string; title: string; body: string; status: string; author_id: string; created_at: string }[]> => (ids.length ? call('mod.getDiscussions', { ids }) : Promise.resolve([]))
export const modGetComments = (ids: string[]): Promise<{ id: string; body: string; status: string; author_id: string; discussion_id: string; created_at: string }[]> => (ids.length ? call('mod.getComments', { ids }) : Promise.resolve([]))
export const modRecentDiscussions = (): Promise<{ id: string; title: string; status: string; author_id: string; created_at: string; comment_count: number }[]> => call('mod.recentDiscussions')
export const modSetDiscussion = async (id: string, status: 'published' | 'hidden' | 'locked', note?: string) => { await call('mod.setDiscussion', { id, status, note: note ?? null }) }
export const modSetComment = async (id: string, status: 'published' | 'hidden' | 'removed', note?: string) => { await call('mod.setComment', { id, status, note: note ?? null }) }
export const modResolveReport = async (id: string, status: 'resolved' | 'dismissed', note?: string) => { await call('mod.resolveReport', { id, status, note: note ?? null }) }
export const modSetAccount = async (userId: string, status: 'active' | 'suspended', note?: string) => { await call('mod.setAccount', { userId, status, note: note ?? null }) }
export const modUpsertCategory = (c: { id?: number | null; slug: string; name: string; description: string; order: number; active: boolean }) => call('mod.upsertCategory', { ...c })
export const modLog = (): Promise<LogRow[]> => call('mod.log')
export const modAllCategories = (): Promise<Category[]> => call('categories.list')

// ---------------------------------------------------------------- CAPTCHA: the API verifies the token with Cloudflare and records a short-lived pass

export const verifyTurnstile = (token: string) => call<{ ok: boolean }>('captcha.verify', { token })
