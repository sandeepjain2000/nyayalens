import { callFunction, requireClient } from '../lib/backend'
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

const ok = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

// ---------------------------------------------------------------- reading (public)

export const listCategories = async (): Promise<Category[]> =>
  ok(await requireClient().from('categories').select('*').order('display_order'))

export interface SearchParams { q?: string; category?: number | null; region?: RegionId | null; court?: string; from?: string; to?: string; sort?: 'newest' | 'active' | 'supported'; limit?: number; offset?: number }

export async function searchDiscussions(p: SearchParams): Promise<Discussion[]> {
  return ok(await requireClient().rpc('search_discussions', {
    p_q: p.q?.trim() || null, p_category: p.category ?? null, p_region: p.region ?? null, p_court: p.court?.trim() || null,
    p_from: p.from ? new Date(p.from).toISOString() : null, p_to: p.to ? new Date(new Date(p.to).getTime() + 86_400_000).toISOString() : null,
    p_sort: p.sort ?? 'newest', p_limit: p.limit ?? 20, p_offset: p.offset ?? 0,
  })) as Discussion[]
}

export async function listDiscussions(opts: { order: 'created_at' | 'comment_count' | 'support_count' | 'last_activity_at'; limit?: number; commented?: boolean; courtLike?: string; region?: RegionId }): Promise<Discussion[]> {
  let q = requireClient().from('public_discussions').select('*')
  if (opts.commented) q = q.gt('comment_count', 0)
  if (opts.courtLike) q = q.ilike('court_label', `%${opts.courtLike}%`)
  if (opts.region) q = q.eq('region', opts.region)
  return ok(await q.order(opts.order, { ascending: false }).limit(opts.limit ?? 5)) as Discussion[]
}

export async function categoryCounts(): Promise<Record<number, number>> {
  const rows = ok(await requireClient().from('public_discussions').select('category_id').limit(1000)) as { category_id: number }[]
  return rows.reduce<Record<number, number>>((a, r) => { a[r.category_id] = (a[r.category_id] ?? 0) + 1; return a }, {})
}

export const getDiscussion = async (id: string): Promise<Discussion | null> =>
  (ok(await requireClient().from('public_discussions').select('*').eq('id', id).maybeSingle()) as Discussion | null)

export const listComments = async (discussionId: string): Promise<CommentRow[]> =>
  ok(await requireClient().from('public_comments').select('*').eq('discussion_id', discussionId).order('created_at')) as CommentRow[]

export const discussionsForJudgment = async (ref: string): Promise<Discussion[]> =>
  ok(await requireClient().from('public_discussions').select('*').eq('judgment_ref', ref).order('last_activity_at', { ascending: false }).limit(50)) as Discussion[]

export async function observationDiscussionCounts(ref: string): Promise<Record<string, number>> {
  const rows = ok(await requireClient().from('public_discussions').select('observation_ref').eq('judgment_ref', ref).not('observation_ref', 'is', null)) as { observation_ref: string }[]
  return rows.reduce<Record<string, number>>((a, r) => { a[r.observation_ref] = (a[r.observation_ref] ?? 0) + 1; return a }, {})
}

// ---------------------------------------------------------------- writing (signed in; every one goes through a database function)

export interface NewDiscussion {
  title: string; body: string; categoryId: number; region: RegionId; judgmentRef?: string; judgmentTitle?: string; courtLabel?: string
  paragraphRef?: string; observationRef?: string; provisions: string[]; citations: string[]
}
export async function createDiscussion(d: NewDiscussion): Promise<string> {
  return ok(await requireClient().rpc('create_discussion', {
    p_title: d.title, p_body: d.body, p_category_id: d.categoryId, p_region: d.region, p_judgment_ref: d.judgmentRef ?? null, p_judgment_title: d.judgmentTitle ?? null,
    p_court_label: d.courtLabel ?? null, p_paragraph_ref: d.paragraphRef ?? null, p_observation_ref: d.observationRef ?? null, p_provisions: d.provisions, p_citations: d.citations,
  })) as string
}
export const createComment = async (discussionId: string, body: string, parentId?: string | null, stance?: string | null, paragraphRef?: string | null): Promise<string> =>
  ok(await requireClient().rpc('create_comment', { p_discussion_id: discussionId, p_body: body, p_parent_id: parentId ?? null, p_stance: stance ?? null, p_paragraph_ref: paragraphRef ?? null })) as string
export const editDiscussion = async (id: string, title: string, body: string) => { ok(await requireClient().rpc('edit_discussion', { p_id: id, p_title: title, p_body: body })) }
export const editComment = async (id: string, body: string) => { ok(await requireClient().rpc('edit_comment', { p_id: id, p_body: body })) }
export const deleteDiscussion = async (id: string) => { ok(await requireClient().rpc('delete_discussion', { p_id: id })) }
export const deleteComment = async (id: string) => { ok(await requireClient().rpc('delete_comment', { p_id: id })) }
export const toggleReaction = async (discussionId: string | null, commentId: string | null, kind: 'support' | 'like'): Promise<boolean> =>
  ok(await requireClient().rpc('toggle_reaction', { p_discussion_id: discussionId, p_comment_id: commentId, p_kind: kind })) as boolean
export const reportContent = async (discussionId: string | null, commentId: string | null, reason: string, description: string) =>
  ok(await requireClient().rpc('report_content', { p_discussion_id: discussionId, p_comment_id: commentId, p_reason: reason, p_description: description })) as string
export const setDisplayName = async (name: string, showAvatar: boolean) => { ok(await requireClient().rpc('set_display_name', { p_name: name, p_show_avatar: showAvatar })) }

export async function myReactions(discussionId: string): Promise<{ discussion: boolean; comments: Set<string> }> {
  const sb = requireClient()
  const d = ok(await sb.from('reactions').select('id').eq('discussion_id', discussionId).eq('kind', 'support')) as unknown[]
  const ids = (ok(await sb.from('public_comments').select('id').eq('discussion_id', discussionId)) as { id: string }[]).map((c) => c.id)
  const c = ids.length ? (ok(await sb.from('reactions').select('comment_id').in('comment_id', ids).eq('kind', 'support')) as { comment_id: string }[]) : []
  return { discussion: d.length > 0, comments: new Set(c.map((x) => x.comment_id)) }
}

// ---------------------------------------------------------------- notifications and profile

export const listNotifications = async (): Promise<NotificationRow[]> =>
  ok(await requireClient().from('notifications').select('id,type,discussion_id,comment_id,message,read,created_at').order('created_at', { ascending: false }).limit(60)) as NotificationRow[]
export const markNotificationsRead = async (ids?: string[]) => { ok(await requireClient().rpc('mark_notifications_read', { p_ids: ids ?? null })) }
export async function unreadCount(): Promise<number> {
  const r = await requireClient().from('notifications').select('id', { count: 'exact', head: true }).eq('read', false)
  return r.count ?? 0
}
export async function myCounts(userId: string): Promise<{ discussions: number; comments: number }> {
  const r = ok(await requireClient().from('public_profiles').select('discussion_count,comment_count').eq('id', userId).maybeSingle()) as { discussion_count: number; comment_count: number } | null
  return { discussions: Number(r?.discussion_count ?? 0), comments: Number(r?.comment_count ?? 0) }
}

// ---------------------------------------------------------------- moderation (the database refuses non-moderators)

export const listReports = async (status: 'open' | 'resolved' | 'dismissed'): Promise<ReportRow[]> =>
  ok(await requireClient().from('reports').select('*').eq('status', status).order('created_at', { ascending: false }).limit(100)) as ReportRow[]
export const modGetDiscussions = async (ids: string[]) => ids.length ? ok(await requireClient().from('discussions').select('id,title,body,status,author_id,created_at').in('id', ids)) as { id: string; title: string; body: string; status: string; author_id: string; created_at: string }[] : []
export const modGetComments = async (ids: string[]) => ids.length ? ok(await requireClient().from('comments').select('id,body,status,author_id,discussion_id,created_at').in('id', ids)) as { id: string; body: string; status: string; author_id: string; discussion_id: string; created_at: string }[] : []
export const modRecentDiscussions = async () => ok(await requireClient().from('discussions').select('id,title,status,author_id,created_at,comment_count').order('created_at', { ascending: false }).limit(60)) as { id: string; title: string; status: string; author_id: string; created_at: string; comment_count: number }[]
export const modSetDiscussion = async (id: string, status: 'published' | 'hidden' | 'locked', note?: string) => { ok(await requireClient().rpc('mod_set_discussion_status', { p_id: id, p_status: status, p_note: note ?? null })) }
export const modSetComment = async (id: string, status: 'published' | 'hidden' | 'removed', note?: string) => { ok(await requireClient().rpc('mod_set_comment_status', { p_id: id, p_status: status, p_note: note ?? null })) }
export const modResolveReport = async (id: string, status: 'resolved' | 'dismissed', note?: string) => { ok(await requireClient().rpc('mod_resolve_report', { p_id: id, p_status: status, p_note: note ?? null })) }
export const modSetAccount = async (userId: string, status: 'active' | 'suspended', note?: string) => { ok(await requireClient().rpc('mod_set_account_status', { p_user: userId, p_status: status, p_note: note ?? null })) }
export const modUpsertCategory = async (c: { id?: number | null; slug: string; name: string; description: string; order: number; active: boolean }) =>
  ok(await requireClient().rpc('mod_upsert_category', { p_id: c.id ?? null, p_slug: c.slug, p_name: c.name, p_description: c.description, p_order: c.order, p_active: c.active }))
export const modLog = async (): Promise<LogRow[]> => ok(await requireClient().from('moderation_log').select('*').order('created_at', { ascending: false }).limit(100)) as LogRow[]
export const modAllCategories = async (): Promise<Category[]> => ok(await requireClient().from('categories').select('*').order('display_order')) as Category[]

// ---------------------------------------------------------------- CAPTCHA

export async function verifyTurnstile(token: string) { return callFunction<{ ok: boolean }>('verify-turnstile', { token }) }
