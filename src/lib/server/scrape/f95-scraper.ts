import { privateEnv } from '#lib/server/private-env';
import * as v from 'valibot';

/**
 * Client du service f95list-scraper (branche `v4`). Pour F95Zone, il relaie l’API de F95Checker
 * (WillyJL) : F95Zone bloque les accès directs (Cloudflare). Pour LewdCorner, il interroge l’API
 * de LewdCorner avec sa propre clé.
 * Le service n’écrit rien : c’est ici que l’on conserve `lastChange` pour éviter les récupérations
 * complètes inutiles.
 */

/** Maximum accepté par le scraper est 50 ; 20 garde le pire cas (2 `/fast` de 120 s) sous le timeout. */
export const F95_SCRAPER_CHECK_BATCH = 20;
const CHECK_TIMEOUT_MS = 280_000;
const THREAD_TIMEOUT_MS = 120_000;

/** Origine d’un thread côté scraper. Un même numéro de thread peut exister sur les deux sites. */
export type ScraperOrigin = 'F95zone' | 'LewdCorner';

const originSchema = v.picklist(['F95zone', 'LewdCorner']);

/** Origine scraper d’un `game.website`, `null` si le site n’est pas vérifiable. */
export function scraperOriginForWebsite(website: string | null | undefined): ScraperOrigin | null {
	const w = (website ?? '').trim();
	if (w === 'f95z') return 'F95zone';
	if (w === 'lc') return 'LewdCorner';
	return null;
}

/**
 * Origine d’un résultat. Un scraper antérieur à LewdCorner n’envoie pas `origin` et ne traite que
 * F95Zone : l’absence vaut donc `F95zone`, jamais `LewdCorner`.
 */
export function scraperResultOrigin(result: { origin?: ScraperOrigin }): ScraperOrigin {
	return result.origin ?? 'F95zone';
}

const threadSchema = v.object({
	name: v.string(),
	version: v.nullable(v.string()),
	developer: v.nullable(v.string()),
	type: v.number(),
	status: v.number(),
	tags: v.array(v.number()),
	imageUrl: v.nullable(v.string()),
	description: v.string(),
	lastUpdated: v.number()
});

const threadStatusSchema = v.nullable(
	v.picklist(['in_progress', 'completed', 'on_hold', 'abandoned'])
);

/**
 * `kind` d’un échec. Les plus utiles côté f95-france :
 * - `unauthorized` : clé LewdCorner refusée, à corriger côté scraper ;
 * - `rate_limited` : quota LewdCorner atteint, repris au passage suivant ;
 * - `unsupported_origin` : `LC_API_KEY` absente côté scraper.
 * Les autres (`network`, `invalid_timestamp`, `aborted`…) restent des chaînes libres.
 */
export type ScraperFailureKind =
	| 'unauthorized'
	| 'rate_limited'
	| 'unsupported_origin'
	| 'network'
	| 'invalid_timestamp'
	| 'aborted'
	| (string & {});

const optionalOrigin = v.optional(originSchema);

const checkResultSchema = v.variant('result', [
	v.object({
		id: v.number(),
		origin: optionalOrigin,
		result: v.literal('changed'),
		lastChange: v.number(),
		status: threadStatusSchema,
		thread: threadSchema
	}),
	v.object({
		id: v.number(),
		origin: optionalOrigin,
		result: v.literal('unchanged'),
		lastChange: v.number()
	}),
	v.object({ id: v.number(), origin: optionalOrigin, result: v.literal('not_found') }),
	v.object({
		id: v.number(),
		origin: optionalOrigin,
		result: v.literal('failed'),
		kind: v.pipe(
			v.string(),
			v.transform((kind) => kind as ScraperFailureKind)
		),
		message: v.string()
	})
]);

const checkResponseSchema = v.object({ results: v.array(checkResultSchema) });

const threadResponseSchema = v.object({
	threadId: v.number(),
	origin: optionalOrigin,
	lastChange: v.number(),
	status: threadStatusSchema,
	thread: threadSchema
});

export type F95ScraperThread = v.InferOutput<typeof threadSchema>;
export type F95ScraperThreadStatus = v.InferOutput<typeof threadStatusSchema>;
export type F95ScraperCheckResult = v.InferOutput<typeof checkResultSchema>;
export type F95ScraperThreadResponse = v.InferOutput<typeof threadResponseSchema>;

export class F95ScraperError extends Error {
	constructor(
		message: string,
		readonly status?: number
	) {
		super(message);
		this.name = 'F95ScraperError';
	}
}

function scraperConfig(): { baseUrl: string; token: string } {
	const baseUrl = privateEnv('F95_SCRAPER_URL');
	const token = privateEnv('F95_SCRAPER_TOKEN');
	if (!baseUrl || !token) {
		throw new F95ScraperError('F95_SCRAPER_URL et F95_SCRAPER_TOKEN doivent être définis');
	}
	return { baseUrl: baseUrl.replace(/\/+$/, ''), token };
}

async function scraperRequest<TSchema extends v.GenericSchema>(
	path: string,
	schema: TSchema,
	init: { method?: string; body?: unknown; timeoutMs: number }
): Promise<v.InferOutput<TSchema>> {
	const { baseUrl, token } = scraperConfig();
	const response = await fetch(`${baseUrl}${path}`, {
		method: init.method ?? 'GET',
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: 'application/json',
			...(init.body === undefined ? {} : { 'Content-Type': 'application/json' })
		},
		body: init.body === undefined ? undefined : JSON.stringify(init.body),
		signal: AbortSignal.timeout(init.timeoutMs)
	});

	if (!response.ok) {
		const detail = await response.text().catch(() => '');
		throw new F95ScraperError(
			`Scraper ${init.method ?? 'GET'} ${path} : HTTP ${response.status} ${detail.slice(0, 200)}`.trim(),
			response.status
		);
	}

	const parsed = v.safeParse(schema, await response.json());
	if (!parsed.success) {
		throw new F95ScraperError(`Scraper ${path} : réponse invalide (${v.summarize(parsed.issues)})`);
	}
	return parsed.output;
}

/**
 * Données fraîches d’un thread. 404 si le thread n’existe plus (ou, pour LewdCorner, s’il est
 * invisible pour la clé du scraper), 422 si le scraper n’a pas de clé LewdCorner.
 */
export async function fetchF95ScraperThread(
	threadId: number,
	origin: ScraperOrigin = 'F95zone'
): Promise<F95ScraperThreadResponse> {
	const query = origin === 'F95zone' ? '' : `?origin=${origin}`;
	const response = await scraperRequest(`/threads/${threadId}${query}`, threadResponseSchema, {
		timeoutMs: THREAD_TIMEOUT_MS
	});
	// Un scraper sans LewdCorner ignore `?origin=` et renverrait le thread F95 de même numéro.
	if (scraperResultOrigin(response) !== origin) {
		throw new F95ScraperError(
			`Scraper /threads/${threadId} : réponse ${scraperResultOrigin(response)} pour une demande ${origin}`
		);
	}
	return response;
}

/**
 * Vérifie un lot de threads (au plus {@link F95_SCRAPER_CHECK_BATCH}), éventuellement de sites
 * différents : `lastChange` nul force la récupération complète. Un thread en échec n’invalide pas
 * le lot ; seule une panne du scraper lève une erreur. Lire l’origine des résultats avec
 * {@link scraperResultOrigin}.
 */
export function checkF95ScraperThreads(
	threads: { id: number; origin: ScraperOrigin; lastChange: number | null }[]
): Promise<F95ScraperCheckResult[]> {
	return scraperRequest('/threads/check', checkResponseSchema, {
		method: 'POST',
		body: { threads },
		timeoutMs: CHECK_TIMEOUT_MS
	}).then((r) => r.results);
}
