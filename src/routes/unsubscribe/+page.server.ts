import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { verifyUnsubscribeToken } from '$lib/server/unsubscribe';

// Public page (no login) linked from the footer of every outreach email.
// GET only shows a confirm button so link-scanning mail filters can't unsubscribe people.
export const load: PageServerLoad = async ({ url }) => {
	const id = url.searchParams.get('id') ?? '';
	const t = url.searchParams.get('t') ?? '';
	if (!id || !verifyUnsubscribeToken(id, t)) throw error(400, 'This unsubscribe link is not valid.');
	return { id, t };
};

export const actions: Actions = {
	default: async ({ request }) => {
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		const t = String(form.get('t') ?? '');
		if (!id || !verifyUnsubscribeToken(id, t)) throw error(400, 'This unsubscribe link is not valid.');

		const now = new Date().toISOString();
		const { error: err } = await db
			.from('leads')
			.update({ unsubscribed_at: now, hidden: true, status: 'closed_lost', last_updated: now })
			.eq('id', id);
		if (err) throw error(500, 'Could not record your request. Please reply "unsubscribe" to the email instead.');
		await db.from('contact_events').insert({ lead_id: id, type: 'note', notes: 'Unsubscribed via email link' });
		return { done: true };
	}
};
