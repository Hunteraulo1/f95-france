<script lang="ts">
	import { browser } from '$app/env';
	import DaisyDashboardModal from '#lib/components/dashboard/DaisyDashboardModal.svelte';
	import LogsModeNav from '#lib/components/dashboard/LogsModeNav.svelte';
	import InfiniteScrollSentinel from '#lib/components/InfiniteScrollSentinel.svelte';
	import { useInfiniteList } from '#lib/infinite-scroll/use-infinite-list.svelte';
	import type { LiveLogEntry } from '#lib/logs/live-log-entry';
	import { roleBadgeStyles } from '#lib/stores';
	import { roleUsernameClass } from '#lib/utils/role-display';
	import Radio from '@lucide/svelte/icons/radio';
	import { onMount } from 'svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const LIVE_BUFFER = 80;

	let liveEnabled = $state(false);
	let liveStatus = $state<'off' | 'connecting' | 'on' | 'error'>('off');
	let liveLogs = $state<LiveLogEntry[]>([]);
	let liveSource: EventSource | null = null;
	let methodFilter = $state('');
	let search = $state('');
	let userSearch = $state('');
	let errorsOnly = $state(false);
	let warningsOnly = $state(false);
	let redirectsOnly = $state(false);
	let limit = $state('50');
	let fromDate = $state('');
	let toDate = $state('');
	let showPayloadModal = $state(false);
	let formattedPayload = $state<string | null>(null);
	let payloadFormat = $state<'json' | 'texte'>('texte');
	let showErrorModal = $state(false);
	let errorMessage = $state<string | null>(null);
	let filtersInitialized = $state(false);

	$effect(() => {
		if (filtersInitialized) return;
		methodFilter = data.filters.method ?? '';
		search = data.filters.search ?? '';
		userSearch = data.filters.user ?? '';
		errorsOnly = data.filters.errorsOnly ?? false;
		warningsOnly = data.filters.warningsOnly ?? false;
		redirectsOnly = data.filters.redirectsOnly ?? false;
		limit = String(data.filters.limit);
		fromDate = data.filters.from ?? '';
		toDate = data.filters.to ?? '';
		filtersInitialized = true;
	});

	const methodOptions = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

	const formatDate = (value: string | Date) => {
		const date = value instanceof Date ? value : new Date(value);
		return new Intl.DateTimeFormat('fr-FR', {
			dateStyle: 'short',
			timeStyle: 'medium'
		}).format(date);
	};

	const methodBadge = (method: string) => {
		switch (method) {
			case 'GET':
				return 'badge-success';
			case 'POST':
				return 'badge-primary';
			case 'PUT':
				return 'badge-warning';
			case 'DELETE':
				return 'badge-error';
			case 'PATCH':
				return 'badge-info';
			default:
				return 'badge-neutral';
		}
	};

	const statusBadge = (status: number) => {
		if (status >= 500) return 'badge-error';
		if (status >= 400) return 'badge-warning';
		if (status >= 200) return 'badge-success';
		return 'badge-neutral';
	};

	const openPayloadModal = (payload: string) => {
		try {
			const parsed = JSON.parse(payload);
			formattedPayload = JSON.stringify(parsed, null, 2);
			payloadFormat = 'json';
		} catch {
			formattedPayload = payload;
			payloadFormat = 'texte';
		}
		showPayloadModal = true;
	};

	const closePayloadModal = () => {
		showPayloadModal = false;
		formattedPayload = null;
	};

	const openErrorModal = (errorMsg: string) => {
		errorMessage = errorMsg;
		showErrorModal = true;
	};

	const closeErrorModal = () => {
		showErrorModal = false;
		errorMessage = null;
	};

	const matchesLiveFilters = (entry: LiveLogEntry) => {
		if (methodFilter && entry.method !== methodFilter) return false;
		const q = search.trim().toLowerCase();
		if (q) {
			const haystack = [entry.route, entry.payload ?? '', entry.ipAddress ?? '']
				.join(' ')
				.toLowerCase();
			if (!haystack.includes(q)) return false;
		}
		const u = userSearch.trim().toLowerCase();
		if (u) {
			const name = entry.user?.username?.toLowerCase() ?? '';
			if (!name.includes(u)) return false;
		}
		if (errorsOnly && entry.status < 500) return false;
		if (warningsOnly && (entry.status < 400 || entry.status >= 500)) return false;
		if (redirectsOnly && (entry.status < 300 || entry.status >= 400)) return false;
		if (fromDate) {
			const fromMs = Date.parse(`${fromDate}T00:00:00.000Z`);
			const createdMs = Date.parse(entry.createdAt);
			if (!Number.isNaN(fromMs) && !Number.isNaN(createdMs) && createdMs < fromMs) return false;
		}
		if (toDate) {
			const toStartMs = Date.parse(`${toDate}T00:00:00.000Z`);
			const toExclusiveMs = toStartMs + 86_400_000;
			const createdMs = Date.parse(entry.createdAt);
			if (!Number.isNaN(toStartMs) && !Number.isNaN(createdMs) && createdMs >= toExclusiveMs) {
				return false;
			}
		}
		return true;
	};

	type ApiLogRow = (typeof data.logs)[number];

	const logsCacheKey = $derived(JSON.stringify(data.filters));

	const logList = useInfiniteList<ApiLogRow>({
		getInitial: () => ({
			items: data.logs ?? [],
			page: data.pagination.page ?? 1,
			totalPages: data.pagination.totalPages ?? 1
		}),
		getCacheKey: () => logsCacheKey,
		buildUrl: (nextPage) => {
			const pairs: Array<[string, string]> = [];
			if (data.filters.method) pairs.push(['method', data.filters.method]);
			if (data.filters.search) pairs.push(['q', data.filters.search]);
			if (data.filters.user) pairs.push(['user', data.filters.user]);
			if (data.filters.errorsOnly) pairs.push(['errors', 'true']);
			if (data.filters.warningsOnly) pairs.push(['warnings', 'true']);
			if (data.filters.redirectsOnly) pairs.push(['redirects', 'true']);
			if (data.filters.from) pairs.push(['from', data.filters.from]);
			if (data.filters.to) pairs.push(['to', data.filters.to]);
			pairs.push(['limit', String(data.pagination.limit)]);
			pairs.push(['page', String(nextPage)]);
			return `/dashboard/logs?${pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
		},
		pickItems: (body) => (Array.isArray(body.logs) ? (body.logs as ApiLogRow[]) : [])
	});

	const displayedLogs = $derived.by(() => {
		const liveIds = new Set(liveLogs.map((entry) => entry.id));
		return [
			...liveLogs.filter(matchesLiveFilters),
			...logList.items.filter((log) => !liveIds.has(log.id))
		];
	});

	const bufferedLiveCount = $derived.by(() => {
		const existingIds = new Set(logList.items.map((log) => log.id));
		return liveLogs.filter((entry) => matchesLiveFilters(entry) && !existingIds.has(entry.id))
			.length;
	});

	const totalCount = $derived(data.pagination.totalCount + bufferedLiveCount);

	const statusCounts = $derived.by(() =>
		displayedLogs.reduce(
			(acc, log) => {
				if (log.status >= 500) acc.s5xx += 1;
				else if (log.status >= 400) acc.s4xx += 1;
				else if (log.status >= 300) acc.s3xx += 1;
				else if (log.status >= 200) acc.s2xx += 1;
				return acc;
			},
			{ s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 }
		)
	);

	const disconnectLive = () => {
		if (liveSource) {
			liveSource.close();
			liveSource = null;
		}
		if (!liveEnabled) liveStatus = 'off';
	};

	const connectLive = () => {
		if (!browser || liveSource) return;
		liveStatus = 'connecting';

		const source = new EventSource('/api/logs/live');
		liveSource = source;

		source.addEventListener('connected', () => {
			liveStatus = 'on';
		});

		source.addEventListener('log', (event) => {
			try {
				const payload = JSON.parse(event.data) as { entry: LiveLogEntry };
				liveStatus = 'on';
				liveLogs = [payload.entry, ...liveLogs.filter((e) => e.id !== payload.entry.id)].slice(
					0,
					LIVE_BUFFER
				);
			} catch {
				// ignore
			}
		});

		source.onerror = () => {
			if (!liveEnabled) {
				liveStatus = 'off';
				return;
			}
			liveStatus = source.readyState === EventSource.CONNECTING ? 'connecting' : 'error';
		};
	};

	const toggleLive = () => {
		liveEnabled = !liveEnabled;
		if (liveEnabled) {
			connectLive();
		} else {
			disconnectLive();
			liveStatus = 'off';
		}
	};

	onMount(() => () => {
		liveEnabled = false;
		disconnectLive();
	});
</script>

<svelte:head>
	<title>Logs des requêtes - Tableau de bord</title>
</svelte:head>

<div class="space-y-6">
	<LogsModeNav mode="http" />

	<div class="flex flex-wrap items-center justify-between gap-4">
		<div>
			<h1 class="text-3xl font-bold text-base-content">Logs des requêtes</h1>
			<p class="text-base-content/70">
				Historique des routes API, du tableau de bord et de la maintenance (hors polling
				notifications et appels extension-api).
			</p>
			{#if liveEnabled && liveStatus === 'on'}
				<p class="mt-1 text-sm text-success">Mode Live — nouveaux logs en temps réel</p>
			{:else if liveEnabled && liveStatus === 'connecting'}
				<p class="mt-1 text-sm text-base-content/60">Connexion au flux live…</p>
			{:else if liveEnabled && liveStatus === 'error'}
				<p class="mt-1 text-sm text-warning">Flux interrompu — reconnexion automatique en cours…</p>
			{/if}
		</div>
		<button
			type="button"
			class="btn gap-2 btn-sm {liveEnabled ? 'btn-success' : 'btn-outline'}"
			aria-pressed={liveEnabled}
			title="Afficher les nouveaux logs en temps réel"
			onclick={toggleLive}
		>
			<Radio class="size-4 {liveEnabled && liveStatus === 'on' ? 'animate-pulse' : ''}" />
			Live
		</button>
	</div>

	<div
		class="stats w-full stats-vertical border border-base-300 bg-base-100 shadow-sm sm:stats-horizontal"
	>
		<div class="stat">
			<div class="stat-title">Total</div>
			<div class="stat-value text-base-content">{totalCount}</div>
			<div class="stat-desc">
				{logList.items.length} chargé{logList.items.length > 1 ? 's' : ''} sur {totalCount}
			</div>
		</div>
		<div class="stat">
			<div class="stat-title">2xx</div>
			<div class="stat-value text-success">{statusCounts.s2xx}</div>
		</div>
		<div class="stat">
			<div class="stat-title">3xx</div>
			<div class="stat-value text-info">{statusCounts.s3xx}</div>
		</div>
		<div class="stat">
			<div class="stat-title">4xx</div>
			<div class="stat-value text-warning">{statusCounts.s4xx}</div>
		</div>
		<div class="stat">
			<div class="stat-title">5xx</div>
			<div class="stat-value text-error">{statusCounts.s5xx}</div>
		</div>
	</div>

	<form method="GET" class="card w-full border border-base-300 bg-base-100 shadow-xl">
		<div class="card-body gap-6 sm:p-8">
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
				<label class="form-control flex flex-col">
					<span class="label-text">Méthode</span>
					<select class="select-bordered select" name="method" bind:value={methodFilter}>
						<option value="">Toutes</option>
						{#each methodOptions as option (option)}
							<option value={option}>{option}</option>
						{/each}
					</select>
				</label>
				<label class="form-control flex flex-col">
					<span class="label-text">
						Recherche <span class="text-sm">(route, IP ou payload)</span>
					</span>
					<input
						type="text"
						name="q"
						class="input-bordered input"
						placeholder="/api/..."
						bind:value={search}
					/>
				</label>
				<label class="form-control flex flex-col">
					<span class="label-text">Utilisateur</span>
					<input
						type="text"
						name="user"
						class="input-bordered input"
						placeholder="Nom d'utilisateur..."
						bind:value={userSearch}
					/>
				</label>
				<label class="form-control flex flex-col">
					<span class="label-text">Du</span>
					<input type="date" name="from" class="input-bordered input" bind:value={fromDate} />
				</label>
				<label class="form-control flex flex-col">
					<span class="label-text">Au</span>
					<input type="date" name="to" class="input-bordered input" bind:value={toDate} />
				</label>
				<label class="form-control flex flex-col">
					<span class="label-text">Limite</span>
					<select class="select-bordered select" name="limit" bind:value={limit}>
						{#each [25, 50, 100, 200, 500] as option (option)}
							<option value={option}>{option} lignes</option>
						{/each}
					</select>
				</label>
			</div>

			<div class="rounded-box border border-base-300 bg-base-200/30 p-4">
				<label class="form-control flex flex-col">
					<span class="label-text mb-2">Filtres de statut</span>
					<div class="flex flex-wrap gap-3">
						<label class="label cursor-pointer">
							<input
								type="checkbox"
								class="checkbox checkbox-info"
								checked={redirectsOnly}
								onchange={(e) => {
									redirectsOnly = e.currentTarget.checked;
									if (redirectsOnly) {
										errorsOnly = false;
										warningsOnly = false;
									}
								}}
							/>
							<span class="label-text">Redirections (3xx)</span>
						</label>
						<label class="label cursor-pointer">
							<input
								type="checkbox"
								class="checkbox checkbox-warning"
								checked={warningsOnly}
								onchange={(e) => {
									warningsOnly = e.currentTarget.checked;
									if (warningsOnly) {
										errorsOnly = false;
										redirectsOnly = false;
									}
								}}
							/>
							<span class="label-text">Warnings (4xx)</span>
						</label>
						<label class="label cursor-pointer">
							<input
								type="checkbox"
								class="checkbox checkbox-error"
								checked={errorsOnly}
								onchange={(e) => {
									errorsOnly = e.currentTarget.checked;
									if (errorsOnly) {
										warningsOnly = false;
										redirectsOnly = false;
									}
								}}
							/>
							<span class="label-text">Erreurs (5xx)</span>
						</label>
					</div>
					{#if redirectsOnly}
						<input type="hidden" name="redirects" value="true" />
					{/if}
					{#if warningsOnly}
						<input type="hidden" name="warnings" value="true" />
					{/if}
					{#if errorsOnly}
						<input type="hidden" name="errors" value="true" />
					{/if}
				</label>
			</div>

			<div class="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 pt-4">
				<p class="text-sm text-base-content/70">
					Affichage : {displayedLogs.length} ligne{displayedLogs.length > 1 ? 's' : ''}
					{#if liveEnabled && liveLogs.length > 0}
						· {liveLogs.length} en direct
					{:else if !liveEnabled && liveLogs.length > 0}
						· {liveLogs.length} en session
					{/if}
					· {totalCount} au total
				</p>
				<div class="flex gap-2">
					<a href="/dashboard/logs" class="btn btn-ghost">Réinitialiser</a>
					<button type="submit" class="btn btn-primary">Actualiser</button>
				</div>
			</div>
		</div>
	</form>

	<div class="card w-full border border-base-300 bg-base-100 shadow-xl">
		<div class="card-body gap-6 sm:py-8">
			<div class="overflow-x-auto">
				<table class="table table-zebra">
					<thead>
						<tr>
							<th>Date</th>
							<th>Méthode</th>
							<th class="max-w-sm">Route</th>
							<th>Statut</th>
							<th>Utilisateur</th>
							<th>IP</th>
							<th>Payload</th>
							<th>Erreur</th>
						</tr>
					</thead>
					<tbody>
						{#if displayedLogs.length === 0}
							<tr>
								<td colspan="8" class="py-10 text-center text-base-content/60">
									Aucun log disponible pour ces critères.
								</td>
							</tr>
						{:else}
							{#each displayedLogs as log (log.id)}
								<tr>
									<td class="whitespace-nowrap">{formatDate(log.createdAt)}</td>
									<td>
										<span class={`badge ${methodBadge(log.method)}`}>{log.method}</span>
									</td>
									<td class="max-w-sm">
										<span class="block truncate font-mono text-sm" title={log.route}>
											{log.route}
										</span>
									</td>
									<td>
										<span class={`badge ${statusBadge(log.status)}`}>{log.status}</span>
									</td>
									<td>
										{#if log.user?.username}
											{@const userRole = log.user.role ?? 'user'}
											<span
												class="font-semibold {roleUsernameClass(
													userRole,
													$roleBadgeStyles[userRole]
												)}"
											>
												{log.user.username}
											</span>
										{:else}
											<span class="text-base-content/60">Anonyme</span>
										{/if}
									</td>
									<td class="font-mono text-xs whitespace-nowrap">
										{#if log.ipAddress}
											{log.ipAddress}
										{:else}
											<span class="text-base-content/60">—</span>
										{/if}
									</td>
									<td class="max-w-xs">
										{#if log.payload}
											<button
												type="button"
												class="btn btn-ghost text-primary btn-xs"
												onclick={() => openPayloadModal(log.payload ?? '')}
											>
												Voir
											</button>
										{:else}
											<span class="text-base-content/60">—</span>
										{/if}
									</td>
									<td class="max-w-xs">
										{#if 'errorMessage' in log && log.errorMessage}
											<button
												type="button"
												class="btn btn-ghost text-error btn-xs"
												onclick={() =>
													openErrorModal(
														typeof log.errorMessage === 'string' ? log.errorMessage : ''
													)}
											>
												Voir
											</button>
										{:else}
											<span class="text-base-content/60">—</span>
										{/if}
									</td>
								</tr>
							{/each}
						{/if}
					</tbody>
				</table>
			</div>
		</div>
	</div>

	<InfiniteScrollSentinel
		hasMore={logList.hasMore}
		loading={logList.loadingMore}
		error={logList.loadMoreError}
		onLoadMore={logList.loadMore}
	/>
</div>

<DaisyDashboardModal
	open={showPayloadModal && formattedPayload !== null}
	title="Payload de la requête"
	description="Aperçu brut limité à 4000 caractères."
	maxWidthClass="max-w-4xl"
	scrollBody={true}
	onClose={closePayloadModal}
>
	{#if formattedPayload}
		<span class={`badge ${payloadFormat === 'json' ? 'badge-success' : 'badge-neutral'}`}>
			{payloadFormat === 'json' ? 'JSON' : 'Texte'}
		</span>
		<pre class="mt-4 max-h-[60vh] overflow-auto rounded-lg bg-base-200 p-4 text-left text-xs">
{formattedPayload}
</pre>
	{/if}
	{#snippet footer()}
		<button type="button" class="btn btn-primary" onclick={closePayloadModal}>Fermer</button>
	{/snippet}
</DaisyDashboardModal>

<DaisyDashboardModal
	open={showErrorModal && errorMessage !== null}
	title="Détails de l'erreur"
	description="Message d'erreur et stack trace."
	maxWidthClass="max-w-4xl"
	scrollBody={true}
	onClose={closeErrorModal}
>
	{#if errorMessage}
		<span class="badge badge-error">Erreur</span>
		<pre
			class="mt-4 max-h-[60vh] overflow-auto rounded-lg bg-base-200 p-4 text-left text-xs whitespace-pre-wrap">
{errorMessage}
</pre>
	{/if}
	{#snippet footer()}
		<button type="button" class="btn btn-primary" onclick={closeErrorModal}>Fermer</button>
	{/snippet}
</DaisyDashboardModal>
