<script lang="ts">
	import { permissionGranted } from '#lib/permissions/check';
	import { newToast } from '#lib/stores';
	import { getGameEngineHexColor, getGameEngineLabel } from '#lib/utils/game-engine-colors';
	import { resolveGameImageSrc } from '#lib/utils/game-image-url';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';

	/** Attente après la dernière frappe avant d’appeler l’API (limite le nombre de requêtes). */
	const SEARCH_DEBOUNCE_MS = 450;

	type GameSearchHit = {
		id: string;
		name: string;
		description: string | null;
		website: 'f95z' | 'lc' | 'other';
		threadId: number | null;
		link: string;
		tags: string | null;
		engineTypes: string[];
		image: string;
		createdAt: string | Date;
		updatedAt: string | Date;
	};

	let searchQuery = $state('');
	let searchResults = $state<GameSearchHit[]>([]);
	let isLoading = $state(false);
	let showResults = $state(false);
	let debounceTimer: ReturnType<typeof setTimeout> | null = null;
	/** Incrémenté à chaque recherche lancée : ignore les réponses d’une requête plus ancienne. */
	let searchGeneration = 0;

	interface PageData {
		user: { role: string } | null;
		permissions: string[];
	}

	let { data }: { data: PageData } = $props();

	const canViewGameIds = $derived(
		permissionGranted(data.user?.role, data.permissions, 'content.view_ids')
	);

	const searchGames = async (query: string, generation: number) => {
		if (!query || query.length < 1) {
			searchResults = [];
			showResults = false;
			return;
		}

		isLoading = true;
		try {
			const response = await fetch(`/dashboard/manager?q=${encodeURIComponent(query)}`);
			const data = await response.json();

			if (generation !== searchGeneration) return;

			if (response.ok) {
				searchResults = data.games;
				showResults = true;
			} else {
				console.error('Erreur lors de la recherche:', data.error);
				searchResults = [];
			}
		} catch (error) {
			if (generation !== searchGeneration) return;
			console.error('Erreur lors de la recherche:', error);
			searchResults = [];
		} finally {
			if (generation === searchGeneration) {
				isLoading = false;
			}
		}
	};

	const debouncedSearch = (query: string) => {
		if (debounceTimer) {
			clearTimeout(debounceTimer);
		}

		debounceTimer = setTimeout(() => {
			debounceTimer = null;
			if (query.length < 1) {
				searchResults = [];
				showResults = false;
				isLoading = false;
				return;
			}
			const gen = ++searchGeneration;
			void searchGames(query, gen);
		}, SEARCH_DEBOUNCE_MS);
	};

	const clearSearch = () => {
		searchQuery = '';
		searchResults = [];
		showResults = false;
		searchGeneration += 1;
		isLoading = false;
		if (debounceTimer) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
	};

	const handleInput = (event: Event) => {
		const target = event.target as HTMLInputElement;
		searchQuery = target.value.trim();
		debouncedSearch(searchQuery);
	};

	const getAddGameHref = () => {
		const q = searchQuery;
		if (/^\d+$/.test(q)) {
			const threadId = Number.parseInt(q, 10);
			if (threadId > 0) {
				return `/dashboard/manager/add-game?threadId=${encodeURIComponent(String(threadId))}`;
			}
		}
		return '/dashboard/manager/add-game';
	};
</script>

<section>
	<h2 class="mb-4 text-lg font-semibold text-base-content">Ajouter/Modifier un jeu sur la liste</h2>

	<div class="card w-full border border-base-300 bg-base-100 shadow-xl">
		<div
			class="card-body flex w-full flex-col-reverse justify-between gap-6 sm:p-8 md:items-center lg:flex-row"
		>
			<div class="relative w-full">
				<label class="input w-full">
					<Search size={20} class="min-w-5" />
					<input
						type="search"
						class="input-ghost"
						placeholder="Rechercher un jeu par nom ou threadId..."
						oninput={handleInput}
						value={searchQuery}
					/>
					{#if searchQuery}
						<button type="button" class="btn btn-ghost btn-sm" onclick={clearSearch}>
							<X size={16} />
						</button>
					{/if}
					<kbd class="kbd px-2 kbd-sm">ctrl</kbd>
					<kbd class="kbd kbd-sm">K</kbd>
				</label>

				{#if showResults}
					<div
						class="absolute top-full right-0 left-0 z-50 mt-2 max-h-96 overflow-y-auto rounded-lg border border-base-300 bg-base-100 shadow-lg"
					>
						{#if isLoading}
							<div class="p-4 text-center">
								<span class="loading loading-sm loading-spinner"></span>
								<span class="ml-2">Recherche en cours...</span>
							</div>
						{:else if searchResults.length === 0}
							<div class="p-4 text-center text-base-content/60">Aucun jeu trouvé</div>
						{:else}
							{#each searchResults as game (game.id)}
								{@const gameImageSrc = resolveGameImageSrc(game.image, {
									website: game.website
								})}
								<div
									class="flex items-stretch border-b border-base-300 last:border-b-0 hover:bg-base-200"
								>
									<a
										href="/dashboard/manager/game/{game.id}"
										class="flex min-w-0 flex-1 cursor-pointer items-start gap-3 p-4"
									>
										{#if gameImageSrc}
											<img
												src={gameImageSrc}
												alt={game.name}
												class="h-12 w-12 rounded object-cover"
												loading="lazy"
												referrerpolicy="no-referrer"
											/>
										{/if}
										<div class="min-w-0 flex-1">
											<h3 class="truncate text-base font-semibold">{game.name}</h3>
											<p class="truncate text-sm text-base-content/70">
												{game.description || 'Aucune description'}
											</p>
											<div class="mt-1 flex flex-wrap items-center gap-2">
												{#if game.engineTypes.length > 0}
													{#each game.engineTypes as eng (eng)}
														<span
															class="badge border-0 badge-sm text-white"
															style="background-color: {getGameEngineHexColor(eng)}"
														>
															{getGameEngineLabel(eng)}
														</span>
													{/each}
												{:else}
													<span class="badge badge-ghost badge-sm">Aucun moteur</span>
												{/if}
												{#if game.tags}
													<span class="truncate text-xs text-base-content/60">{game.tags}</span>
												{/if}
											</div>
										</div>
									</a>
									{#if canViewGameIds}
										<button
											type="button"
											class="absolute right-0 mt-3 mr-2 badge shrink-0 self-start overflow-hidden badge-outline badge-sm text-nowrap hover:bg-base-200"
											title="Copier l’ID du jeu"
											onclick={(e) => {
												e.preventDefault();
												void navigator.clipboard.writeText(game.id);
												newToast({
													alertType: 'success',
													message: 'ID du jeu copié dans le presse-papiers'
												});
											}}
										>
											ID: {game.id}
										</button>
									{/if}
								</div>
							{/each}
						{/if}
					</div>
				{/if}
			</div>
			<a href={getAddGameHref()} class="btn btn-primary">
				<Plus size={16} />
				AJOUTER UN JEU
			</a>
		</div>
	</div>
</section>
