import type { ScrapedThreadGame } from '#lib/scrape/types';
import { scrapeF95Thread, scrapeLcThreadViaScraper } from './f95';

export type { ScrapedThreadGame as ScrapedF95Game, ScrapedThreadGame } from '#lib/scrape/types';
export { scrapeF95Thread, scrapeLcThreadViaScraper } from './f95';

export type ScrapeWebsite = 'f95z' | 'lc';

/**
 * Les deux sites passent par le scraper (F95Checker pour F95Zone, API LewdCorner pour LC) :
 * leurs pages HTML sont bloquées par Cloudflare. C’est aussi la source de l’auto-check, donc les
 * versions obtenues lui sont comparables. LC ne fournit ni tags ni vignette.
 */
export async function scrapeThread(
	website: ScrapeWebsite,
	threadId: number
): Promise<ScrapedThreadGame> {
	if (website === 'f95z') return scrapeF95Thread(threadId);
	if (website === 'lc') return scrapeLcThreadViaScraper(threadId);
	throw new Error(`Site non supporté pour le scrape: ${website}`);
}
