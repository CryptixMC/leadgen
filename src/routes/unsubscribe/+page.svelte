<script lang="ts">
	let { data, form } = $props();
</script>

<svelte:head>
	<title>Unsubscribe</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="unsub">
	{#if form?.done}
		<h1>You're unsubscribed</h1>
		<p>You won't get any more emails from me. Sorry for the bother.</p>
	{:else}
		<h1>Stop these emails?</h1>
		<p>Press the button and I won't email your business again.</p>
		<form method="POST">
			<input type="hidden" name="id" value={data.id} />
			<input type="hidden" name="t" value={data.t} />
			<button type="submit">Unsubscribe</button>
		</form>
	{/if}
</div>

<style>
	.unsub { max-width: 420px; margin: 4rem auto; padding: 2rem; text-align: center; }
	h1 { font-size: 1.4rem; margin-bottom: 0.75rem; }
	p { color: var(--text-secondary, #888); margin-bottom: 1.5rem; }
	button { padding: 0.6rem 1.4rem; border-radius: 8px; border: none; background: var(--accent-primary, #7c3aed); color: #fff; font-weight: 600; cursor: pointer; }
</style>
