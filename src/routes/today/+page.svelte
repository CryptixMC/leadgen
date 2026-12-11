<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { generateEmail, sendLeadEmail, type Lead } from '$lib/api';
	import { EMAIL_TEMPLATES } from '$lib/emailTemplates';

	type TodayLead = Lead & { last_touch?: string | null; unsubscribed_at?: string | null };

	let { data } = $props();

	let senderName = $state('Liam');
	onMount(() => {
		const saved = localStorage.getItem('today.senderName');
		if (saved) senderName = saved;
	});
	$effect(() => {
		if (senderName) localStorage.setItem('today.senderName', senderName);
	});

	interface Draft {
		subject: string;
		body: string;
		busy: boolean;
		sending: boolean;
		error: string | null;
		sent: boolean;
	}
	let drafts = $state<Record<string, Draft>>({});
	let callOpen = $state<Record<string, boolean>>({});
	let doneIds = $state<Record<string, string>>({});

	function pickTemplate(lead: TodayLead) {
		const ctx = {
			has_website: lead.has_website,
			pagespeed_mobile: lead.pagespeed_mobile,
			mobile_friendly: lead.mobile_friendly,
			status: lead.status
		};
		if (lead.status === 'contacted') return EMAIL_TEMPLATES.find((t) => t.id === 'follow_up')!;
		return (
			EMAIL_TEMPLATES.find((t) => t.id !== 'follow_up' && t.condition?.(ctx)) ??
			EMAIL_TEMPLATES.find((t) => t.id === 'cold_general')!
		);
	}

	function reasons(lead: TodayLead): string[] {
		const r: string[] = [];
		if (!lead.has_website) r.push('No website');
		else {
			if (lead.pagespeed_mobile !== null && lead.pagespeed_mobile < 50)
				r.push(`Slow on phones (${lead.pagespeed_mobile}/100)`);
			if (lead.mobile_friendly === false) r.push('Not mobile-friendly');
			if (!lead.has_https) r.push('No HTTPS');
		}
		if (lead.google_rating >= 4.3 && lead.review_count >= 20)
			r.push(`Busy: ${lead.google_rating}★ from ${lead.review_count} reviews`);
		else if (lead.review_count < 10) r.push(`Only ${lead.review_count} Google reviews`);
		if (lead.social_activity_score !== null && lead.social_activity_score < 2) r.push('Quiet on social');
		return r.slice(0, 3);
	}

	async function draftEmail(lead: TodayLead) {
		const t = pickTemplate(lead);
		drafts[lead.id] = { subject: '', body: '', busy: true, sending: false, error: null, sent: false };
		try {
			const g = await generateEmail(lead.id, {
				templateSubject: t.subject,
				templateBody: t.body,
				senderName: senderName || 'Liam'
			});
			drafts[lead.id] = { ...drafts[lead.id], subject: g.subject, body: g.body, busy: false };
		} catch (e) {
			drafts[lead.id] = {
				...drafts[lead.id],
				busy: false,
				error: e instanceof Error ? e.message : 'Could not write a draft'
			};
		}
	}

	async function send(lead: TodayLead) {
		const d = drafts[lead.id];
		if (!d || !d.subject.trim() || !d.body.trim()) return;
		if (!confirm(`Send this email to ${lead.email}?`)) return;
		d.sending = true;
		d.error = null;
		try {
			await sendLeadEmail(lead.id, { subject: d.subject, emailBody: d.body, markContacted: true });
			d.sent = true;
			doneIds[lead.id] = 'Email sent';
		} catch (e) {
			d.error = e instanceof Error ? e.message : 'Send failed';
		} finally {
			d.sending = false;
		}
	}

	function afterAction(id: string, label: string) {
		return () =>
			async ({ result }: { result: { type: string } }) => {
				if (result.type === 'success') {
					doneIds[id] = label;
					await invalidateAll();
				}
			};
	}

	function telHref(phone: string) {
		return `tel:${phone.replace(/[^\d+]/g, '')}`;
	}

	function daysAgo(iso: string | null | undefined) {
		if (!iso) return 'a while';
		const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
		return d === 1 ? '1 day' : `${d} days`;
	}

	const doneCount = $derived(Object.keys(doneIds).length);
</script>

<svelte:head><title>Today · Leadgen</title></svelte:head>

<div class="today-shell">
	<header class="today-head">
		<div>
			<h1>Today</h1>
			<p class="sub">
				{data.fresh.length} new to reach out to, {data.followUps.length} to follow up.
				{data.sentThisWeek} emails and calls logged this week.
			</p>
		</div>
		<label class="sender">
			Sign emails as
			<input bind:value={senderName} placeholder="Your name" />
		</label>
	</header>

	{#if data.loadError}
		<p class="banner error">Couldn't load leads: {data.loadError}</p>
	{/if}

	{#if doneCount > 0}
		<p class="banner ok">{doneCount} done so far today.</p>
	{/if}

	{#snippet card(lead: TodayLead, isFollowUp: boolean)}
		<article class="card" class:done={doneIds[lead.id]}>
			<div class="card-top">
				<div>
					<a class="name" href={`/leads/${lead.id}`}>{lead.business_name}</a>
					<div class="meta">
						{lead.category ?? 'Business'} · {lead.address?.split(',').slice(1, 2).join('').trim() || lead.address}
					</div>
				</div>
				{#if lead.lead_score !== null}
					<span class="score" title="Lead score">{lead.lead_score}</span>
				{/if}
			</div>

			{#if isFollowUp}
				<p class="why">Last contact {daysAgo(lead.last_touch)} ago, no reply logged yet.</p>
			{:else if reasons(lead).length}
				<ul class="why-list">
					{#each reasons(lead) as r}<li>{r}</li>{/each}
				</ul>
			{/if}

			<div class="contact">
				{#if lead.email}
					<span>✉ {lead.email}{lead.email_unverified ? ' (unverified)' : ''}</span>
				{/if}
				{#if lead.phone}
					<a href={telHref(lead.phone)}>☎ {lead.phone}</a>
				{/if}
				{#if lead.website_url}
					<a href={lead.website_url} target="_blank" rel="noopener">Website</a>
				{/if}
				{#if lead.facebook_url}<a href={lead.facebook_url} target="_blank" rel="noopener">Facebook</a>{/if}
				{#if lead.instagram_url}<a href={lead.instagram_url} target="_blank" rel="noopener">Instagram</a>{/if}
			</div>

			{#if doneIds[lead.id]}
				<p class="done-label">✓ {doneIds[lead.id]}</p>
			{:else}
				{#if drafts[lead.id]}
					{@const d = drafts[lead.id]}
					<div class="draft">
						{#if d.busy}
							<p class="muted">Writing a draft…</p>
						{:else}
							<input class="subject" bind:value={drafts[lead.id].subject} placeholder="Subject" />
							<textarea rows="9" bind:value={drafts[lead.id].body}></textarea>
							<p class="muted small">Your name, mailing address and an unsubscribe link are added at the bottom when it sends.</p>
							<div class="row">
								<button class="primary" disabled={d.sending || !lead.email} onclick={() => send(lead)}>
									{d.sending ? 'Sending…' : 'Send'}
								</button>
								<button onclick={() => draftEmail(lead)}>Redraft</button>
							</div>
						{/if}
						{#if d.error}<p class="error-text">{d.error}</p>{/if}
					</div>
				{/if}

				{#if callOpen[lead.id]}
					<form method="POST" action="?/logCall" class="call-form" use:enhance={afterAction(lead.id, 'Call logged')}>
						<input type="hidden" name="id" value={lead.id} />
						<input name="note" placeholder="Note (optional)" />
						<div class="row">
							<button name="outcome" value="interested" class="primary">Interested</button>
							<button name="outcome" value="no_answer">No answer</button>
							<button name="outcome" value="not_interested">Not interested</button>
						</div>
					</form>
				{/if}

				<div class="row actions">
					{#if lead.email && !drafts[lead.id]}
						<button class="primary" onclick={() => draftEmail(lead)}>Draft email</button>
					{/if}
					{#if lead.phone}
						<button onclick={() => (callOpen[lead.id] = !callOpen[lead.id])}>Log a call</button>
					{/if}
					<form method="POST" action="?/skip" use:enhance={afterAction(lead.id, 'Skipped for a week')}>
						<input type="hidden" name="id" value={lead.id} />
						<input type="hidden" name="days" value="7" />
						<button>Not this week</button>
					</form>
					<form method="POST" action="?/notAFit" use:enhance={afterAction(lead.id, 'Removed')}>
						<input type="hidden" name="id" value={lead.id} />
						<button class="ghost">Not a fit</button>
					</form>
				</div>
			{/if}
		</article>
	{/snippet}

	{#if data.followUps.length}
		<h2>Follow up</h2>
		<div class="grid">
			{#each data.followUps as lead (lead.id)}
				{@render card(lead as TodayLead, true)}
			{/each}
		</div>
	{/if}

	<h2>New leads</h2>
	{#if data.fresh.length === 0}
		<p class="muted">
			Nothing waiting. Run a search from <a href="/">Leads</a>, or check back after tomorrow's automatic prep.
		</p>
	{:else}
		<div class="grid">
			{#each data.fresh as lead (lead.id)}
				{@render card(lead as TodayLead, false)}
			{/each}
		</div>
	{/if}
</div>

<style>
	.today-shell { max-width: 1100px; margin: 0 auto; padding: 24px 16px 64px; font-family: var(--font-body); }
	.today-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
	h1 { font-family: var(--font-ui); font-size: 2rem; margin: 0; }
	h2 { font-family: var(--font-ui); font-size: 1.1rem; margin: 28px 0 12px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.06em; }
	.sub, .muted { color: var(--text-muted); }
	.small { font-size: 0.8rem; }
	.sender { display: flex; flex-direction: column; gap: 4px; font-size: 0.8rem; color: var(--text-muted); }
	input, textarea { background: var(--bg-surface); color: var(--text-primary); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 8px 10px; font: inherit; width: 100%; box-sizing: border-box; }
	.banner { padding: 10px 14px; border-radius: var(--radius-sm); margin: 16px 0 0; }
	.banner.ok { background: rgba(45, 198, 83, 0.1); color: var(--state-success); }
	.banner.error, .error-text { color: #ff6b6b; }
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 14px; }
	.card { background: var(--bg-card); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 16px; display: flex; flex-direction: column; gap: 10px; }
	.card.done { opacity: 0.55; }
	.card-top { display: flex; justify-content: space-between; gap: 8px; }
	.name { color: var(--text-primary); font-weight: 600; font-size: 1.05rem; text-decoration: none; }
	.name:hover { text-decoration: underline; }
	.meta { color: var(--text-muted); font-size: 0.85rem; }
	.score { font-family: var(--font-display); background: var(--gradient-primary); border-radius: var(--radius-pill); padding: 2px 10px; height: fit-content; font-size: 0.85rem; }
	.why { margin: 0; font-size: 0.9rem; }
	.why-list { margin: 0; padding-left: 18px; font-size: 0.9rem; }
	.contact { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.85rem; }
	.contact a { color: var(--accent-highlight); }
	.row { display: flex; flex-wrap: wrap; gap: 8px; }
	.actions form { display: contents; }
	button { background: transparent; color: var(--text-primary); border: 1px solid var(--border-strong); border-radius: var(--radius-pill); padding: 6px 14px; cursor: pointer; font: inherit; font-size: 0.85rem; transition: background var(--dur-fast); }
	button:hover:not(:disabled) { background: rgba(255, 255, 255, 0.06); }
	button.primary { background: var(--gradient-primary); border-color: transparent; }
	button.ghost { border-color: transparent; color: var(--text-muted); }
	button:disabled { opacity: 0.5; cursor: default; }
	.draft, .call-form { display: flex; flex-direction: column; gap: 8px; }
	.done-label { color: var(--state-success); margin: 0; }
</style>
