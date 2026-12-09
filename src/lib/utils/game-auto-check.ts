/** L’auto-check jeu (et traduction) est autorisé pour F95Zone et LewdCorner (via le scraper). */
export function gameAutoCheckEnabledForWebsite(website: string | null | undefined): boolean {
	const w = (website ?? '').trim();
	return w === 'f95z' || w === 'lc';
}
