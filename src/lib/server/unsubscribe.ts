import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '$env/dynamic/private';
import { SUPABASE_SERVICE_ROLE_KEY } from '$env/static/private';

// Signs unsubscribe links so nobody can unsubscribe arbitrary leads by guessing ids.
// UNSUBSCRIBE_SECRET is optional; without it the key is derived from the service-role key.
function secret(): string {
	return env.UNSUBSCRIBE_SECRET || createHmac('sha256', SUPABASE_SERVICE_ROLE_KEY).update('unsubscribe-v1').digest('hex');
}

export function unsubscribeToken(leadId: string): string {
	return createHmac('sha256', secret()).update(leadId).digest('base64url').slice(0, 32);
}

export function verifyUnsubscribeToken(leadId: string, token: string): boolean {
	const expected = Buffer.from(unsubscribeToken(leadId));
	const given = Buffer.from(token ?? '');
	return expected.length === given.length && timingSafeEqual(expected, given);
}

export function appBaseUrl(): string {
	return (env.PUBLIC_APP_URL || 'https://leads.liamnicholson.ca').replace(/\/+$/, '');
}

export function unsubscribeUrl(leadId: string): string {
	return `${appBaseUrl()}/unsubscribe?id=${encodeURIComponent(leadId)}&t=${unsubscribeToken(leadId)}`;
}

/**
 * CASL (Canada's Anti-Spam Legislation) wants every commercial email to identify the
 * sender, give a mailing address, and offer a working unsubscribe. Sending is refused
 * until SENDER_MAILING_ADDRESS is set, so a cold email can't go out without them.
 */
export function complianceFooter(leadId: string): string {
	const address = (env.SENDER_MAILING_ADDRESS || '').trim();
	if (!address) {
		throw new Error(
			'Set SENDER_MAILING_ADDRESS in Vercel before sending — Canadian anti-spam law (CASL) requires a mailing address in every commercial email.'
		);
	}
	const name = (env.SENDER_NAME || 'Liam Nicholson').trim();
	return [
		'',
		'--',
		`${name}`,
		address,
		`Not interested? Reply "unsubscribe" or click ${unsubscribeUrl(leadId)} and I won't email you again.`
	].join('\n');
}
