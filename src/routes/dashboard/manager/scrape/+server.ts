import { appLogWarn } from '#lib/server/app-log-bridge';
import { canUseExtract } from '#lib/server/extract-thread-game';
import { scrapeThread, type ScrapeWebsite } from '#lib/server/scrape';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) {
		return json({ error: 'Non authentifié' }, { status: 401 });
	}

	if (!canUseExtract(locals)) {
		return json(
			{ error: 'Accès réservé aux comptes avec la permission « Gestion des jeux »' },
			{ status: 403 }
		);
	}

	let scrapeContext: { website?: string; threadId?: number | string } = {};

	try {
		const body = await request.json();
		const { website, threadId, source } = body as {
			website?: ScrapeWebsite | 'other';
			threadId?: number | string;
			/** `checker` : même source que l’auto-check (actualisation d’un jeu). */
			source?: 'checker';
		};

		if (!website || typeof threadId === 'undefined' || threadId === null) {
			return json({ error: 'Site web et ID de thread requis' }, { status: 400 });
		}

		if (website !== 'f95z' && website !== 'lc') {
			return json(
				{ error: "Le scraping n'est disponible que pour F95Zone et LewdCorner" },
				{
					status: 400
				}
			);
		}

		scrapeContext = { website, threadId };

		const numericThreadId = Number(threadId);

		if (!Number.isFinite(numericThreadId) || numericThreadId <= 0) {
			return json({ error: 'ID de thread invalide' }, { status: 400 });
		}

		const scrapedData = await scrapeThread(
			website,
			numericThreadId,
			source === 'checker' ? 'checker' : 'default'
		);

		return json({ success: true, data: scrapedData });
	} catch (error) {
		appLogWarn('scrape', 'Erreur lors du scraping dashboard', error, scrapeContext);
		const detail = error instanceof Error ? error.message : '';
		const notFound = /\b404\b/.test(detail) || /introuvable/i.test(detail);
		// 422 : le scraper n’a pas de clé LewdCorner (`LC_API_KEY`, à configurer côté scraper).
		const lcUnsupported = /HTTP 422\b/.test(detail);
		return json(
			{
				success: false,
				error: notFound
					? 'Thread introuvable sur le forum'
					: lcUnsupported
						? 'Le scraper n’a pas de clé LewdCorner (LC_API_KEY, à configurer côté scraper)'
						: 'Forum temporairement inaccessible ou réponse invalide'
			},
			{ status: notFound ? 404 : 502 }
		);
	}
};
