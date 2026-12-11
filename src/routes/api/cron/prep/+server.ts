import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { Config } from '@sveltejs/adapter-vercel';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import { runEnrichment, findContact } from '$lib/server/enrichment';
import { calculateScore } from '$lib/server/scoring';
import { Semaphore } from '$lib/server/scraper';

export const config: Config = { maxDuration: 60 };

// Daily prep, called by Vercel Cron (see vercel.json).
// 1. Touches the database so the free Supabase project doesn't pause for inactivity.
// 2. If CRON_SECRET is set and matches, quick-enriches a few unscored leads and looks
//    for emails on the best-scoring leads that have none, so the Today screen is
//    ready in the morning. It never scrapes new leads and never sends email.
const TIME_BUDGET_MS = 45_000;

function intEnv(name: string, fallback: number, max: number) {
	const n = Number(env[name]);
	return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), max) : fallback;
}

export const GET: RequestHandler = async ({ request }) => {
	const started = Date.now();
	const timeLeft = () => TIME_BUDGET_MS - (Date.now() - started);

	// Keep-alive: one cheap query, safe to run without a secret.
	const { count, error: pingErr } = await db
		.from('leads')
		.select('id', { count: 'exact', head: true });
	if (pingErr) throw error(500, `Database ping failed: ${pingErr.message}`);

	const secret = env.CRON_SECRET;
	const authorized = Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`;
	if (!authorized) return json({ ok: true, leads: count ?? 0, prep: 'skipped (no CRON_SECRET)' });

	const enrichLimit = intEnv('CRON_ENRICH_LIMIT', 10, 30);
	const contactLimit = intEnv('CRON_CONTACT_LIMIT', 5, 15);
	let enriched = 0;
	let emailsFound = 0;

	// Quick-enrich leads that have never been scored.
	if (enrichLimit > 0) {
		const { data: unscored } = await db
			.from('leads')
			.select('*')
			.is('lead_score', null)
			.eq('hidden', false)
			.order('created_at', { ascending: true })
			.limit(enrichLimit);
		const sem = new Semaphore(5);
		await Promise.all(
			(unscored ?? []).map(async (lead) => {
				await sem.acquire();
				try {
					if (timeLeft() < 20_000) return;
					const enrichment = await runEnrichment(lead as Record<string, unknown>, { deep: false });
					const [score, priority] = calculateScore({ ...lead, ...enrichment });
					await db
						.from('leads')
						.update({ ...enrichment, lead_score: score, priority, last_updated: new Date().toISOString() })
						.eq('id', lead.id);
					enriched++;
				} catch {
					// one bad lead shouldn't stop the rest
				} finally {
					sem.release();
				}
			})
		);
	}

	// Find emails for the best cold leads that only have a phone number.
	if (contactLimit > 0 && timeLeft() > 30_000) {
		const { data: noEmail } = await db
			.from('leads')
			.select('*')
			.is('email', null)
			.eq('hidden', false)
			.eq('status', 'cold')
			.eq('possible_bad_fit', false)
			.not('lead_score', 'is', null)
			.order('lead_score', { ascending: false })
			.limit(contactLimit);
		const sem = new Semaphore(5);
		await Promise.all(
			(noEmail ?? []).map(async (lead) => {
				await sem.acquire();
				try {
					if (timeLeft() < 30_000) return;
					const contact = await findContact(lead as Record<string, unknown>);
					const now = new Date().toISOString();
					if (!contact.email) {
						await db.from('leads').update({ last_updated: now }).eq('id', lead.id);
						return;
					}
					const updates: Record<string, unknown> = {
						email: contact.email,
						email_unverified: contact.emailUnverified,
						last_updated: now
					};
					const [score, priority] = calculateScore({ ...lead, ...updates });
					await db.from('leads').update({ ...updates, lead_score: score, priority }).eq('id', lead.id);
					emailsFound++;
				} catch {
					// continue
				} finally {
					sem.release();
				}
			})
		);
	}

	return json({ ok: true, leads: count ?? 0, enriched, emailsFound, ms: Date.now() - started });
};
