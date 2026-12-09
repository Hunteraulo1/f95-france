import type { ScrapedThreadGame } from '#lib/scrape/types';
import { scrapeF95Thread, scrapeLcThreadViaScraper } from './f95';
import { scrapeLcThread } from './lc';

export type { ScrapedThreadGame as ScrapedF95Game, ScrapedThreadGame } from '#lib/scrape/types';
export { scrapeF95Thread, scrapeLcThreadViaScraper } from './f95';
export { scrapeLcThread } from './lc';

export type ScrapeWebsite = 'f95z' | 'lc';

/**
 * `source: 'checker'` lit le thread à la même source que l’auto-check (le scraper, pour F95Zone
 * comme pour LewdCorner) : à utiliser pour actualiser la version d’un jeu. Par défaut, LewdCorner
 * passe par le HTML du thread, qui fournit aussi les tags (ajout d’un jeu).
 */
export async function scrapeThread(
	website: ScrapeWebsite,
	threadId: number,
	source: 'default' | 'checker' = 'default'
): Promise<ScrapedThreadGame> {
	if (website === 'f95z') return scrapeF95Thread(threadId);
	if (website === 'lc') {
		return source === 'checker' ? scrapeLcThreadViaScraper(threadId) : scrapeLcThread(threadId);
	}
	throw new Error(`Site non supporté pour le scrape: ${website}`);
}
