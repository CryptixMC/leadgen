import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';

const QUEUE_SIZE = 10;
const FOLLOW_UP_AFTER_DAYS = 4;

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user && !locals.demo) throw redirect(303, '/login');
	const nowIso = new Date().toISOString();

	// Fresh leads: best score first, reachable by email or phone, not flagged, not skipped.
	const { data: fresh, error: freshErr } = await db
		.from('leads')
		.select('*')
		.eq('hidden', false)
		.eq('status', 'cold')
		.or('possible_bad_fit.is.null,possible_bad_fit.eq.false')
		.or(`skip_until.is.null,skip_until.lt.${nowIso}`)
		.or('email.not.is.null,phone.not.is.null')
		.not('lead_score', 'is', null)
		.order('lead_score', { ascending: false })
		.limit(QUEUE_SIZE * 3);

	const reachable = (fresh ?? [])
		.filter((l) => (l.email && String(l.email).trim()) || (l.phone && String(l.phone).trim()))
		.slice(0, QUEUE_SIZE);

	// Follow-ups: contacted leads whose last email/call is older than a few days.
	const { data: contacted } = await db
		.from('leads')
		.select('*')
		.eq('hidden', false)
		.eq('status', 'contacted')
		.or(`skip_until.is.null,skip_until.lt.${nowIso}`)
		.order('last_updated', { ascending: true })
		.limit(50);

	const followUps: Array<Record<string, unknown> & { last_touch: string | null }> = [];
	const ids = (contacted ?? []).map((l) => l.id);
	if (ids.length) {
		const { data: events } = await db
			.from('contact_events')
			.select('lead_id, type, created_at')
			.in('lead_id', ids)
			.in('type', ['email', 'call'])
			.order('created_at', { ascending: false });
		const lastTouch = new Map<string, string>();
		for (const e of events ?? []) if (!lastTouch.has(e.lead_id)) lastTouch.set(e.lead_id, e.created_at);
		const cutoff = Date.now() - FOLLOW_UP_AFTER_DAYS * 86_400_000;
		for (const l of contacted ?? []) {
			const t = lastTouch.get(l.id) ?? (l.last_updated as string | null);
			if (!t || new Date(t).getTime() < cutoff) followUps.push({ ...l, last_touch: t ?? null });
			if (followUps.length >= QUEUE_SIZE) break;
		}
	}

	const { count: sentThisWeek } = await db
		.from('contact_events')
		.select('id', { count: 'exact', head: true })
		.in('type', ['email', 'call'])
		.gte('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString());

	return {
		fresh: reachable,
		followUps,
		sentThisWeek: sentThisWeek ?? 0,
		loadError: freshErr?.message ?? null
	};
};

async function logEvent(leadId: string, type: string, notes: string) {
	await db.from('contact_events').insert({ lead_id: leadId, type, notes });
}

export const actions: Actions = {
	skip: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { message: 'Unauthorized' });
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		const days = Math.max(1, Math.min(90, Number(form.get('days') ?? 7)));
		if (!id) return fail(400, { message: 'Missing lead id' });
		const until = new Date(Date.now() + days * 86_400_000).toISOString();
		const { error } = await db.from('leads').update({ skip_until: until }).eq('id', id);
		if (error) return fail(500, { message: error.message });
		return { ok: true };
	},

	notAFit: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { message: 'Unauthorized' });
		const id = String((await request.formData()).get('id') ?? '');
		if (!id) return fail(400, { message: 'Missing lead id' });
		const { error } = await db
			.from('leads')
			.update({ hidden: true, status: 'closed_lost', last_updated: new Date().toISOString() })
			.eq('id', id);
		if (error) return fail(500, { message: error.message });
		await logEvent(id, 'note', 'Marked not a fit from Today');
		return { ok: true };
	},

	logCall: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { message: 'Unauthorized' });
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		const outcome = String(form.get('outcome') ?? '');
		const note = String(form.get('note') ?? '').trim();
		if (!id) return fail(400, { message: 'Missing lead id' });

		const statusFor: Record<string, string | null> = {
			no_answer: 'contacted',
			interested: 'proposal',
			not_interested: 'closed_lost'
		};
		if (!(outcome in statusFor)) return fail(400, { message: 'Unknown outcome' });

		const label = { no_answer: 'No answer', interested: 'Interested', not_interested: 'Not interested' }[
			outcome as 'no_answer' | 'interested' | 'not_interested'
		];
		const update: Record<string, unknown> = {
			status: statusFor[outcome],
			last_updated: new Date().toISOString()
		};
		// No answer: bring it back in two days rather than tomorrow.
		if (outcome === 'no_answer') update.skip_until = new Date(Date.now() + 2 * 86_400_000).toISOString();
		const { error } = await db.from('leads').update(update).eq('id', id);
		if (error) return fail(500, { message: error.message });
		await logEvent(id, 'call', note ? `${label}: ${note}` : label);
		return { ok: true };
	}
};
